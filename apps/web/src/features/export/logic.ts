/** Reine Export-Logik (DOM-frei, testbar). */
import { type Export, type ExportFormat, ProblemCode } from "@gng/api-contract";

export const FORMAT_EXT: Record<ExportFormat, string> = { goodnotes: ".goodnotes", pdf: ".pdf" };

/** Dateinamen säubern: verbotene Zeichen entfernen, Leerraum glätten, Länge begrenzen. */
export function sanitizeFilename(name: string, fallback = "Handschrift"): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .replace(/[. ]+$/, "")
    .slice(0, 80)
    .trim();
  return cleaned || fallback;
}

/** Vorschlag: `<Titel> – <Datum>` (Datum TT.MM.JJJJ). */
export function suggestFilename(title: string, date: Date = new Date()): string {
  const d = `${String(date.getDate()).padStart(2, "0")}.${String(date.getMonth() + 1).padStart(2, "0")}.${date.getFullYear()}`;
  return sanitizeFilename(`${title.trim() || "Handschrift"} – ${d}`);
}

/** Dateiname mit Endung; eine bereits vorhandene passende Endung wird nicht verdoppelt. */
export function withExtension(name: string, format: ExportFormat): string {
  const ext = FORMAT_EXT[format];
  const base = sanitizeFilename(name);
  return base.toLowerCase().endsWith(ext) ? base : `${base}${ext}`;
}

export interface FallbackInfo {
  isFallback: boolean;
  reason: string | null;
}

/** Fallback = GoodNotes angefragt, aber PDF erzeugt. */
export function fallbackInfo(
  exp: Pick<Export, "format" | "requestedFormat" | "fallbackReason">,
): FallbackInfo {
  const isFallback = exp.requestedFormat === "goodnotes" && exp.format === "pdf";
  return { isFallback, reason: isFallback ? exp.fallbackReason : null };
}

/** Kann die Datei über das Teilen-Menü gesendet werden? */
export function canShareFile(
  nav: { canShare?: (data: { files: File[] }) => boolean; share?: unknown } | undefined,
  file: File,
): boolean {
  if (!nav || typeof nav.share !== "function" || typeof nav.canShare !== "function") return false;
  try {
    return nav.canShare({ files: [file] });
  } catch {
    return false;
  }
}

export function isAbortError(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { name?: string }).name === "AbortError";
}

/** Klartext für Export-Fehlercodes; null = unbekannt (generischer Fehler). */
export function exportProblemMessage(code: string | null | undefined): string | null {
  switch (code) {
    case ProblemCode.exportNoGlyphs:
      return "Für diesen Text fehlen Handschrift-Zeichen. Schreibe zuerst Proben.";
    case ProblemCode.exportDisabled:
      return "Der Export ist gerade ausgeschaltet. Versuche es später noch einmal.";
    default:
      return null;
  }
}

export type StepState = "done" | "active" | "todo";
export interface ExportStep {
  key: "render" | "package" | "validate";
  label: string;
  state: StepState;
}

/** Schritte aus dem Job-Fortschritt (0..1, null = unbekannt) ableiten. */
export function exportSteps(progress: number | null, finished: boolean): ExportStep[] {
  const p = finished ? 1 : (progress ?? 0);
  const defs: { key: ExportStep["key"]; label: string; from: number; to: number }[] = [
    { key: "render", label: "Rendern", from: 0, to: 0.6 },
    { key: "package", label: "Paketieren", from: 0.6, to: 0.85 },
    { key: "validate", label: "Prüfen", from: 0.85, to: 1 },
  ];
  return defs.map((d) => ({
    key: d.key,
    label: d.label,
    state: finished || p >= d.to ? "done" : p >= d.from ? "active" : "todo",
  }));
}
