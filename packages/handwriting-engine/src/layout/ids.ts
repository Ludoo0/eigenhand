/** Deterministische IDs (ADR-0008): kein Zufall, nur Hash aus Seed + Schlüssel. */
import { hashString } from "@gng/ink-core";

/**
 * RFC-4122-förmige UUID (Version 4, Variante 8–b) aus Seed und Schlüssel.
 * Erfüllt `z.string().uuid()` von zod 4 (Versions- und Varianten-Nibble werden gesetzt).
 */
export function deterministicUuid(seed: number, key: string): string {
  let hex = "";
  for (let i = 0; i < 4; i++)
    hex += hashString(`${seed >>> 0}|${key}|${i}`)
      .toString(16)
      .padStart(8, "0");
  const variant = "89ab"[Number.parseInt(hex.charAt(16), 16) & 3] as string;
  const h = `${hex.slice(0, 12)}4${hex.slice(13, 16)}${variant}${hex.slice(17, 32)}`;
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}
