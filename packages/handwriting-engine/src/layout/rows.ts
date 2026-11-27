/**
 * Schreibzeilen aus der Papier-Geometrie (Spec 04 §7, REQ-ENG-012).
 * Die Engine kennt danach nur noch Zeilen (Grundlinie, x-Höhe) und Ränder, keine Papiertypen.
 */
import type { GlyphLibrary, PageSize, PaperSpec } from "@gng/ink-core";
import { defaultMarginsMm, paperGeometry } from "@gng/paper";
import type { EngineParams, FieldBox } from "../types.ts";

export interface Row {
  page: number;
  baselineY: number;
  xHeight: number;
  /** Satzbreite: linker Textbeginn und rechte Grenze (mm) */
  left: number;
  right: number;
  /** Bereich für die Ermüdung (fatigue) über die Seite */
  areaTop: number;
  areaBottom: number;
  /** Faktor auf die Zeilen-Drift (blank ×1,5, liniert/kariert ×0,5) */
  driftMul: number;
}

/** Zeilenvorlage einer Seite (ohne Seitenindex). */
type RowTemplate = Omit<Row, "page">;

export interface Cursor {
  /** Nächste Schreibzeile oder null (kein Platz mehr). */
  next(): Row | null;
  /** Vor der nächsten Zeile eine Leerzeile lassen (entfällt am Seitenanfang). */
  gap(): void;
  /** Nächste Zeile beginnt auf einer neuen Seite. */
  newPage(): void;
  /** höchster benutzter Seitenindex (−1 = keiner) */
  maxPage(): number;
}

export const MAX_PAGES = 200;

/** Ober-/Unterlängen-Verhältnisse aus den Profil-Metriken (geklemmt). */
export function metricsRatios(library: GlyphLibrary): { asc: number; desc: number } {
  const a = library.metrics.ascenderRatio;
  const d = library.metrics.descenderRatio;
  return {
    asc: Number.isFinite(a) ? Math.min(3, Math.max(1.2, a)) : 1.8,
    desc: Number.isFinite(d) ? Math.min(1.5, Math.max(0.3, d)) : 0.7,
  };
}

/** Zeilenvorlage für eine Papierseite. */
export function paperRows(
  paper: PaperSpec,
  size: PageSize,
  margins: { top: number; right: number; bottom: number; left: number } | undefined,
  library: GlyphLibrary,
  p: EngineParams,
): RowTemplate[] {
  const geo = paperGeometry(paper, size);
  const m = margins ?? defaultMarginsMm(size);
  const { asc, desc } = metricsRatios(library);
  const h = size.heightMm;
  const bottomLimit = h - m.bottom;
  const right = size.widthMm - m.right;
  const rows: RowTemplate[] = [];
  const base = (baselineY: number, xHeight: number, left: number, driftMul: number) =>
    rows.push({
      baselineY,
      xHeight,
      left,
      right,
      areaTop: m.top,
      areaBottom: bottomLimit,
      driftMul,
    });

  switch (geo.kind) {
    case "ruled": {
      const xh = p.xHeightMm ?? geo.xHeightMm;
      const left = geo.marginX !== null ? Math.max(m.left, geo.marginX + 2) : m.left;
      const lines = geo.lines ?? geo.baselines.map((baselineY) => ({ baselineY }));
      // Ober-/Unterlängen werden nicht beschnitten: jede Papierlinie im Satzspiegel ist eine Zeile.
      for (const l of lines)
        if (l.baselineY >= m.top - 1e-9 && l.baselineY <= bottomLimit + 1e-9)
          base(l.baselineY, xh, left, 0.5);
      break;
    }
    case "squared": {
      const c = geo.cellMm;
      const xh = p.xHeightMm ?? 0.6 * c;
      const minLeft = (geo.marginX !== null ? Math.max(m.left, geo.marginX + 2) : m.left) + c;
      const left = geo.xs.find((x) => x >= minLeft - 1e-9) ?? minLeft;
      const pitchCells = 2 + p.squaredGapCells;
      // Schreibzeile = 2 Kästchen über der Grundlinie, Grundlinie auf einer Kästchenlinie
      let k = Math.ceil((m.top + 2 * c) / c - 1e-9);
      for (; ; k += pitchCells) {
        const y = Math.round(k * c * 1000) / 1000;
        if (y + desc * xh > bottomLimit + 1e-9) break;
        base(y, xh, left, 0.5);
      }
      break;
    }
    case "dotted": {
      const xh = p.xHeightMm ?? 0.6 * geo.pitchMm;
      const i0 = geo.ys.findIndex((y) => y >= m.top + asc * xh - 1e-9);
      if (i0 >= 0)
        for (let i = i0; i < geo.ys.length; i += 2) {
          const y = geo.ys[i] as number;
          if (y + desc * xh > bottomLimit + 1e-9) break;
          base(y, xh, m.left, 1);
        }
      break;
    }
    case "blank": {
      const lib = library.metrics.xHeightMm;
      const xh = p.xHeightMm ?? (Number.isFinite(lib) ? Math.min(8, Math.max(2, lib)) : 3);
      const pitch = Math.max(9, 2.8 * xh);
      for (let y = m.top + asc * xh; y + desc * xh <= bottomLimit + 1e-9; y += pitch)
        base(Math.round(y * 1000) / 1000, xh, m.left, 1.5);
      break;
    }
  }
  return rows;
}

/** Fließtext-Cursor über beliebig viele Seiten gleichen Papiers (max. 200). */
export function paperCursor(rows: RowTemplate[]): Cursor {
  let page = 0;
  let idx = 0;
  let pendingGap = false;
  let used = -1;
  return {
    next() {
      if (rows.length === 0) return null;
      if (pendingGap && idx > 0 && idx < rows.length) idx++;
      pendingGap = false;
      if (idx >= rows.length) {
        page++;
        idx = 0;
      }
      if (page >= MAX_PAGES) return null;
      const t = rows[idx++] as RowTemplate;
      if (page > used) used = page;
      return { page, ...t };
    },
    gap() {
      pendingGap = true;
    },
    newPage() {
      pendingGap = false;
      if (idx > 0) {
        page++;
        idx = 0;
      }
    },
    maxPage: () => used,
  };
}

/** Ergebnis der Feld-Geometrie; `null`, wenn das Feld zu klein ist. */
export function fieldRows(field: FieldBox, library: GlyphLibrary, p: EngineParams): Row[] | null {
  const { x, y, w, h } = field.rect;
  const { asc, desc } = metricsRatios(library);
  const pad = Math.min(1, w * 0.05);
  const left = x + pad;
  const right = x + w - pad;
  const rows: Row[] = [];
  const mk = (baselineY: number, xHeight: number): Row => ({
    page: field.pageIndex,
    baselineY,
    xHeight,
    left,
    right,
    areaTop: y,
    areaBottom: y + h,
    driftMul: 0.5,
  });
  if (field.kind === "line" || field.kind === "gap") {
    let xh = Math.min(0.4 * h, 4);
    if (p.xHeightMm !== undefined) xh = Math.min(xh, p.xHeightMm);
    if (xh < 2.2 || right <= left) return null;
    rows.push(mk(y + h - 0.1 * h, xh));
    return rows;
  }
  const pitch = field.linePitchMm && field.linePitchMm > 0 ? field.linePitchMm : 9;
  let xh = Math.min(0.38 * pitch, 4);
  if (p.xHeightMm !== undefined) xh = Math.min(xh, p.xHeightMm);
  if (xh < 2.2 || right <= left) return null;
  for (let b = y + Math.max(asc * xh, pitch * 0.7); b + desc * xh <= y + h + 1e-9; b += pitch)
    rows.push(mk(b, xh));
  return rows.length > 0 ? rows : null;
}

export function listCursor(rows: Row[]): Cursor {
  let idx = 0;
  let pendingGap = false;
  let used = -1;
  return {
    next() {
      if (pendingGap && idx > 0) idx++;
      pendingGap = false;
      const r = rows[idx++];
      if (!r) return null;
      if (r.page > used) used = r.page;
      return r;
    },
    gap() {
      pendingGap = true;
    },
    newPage() {},
    maxPage: () => used,
  };
}
