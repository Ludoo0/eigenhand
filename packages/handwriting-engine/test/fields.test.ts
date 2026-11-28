/**
 * Feldlayout Phase 3 (Spec 04 §7.1, Spec 05 REQ-PAP-031/032/034): Grundlinie, x-Höhe, Überlauf,
 * Hintergründe, „kleiner schreiben“, „Feld vergrößern“, Determinismus, Performance.
 */
import { describe, expect, test } from "bun:test";
import { hashString, InkDocument } from "@gng/ink-core";
import { parse } from "@gng/markup";
import {
  createDemoLibrary,
  estimateFieldSize,
  type FieldBox,
  type FieldsTarget,
  fieldFits,
  fieldXHeightMm,
  fitFieldXHeight,
  type LayoutTraceEvent,
  layout,
  MIN_FIELD_X_HEIGHT_MM,
  resolveLayoutOptions,
} from "../src/index.ts";

const A4 = { widthMm: 210, heightMm: 297 } as const;
const lib = createDemoLibrary(7);
const EMPTY = parse("");

const field = (over: Partial<FieldBox> & Pick<FieldBox, "id">): FieldBox => ({
  pageIndex: 0,
  kind: "line",
  rect: { x: 20, y: 40, w: 150, h: 9 },
  order: 0,
  ...over,
});

function run(fields: FieldBox[], extra: Partial<FieldsTarget> = {}, seed = 42, params = {}) {
  const events: LayoutTraceEvent[] = [];
  const target: FieldsTarget = { kind: "fields", fields, pageSize: A4, ...extra };
  const res = layout(EMPTY, target, lib, params, seed, { trace: (e) => events.push(e) });
  return { ...res, events };
}

const lorem = (n: number): string => {
  const w = "Heute schreiben wir einen Text über Bäume und Flüsse im Sommer".split(" ");
  let s = "";
  for (let i = 0; s.length < n; i++) s += `${w[i % w.length]} `;
  return s.slice(0, n).trim();
};

describe("Grundlinie (AK Spec 05: Feldunterkante ±0,5 mm)", () => {
  for (const kind of ["line", "gap"] as const)
    for (const h of [6, 8, 9, 12])
      test(`${kind}, Höhe ${h} mm`, () => {
        const f = field({ id: "f", kind, rect: { x: 30, y: 100, w: 120, h }, text: "Ganz jagt" });
        const { events } = run([f]);
        expect(events.length).toBeGreaterThan(0);
        const bottom = 100 + h;
        for (const e of events) {
          expect(Math.abs(e.rowBaselineY - bottom)).toBeLessThanOrEqual(0.5);
          expect(e.rowBaselineY).toBeLessThan(bottom); // knapp über der Linie
        }
      });

  test("Unterlängen dürfen die Linie kreuzen", () => {
    const f = field({ id: "f", text: "gjpqy" });
    const { events } = run([f]);
    const below = events.some((e) => (e.ink?.y1 ?? 0) > 49);
    expect(below).toBe(true);
  });
});

describe("x-Höhe aus Feld, Override und Dokument", () => {
  test("line: 0,4 · Höhe, begrenzt durch Dokument-x-Höhe", () => {
    const f = field({ id: "f", rect: { x: 0, y: 0, w: 100, h: 7 } });
    expect(fieldXHeightMm(f, lib, { xHeightMm: 5 })).toBeCloseTo(2.8, 9);
    expect(fieldXHeightMm(f, lib, { xHeightMm: 2.5 })).toBeCloseTo(2.5, 9);
  });

  test("< 2,2 mm → null und Überlauf; Override 2,2 gewinnt nur, wenn die Höhe reicht", () => {
    const small = field({ id: "s", rect: { x: 0, y: 0, w: 100, h: 5 }, text: "zu klein" });
    expect(fieldXHeightMm(small, lib, {})).toBeNull();
    const r = run([small]);
    expect(r.fieldOverflows).toEqual([
      {
        fieldId: "s",
        pageIndex: 0,
        spans: [{ start: 0, end: 8 }],
        overflowChars: 7,
        canShrink: false,
      },
    ]);
    expect(r.fields).toEqual([{ fieldId: "s", pageIndex: 0, xHeightMm: null, rows: 0 }]);
    expect(fieldXHeightMm({ ...small, xHeightMm: 2.2 }, lib, {})).toBeNull();
    const ok = { ...small, rect: { ...small.rect, h: 5.5 } };
    expect(fieldXHeightMm(ok, lib, {})).toBeCloseTo(2.2, 9);
  });

  test("Override ersetzt Dokument-x-Höhe (kleiner schreiben) und wird geklemmt", () => {
    const f = field({ id: "f", kind: "free", rect: { x: 0, y: 0, w: 100, h: 60 } });
    expect(fieldXHeightMm(f, lib, { xHeightMm: 4 })).toBe(4);
    expect(fieldXHeightMm({ ...f, xHeightMm: 2.6 }, lib, { xHeightMm: 4 })).toBe(2.6);
    expect(fieldXHeightMm({ ...f, xHeightMm: 1 }, lib, {})).toBe(MIN_FIELD_X_HEIGHT_MM);
  });

  test("Dokument-Layout über resolveLayoutOptions erbt in Felder", () => {
    const { params } = resolveLayoutOptions({
      library: lib,
      paper: { kind: "blank" },
      size: A4,
      pen: { color: "#000000", widthMm: 0.5 },
      documentLayout: { text: { xHeightMm: 3.1 } },
    });
    const f = field({ id: "f", kind: "free", rect: { x: 0, y: 0, w: 100, h: 60 } });
    expect(fieldXHeightMm(f, lib, params)).toBe(3.1);
  });

  test("grid_area: Grundlinien auf Rasterlinien (liniert 8 mm, Karo 5 mm über 2 Kästchen)", () => {
    const lined = field({
      id: "g",
      kind: "grid_area",
      rect: { x: 20, y: 50, w: 150, h: 32 },
      linePitchMm: 8,
      text: lorem(400),
    });
    const a = run([lined], {}, 42, { xHeightMm: 5 });
    const ys = [...new Set(a.events.map((e) => e.rowBaselineY))];
    expect(ys).toEqual([58, 66, 74, 82]);
    expect(a.fields[0]?.xHeightMm).toBeCloseTo(0.38 * 8, 9);
    const karo = { ...lined, linePitchMm: 5, rect: { ...lined.rect, h: 30 } };
    const b = run([karo]);
    expect([...new Set(b.events.map((e) => e.rowBaselineY))]).toEqual([60, 70, 80]);
    expect(b.fields[0]?.xHeightMm).toBe(3);
  });

  test("box ohne Raster: einzeilig zentriert, mehrzeilig ab 9-mm-Raster", () => {
    const cell = field({ id: "c", kind: "box", rect: { x: 10, y: 10, w: 40, h: 8 }, text: "ja" });
    const r = run([cell], {}, 42, { xHeightMm: 5 });
    expect(r.fields[0]?.rows).toBe(1);
    expect(r.fields[0]?.xHeightMm).toBeCloseTo(3.2, 9);
    for (const e of r.events) {
      expect(e.ink?.y0 ?? 0).toBeGreaterThan(9.5);
      expect(e.ink?.y1 ?? 99).toBeLessThan(18.5);
    }
    const tick = field({ id: "t", kind: "box", rect: { x: 10, y: 10, w: 6, h: 6 }, text: "X" });
    expect(run([tick]).fieldOverflows).toEqual([]);
    const big = field({ id: "b", kind: "box", rect: { x: 10, y: 10, w: 60, h: 40 } });
    expect(fieldXHeightMm(big, lib, { xHeightMm: 3.42 })).toBeCloseTo(3.42, 9);
  });
});

describe("Überlauf strukturiert (REQ-PAP-034)", () => {
  test("fieldOverflows, Warnungen mit fieldId/pageIndex, flaches overflow bleibt", () => {
    const fs = [
      field({ id: "ok", text: "kurz", order: 0 }),
      field({
        id: "voll",
        pageIndex: 1,
        kind: "box",
        rect: { x: 20, y: 60, w: 60, h: 20 },
        text: lorem(300),
        order: 1,
      }),
    ];
    const r = run(fs);
    expect(r.doc.pages.length).toBe(2);
    expect(r.fieldOverflows.length).toBe(1);
    const o = r.fieldOverflows[0];
    expect(o?.fieldId).toBe("voll");
    expect(o?.pageIndex).toBe(1);
    expect(o?.spans).toEqual(r.overflow);
    expect(o?.overflowChars).toBeGreaterThan(50);
    const w = r.warnings.filter((x) => x.code === "overflow");
    expect(w).toEqual([
      {
        code: "overflow",
        message: "Text passt nicht ins Feld",
        span: o?.spans[0] as { start: number; end: number },
        fieldId: "voll",
        pageIndex: 1,
      },
    ]);
  });

  test("canShrink: passt mit 2,2 mm → true; viel zu viel Text → false", () => {
    const f = field({ id: "f", rect: { x: 20, y: 40, w: 80, h: 9 }, text: lorem(28) });
    const r = run([f]);
    expect(r.fieldOverflows.length).toBe(1);
    expect(r.fieldOverflows[0]?.canShrink).toBe(true);
    const g = { ...f, text: lorem(400) };
    expect(run([g]).fieldOverflows[0]?.canShrink).toBe(false);
  });

  test("missing_glyph im Feld trägt fieldId; Papier-Warnungen ohne fieldId", () => {
    const f = field({ id: "m", pageIndex: 0, text: "Ω" });
    const r = layout(
      EMPTY,
      { kind: "fields", fields: [f], pageSize: A4 },
      createDemoLibrary(7, { math: false }),
      {},
      1,
    );
    const mg = r.warnings.find((w) => w.code === "missing_glyph");
    expect(mg?.fieldId).toBe("m");
    expect(mg?.pageIndex).toBe(0);
    const p = layout(
      parse("Ω"),
      { kind: "paper", paper: { kind: "blank" }, size: A4 },
      createDemoLibrary(7, { math: false }),
      {},
      1,
    );
    expect(p.warnings.every((w) => w.fieldId === undefined && w.pageIndex === undefined)).toBe(
      true,
    );
    expect(p.fieldOverflows).toEqual([]);
    expect(p.fields).toEqual([]);
  });
});

describe("Seitenhintergründe (Arbeitsblatt + Zusatzseiten)", () => {
  test("pages[] bestimmt Hintergrund, Format und Seitenanzahl", () => {
    const ws = "11111111-1111-4111-8111-111111111111";
    const r = run([field({ id: "f", text: "Hallo" })], {
      pages: [
        { background: { kind: "worksheet", worksheetId: ws, pageIndex: 0 } },
        { background: { kind: "worksheet", worksheetId: ws, pageIndex: 1 } },
        {
          background: { kind: "paper", paper: { kind: "ruled", lineatur: "adult", marginMm: 0 } },
          size: { widthMm: 297, heightMm: 210 },
        },
      ],
    });
    expect(InkDocument.safeParse(r.doc).success).toBe(true);
    expect(r.doc.pages.map((p) => p.background.kind)).toEqual(["worksheet", "worksheet", "paper"]);
    expect(r.doc.pages[1]?.background).toEqual({
      kind: "worksheet",
      worksheetId: ws,
      pageIndex: 1,
    });
    expect(r.doc.pages[2]?.widthMm).toBe(297);
    expect(r.doc.pages[0]?.strokes.length).toBeGreaterThan(0);
    expect(r.doc.pages[1]?.strokes.length).toBe(0);
  });

  test("ohne pages: leeres Papier wie bisher", () => {
    const r = run([field({ id: "f", pageIndex: 2, text: "x" })]);
    expect(r.doc.pages.length).toBe(3);
    expect(r.doc.pages.every((p) => p.background.kind === "paper")).toBe(true);
  });
});

describe("Kleiner schreiben / Feld vergrößern", () => {
  test("fitFieldXHeight: größte passende x-Höhe, passt dann wirklich", () => {
    const f = field({ id: "f", rect: { x: 20, y: 40, w: 80, h: 9 }, text: lorem(28) });
    expect(fieldFits(f, lib, {}, 42)).toBe(false);
    const xh = fitFieldXHeight(f, lib, {}, 42);
    expect(xh).not.toBeNull();
    expect(xh as number).toBeGreaterThanOrEqual(2.2);
    expect(xh as number).toBeLessThan(fieldXHeightMm(f, lib, {}) as number);
    expect(fieldFits({ ...f, xHeightMm: xh as number }, lib, {}, 42)).toBe(true);
    // passt schon → jetzige x-Höhe; zu viel → null
    expect(fitFieldXHeight({ ...f, text: "ja" }, lib, {}, 42)).toBe(fieldXHeightMm(f, lib, {}));
    expect(fitFieldXHeight({ ...f, text: lorem(500) }, lib, {}, 42)).toBeNull();
  });

  test("estimateFieldSize box/free: Höhe bei gleicher Breite, nachgeprüft", () => {
    for (const kind of ["box", "free"] as const) {
      const f = field({ id: kind, kind, rect: { x: 20, y: 60, w: 70, h: 20 }, text: lorem(350) });
      expect(fieldFits(f, lib, {}, 42)).toBe(false);
      const e = estimateFieldSize(f, lib, {}, 42);
      expect(e?.fits).toBe(true);
      expect(e?.widthMm).toBe(70);
      expect(e?.heightMm as number).toBeGreaterThan(20);
      const grown = { ...f, rect: { ...f.rect, h: e?.heightMm as number } };
      expect(fieldFits(grown, lib, {}, 42)).toBe(true);
      // Schätzung ist nicht grob zu groß: eine Zeile weniger passt nicht mehr
      const less = { ...f, rect: { ...f.rect, h: (e?.heightMm as number) - 9 } };
      expect(fieldFits(less, lib, {}, 42)).toBe(false);
    }
  });

  test("estimateFieldSize grid_area: ganze Rasterzeilen", () => {
    const f = field({
      id: "g",
      kind: "grid_area",
      rect: { x: 20, y: 50, w: 100, h: 16 },
      linePitchMm: 8,
      text: lorem(300),
    });
    const e = estimateFieldSize(f, lib, {}, 42);
    expect(e?.fits).toBe(true);
    expect(((e?.heightMm as number) / 8) % 1).toBe(0);
    expect(fieldFits({ ...f, rect: { ...f.rect, h: e?.heightMm as number } }, lib, {}, 42)).toBe(
      true,
    );
  });

  test("estimateFieldSize line: Breite; zu kleine Höhe wird auf 5,5 mm angehoben; Absätze passen nie", () => {
    const f = field({ id: "l", rect: { x: 20, y: 40, w: 40, h: 4 }, text: lorem(60) });
    const e = estimateFieldSize(f, lib, {}, 42);
    expect(e?.fits).toBe(true);
    expect(e?.heightMm).toBeCloseTo(5.5, 9);
    expect(e?.widthMm as number).toBeGreaterThan(40);
    const grown = { ...f, rect: { ...f.rect, w: e?.widthMm as number, h: e?.heightMm as number } };
    expect(fieldFits(grown, lib, {}, 42)).toBe(true);
    expect(estimateFieldSize({ ...f, text: "a\n\nb" }, lib, {}, 42)?.fits).toBe(false);
    expect(estimateFieldSize({ ...f, text: "" }, lib, {}, 42)).toBeNull();
  });
});

describe("Determinismus und Performance", () => {
  const twenty = (): FieldBox[] =>
    Array.from({ length: 20 }, (_, i) =>
      field({
        id: `f${i}`,
        order: i,
        kind: i % 4 === 0 ? "box" : i % 4 === 1 ? "grid_area" : "line",
        rect: {
          x: 15 + (i % 2) * 95,
          y: 20 + Math.floor(i / 2) * 26,
          w: 90,
          h: i % 4 < 2 ? 22 : 9,
        },
        linePitchMm: i % 4 === 1 ? 8 : null,
        text: lorem(i % 3 === 0 ? 80 : 20),
      }),
    );

  test("gleicher Seed → identisch, unabhängig von der Feld-Reihenfolge im Array", () => {
    const a = run(twenty());
    const b = run([...twenty()].reverse());
    expect(JSON.stringify(b.doc)).toBe(JSON.stringify(a.doc));
    expect(b.fieldOverflows).toEqual(a.fieldOverflows);
    expect(JSON.stringify(run(twenty(), {}, 43).doc)).not.toBe(JSON.stringify(a.doc));
  });

  test("Feldtext ändert nur sein Feld", () => {
    const base = twenty();
    const changed = base.map((f) => (f.id === "f5" ? { ...f, text: "anders" } : f));
    // f5 liegt rechts (x = 110) in der dritten Reihe (y = 72 … 94)
    const inF5 = (e: LayoutTraceEvent) =>
      e.x >= 109 && e.rowBaselineY > 72 && e.rowBaselineY <= 94.5;
    const a = run(base);
    const b = run(changed);
    const rest = (r: ReturnType<typeof run>) =>
      hashString(JSON.stringify(r.events.filter((e) => !inF5(e))));
    expect(rest(b)).toBe(rest(a));
    expect(a.events.filter(inF5).length).not.toBe(b.events.filter(inF5).length);
  });

  test("Regression: Hash Feldlayout (20 Felder, Seed 42)", () => {
    const r = run(twenty());
    const h = hashString(JSON.stringify(r.doc.pages)).toString(16);
    // Bei bewusster Änderung des Feldlayouts neu festlegen (ENGINE_VERSION erhöhen)
    expect(h).toMatchInlineSnapshot(`"64676d1f"`);
  });

  test("Performance: 20 Felder auf 1 Seite", () => {
    const fs = twenty();
    for (let i = 0; i < 3; i++) run(fs);
    const times: number[] = [];
    for (let i = 0; i < 7; i++) {
      const t0 = performance.now();
      layout(EMPTY, { kind: "fields", fields: fs, pageSize: A4 }, lib, {}, 42);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const m = times[3] as number;
    const r = run(fs);
    console.log(
      `layout 20 Felder (1 S., ${r.fieldOverflows.length} Überläufe): ${m.toFixed(1)} ms`,
    );
    expect(m).toBeLessThan(100);
  });
});
