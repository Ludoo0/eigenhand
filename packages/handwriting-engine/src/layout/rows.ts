/**
 * Schreibzeilen aus der Papier-Geometrie (Spec 04 §7, REQ-ENG-012).
 * Die Engine kennt danach nur noch Zeilen (Grundlinie, x-Höhe), Ränder und ggf. ein Raster,
 * keine Papiertypen. Importiert nur `@gng/paper/geometry` (ohne pdf-lib, kleines Web-Bundle).
 */
import type { GlyphLibrary, PageSize, PaperSpec } from "@gng/ink-core";
import { defaultMarginsMm, paperGeometry } from "@gng/paper/geometry";
import type { EngineParams, FieldBox } from "../types.ts";

/** Kästchenraster in mm: Linien bei originX + k · cellMm bzw. originY + k · cellMm. */
export interface Grid {
  cellMm: number;
  originX: number;
  originY: number;
}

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
  /** Abstand zur nächsten Grundlinie (mm) */
  pitch: number;
  /** Platz über der Grundlinie, ohne in die Unterlängen der Zeile davor zu ragen (mm) */
  roomAbove: number;
  /** Platz unter der Grundlinie, ohne in die Oberlängen der nächsten Zeile zu ragen (mm) */
  roomBelow: number;
  /** echtes Kästchenraster des Papiers (nur kariert), sonst null → virtuelles 5-mm-Raster */
  grid: Grid | null;
}

/** Zeilenvorlage einer Seite (ohne Seitenindex). */
type RowTemplate = Omit<Row, "page">;

export interface Cursor {
  /** Nächste Schreibzeile oder null (kein Platz mehr). */
  next(): Row | null;
  /** Die Zeile, die `next()` liefern würde (ohne sie zu verbrauchen); null = keine. */
  peek(): Row | null;
  /** Vor der nächsten Zeile eine Leerzeile lassen (entfällt am Seitenanfang). */
  gap(): void;
  /** Die nächsten `n` Zeilen der aktuellen Seite überspringen (nie über das Seitenende hinaus). */
  skip(n: number): void;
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

/** Ergänzt pitch/roomAbove/roomBelow aus der Folge der Grundlinien einer Seite. */
function withRooms(
  rows: Omit<RowTemplate, "pitch" | "roomAbove" | "roomBelow">[],
  asc: number,
  desc: number,
  fallbackPitch: number,
): RowTemplate[] {
  return rows.map((r, i) => {
    const prev = rows[i - 1];
    const next = rows[i + 1];
    const pitch = next ? next.baselineY - r.baselineY : fallbackPitch;
    const above = prev
      ? r.baselineY - prev.baselineY - desc * prev.xHeight
      : Math.max(r.baselineY - r.areaTop, pitch - desc * r.xHeight);
    const below = next
      ? next.baselineY - r.baselineY - asc * next.xHeight
      : Math.max(r.areaBottom - r.baselineY, pitch - asc * r.xHeight);
    return {
      ...r,
      pitch,
      roomAbove: Math.max(asc * r.xHeight, above),
      roomBelow: Math.max(desc * r.xHeight, below),
    };
  });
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
  const rows: Omit<RowTemplate, "pitch" | "roomAbove" | "roomBelow">[] = [];
  let grid: Grid | null = null;
  let pitch = 9;
  const base = (baselineY: number, xHeight: number, left: number, driftMul: number) =>
    rows.push({
      baselineY,
      xHeight,
      left,
      right,
      areaTop: m.top,
      areaBottom: bottomLimit,
      driftMul,
      grid,
    });

  switch (geo.kind) {
    case "ruled": {
      const xh = p.xHeightMm ?? geo.xHeightMm;
      pitch = geo.pitchMm;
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
      grid = { cellMm: c, originX: 0, originY: 0 };
      const xh = p.xHeightMm ?? 0.6 * c;
      const minLeft = (geo.marginX !== null ? Math.max(m.left, geo.marginX + 2) : m.left) + c;
      const left = geo.xs.find((x) => x >= minLeft - 1e-9) ?? minLeft;
      const pitchCells = 2 + p.squaredGapCells;
      pitch = pitchCells * c;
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
      pitch = 2 * geo.pitchMm;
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
      pitch = Math.max(9, 2.8 * xh);
      for (let y = m.top + asc * xh; y + desc * xh <= bottomLimit + 1e-9; y += pitch)
        base(Math.round(y * 1000) / 1000, xh, m.left, 1.5);
      break;
    }
  }
  return withRooms(rows, asc, desc, pitch);
}

/** Fließtext-Cursor über beliebig viele Seiten gleichen Papiers (max. 200). */
export function paperCursor(rows: RowTemplate[]): Cursor {
  let page = 0;
  let idx = 0;
  let pendingGap = false;
  let used = -1;
  /** Position, an der `next()` liest (ohne Zustand zu ändern) */
  const target = (): { page: number; idx: number } | null => {
    if (rows.length === 0) return null;
    let i = idx;
    let pg = page;
    if (pendingGap && i > 0 && i < rows.length) i++;
    if (i >= rows.length) {
      pg++;
      i = 0;
    }
    if (pg >= MAX_PAGES) return null;
    return { page: pg, idx: i };
  };
  return {
    next() {
      const t = target();
      pendingGap = false;
      if (!t) return null;
      page = t.page;
      idx = t.idx + 1;
      if (page > used) used = page;
      return { page, ...(rows[t.idx] as RowTemplate) };
    },
    peek() {
      const t = target();
      return t ? { page: t.page, ...(rows[t.idx] as RowTemplate) } : null;
    },
    gap() {
      pendingGap = true;
    },
    skip(n: number) {
      if (n <= 0 || idx === 0) return;
      idx = Math.min(rows.length, idx + n);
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
  const rows: Omit<RowTemplate, "pitch" | "roomAbove" | "roomBelow">[] = [];
  const mk = (baselineY: number, xHeight: number) =>
    rows.push({
      baselineY,
      xHeight,
      left,
      right,
      areaTop: y,
      areaBottom: y + h,
      driftMul: 0.5,
      grid: null,
    });
  let pitch = h;
  if (field.kind === "line" || field.kind === "gap") {
    let xh = Math.min(0.4 * h, 4);
    if (p.xHeightMm !== undefined) xh = Math.min(xh, p.xHeightMm);
    if (xh < 2.2 || right <= left) return null;
    mk(y + h - 0.1 * h, xh);
  } else {
    pitch = field.linePitchMm && field.linePitchMm > 0 ? field.linePitchMm : 9;
    let xh = Math.min(0.38 * pitch, 4);
    if (p.xHeightMm !== undefined) xh = Math.min(xh, p.xHeightMm);
    if (xh < 2.2 || right <= left) return null;
    for (let b = y + Math.max(asc * xh, pitch * 0.7); b + desc * xh <= y + h + 1e-9; b += pitch)
      mk(b, xh);
  }
  if (rows.length === 0) return null;
  return withRooms(rows, asc, desc, pitch).map((r) => ({ page: field.pageIndex, ...r }));
}

export function listCursor(rows: Row[]): Cursor {
  let idx = 0;
  let pendingGap = false;
  let used = -1;
  const target = () => (pendingGap && idx > 0 ? idx + 1 : idx);
  return {
    next() {
      idx = target();
      pendingGap = false;
      const r = rows[idx++];
      if (!r) return null;
      if (r.page > used) used = r.page;
      return r;
    },
    peek() {
      return rows[target()] ?? null;
    },
    gap() {
      pendingGap = true;
    },
    skip(n: number) {
      if (n > 0 && idx > 0) idx = Math.min(rows.length, idx + n);
    },
    newPage() {},
    maxPage: () => used,
  };
}
