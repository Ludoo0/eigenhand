import { describe, expect, test } from "bun:test";
import type { Field } from "@gng/api-contract";
import { applyChanges, type Change, History, orderedFields, reorderChanges } from "./history.ts";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const field = (n: number, over: Partial<Field> = {}): Field => ({
  id: id(n),
  worksheetId: id(99),
  pageIndex: 0,
  kind: "line",
  rect: { x: 0, y: n * 10, w: 50, h: 8 },
  linePitchMm: null,
  source: "detected",
  status: "suggested",
  confidence: 0.9,
  orderIndex: n,
  ...over,
});
const move = (n: number, to: number): Change => ({
  id: id(n),
  before: { rect: { x: 0, y: n * 10, w: 50, h: 8 } },
  after: { rect: { x: to, y: n * 10, w: 50, h: 8 } },
});

describe("History", () => {
  test("mindestens 50 Schritte rückgängig und wiederholbar", () => {
    const h = new History();
    for (let i = 0; i < 60; i++) h.push({ label: `s${i}`, changes: [move(1, i)] });
    expect(h.size).toBeGreaterThanOrEqual(50);
    let undone = 0;
    while (h.undo()) undone++;
    expect(undone).toBe(60);
    let redone = 0;
    while (h.redo()) redone++;
    expect(redone).toBe(60);
  });
  test("neue Aktion leert Redo; Limit verwirft die ältesten", () => {
    const h = new History(3);
    for (let i = 0; i < 5; i++) h.push({ label: `s${i}`, changes: [move(1, i)] });
    expect(h.size).toBe(3);
    h.undo();
    expect(h.canRedo).toBe(true);
    h.push({ label: "neu", changes: [move(1, 9)] });
    expect(h.canRedo).toBe(false);
  });
  test("leere Befehle werden ignoriert", () => {
    const h = new History();
    h.push({ label: "x", changes: [] });
    expect(h.canUndo).toBe(false);
  });
  test("applyChanges vor/nach", () => {
    const fs = [field(1), field(2)];
    const c = move(1, 5);
    const after = applyChanges(fs, [c], "after");
    expect(after[0]?.rect.x).toBe(5);
    expect(after[1]).toBe(fs[1] as Field);
    expect(applyChanges(after, [c], "before")[0]?.rect.x).toBe(0);
  });
});

describe("Reihenfolge", () => {
  test("orderedFields ohne abgelehnte, nach orderIndex", () => {
    const fs = [field(3), field(1), field(2, { status: "rejected" })];
    expect(orderedFields(fs).map((f) => f.id)).toEqual([id(1), id(3)]);
  });
  test("reorderChanges nummeriert neu und ist umkehrbar", () => {
    const fs = [field(0), field(1), field(2)];
    const ch = reorderChanges(fs, id(0), 1);
    const next = applyChanges(fs, ch, "after");
    expect(orderedFields(next).map((f) => f.id)).toEqual([id(1), id(0), id(2)]);
    expect(orderedFields(applyChanges(next, ch, "before")).map((f) => f.id)).toEqual([
      id(0),
      id(1),
      id(2),
    ]);
    expect(reorderChanges(fs, id(0), -1)).toEqual([]);
    expect(reorderChanges(fs, id(2), 5)).toEqual([]);
  });
});
