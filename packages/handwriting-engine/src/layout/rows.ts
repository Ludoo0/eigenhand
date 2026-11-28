/**
 * Schreibzeilen aus der Papier-Geometrie (Spec 04 §7, REQ-ENG-012).
 * Die Engine kennt danach nur noch Zeilen (Grundlinie, x-Höhe), Ränder und ggf. ein Raster,
 * keine Papiertypen. Importiert nur `@gng/paper/geometry` (ohne pdf-lib, kleines Web-Bundle).
 */
import type { GlyphLibrary, PageSize, PaperSpec } from "@gng/ink-core";
import { defaultMarginsMm, paperGeometry } from "@gng/paper/geometry";
import type { EngineParams, FieldBox, PaperRowOptions } from "../types.ts";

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
  /**
   * Vor der nächsten Zeile eine Leerzeile lassen (entfällt am Seitenanfang).
   * `extraMm` (> 0): zusätzlicher Abstand (Absatzabstand), vom Cursor ggf. auf sein Raster gerundet.
   */
  gap(extraMm?: number): void;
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

/** Zeilenvorlage einer Papierseite plus Raster, auf das Absatzabstände gerundet werden. */
export interface PaperRows {
  rows: RowTemplate[];
  /** Rastereinheit in mm (Linienabstand, Kästchen, Punktabstand); 0 = frei (leeres Papier) */
  snapMm: number;
}

/**
 * Zeilenvorlage für eine Papierseite. Ohne `opts` exakt das bisherige Raster (bitgleich).
 * - liniert: jede Papierlinie bzw. mit `lineStep` 2 jede zweite; Größe aus Lineatur/Profil
 * - kariert: `karoCells` 1 = x-Höhe 0,6 · Kästchen (Standard), 2 = x-Höhe 1 Kästchen;
 *   Zeilenabstand (karoCells + 1 + freie Kästchen) · lineStep Kästchen, Grundlinie stets auf einer Kästchenlinie
 * - gepunktet: Grundlinie auf einer Punktreihe; `xHeightMm`/`lineSpacing` wählen den Punkt-Schritt
 * - leer: Zeilenabstand max(9, 2,8 · x-Höhe) · lineSpacing
 */
export function paperRows(
  paper: PaperSpec,
  size: PageSize,
  margins: { top: number; right: number; bottom: number; left: number } | undefined,
  library: GlyphLibrary,
  p: EngineParams,
  opts: PaperRowOptions = {},
): PaperRows {
  const geo = paperGeometry(paper, size);
  const m = margins ?? defaultMarginsMm(size);
  const { asc, desc } = metricsRatios(library);
  const h = size.heightMm;
  const bottomLimit = h - m.bottom;
  const right = size.widthMm - m.right;
  const rows: Omit<RowTemplate, "pitch" | "roomAbove" | "roomBelow">[] = [];
  let grid: Grid | null = null;
  let pitch = 9;
  let snapMm = 0;
  const lineStep = opts.lineStep ?? 1;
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
      pitch = geo.pitchMm * lineStep;
      snapMm = geo.pitchMm;
      const left = geo.marginX !== null ? Math.max(m.left, geo.marginX + 2) : m.left;
      const lines = geo.lines ?? geo.baselines.map((baselineY) => ({ baselineY }));
      // Ober-/Unterlängen werden nicht beschnitten: jede Papierlinie im Satzspiegel ist eine Zeile.
      let n = 0;
      for (const l of lines)
        if (l.baselineY >= m.top - 1e-9 && l.baselineY <= bottomLimit + 1e-9) {
          if (n++ % lineStep === 0) base(l.baselineY, xh, left, 0.5);
        }
      break;
    }
    case "squared": {
      const c = geo.cellMm;
      grid = { cellMm: c, originX: 0, originY: 0 };
      snapMm = c;
      const cells = opts.karoCells ?? 1;
      const xh = cells === 2 ? c : (p.xHeightMm ?? 0.6 * c);
      const minLeft = (geo.marginX !== null ? Math.max(m.left, geo.marginX + 2) : m.left) + c;
      const left = geo.xs.find((x) => x >= minLeft - 1e-9) ?? minLeft;
      const pitchCells = (cells + 1 + p.squaredGapCells) * lineStep;
      pitch = pitchCells * c;
      // Schreibzeile = (karoCells + 1) Kästchen über der Grundlinie, Grundlinie auf einer Kästchenlinie
      let k = Math.ceil((m.top + (cells + 1) * c) / c - 1e-9);
      for (; ; k += pitchCells) {
        const y = Math.round(k * c * 1000) / 1000;
        if (y + desc * xh > bottomLimit + 1e-9) break;
        base(y, xh, left, 0.5);
      }
      break;
    }
    case "dotted": {
      const xh = p.xHeightMm ?? 0.6 * geo.pitchMm;
      const pd = geo.pitchMm;
      snapMm = pd;
      // Punkt-Schritt: Standard 2 Punkte; mit Dokument-x-Höhe/Zeilenabstand angepasst (≥ 1 Punkt)
      let dots = 2;
      if (opts.xHeightMm !== undefined || opts.lineSpacing !== undefined) {
        const basePitch = opts.xHeightMm !== undefined ? Math.max(2 * pd, 2.8 * xh) : 2 * pd;
        dots = Math.max(1, Math.round((basePitch * (opts.lineSpacing ?? 1)) / pd));
      }
      pitch = dots * pd;
      const i0 = geo.ys.findIndex((y) => y >= m.top + asc * xh - 1e-9);
      if (i0 >= 0)
        for (let i = i0; i < geo.ys.length; i += dots) {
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
      if (opts.lineSpacing !== undefined) pitch *= opts.lineSpacing;
      for (let y = m.top + asc * xh; y + desc * xh <= bottomLimit + 1e-9; y += pitch)
        base(Math.round(y * 1000) / 1000, xh, m.left, 1.5);
      break;
    }
  }
  return { rows: withRooms(rows, asc, desc, pitch), snapMm };
}

/**
 * Fließtext-Cursor über beliebig viele Seiten gleichen Papiers (max. 200).
 * Absatzabstand (`gap(extraMm)`): verschiebt alle folgenden Zeilen der Seite um `extraMm`, gerundet
 * auf `snapMm` (Linien/Kästchen/Punkte; 0 = frei). Zeilen unter der letzten Vorlagenzeile fallen weg.
 */
export function paperCursor(rows: RowTemplate[], snapMm = 0): Cursor {
  let page = 0;
  let idx = 0;
  let pendingGap = false;
  let pendingExtra = 0;
  /** Verschiebung der Zeilen auf der aktuellen Seite (mm) */
  let offset = 0;
  let used = -1;
  const lastY = (rows[rows.length - 1] as RowTemplate | undefined)?.baselineY ?? 0;
  const snap = (e: number): number => (snapMm > 0 ? Math.round(e / snapMm) * snapMm : e);
  /** Position, an der `next()` liest (ohne Zustand zu ändern) */
  const target = (): { page: number; idx: number; off: number } | null => {
    if (rows.length === 0) return null;
    let i = idx;
    let pg = page;
    let off = offset;
    if (pendingGap && i > 0 && i < rows.length) {
      i++;
      if (pendingExtra > 0) off += snap(pendingExtra);
    }
    if (off > 0 && i < rows.length && (rows[i] as RowTemplate).baselineY + off > lastY + 1e-9)
      i = rows.length;
    if (i >= rows.length) {
      pg++;
      i = 0;
      off = 0;
    }
    if (pg >= MAX_PAGES) return null;
    return { page: pg, idx: i, off };
  };
  const rowAt = (t: { page: number; idx: number; off: number }): Row => {
    const r: Row = { page: t.page, ...(rows[t.idx] as RowTemplate) };
    if (t.off !== 0) r.baselineY = Math.round((r.baselineY + t.off) * 1000) / 1000;
    return r;
  };
  return {
    next() {
      const t = target();
      pendingGap = false;
      pendingExtra = 0;
      if (!t) return null;
      page = t.page;
      idx = t.idx + 1;
      offset = t.off;
      if (page > used) used = page;
      return rowAt(t);
    },
    peek() {
      const t = target();
      return t ? rowAt(t) : null;
    },
    gap(extraMm?: number) {
      pendingGap = true;
      if (extraMm !== undefined && extraMm > pendingExtra) pendingExtra = extraMm;
    },
    skip(n: number) {
      if (n <= 0 || idx === 0) return;
      idx = Math.min(rows.length, idx + n);
    },
    newPage() {
      pendingGap = false;
      pendingExtra = 0;
      if (idx > 0) {
        page++;
        idx = 0;
        offset = 0;
      }
    },
    maxPage: () => used,
  };
}

// ---------------------------------------------------------------- Feld-Geometrie (Spec 04 §7.1)

/** Kleinste x-Höhe in einem Feld (Spec 05 REQ-PAP-034); darunter läuft das Feld über. */
export const MIN_FIELD_X_HEIGHT_MM = 2.2;
/** Größte x-Höhe pro Feld-Override */
const MAX_FIELD_X_HEIGHT_MM = 12;
/** Einzeilige Felder: x-Höhe ≤ 40 % der Feldhöhe (Oberlänge ≈ 0,72 · Höhe bei asc 1,8) */
const FIELD_HEIGHT_FILL = 0.4;
/** Mehrzeilige Felder/Linienraster: x-Höhe ≤ 38 % des Zeilenabstands (wie bisher) */
const FIELD_PITCH_FILL = 0.38;
/** Raster unter 6 mm gilt als Karo: Schreibzeile über 2 Kästchen, x-Höhe ≤ 0,6 Kästchen (wie Papier) */
const KARO_MAX_CELL_MM = 6;
/** Toleranz für Grundlinien auf der Feldunterkante (Rundung der Rechtecke) */
const EDGE_EPS_MM = 0.05;

/**
 * Abstand der Grundlinie über der Unterkante von `line`/`gap`-Feldern: die halbe Stiftbreite
 * (0,1–0,4 mm). Die Strichmitte liegt auf der Grundlinie; so sitzt die Unterkante der Tinte auf der
 * gedruckten Linie, statt sie zu überdecken – Unterlängen kreuzen die Linie wie bei echter Schrift.
 * Liegt immer innerhalb der Toleranz ±0,5 mm (AK Spec 05).
 */
export function fieldBaselineLiftMm(p: EngineParams): number {
  return Math.min(0.4, Math.max(0.1, p.pen.widthMm / 2));
}

/**
 * Gewünschte x-Höhe eines Feldes vor der Begrenzung durch die Feldhöhe:
 * Feld-Override (`FieldBox.xHeightMm`) → Dokument/Profil (`EngineParams.xHeightMm`, aus
 * `resolveLayoutOptions`) → x-Höhe der Bibliothek (wie leeres Papier).
 */
export function fieldTargetXHeight(
  field: FieldBox,
  library: GlyphLibrary,
  p: EngineParams,
): number {
  const o = field.xHeightMm;
  if (typeof o === "number" && Number.isFinite(o))
    return Math.min(MAX_FIELD_X_HEIGHT_MM, Math.max(MIN_FIELD_X_HEIGHT_MM, o));
  if (p.xHeightMm !== undefined) return p.xHeightMm;
  const lib = library.metrics.xHeightMm;
  return Number.isFinite(lib) ? Math.min(8, Math.max(2, lib)) : 3;
}

/** Zeilenabstand für Felder ohne Raster bei x-Höhe `xh` (9 mm bei 3,42 mm wie bisher). */
export const fieldNaturalPitch = (xh: number): number => xh / FIELD_PITCH_FILL;

/**
 * Schreibzeilen eines Feldes; `null`, wenn das Feld zu klein ist (x-Höhe < 2,2 mm).
 * - `line`/`gap`: eine Zeile, Grundlinie = Unterkante − `fieldBaselineLiftMm`, x-Höhe ≤ 0,4 · Höhe.
 * - mit `linePitchMm` (Raster, v. a. `grid_area`): Grundlinien auf den Rasterlinien ab der Oberkante
 *   (Karo < 6 mm: jede zweite Linie), letzte Grundlinie darf auf der Unterkante liegen.
 * - `box`/`free` ohne Raster: Zeilenabstand x-Höhe/0,38; passt nur eine Zeile, wird sie vertikal
 *   zentriert und die x-Höhe ggf. auf 0,4 · Höhe verkleinert (Zellen, Einzelzeichen-Kästchen).
 */
export function fieldRows(field: FieldBox, library: GlyphLibrary, p: EngineParams): Row[] | null {
  const { x, y, w, h } = field.rect;
  if (!(Number.isFinite(x) && Number.isFinite(y) && w > 0 && h > 0)) return null;
  const { asc, desc } = metricsRatios(library);
  const pad = Math.min(1, w * 0.05);
  const left = x + pad;
  const right = x + w - pad;
  if (right <= left) return null;
  const t = fieldTargetXHeight(field, library, p);
  const rows: Omit<RowTemplate, "pitch" | "roomAbove" | "roomBelow">[] = [];
  const mk = (baselineY: number, xHeight: number, grid: Grid | null = null) =>
    rows.push({
      baselineY,
      xHeight,
      left,
      right,
      areaTop: y,
      areaBottom: y + h,
      driftMul: 0.5,
      grid,
    });
  const tooSmall = (xh: number) => xh < MIN_FIELD_X_HEIGHT_MM - 1e-9;
  const lp =
    typeof field.linePitchMm === "number" &&
    Number.isFinite(field.linePitchMm) &&
    field.linePitchMm > 0
      ? field.linePitchMm
      : null;
  let pitch: number;
  if (field.kind === "line" || field.kind === "gap") {
    const xh = Math.min(t, FIELD_HEIGHT_FILL * h);
    if (tooSmall(xh)) return null;
    pitch = h;
    mk(y + h - fieldBaselineLiftMm(p), xh);
  } else if (lp !== null) {
    const karo = lp < KARO_MAX_CELL_MM;
    pitch = karo ? 2 * lp : lp;
    const xh = Math.min(t, karo ? 0.6 * lp : FIELD_PITCH_FILL * lp);
    if (tooSmall(xh)) return null;
    const grid: Grid | null = karo ? { cellMm: lp, originX: x, originY: y } : null;
    const first = Math.max(pitch, Math.ceil((asc * xh) / lp - 1e-9) * lp);
    for (let b = y + first; b <= y + h + EDGE_EPS_MM && rows.length < 400; b += pitch)
      mk(b, xh, grid);
  } else {
    pitch = fieldNaturalPitch(t);
    const first = Math.max(asc * t, 0.7 * pitch);
    const n =
      h + 1e-9 >= first + desc * t ? Math.floor((h + 1e-9 - first - desc * t) / pitch) + 1 : 0;
    if (n >= 2) {
      if (tooSmall(t)) return null;
      for (let i = 0; i < n && i < 400; i++) mk(y + first + i * pitch, t);
    } else {
      const xh = Math.min(t, FIELD_HEIGHT_FILL * h);
      if (tooSmall(xh)) return null;
      pitch = h;
      mk(Math.min(y + h, y + (h + (asc - desc) * xh) / 2), xh);
    }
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
