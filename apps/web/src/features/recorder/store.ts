import type { Stroke } from "@gng/ink-core";
import { createStore } from "zustand/vanilla";
import { checkQuality, type QualityResult } from "./quality.ts";

/** Auto-Weiter-Verzögerung nach dem letzten pointerup (REQ-SMP-009). */
export const AUTO_ADVANCE_MS = 600;
/** Mehr Striche erlaubt der Vertrag pro Feld nicht (CellStrokesBody). */
export const MAX_STROKES_PER_CELL = 200;
/** Ab so vielen erfassten Varianten gilt ein Zeichen als fertig (REQ-SMP-018). */
export const MIN_VARIANTS_COMPLETE = 3;

export interface CellGuideInput {
  widthMm: number;
  heightMm: number;
  baselineMm: number;
  xHeightMm: number;
}

export interface CellInput {
  cellKey: string;
  label: string;
  guide: CellGuideInput;
  strokes: Stroke[];
  /** Mindestanzahl Varianten laut Vorlage (SampleCell.minVariants); fehlt im Demo-Modus. */
  minVariants?: number;
}

export interface CellEntry {
  cellKey: string;
  label: string;
  groupId: string;
  variant: number;
  guide: CellGuideInput;
  strokes: Stroke[];
  captured: boolean;
  overflow: boolean;
  minVariants?: number;
}

export interface CharGroup {
  id: string;
  label: string;
  cellKeys: string[];
}

export type CharStatus = "missing" | "partial" | "complete";

export interface RecorderState {
  cells: Record<string, CellEntry>;
  groups: CharGroup[];
  activeGroup: number;
  activeVariant: number;
  autoAdvance: boolean;
  /** Gruppen-Indizes, die zuerst dran sind (Direktsprung). */
  priority: number[];
}

/** Zellschlüssel `<fieldKey>:<n>`: `basis.ä:2` ergibt Gruppe `basis.ä`, Variante 2. Ohne `:n` gilt Variante 0. */
export function parseCellKey(cellKey: string): { groupId: string; variant: number } {
  const m = /^(.*):(\d+)$/.exec(cellKey);
  if (!m) return { groupId: cellKey, variant: 0 };
  return { groupId: m[1] as string, variant: Number(m[2]) };
}

export function buildState(inputs: readonly CellInput[], autoAdvance = true): RecorderState {
  const cells: Record<string, CellEntry> = {};
  const byGroup = new Map<string, CellEntry[]>();
  for (const input of inputs) {
    const { groupId, variant } = parseCellKey(input.cellKey);
    const q = checkQuality(input.strokes, input.guide);
    const entry: CellEntry = {
      cellKey: input.cellKey,
      label: input.label,
      groupId,
      variant,
      guide: input.guide,
      strokes: input.strokes,
      captured: q.captured,
      overflow: q.overflow,
      ...(input.minVariants !== undefined ? { minVariants: input.minVariants } : {}),
    };
    cells[input.cellKey] = entry;
    const list = byGroup.get(groupId) ?? [];
    list.push(entry);
    byGroup.set(groupId, list);
  }
  const groups: CharGroup[] = [];
  for (const [id, list] of byGroup) {
    list.sort((a, b) => a.variant - b.variant);
    groups.push({ id, label: (list[0] as CellEntry).label, cellKeys: list.map((c) => c.cellKey) });
  }
  const state: RecorderState = {
    cells,
    groups,
    activeGroup: 0,
    activeVariant: 0,
    autoAdvance,
    priority: [],
  };
  return { ...state, activeVariant: firstOpenVariant(state, 0) };
}

// ------------------------------------------------------------------ Selektoren

export function groupCells(state: RecorderState, groupIndex: number): CellEntry[] {
  const g = state.groups[groupIndex];
  if (!g) return [];
  return g.cellKeys.map((k) => state.cells[k]).filter((c): c is CellEntry => c !== undefined);
}

export function groupStatus(state: RecorderState, groupIndex: number): CharStatus {
  const cells = groupCells(state, groupIndex);
  const n = cells.filter((c) => c.captured).length;
  if (n === 0) return "missing";
  const wanted = cells[0]?.minVariants ?? Math.min(MIN_VARIANTS_COMPLETE, cells.length);
  return n >= Math.min(wanted, cells.length) ? "complete" : "partial";
}

export function totalCells(state: RecorderState): number {
  return Object.keys(state.cells).length;
}

export function capturedCells(state: RecorderState): number {
  return Object.values(state.cells).filter((c) => c.captured).length;
}

/** Fortschritt 0..1 (erfasste Felder / alle Felder). */
export function progress(state: RecorderState): number {
  const total = totalCells(state);
  return total === 0 ? 0 : capturedCells(state) / total;
}

/** REQ-SMP-019: nutzbar, sobald jedes Zeichen mindestens eine erfasste Variante hat. */
export function canComplete(state: RecorderState): boolean {
  return (
    state.groups.length > 0 && state.groups.every((_, i) => groupStatus(state, i) !== "missing")
  );
}

export function activeCell(state: RecorderState): CellEntry | undefined {
  const g = state.groups[state.activeGroup];
  const key = g?.cellKeys[state.activeVariant];
  return key ? state.cells[key] : undefined;
}

/** Gruppen-Index und Variantenposition einer Zelle. */
export function locateCell(
  state: RecorderState,
  cellKey: string,
): { group: number; variant: number } | null {
  const cell = state.cells[cellKey];
  if (!cell) return null;
  const group = state.groups.findIndex((g) => g.id === cell.groupId);
  if (group === -1) return null;
  const variant = (state.groups[group] as CharGroup).cellKeys.indexOf(cellKey);
  return { group, variant };
}

function firstOpenVariant(state: RecorderState, groupIndex: number): number {
  const cells = groupCells(state, groupIndex);
  const i = cells.findIndex((c) => !c.captured);
  return i === -1 ? 0 : i;
}

function nextGroupIndex(state: RecorderState): number | null {
  const prio = state.priority.find(
    (i) => i !== state.activeGroup && groupStatus(state, i) !== "complete",
  );
  if (prio !== undefined) return prio;
  return state.activeGroup + 1 < state.groups.length ? state.activeGroup + 1 : null;
}

/** Ziel für „Weiter“: nächste Variante der Gruppe, sonst nächste Gruppe. `null` am Ende. */
export function nextTarget(state: RecorderState): { group: number; variant: number } | null {
  const cells = groupCells(state, state.activeGroup);
  if (state.activeVariant + 1 < cells.length) {
    return { group: state.activeGroup, variant: state.activeVariant + 1 };
  }
  const g = nextGroupIndex(state);
  return g === null ? null : { group: g, variant: firstOpenVariant(state, g) };
}

// ------------------------------------------------------------------ Store

export interface RecorderActions {
  load(inputs: readonly CellInput[], opts?: { chars?: string; autoAdvance?: boolean }): void;
  /** Fügt einen Strich hinzu. */
  commitStroke(cellKey: string, stroke: Stroke): QualityResult | null;
  /** Entfernt den letzten Strich (REQ-SMP-008). */
  undo(cellKey: string): boolean;
  /** Entfernt alle Striche des Felds (REQ-SMP-008). */
  clear(cellKey: string): boolean;
  setActive(group: number, variant?: number): void;
  /** Macht ein bestimmtes Feld zum aktiven (Tippen oder Stift-Aufsetzen). */
  activateCell(cellKey: string): void;
  jumpToChars(chars: string): boolean;
  advance(): boolean;
  /** Auto-Weiter: nur, wenn eingeschaltet und das Feld noch das aktive ist. */
  autoAdvanceIfDue(cellKey: string): boolean;
  setAutoAdvance(on: boolean): void;
}

export type RecorderStore = RecorderState & RecorderActions;

const emptyState: RecorderState = {
  cells: {},
  groups: [],
  activeGroup: 0,
  activeVariant: 0,
  autoAdvance: true,
  priority: [],
};

function withStrokes(cell: CellEntry, strokes: Stroke[]): CellEntry {
  const q = checkQuality(strokes, cell.guide);
  return { ...cell, strokes, captured: q.captured, overflow: q.overflow };
}

export function createRecorderStore() {
  return createStore<RecorderStore>()((set, get) => {
    const replaceCell = (cell: CellEntry) =>
      set((s) => ({ cells: { ...s.cells, [cell.cellKey]: cell } }));

    return {
      ...emptyState,

      load(inputs, opts = {}) {
        set(buildState(inputs, opts.autoAdvance ?? get().autoAdvance));
        if (opts.chars) get().jumpToChars(opts.chars);
      },

      commitStroke(cellKey, stroke) {
        const cell = get().cells[cellKey];
        if (!cell || cell.strokes.length >= MAX_STROKES_PER_CELL) return null;
        const next = withStrokes(cell, [...cell.strokes, stroke]);
        replaceCell(next);
        return checkQuality(next.strokes, next.guide);
      },

      undo(cellKey) {
        const cell = get().cells[cellKey];
        if (!cell || cell.strokes.length === 0) return false;
        replaceCell(withStrokes(cell, cell.strokes.slice(0, -1)));
        return true;
      },

      clear(cellKey) {
        const cell = get().cells[cellKey];
        if (!cell || cell.strokes.length === 0) return false;
        replaceCell(withStrokes(cell, []));
        return true;
      },

      setActive(group, variant) {
        const s = get();
        if (group < 0 || group >= s.groups.length) return;
        const count = groupCells(s, group).length;
        const v = variant === undefined ? firstOpenVariant(s, group) : variant;
        set({
          activeGroup: group,
          activeVariant: Math.min(Math.max(v, 0), Math.max(count - 1, 0)),
        });
      },

      activateCell(cellKey) {
        const s = get();
        const pos = locateCell(s, cellKey);
        if (!pos || (pos.group === s.activeGroup && pos.variant === s.activeVariant)) return;
        set({ activeGroup: pos.group, activeVariant: pos.variant });
      },

      jumpToChars(chars) {
        const s = get();
        const wanted = Array.from(new Set(Array.from(chars)));
        const indices: number[] = [];
        for (const ch of wanted) {
          const i = s.groups.findIndex((g) => g.label === ch);
          if (i !== -1) indices.push(i);
        }
        const first = indices[0];
        if (first === undefined) return false;
        set({
          priority: indices,
          activeGroup: first,
          activeVariant: firstOpenVariant(s, first),
        });
        return true;
      },

      advance() {
        const target = nextTarget(get());
        if (!target) return false;
        set({ activeGroup: target.group, activeVariant: target.variant });
        return true;
      },

      autoAdvanceIfDue(cellKey) {
        const s = get();
        if (!s.autoAdvance) return false;
        const cell = activeCell(s);
        if (!cell || cell.cellKey !== cellKey || cell.strokes.length === 0) return false;
        return get().advance();
      },

      setAutoAdvance(on) {
        set({ autoAdvance: on });
      },
    };
  });
}
