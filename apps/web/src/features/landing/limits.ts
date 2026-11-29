/** Leichtgewichtige Demo-Grenzen (ohne Engine-Import, damit sie in den Haupt-Chunk dürfen). */
export const DEMO_DEFAULT_MAX_CHARS = 600;
export const DEMO_MIN_CHARS = 100;
export const DEMO_MAX_CHARS_LIMIT = 2000;

/** Liest `demoMaxChars` aus einem Attribut/Env-Wert; ungültig -> Standard, sonst auf 100–2000 begrenzt. */
export function parseMaxChars(raw: string | number | null | undefined): number {
  const n = typeof raw === "number" ? raw : Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(n)) return DEMO_DEFAULT_MAX_CHARS;
  return Math.min(DEMO_MAX_CHARS_LIMIT, Math.max(DEMO_MIN_CHARS, Math.trunc(n)));
}
