import { expect, test } from "bun:test";
import { computeCoverage, getTemplateSet, templateFieldsForPhase } from "../src/index.ts";

test("mathe und griechisch sind optional: Pflicht-Abdeckung in Phase 2 = Phase 1", () => {
  expect(getTemplateSet("mathe").required).toBe(false);
  expect(getTemplateSet("griechisch").required).toBe(false);
  // Profil mit allen Phase-1-Feldern (je volle Variantenzahl), ohne Mathe-Proben
  const samples = templateFieldsForPhase(1).flatMap((f) =>
    Array.from({ length: f.variants }, () => ({ fieldKey: f.key, valid: true })),
  );
  const p1 = computeCoverage(samples, 1);
  const p2 = computeCoverage(samples, 2);
  expect(p2.ratio).toBe(p1.ratio);
  expect(p2.ratio).toBe(1);
  expect(p2.missing).toEqual([]);
  expect(p2.usable).toBe(true);
  // Abdeckung je Set bleibt sichtbar
  const mathe = p2.sets.find((s) => s.set === "mathe");
  expect(mathe?.ratio).toBe(0);
  expect(mathe?.items.every((i) => i.status === "missing")).toBe(true);
});
