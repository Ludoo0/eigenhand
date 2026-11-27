import { expect, test } from "bun:test";
import type { Stroke } from "@gng/ink-core";
import { DEMO_GUIDE } from "./demo-cells.ts";
import {
  activeCell,
  canComplete,
  createRecorderStore,
  groupStatus,
  parseCellKey,
  progress,
} from "./store.ts";

const cells = (labels: string[], variants = 3) =>
  labels.flatMap((l) =>
    Array.from({ length: variants }, (_, v) => ({
      cellKey: `basis.${l}:${v}`,
      label: l,
      guide: { ...DEMO_GUIDE },
      strokes: [] as Stroke[],
    })),
  );
const ink: Stroke = {
  points: [
    { x: 4, y: 4, t: 0 },
    { x: 12, y: 12, t: 10 },
  ],
};

test("parseCellKey", () => {
  expect(parseCellKey("basis.ä:2")).toEqual({ groupId: "basis.ä", variant: 2 });
});

test("progress and status", () => {
  const s = createRecorderStore();
  s.getState().load(cells(["a", "b"]));
  expect(progress(s.getState())).toBe(0);
  s.getState().commitStroke("basis.a:0", ink);
  expect(progress(s.getState())).toBeCloseTo(1 / 6);
  expect(groupStatus(s.getState(), 0)).toBe("partial");
  s.getState().commitStroke("basis.a:1", ink);
  s.getState().commitStroke("basis.a:2", ink);
  expect(groupStatus(s.getState(), 0)).toBe("complete");
  expect(canComplete(s.getState())).toBe(false);
  s.getState().commitStroke("basis.b:0", ink);
  expect(canComplete(s.getState())).toBe(true);
});

test("undo and clear", () => {
  const s = createRecorderStore();
  s.getState().load(cells(["a"]));
  s.getState().commitStroke("basis.a:0", ink);
  s.getState().commitStroke("basis.a:0", ink);
  s.getState().undo("basis.a:0");
  expect(s.getState().cells["basis.a:0"]?.strokes.length).toBe(1);
  s.getState().clear("basis.a:0");
  expect(s.getState().cells["basis.a:0"]?.strokes.length).toBe(0);
  expect(s.getState().cells["basis.a:0"]?.captured).toBe(false);
});

test("jump to chars sets the active group and priority", () => {
  const s = createRecorderStore();
  s.getState().load(cells(["a", "b", "c", "d"]), { chars: "cb" });
  expect(activeCell(s.getState())?.label).toBe("c");
  s.getState().setActive(2, 2); // last variant of c
  s.getState().advance();
  expect(activeCell(s.getState())?.label).toBe("b");
  expect(s.getState().jumpToChars("xyz")).toBe(false);
});

test("advance goes through variants then groups", () => {
  const s = createRecorderStore();
  s.getState().load(cells(["a", "b"], 2));
  s.getState().advance();
  expect(s.getState().activeVariant).toBe(1);
  s.getState().advance();
  expect(activeCell(s.getState())?.cellKey).toBe("basis.b:0");
});

test("auto advance only when enabled, active and inked", () => {
  const s = createRecorderStore();
  s.getState().load(cells(["a"], 2));
  expect(s.getState().autoAdvanceIfDue("basis.a:0")).toBe(false); // empty
  s.getState().commitStroke("basis.a:0", ink);
  s.getState().setAutoAdvance(false);
  expect(s.getState().autoAdvanceIfDue("basis.a:0")).toBe(false);
  s.getState().setAutoAdvance(true);
  expect(s.getState().autoAdvanceIfDue("basis.a:1")).toBe(false); // not active
  expect(s.getState().autoAdvanceIfDue("basis.a:0")).toBe(true);
  expect(s.getState().activeVariant).toBe(1);
});

test("minVariants der Vorlage bestimmt den Status", () => {
  const s = createRecorderStore();
  s.getState().load(cells(["a"], 4).map((c) => ({ ...c, minVariants: 2 })));
  s.getState().commitStroke("basis.a:0", ink);
  expect(groupStatus(s.getState(), 0)).toBe("partial");
  s.getState().commitStroke("basis.a:1", ink);
  expect(groupStatus(s.getState(), 0)).toBe("complete");
});
