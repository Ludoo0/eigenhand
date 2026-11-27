/**
 * PDF-Fallback-Export (Spec 06 §4, REQ-EXP-060..064): Hintergrund (Papier oder Arbeitsblattseite)
 * plus Striche als gefüllte Vektorkonturen. Isomorph (Browser + Bun), deterministisch.
 */
import { type InkDocument, mmToPt, type PaperSpec, type Stroke } from "@gng/ink-core";
import { renderPaperPdf } from "@gng/paper";
import { PDFDocument, type PDFEmbeddedPage, type PDFPage, rgb } from "pdf-lib";
import { getStroke } from "perfect-freehand";

export interface PdfPageBackground {
  pdf: Uint8Array;
  /** 1-basiert */
  pdfPage: number;
}

export interface OutlineOptions {
  thinning: number;
  smoothing: number;
  streamline: number;
}

export interface RenderInkPdfOptions {
  /** pro Seitenindex; fehlt der Eintrag und ist die Seite Papier, wird das Papier per @gng/paper erzeugt; fehlt er bei einer Arbeitsblattseite → Fehler */
  backgrounds?: (PdfPageBackground | undefined)[];
  /** ms seit Epoche für CreationDate/ModDate; Standard Date.parse(doc.provenance.generatedAt) → deterministisch */
  now?: number;
  /** optional: kleiner grauer Hinweistext (FALLBACK_NOTICE_DE) unten auf jeder Seite; Standard false */
  stampNotice?: boolean;
  /** Feinabstimmung der Kontur */
  outline?: Partial<OutlineOptions>;
}

export const FALLBACK_NOTICE_DE =
  "Die Datei wurde als PDF erstellt, weil der GoodNotes-Export gerade nicht verfügbar ist. Die Schrift ist darin nicht als Stiftstrich bearbeitbar.";

/** Standardwerte: thinning 0,1 hält die Breite innerhalb ±10 % (REQ-EXP-061). */
const DEFAULT_OUTLINE: OutlineOptions = { thinning: 0.1, smoothing: 0.5, streamline: 0.3 };

/** Rechenmaßstab für perfect-freehand (Einheiten pro mm). */
const SCALE = 100;

/**
 * Kontur eines Strichs als Polygon in mm (y nach unten).
 * Wird auch von der Web-Vorschau genutzt, damit beide gleich aussehen.
 */
export function strokeOutlineMm(
  stroke: Stroke,
  penWidthMm: number,
  opts: Partial<OutlineOptions> = {},
): { x: number; y: number }[] {
  const o = { ...DEFAULT_OUTLINE, ...opts };
  const hasPressure = stroke.points.every((pt) => pt.p !== undefined);
  // perfect-freehand rechnet für Einzelpunkte mit einem festen Versatz von 1 Einheit; deshalb in
  // Hundertstel-mm arbeiten (Auflösung 0,01 mm), sonst wird ein Punkt zu einem 1-mm-Strich.
  const input = stroke.points.map((pt) => [pt.x * SCALE, pt.y * SCALE, pt.p ?? 0.5]);
  const outline = getStroke(input, {
    size: penWidthMm * SCALE,
    thinning: o.thinning,
    smoothing: o.smoothing,
    streamline: o.streamline,
    simulatePressure: !hasPressure,
    last: true,
  });
  return outline.map(([x, y]) => ({ x: (x as number) / SCALE, y: (y as number) / SCALE }));
}

const round2 = (v: number): string => String(Math.round(v * 100) / 100);

type Pt = { x: number; y: number };

/**
 * SVG-Pfad (pt, y nach unten) aus einem mm-Polygon: geschlossene quadratische
 * Mittelpunkt-Glättung wie im perfect-freehand-README. Koordinaten auf 0,01 pt gerundet.
 */
export function outlineToSvgPathPt(poly: Pt[]): string {
  const n = poly.length;
  if (n === 0) return "";
  const p = poly.map((q) => ({ x: mmToPt(q.x), y: mmToPt(q.y) }));
  const c = (a: number, b: number) => `${round2(a)} ${round2(b)}`;
  if (n < 3) {
    return `M ${c(p[0]!.x, p[0]!.y)} ${p
      .slice(1)
      .map((q) => `L ${c(q.x, q.y)}`)
      .join(" ")} Z`;
  }
  const mid = (a: Pt, b: Pt) => c((a.x + b.x) / 2, (a.y + b.y) / 2);
  let d = `M ${mid(p[n - 1]!, p[0]!)}`;
  for (let i = 0; i < n; i++) {
    d += ` Q ${c(p[i]!.x, p[i]!.y)} ${mid(p[i]!, p[(i + 1) % n]!)}`;
  }
  return `${d} Z`;
}

function parseColor(hex: string): { color: ReturnType<typeof rgb>; opacity: number } {
  const m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(hex);
  if (!m) throw new Error(`pdf-export: ungültige Farbe ${hex}`);
  const v = Number.parseInt(m[1]!, 16);
  return {
    color: rgb(((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255),
    opacity: m[2] ? Number.parseInt(m[2], 16) / 255 : 1,
  };
}

/** Stabile JSON-Darstellung (sortierte Schlüssel) für Cache-Schlüssel. */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

export async function renderInkPdf(
  doc: InkDocument,
  options: RenderInkPdfOptions = {},
): Promise<Uint8Array> {
  if ((doc.formatVersion as number) !== 1) {
    throw new Error(`pdf-export: nicht unterstützte formatVersion ${String(doc.formatVersion)}`);
  }
  const date = new Date(options.now ?? Date.parse(doc.provenance.generatedAt));
  // updateMetadata:false → pdf-lib setzt kein "jetzt" als Datum (Determinismus)
  const out = await PDFDocument.create({ updateMetadata: false });
  out.setTitle(doc.title);
  out.setProducer("goodnotes-generator");
  out.setCreator("goodnotes-generator");
  out.setCreationDate(date);
  out.setModificationDate(date);

  // Caches: Quell-PDF je Uint8Array-Objekt, eingebettete Seiten je (Quelle, Seite)
  const sources = new Map<Uint8Array, PDFDocument>();
  const embedded = new Map<string, Promise<PDFEmbeddedPage | undefined>>();
  const ids = new Map<Uint8Array, number>();
  const idOf = (u: Uint8Array): number => {
    let id = ids.get(u);
    if (id === undefined) {
      id = ids.size;
      ids.set(u, id);
    }
    return id;
  };
  const embedPage = (
    src: Uint8Array,
    pageNo: number,
    key: string,
  ): Promise<PDFEmbeddedPage | undefined> => {
    let p = embedded.get(key);
    if (!p) {
      p = (async () => {
        let srcDoc = sources.get(src);
        if (!srcDoc) {
          srcDoc = await PDFDocument.load(src, { updateMetadata: false });
          sources.set(src, srcDoc);
        }
        const srcPage = srcDoc.getPages()[pageNo - 1];
        if (!srcPage) throw new Error(`pdf-export: Quell-PDF hat keine Seite ${pageNo}`);
        // Seite ohne Inhalt (z. B. leeres Papier) lässt sich nicht einbetten → kein Hintergrund
        if (!srcPage.node.Contents()) return undefined;
        return out.embedPage(srcPage);
      })();
      embedded.set(key, p);
    }
    return p;
  };
  const paperCache = new Map<string, Promise<Uint8Array>>();
  const paperPdf = (key: string, spec: PaperSpec, widthMm: number, heightMm: number) => {
    let p = paperCache.get(key);
    if (!p) {
      p = renderPaperPdf(spec, { widthMm, heightMm });
      paperCache.set(key, p);
    }
    return p;
  };

  const font = options.stampNotice ? await out.embedFont("Helvetica") : undefined;

  for (let i = 0; i < doc.pages.length; i++) {
    const pg = doc.pages[i]!;
    const wPt = mmToPt(pg.widthMm);
    const hPt = mmToPt(pg.heightMm);
    const page: PDFPage = out.addPage([wPt, hPt]);

    const given = options.backgrounds?.[i];
    let key: string;
    let embPage: PDFEmbeddedPage | undefined;
    if (given) {
      key = `${idOf(given.pdf)}:${given.pdfPage}`;
      embPage = await embedPage(given.pdf, given.pdfPage, key);
    } else if (pg.background.kind === "paper") {
      const paperKey = stableJson({ s: pg.background.paper, w: pg.widthMm, h: pg.heightMm });
      const bytes = await paperPdf(paperKey, pg.background.paper, pg.widthMm, pg.heightMm);
      key = `paper:${paperKey}`;
      embPage = await embedPage(bytes, 1, key);
    } else {
      throw new Error(`pdf-export: Hintergrund für Arbeitsblattseite ${i + 1} fehlt`);
    }
    if (embPage) page.drawPage(embPage, { x: 0, y: 0, width: wPt, height: hPt });

    for (const stroke of pg.strokes) {
      const widthMm = stroke.widthMm ?? doc.pen.widthMm;
      const poly = strokeOutlineMm(stroke, widthMm, options.outline);
      if (poly.length === 0) continue;
      const { color, opacity } = parseColor(stroke.color ?? doc.pen.color);
      page.drawSvgPath(outlineToSvgPathPt(poly), {
        x: 0,
        y: hPt,
        color,
        opacity,
        borderWidth: 0,
      });
    }

    if (font) {
      page.drawText(FALLBACK_NOTICE_DE, {
        x: mmToPt(10),
        y: mmToPt(6),
        size: 6,
        font,
        color: rgb(0.5, 0.5, 0.5),
        maxWidth: wPt - mmToPt(20),
      });
    }
  }
  return out.save({ useObjectStreams: false });
}
