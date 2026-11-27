import { describe, expect, test } from "bun:test";
import { cn } from "./utils";

describe("cn", () => {
  test("verbindet Klassen und ignoriert Falsy-Werte", () => {
    expect(cn("a", false, undefined, null, "b")).toBe("a b");
  });
  test("unterstützt Objekt- und Array-Syntax", () => {
    expect(cn(["a", { b: true, c: false }])).toBe("a b");
  });
  test("löst Tailwind-Konflikte zugunsten der letzten Klasse", () => {
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4");
  });
});
