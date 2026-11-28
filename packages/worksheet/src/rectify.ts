/**
 * Eckenvorschlag und 4-Punkt-Entzerrung von Fotos (Spec 05 §4.2, REQ-PAP-012).
 * Ecken sind normiert (0–1) relativ zum EXIF-gedrehten Bild, Reihenfolge TL, TR, BR, BL.
 */
import sharp from "sharp";
import { type Cv, getCv, release } from "./cv.ts";
import {
  type CornerSuggestion,
  type Corners,
  type NormPoint,
  type RectifiedImage,
  type RectifyOptions,
  throwIfAborted,
  WorksheetError,
} from "./types.ts";

const DETECT_SIDE_PX = 1000;
const A4_W_PX = 2480;
const A4_H_PX = 3508;
const PX_PER_MM_300 = 300 / 25.4;
const FULL: Corners = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

interface Raw {
  data: Buffer;
  width: number;
  height: number;
  channels: number;
}

async function decode(image: Uint8Array, gray: boolean, maxSide?: number): Promise<Raw> {
  try {
    let img = sharp(image, { failOn: "error" }).rotate();
    if (maxSide) img = img.resize(maxSide, maxSide, { fit: "inside", withoutEnlargement: true });
    img = gray ? img.grayscale() : img.removeAlpha().toColourspace("srgb");
    const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height, channels: info.channels };
  } catch (e) {
    throw new WorksheetError(
      "image_invalid",
      `image could not be decoded: ${(e as Error).message}`,
    );
  }
}

function matFrom(cv: Cv, raw: Raw): Cv {
  const type = raw.channels === 1 ? cv.CV_8UC1 : raw.channels === 3 ? cv.CV_8UC3 : cv.CV_8UC4;
  const m = new cv.Mat(raw.height, raw.width, type);
  m.data.set(raw.data);
  return m;
}

/** Sortiert vier Punkte zu TL, TR, BR, BL (Winkel um den Schwerpunkt, Start oben links). */
function orderCorners(pts: NormPoint[]): Corners {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const byAngle = [...pts].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx),
  );
  // atan2 mit y nach unten: aufsteigend = im Uhrzeigersinn auf dem Bildschirm. TL = kleinste x+y.
  let start = 0;
  for (let i = 1; i < 4; i++) {
    const p = byAngle[i] as NormPoint;
    const q = byAngle[start] as NormPoint;
    if (p.x + p.y < q.x + q.y) start = i;
  }
  const o = [0, 1, 2, 3].map((i) => byAngle[(start + i) % 4] as NormPoint);
  return o as Corners;
}

function polyArea(c: readonly NormPoint[]): number {
  let a = 0;
  for (let i = 0; i < c.length; i++) {
    const p = c[i] as NormPoint;
    const q = c[(i + 1) % c.length] as NormPoint;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/** Ecken prüfen: 0–1, konvex, im Uhrzeigersinn (TL,TR,BR,BL), Fläche > 1 %. */
function validateCorners(corners: Corners): void {
  if (!Array.isArray(corners) || corners.length !== 4)
    throw new WorksheetError("image_invalid", "corners: exactly 4 points required");
  const eps = 1e-6;
  for (const p of corners)
    if (
      !p ||
      !Number.isFinite(p.x) ||
      !Number.isFinite(p.y) ||
      p.x < -eps ||
      p.x > 1 + eps ||
      p.y < -eps ||
      p.y > 1 + eps
    )
      throw new WorksheetError("image_invalid", "corners: coordinates must be within 0..1");
  for (let i = 0; i < 4; i++) {
    const a = corners[i] as NormPoint;
    const b = corners[(i + 1) % 4] as NormPoint;
    const c = corners[(i + 2) % 4] as NormPoint;
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (cross <= 0)
      throw new WorksheetError(
        "image_invalid",
        "corners: quadrilateral must be convex (TL,TR,BR,BL)",
      );
  }
  if (polyArea(corners) < 0.01)
    throw new WorksheetError("image_invalid", "corners: area too small");
}

/** Größtes konvexes Viereck in einer Binärmaske (Fläche in px², Punkte in px). */
function bestQuad(
  cv: Cv,
  mask: Cv,
  minArea: number,
): { pts: NormPoint[]; area: number; solidity: number } | null {
  const cs = new cv.MatVector();
  const hi = new cv.Mat();
  let best: { pts: NormPoint[]; area: number; solidity: number } | null = null;
  try {
    cv.findContours(mask, cs, hi, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    const n = cs.size();
    for (let i = 0; i < n; i++) {
      const c = cs.get(i);
      const hull = new cv.Mat();
      const approx = new cv.Mat();
      try {
        const cArea = cv.contourArea(c);
        if (cArea < minArea * 0.8) continue;
        cv.convexHull(c, hull, false, true);
        const peri = cv.arcLength(hull, true);
        for (const f of [0.02, 0.03, 0.05]) {
          cv.approxPolyDP(hull, approx, f * peri, true);
          if (approx.rows === 4) break;
        }
        if (approx.rows !== 4 || !cv.isContourConvex(approx)) continue;
        const area = cv.contourArea(approx);
        if (area < minArea || (best && area <= best.area)) continue;
        const d = approx.data32S as Int32Array;
        const pts: NormPoint[] = [0, 1, 2, 3].map((k) => ({
          x: d[k * 2] as number,
          y: d[k * 2 + 1] as number,
        }));
        best = { pts, area, solidity: Math.min(1, cArea / area) };
      } finally {
        release(c, hull, approx);
      }
    }
    return best;
  } finally {
    release(cs, hi);
  }
}

function stdDev(cv: Cv, m: Cv): number {
  const mean = new cv.Mat();
  const sd = new cv.Mat();
  try {
    cv.meanStdDev(m, mean, sd);
    return sd.doubleAt(0, 0) as number;
  } finally {
    release(mean, sd);
  }
}

/** Eckenvorschlag (Canny + Konturen, Otsu als Rückfall); ohne Treffer volle Bildecken mit Konfidenz 0. */
export async function suggestCorners(image: Uint8Array): Promise<CornerSuggestion> {
  const raw = await decode(image, true, DETECT_SIDE_PX);
  const cv = await getCv();
  const { width: W, height: H } = raw;
  const src = matFrom(cv, raw);
  const blur = new cv.Mat();
  const edges = new cv.Mat();
  const bin = new cv.Mat();
  const k = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3));
  try {
    cv.GaussianBlur(src, blur, new cv.Size(5, 5), 0);
    cv.Canny(blur, edges, 50, 150);
    cv.dilate(edges, edges, k, new cv.Point(-1, -1), 2);
    const minArea = 0.2 * W * H;
    let q = bestQuad(cv, edges, minArea);
    if (!q && stdDev(cv, blur) > 8) {
      cv.threshold(blur, bin, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU);
      cv.morphologyEx(bin, bin, cv.MORPH_OPEN, k);
      q = bestQuad(cv, bin, minArea);
    }
    // Ein "Viereck" = ganzes Bild trägt keine Information.
    if (q && q.area > 0.97 * W * H) q = null;
    if (!q) return { corners: FULL.map((p) => ({ ...p })) as Corners, confidence: 0 };
    // Dilatation um ~2 px zurücknehmen ist unnötig (< 0,3 %); Normierung auf (W, H).
    const corners = orderCorners(
      q.pts.map((p) => ({
        x: Math.min(1, Math.max(0, p.x / (W - 1))),
        y: Math.min(1, Math.max(0, p.y / (H - 1))),
      })),
    );
    const frac = q.area / (W * H);
    const confidence =
      Math.round(Math.min(1, (0.5 + 0.5 * Math.min(1, (frac - 0.2) / 0.4)) * q.solidity) * 100) /
      100;
    return { corners, confidence };
  } finally {
    release(src, blur, edges, bin, k);
  }
}

function targetSize(
  corners: Corners,
  imgW: number,
  imgH: number,
  target: NonNullable<RectifyOptions["target"]>,
): { w: number; h: number; wMm: number; hMm: number } {
  if (target === "a4") return { w: A4_W_PX, h: A4_H_PX, wMm: 210, hMm: 297 };
  if (target === "a4_landscape") return { w: A4_H_PX, h: A4_W_PX, wMm: 297, hMm: 210 };
  const [tl, tr, br, bl] = corners.map((p) => ({ x: p.x * imgW, y: p.y * imgH })) as Corners;
  const dist = (a: NormPoint, b: NormPoint) => Math.hypot(a.x - b.x, a.y - b.y);
  const wPx = (dist(tl, tr) + dist(bl, br)) / 2;
  const hPx = (dist(tl, bl) + dist(tr, br)) / 2;
  const ratio = Math.min(4, Math.max(0.25, hPx / Math.max(1, wPx)));
  const hMm = 210 * ratio;
  return {
    w: A4_W_PX,
    h: Math.round(hMm * PX_PER_MM_300),
    wMm: 210,
    hMm: Math.round(hMm * 100) / 100,
  };
}

/**
 * 4-Punkt-Entzerrung auf A4 (300 dpi), Beleuchtungsausgleich durch Hintergrund-Division,
 * optional Scan-Look (Hintergrund weiß, Tinte bleibt; Graustufen). Ausgabe JPEG Q85 ohne Metadaten.
 */
export async function rectify(
  image: Uint8Array,
  corners: Corners,
  opts: RectifyOptions = {},
): Promise<RectifiedImage> {
  throwIfAborted(opts.signal);
  validateCorners(corners);
  const target = opts.target ?? "a4";
  const raw = await decode(image, false);
  throwIfAborted(opts.signal);
  const cv = await getCv();
  const size = targetSize(corners, raw.width, raw.height, target);
  const mats: Cv[] = [];
  const keep = <T>(m: T): T => {
    mats.push(m);
    return m;
  };
  try {
    let src = keep(matFrom(cv, raw));
    if (raw.channels === 1) {
      const rgb = keep(new cv.Mat());
      cv.cvtColor(src, rgb, cv.COLOR_GRAY2RGB);
      src = rgb;
    } else if (raw.channels === 4) {
      const rgb = keep(new cv.Mat());
      cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
      src = rgb;
    }
    const s = corners.flatMap((p) => [p.x * raw.width, p.y * raw.height]);
    const sm = keep(cv.matFromArray(4, 1, cv.CV_32FC2, s));
    const dm = keep(
      cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, size.w, 0, size.w, size.h, 0, size.h]),
    );
    const M = keep(cv.getPerspectiveTransform(sm, dm));
    const warped = keep(new cv.Mat());
    cv.warpPerspective(
      src,
      warped,
      M,
      new cv.Size(size.w, size.h),
      cv.INTER_LINEAR,
      cv.BORDER_REPLICATE,
    );

    throwIfAborted(opts.signal);
    // Hintergrund schätzen: verkleinern, Tinte per Dilatation (Maximum) entfernen, Median, hochskalieren.
    const f = 8;
    const small = keep(new cv.Mat());
    cv.resize(
      warped,
      small,
      new cv.Size(Math.round(size.w / f), Math.round(size.h / f)),
      0,
      0,
      cv.INTER_AREA,
    );
    const kd = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(7, 7)));
    cv.dilate(small, small, kd);
    cv.medianBlur(small, small, 21);
    const bg = keep(new cv.Mat());
    cv.resize(small, bg, new cv.Size(size.w, size.h), 0, 0, cv.INTER_LINEAR);
    const norm = keep(new cv.Mat());
    cv.divide(warped, bg, norm, 255);

    let out = norm;
    let channels: 1 | 3 = 3;
    if (opts.scanLook) {
      const gray = keep(new cv.Mat());
      cv.cvtColor(norm, gray, cv.COLOR_RGB2GRAY);
      const ink = keep(new cv.Mat());
      cv.adaptiveThreshold(gray, ink, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, 51, 12);
      const k3 = keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)));
      cv.dilate(ink, ink, k3);
      const paper = keep(new cv.Mat());
      cv.bitwise_not(ink, paper);
      gray.setTo(new cv.Scalar(255), paper);
      out = gray;
      channels = 1;
    }
    const pixels = new Uint8Array(out.data);
    let enc = sharp(pixels, { raw: { width: size.w, height: size.h, channels } });
    if (channels === 1) enc = enc.toColourspace("b-w");
    const jpeg = await enc.jpeg({ quality: 85 }).toBuffer();
    return {
      jpeg: new Uint8Array(jpeg),
      widthPx: size.w,
      heightPx: size.h,
      widthMm: size.wMm,
      heightMm: size.hMm,
    };
  } finally {
    release(...mats);
  }
}
