/** Papier-, Format- und Stift-Optionen des Editors (reine Daten und Hilfen, DOM-frei). */
import type { PageFormat, PenSpec, PenWidth } from "@gng/api-contract";
import { type Lineatur, PAGE_SIZES, type PageSize, type PaperSpec } from "@gng/ink-core";
import { tx } from "@/i18n";

export const PEN_PRESETS = [
  { id: "royal", label: tx.editor.blue, color: "#1E3A8A" },
  { id: "black", label: tx.editor.black, color: "#111111" },
  { id: "red", label: tx.editor.red, color: "#DC2626" },
  { id: "green", label: tx.editor.green, color: "#15803D" },
  { id: "violet", label: tx.editor.violet, color: "#7C3AED" },
  { id: "gray", label: tx.editor.gray, color: "#6B7280" },
] as const;

export const PEN_WIDTH_MM: Record<PenWidth, number> = { fine: 0.35, medium: 0.5, bold: 0.8 };
export const PEN_WIDTH_LABEL: Record<PenWidth, string> = { fine: "S", medium: "M", bold: "L" };
export const PEN_WIDTH_NAME: Record<PenWidth, string> = {
  fine: tx.editor.thin,
  medium: tx.editor.medium,
  bold: tx.editor.thick,
};

export const penToEngine = (pen: PenSpec): { color: string; widthMm: number } => ({
  color: pen.color,
  widthMm: PEN_WIDTH_MM[pen.width],
});

export type PaperKind = PaperSpec["kind"];
export const PAPER_KINDS: { kind: PaperKind; label: string }[] = [
  { kind: "blank", label: tx.editor.blank },
  { kind: "ruled", label: tx.common.ruled },
  { kind: "squared", label: tx.common.squared },
  { kind: "dotted", label: tx.editor.dotted },
];

/** `ruled` unterstützt laut @gng/paper aktuell nur L4 und Erwachsene; L1–L3 folgen. */
export const LINEATUREN: { id: Lineatur; label: string; supported: boolean }[] = [
  { id: "L1", label: tx.editor.schoolLines(1), supported: false },
  { id: "L2", label: tx.editor.schoolLines(2), supported: false },
  { id: "L3", label: tx.editor.schoolLines(3), supported: false },
  { id: "L4", label: tx.editor.schoolLines(4), supported: true },
  { id: "adult", label: tx.editor.adult, supported: true },
];

export const isLineaturSupported = (l: Lineatur): boolean =>
  LINEATUREN.find((x) => x.id === l)?.supported ?? false;

/** Neues Papier beim Wechsel der Art; vorhandene Lineatur bleibt erhalten, sofern möglich. */
export function paperOfKind(kind: PaperKind, prev?: PaperSpec): PaperSpec {
  switch (kind) {
    case "blank":
      return { kind: "blank" };
    case "ruled":
      return {
        kind: "ruled",
        lineatur: prev?.kind === "ruled" ? prev.lineatur : "adult",
        marginMm: prev?.kind === "ruled" ? prev.marginMm : 0,
      };
    case "squared":
      return { kind: "squared", cellMm: 5, marginMm: 0 };
    case "dotted":
      return { kind: "dotted", pitchMm: 5 };
  }
}

export type FormatSize = PageFormat["size"];
export type Orientation = PageFormat["orientation"];

export function buildPageFormat(size: FormatSize, orientation: Orientation): PageFormat {
  const s = PAGE_SIZES[size];
  const landscape = orientation === "landscape";
  return {
    size,
    orientation,
    widthMm: landscape ? s.heightMm : s.widthMm,
    heightMm: landscape ? s.widthMm : s.heightMm,
  };
}

export const pageSizeOf = (f: PageFormat): PageSize => ({
  widthMm: f.widthMm,
  heightMm: f.heightMm,
});

export const DEFAULT_FORMAT: PageFormat = buildPageFormat("A4", "portrait");

/** Gültige Hex-Farbe (#rrggbb) aus dem Farbwähler, sonst Fallback. */
export function normalizeHex(value: string, fallback: string): string {
  return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}
