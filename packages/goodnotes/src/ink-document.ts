/**
 * Adapter InkDocument → .goodnotes (Spec 06 §2, REQ-RMP-016).
 * Isomorph (Browser + Worker): keine Datei- oder Umgebungszugriffe. Hintergrund-PDFs liefert der
 * Aufrufer; `resolveBackgrounds` hilft dabei (Papier per @gng/paper, Arbeitsblätter per Callback).
 * Die Entscheidung über den PDF-Fallback trifft der Aufrufer anhand des Ergebnisses.
 */
import { deriveSeed, type InkDocument, type Page, type PageBackground } from "@gng/ink-core";
import { renderPaperPdf } from "@gng/paper";
import { type ValidationResult, validateGoodnotes } from "./validate.ts";
import {
  DEFAULT_WRITER_PROFILE,
  type WriteBackground,
  type WriterProfile,
  writeGoodnotes,
} from "./writer.ts";

/** Hintergründe nach `backgroundKey`. */
export type BackgroundMap = Record<string, WriteBackground>;

/** Stabiler Schlüssel des Seitenhintergrunds; gleiche Papierparameter → gleicher Schlüssel (REQ-EXP-033). */
export function backgroundKey(page: Pick<Page, "background" | "widthMm" | "heightMm">): string {
  const bg = page.background;
  if (bg.kind === "worksheet") return `worksheet:${bg.worksheetId}`;
  return `paper:${page.widthMm}x${page.heightMm}:${canonicalJson(bg.paper)}`;
}

/** 1-basierte Seite im Hintergrund-PDF. */
export function backgroundPdfPage(background: PageBackground): number {
  return background.kind === "worksheet" ? background.pageIndex + 1 : 1;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`)
    .join(",")}}`;
}

export interface ResolveBackgroundsOptions {
  /** Lädt das (entzerrte) Arbeitsblatt-PDF, z. B. aus MinIO. Pflicht, sobald eine Seite ein Arbeitsblatt ist. */
  loadWorksheet?: (worksheetId: string) => Promise<WriteBackground>;
  /** Überschreibt die Papier-Erzeugung (Standard: `renderPaperPdf` aus @gng/paper) */
  renderPaper?: (page: Page) => Promise<Uint8Array>;
}

/**
 * Erzeugt bzw. lädt alle Hintergründe eines Dokuments, jeden Schlüssel nur einmal.
 * Das Ergebnis passt für `inkDocumentToGoodnotes` und (über `pageBackgrounds`) für pdf-export.
 */
export async function resolveBackgrounds(
  doc: InkDocument,
  options: ResolveBackgroundsOptions = {},
): Promise<BackgroundMap> {
  const map: BackgroundMap = {};
  for (const page of doc.pages) {
    const key = backgroundKey(page);
    if (map[key]) continue;
    const bg = page.background;
    if (bg.kind === "paper") {
      const pdf = options.renderPaper
        ? await options.renderPaper(page)
        : await renderPaperPdf(bg.paper, { widthMm: page.widthMm, heightMm: page.heightMm });
      map[key] = { pdf, pageCount: 1 };
    } else {
      if (!options.loadWorksheet)
        throw new GoodnotesExportError("missing_background", `no loader for worksheet ${key}`);
      map[key] = await options.loadWorksheet(bg.worksheetId);
    }
  }
  return map;
}

/** Hintergrund je Seite im Format von `@gng/pdf-export` (`{ pdf, pdfPage }[]`). */
export function pageBackgrounds(
  doc: InkDocument,
  backgrounds: BackgroundMap,
): { pdf: Uint8Array; pdfPage: number }[] {
  return doc.pages.map((page) => {
    const bg = backgrounds[backgroundKey(page)];
    if (!bg) throw new GoodnotesExportError("missing_background", backgroundKey(page));
    return { pdf: bg.pdf, pdfPage: backgroundPdfPage(page.background) };
  });
}

/** Fehler, die den Export ablehnen (kein Fallback sinnvoll, z. B. zu viele Striche). */
export class GoodnotesExportError extends Error {
  constructor(
    readonly code: "unsupported_format_version" | "missing_background" | "too_many_strokes",
    message: string,
  ) {
    super(`${code}: ${message}`);
  }
}

export interface GoodnotesExportOptions {
  /**
   * Betreiber-Schalter (REQ-EXP-051). `false` → kein .goodnotes, Ergebnis `export_disabled`.
   * Den Wert liest der Aufrufer, z. B. `isGoodnotesExportEnabled(process.env.GOODNOTES_EXPORT_ENABLED)`.
   */
  enabled?: boolean;
  /**
   * Export-ID (REQ-EXP-010): fließt in den Seed, damit zwei Exporte desselben Dokuments
   * verschiedene Objekt-IDs bekommen, ein Export aber reproduzierbar bleibt.
   */
  exportId?: string;
  /** Seed für IDs/Zähler (REQ-EXP-072); Standard `doc.provenance.seed` bzw. abgeleitet mit `exportId` */
  seed?: number;
  /** ms seit Epoche; Standard `doc.provenance.generatedAt` (deterministisch) */
  now?: number;
  /** Datum für den Dateinamen; Standard `now` */
  date?: Date;
  /** Zeitzone für das Datum im Dateinamen; Standard Europe/Berlin */
  timeZone?: string;
  profile?: WriterProfile;
  /** REQ-EXP-014 */
  deviceId?: bigint;
  /** JPEG-Bytes für `thumbnail.jpg` (REQ-EXP-005); Standard weiß */
  thumbnail?: Uint8Array;
  /** Mindestabstand der Punkte nach Vereinfachung in mm (Standard Writer: 0,2) */
  simplifyMm?: number;
  /** Breitengrenzen pro Strich in mm (REQ-EXP-022); Standard 0,1–3 */
  minWidthMm?: number;
  maxWidthMm?: number;
  /** REQ-EXP-026; Standard 20 000 */
  maxStrokesPerPage?: number;
}

export type GoodnotesExportResult =
  | {
      ok: true;
      format: "goodnotes";
      bytes: Uint8Array;
      filename: string;
      validation: ValidationResult;
    }
  | {
      ok: false;
      /** Wert für `exports.fallback_reason`, z. B. `export_disabled`, `validation_failed:…` */
      fallbackReason: string;
      /** Dateiname für den PDF-Fallback */
      filename: string;
      issues: string[];
    };

/** `GOODNOTES_EXPORT_ENABLED`: leer/fehlend = an; `false`, `0`, `off`, `no` = aus. */
export function isGoodnotesExportEnabled(value: string | undefined): boolean {
  if (value === undefined) return true;
  return !["false", "0", "off", "no"].includes(value.trim().toLowerCase());
}

/**
 * Dateiname nach REQ-EXP-080: `<Titel>_<JJJJ-MM-TT>.<ext>`. Entfernt `/\:*?"<>|` und
 * Steuerzeichen, kürzt auf 80 Zeichen, Umlaute bleiben. Ohne Titel `Notiz_<Datum>`.
 */
export function exportFilename(
  title: string,
  date: Date,
  ext: "goodnotes" | "pdf",
  timeZone = "Europe/Berlin",
): string {
  const clean = Array.from(title.normalize("NFC").replace(/[/\\:*?"<>|\u0000-\u001f\u007f]/g, ""))
    .slice(0, 80)
    .join("")
    .trim()
    .replace(/^\.+/, "");
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  return `${clean || "Notiz"}_${day}.${ext}`;
}

const DEFAULT_MAX_STROKES_PER_PAGE = 20_000;

/**
 * InkDocument → .goodnotes inklusive Validierung (Writer → Reader → Prüfung, REQ-EXP-041/042).
 * Liefert nie eine ungeprüfte Datei: Bei Fehlern `ok: false` mit `fallbackReason`, dann erzeugt
 * der Aufrufer das PDF (`@gng/pdf-export`). Wirft `GoodnotesExportError` nur bei Ablehnung.
 */
export function inkDocumentToGoodnotes(
  doc: InkDocument,
  backgrounds: BackgroundMap,
  options: GoodnotesExportOptions = {},
): GoodnotesExportResult {
  if (doc.formatVersion !== 1)
    throw new GoodnotesExportError(
      "unsupported_format_version",
      `InkDocument formatVersion ${String(doc.formatVersion)}`,
    );
  const now = options.now ?? Date.parse(doc.provenance.generatedAt);
  const date = options.date ?? new Date(now);
  const filename = (ext: "goodnotes" | "pdf") =>
    exportFilename(doc.title, date, ext, options.timeZone);

  const maxStrokes = options.maxStrokesPerPage ?? DEFAULT_MAX_STROKES_PER_PAGE;
  doc.pages.forEach((p, i) => {
    if (p.strokes.length > maxStrokes)
      throw new GoodnotesExportError(
        "too_many_strokes",
        `page ${i + 1}: ${p.strokes.length} strokes (max ${maxStrokes})`,
      );
  });

  if (options.enabled === false)
    return { ok: false, fallbackReason: "export_disabled", filename: filename("pdf"), issues: [] };

  // Nur benutzte Hintergründe, in Reihenfolge der ersten Verwendung (deterministische Anhänge)
  const used: BackgroundMap = {};
  for (const page of doc.pages) {
    const key = backgroundKey(page);
    const bg = backgrounds[key];
    if (!bg) throw new GoodnotesExportError("missing_background", key);
    used[key] = bg;
  }

  const minW = options.minWidthMm ?? 0.1;
  const maxW = options.maxWidthMm ?? 3;
  const clampWidth = (w: number) => Math.min(maxW, Math.max(minW, w));

  let bytes: Uint8Array;
  try {
    bytes = writeGoodnotes({
      title: doc.title,
      backgrounds: used,
      pages: doc.pages.map((page) => ({
        widthMm: page.widthMm,
        heightMm: page.heightMm,
        background: backgroundKey(page),
        pdfPage: backgroundPdfPage(page.background),
        strokes: page.strokes.map((s) => ({
          points: s.points.map((p) => ({ x: p.x, y: p.y })),
          widthMm: clampWidth(s.widthMm ?? doc.pen.widthMm),
          color: (s.color ?? doc.pen.color).slice(0, 7),
        })),
      })),
      pen: { color: doc.pen.color.slice(0, 7), widthMm: clampWidth(doc.pen.widthMm) },
      seed:
        options.seed ??
        (options.exportId === undefined
          ? doc.provenance.seed
          : deriveSeed(doc.provenance.seed, `export:${options.exportId}`)),
      now,
      simplifyMm: options.simplifyMm,
      profile: options.profile ?? DEFAULT_WRITER_PROFILE,
      deviceId: options.deviceId,
      thumbnail: options.thumbnail,
    });
  } catch (e) {
    return {
      ok: false,
      fallbackReason: `writer_error:${e instanceof Error ? e.message : String(e)}`.slice(0, 200),
      filename: filename("pdf"),
      issues: [String(e)],
    };
  }

  const validation = validateGoodnotes(bytes, {
    pages: doc.pages.length,
    strokesPerPage: doc.pages.map((p) => p.strokes.length),
  });
  if (!validation.ok)
    return {
      ok: false,
      fallbackReason: `validation_failed:${validation.issues[0] ?? "unknown"}`.slice(0, 200),
      filename: filename("pdf"),
      issues: validation.issues,
    };
  return { ok: true, format: "goodnotes", bytes, filename: filename("goodnotes"), validation };
}
