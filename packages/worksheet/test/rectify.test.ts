import { beforeAll, expect, test } from "bun:test";
import sharp from "sharp";
import { getCv, release } from "../src/cv.ts";
import { rectify, suggestCorners } from "../src/rectify.ts";
import { type Corners, WorksheetError } from "../src/types.ts";

const PAGE_DPI = 150;
const PX = PAGE_DPI / 25.4;
const LINE_YS_MM = [60, 120, 200];
const PHOTO_W = 1600;
const PHOTO_H = 2000;
/** Wahre Blattecken im Foto (px), TL, TR, BR, BL. */
const DST = [180, 150, 1420, 215, 1475, 1850, 120, 1785];
const TRUTH: Corners = [0, 1, 2, 3].map((i) => ({
  x: (DST[i * 2] as number) / PHOTO_W,
  y: (DST[i * 2 + 1] as number) / PHOTO_H,
})) as Corners;

let photo: Uint8Array;
let photoExif: Uint8Array;

/** Synthetisches Blatt (A4, 150 dpi) → perspektivisch auf grauen Grund, Schattenverlauf, Rauschen, JPEG. */
beforeAll(async () => {
  const cv = await getCv();
  const pw = Math.round(210 * PX);
  const ph = Math.round(297 * PX);
  const page = new cv.Mat(ph, pw, cv.CV_8UC1, new cv.Scalar(245));
  const warped = new cv.Mat();
  const s = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, pw, 0, pw, ph, 0, ph]);
  const d = cv.matFromArray(4, 1, cv.CV_32FC2, DST);
  let M: ReturnType<typeof cv.getPerspectiveTransform> | undefined;
  try {
    for (const y of LINE_YS_MM)
      cv.line(
        page,
        new cv.Point(Math.round(25 * PX), Math.round(y * PX)),
        new cv.Point(Math.round(185 * PX), Math.round(y * PX)),
        new cv.Scalar(30),
        2,
      );
    for (let i = 0; i < 12; i++)
      cv.rectangle(
        page,
        new cv.Point(Math.round((25 + i * 6) * PX), Math.round(30 * PX)),
        new cv.Point(Math.round((29 + i * 6) * PX), Math.round(34 * PX)),
        new cv.Scalar(40),
        -1,
      );
    M = cv.getPerspectiveTransform(s, d);
    cv.warpPerspective(
      page,
      warped,
      M,
      new cv.Size(PHOTO_W, PHOTO_H),
      cv.INTER_LINEAR,
      cv.BORDER_CONSTANT,
      new cv.Scalar(95),
    );
    const g = warped.data as Uint8Array;
    const rgb = new Uint8Array(PHOTO_W * PHOTO_H * 3);
    let seed = 12345;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) >>> 0;
      return seed / 4294967296;
    };
    for (let y = 0; y < PHOTO_H; y++)
      for (let x = 0; x < PHOTO_W; x++) {
        const i = y * PHOTO_W + x;
        const shade = 1 - 0.35 * (x / PHOTO_W) - 0.1 * (y / PHOTO_H);
        const v = (g[i] as number) * shade + (rnd() - 0.5) * 16;
        const c = Math.max(0, Math.min(255, Math.round(v)));
        rgb[i * 3] = c;
        rgb[i * 3 + 1] = Math.max(0, c - 4);
        rgb[i * 3 + 2] = Math.max(0, c - 12);
      }
    const raw = { raw: { width: PHOTO_W, height: PHOTO_H, channels: 3 as const } };
    photo = new Uint8Array(
      await sharp(rgb, raw)
        .jpeg({ quality: 90 })
        .withExif({ IFD0: { Make: "TestCam" } })
        .toBuffer(),
    );
    // Gleiches Foto, gespeichert 90° gegen den Uhrzeigersinn + EXIF-Orientierung 6
    const rotated = await sharp(rgb, raw).rotate(270).png().toBuffer();
    photoExif = new Uint8Array(
      await sharp(rotated).jpeg({ quality: 90 }).withMetadata({ orientation: 6 }).toBuffer(),
    );
  } finally {
    release(page, warped, s, d, M);
  }
}, 30000);

function expectCornersNear(got: Corners, want: Corners, tol: number): void {
  for (let i = 0; i < 4; i++) {
    expect(Math.abs((got[i]?.x as number) - (want[i]?.x as number))).toBeLessThan(tol);
    expect(Math.abs((got[i]?.y as number) - (want[i]?.y as number))).toBeLessThan(tol);
  }
}

test("suggestCorners: Blattecken innerhalb 2 % der Wahrheit", async () => {
  const t = performance.now();
  const r = await suggestCorners(photo);
  console.log(
    `suggestCorners ${PHOTO_W}x${PHOTO_H}: ${(performance.now() - t).toFixed(0)} ms`,
    r.confidence,
  );
  expect(r.confidence).toBeGreaterThan(0.5);
  expectCornersNear(r.corners, TRUTH, 0.02);
});

test("suggestCorners: EXIF-Orientierung wird angewandt", async () => {
  const r = await suggestCorners(photoExif);
  expectCornersNear(r.corners, TRUTH, 0.02);
});

test("suggestCorners: ohne Blatt volle Bildecken mit Konfidenz 0", async () => {
  const flat = await sharp({
    create: { width: 400, height: 300, channels: 3, background: { r: 128, g: 128, b: 128 } },
  })
    .jpeg()
    .toBuffer();
  const r = await suggestCorners(new Uint8Array(flat));
  expect(r.confidence).toBe(0);
  expect(r.corners).toEqual([
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ]);
});

/** Zeile minimaler Helligkeit in einem Spaltenstreifen um x (px), Suche um y0 ± win. */
function darkestRow(g: Buffer, w: number, x: number, y0: number, win: number): number {
  let best = y0;
  let bestV = Number.POSITIVE_INFINITY;
  for (let y = y0 - win; y <= y0 + win; y++) {
    let sum = 0;
    for (let dx = -10; dx <= 10; dx++) sum += g[y * w + x + dx] as number;
    if (sum < bestV) {
      bestV = sum;
      best = y;
    }
  }
  return best;
}

test("rectify: A4 2480×3508, Linien < 0,5° schief, JPEG ohne EXIF", async () => {
  const t = performance.now();
  const r = await rectify(photo, TRUTH);
  console.log(
    `rectify ${PHOTO_W}x${PHOTO_H} → A4 300 dpi: ${(performance.now() - t).toFixed(0)} ms`,
  );
  expect([r.widthPx, r.heightPx, r.widthMm, r.heightMm]).toEqual([2480, 3508, 210, 297]);
  const meta = await sharp(r.jpeg).metadata();
  expect(meta.format).toBe("jpeg");
  expect([meta.width, meta.height]).toEqual([2480, 3508]);
  expect(meta.exif).toBeUndefined();
  expect(meta.orientation).toBeUndefined();
  const { data } = await sharp(r.jpeg).grayscale().raw().toBuffer({ resolveWithObject: true });
  const px = 300 / 25.4;
  const xa = Math.round(35 * px);
  const xb = Math.round(175 * px);
  for (const yMm of LINE_YS_MM) {
    const y0 = Math.round(yMm * px);
    const ya = darkestRow(data, 2480, xa, y0, 40);
    const yb = darkestRow(data, 2480, xb, y0, 40);
    const deg = (Math.atan2(Math.abs(yb - ya), xb - xa) * 180) / Math.PI;
    expect(deg).toBeLessThan(0.5);
    expect(Math.abs(ya - y0)).toBeLessThan(15);
  }
  // Beleuchtungsausgleich: Papier links (hell) und rechts (Schatten) nach Ausgleich ähnlich hell
  const mean = (x: number, y: number) => {
    let s = 0;
    for (let dy = 0; dy < 40; dy++)
      for (let dx = 0; dx < 40; dx++) s += data[(y + dy) * 2480 + x + dx] as number;
    return s / 1600;
  };
  const left = mean(300, 1500);
  const right = mean(2100, 1500);
  expect(left).toBeGreaterThan(225);
  expect(Math.abs(left - right)).toBeLessThan(15);
});

test("rectify: Querformat, auto und Scan-Look", async () => {
  const land = await rectify(photo, TRUTH, { target: "a4_landscape" });
  expect([land.widthPx, land.heightPx, land.widthMm, land.heightMm]).toEqual([
    3508, 2480, 297, 210,
  ]);
  const auto = await rectify(photo, TRUTH, { target: "auto" });
  expect(auto.widthPx).toBe(2480);
  expect(Math.abs(auto.heightMm / auto.widthMm - 1.42)).toBeLessThan(0.2);
  const scan = await rectify(photo, TRUTH, { scanLook: true });
  expect((await sharp(scan.jpeg).metadata()).channels).toBe(1);
  const { data } = await sharp(scan.jpeg).grayscale().raw().toBuffer({ resolveWithObject: true });
  const px = 300 / 25.4;
  // Hintergrund weiß, Linie dunkel
  expect(data[Math.round(90 * px) * 2480 + 1200] as number).toBeGreaterThan(245);
  const y0 = Math.round(120 * px);
  const yl = darkestRow(data, 2480, 1200, y0, 40);
  expect(data[yl * 2480 + 1200] as number).toBeLessThan(120);
});

test("rectify: ungültige Ecken → image_invalid", async () => {
  const bad: Corners[] = [
    [
      { x: 0, y: 0 },
      { x: 1.2, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
    [
      { x: 0.5, y: 0.5 },
      { x: 0.55, y: 0.5 },
      { x: 0.55, y: 0.55 },
      { x: 0.5, y: 0.55 },
    ],
    [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 1, y: 0 },
      { x: 0, y: 1 },
    ],
    [
      { x: 0, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 },
      { x: 1, y: 0 },
    ],
  ];
  for (const c of bad) {
    const err = await rectify(photo, c).catch((e) => e);
    expect(err).toBeInstanceOf(WorksheetError);
    expect((err as WorksheetError).code).toBe("image_invalid");
  }
  const garbage = await rectify(new Uint8Array([1, 2, 3, 4]), TRUTH).catch((e) => e);
  expect((garbage as WorksheetError).code).toBe("image_invalid");
});
