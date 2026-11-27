import { expect, test } from "bun:test";
import { recordTargetFor } from "./record-target.ts";

test("Buchstaben gehen ins Basis-Set, Mathe-Zeichen ins Mathe-Set", () => {
  expect(recordTargetFor(["ä", "b"])).toEqual({ set: "basis", chars: "äb" });
  expect(recordTargetFor(["√", "≤"])).toEqual({ set: "mathe", chars: "√≤" });
  expect(recordTargetFor(["α"])).toEqual({ set: "griechisch", chars: "α" });
});

test("Gemischte Zeichen: das Set des ersten Zeichens gewinnt", () => {
  expect(recordTargetFor(["√", "ä"])).toEqual({ set: "mathe", chars: "√" });
  expect(recordTargetFor(["ä", "√"])).toEqual({ set: "basis", chars: "ä" });
});

test("Unbekannte Zeichen fallen auf Basis zurück", () => {
  expect(recordTargetFor(["☃"])).toEqual({ set: "basis", chars: "☃" });
});
