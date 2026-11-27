/**
 * Lazy-Laden der Mathe-Unterstützung (MathJax). Texte ohne Mathe tragen MathJax nicht im
 * Startbundle: `loadMathSupport()` lädt den Chunk per dynamischem Import.
 *
 * Determinismus (ADR-0008): Vorschau (Browser) und Export (Worker) müssen vor `layout()` beide
 * `await loadMathSupport()` aufrufen, wenn der Text Mathe enthält. Ohne geladene Unterstützung
 * setzt `layout()` Formeln als Text und warnt (`unsupported_tex`) – das Ergebnis unterscheidet
 * sich dann. Empfehlung: im Worker beim Start immer laden.
 */
import type { MathBox, MathConverter } from "./types.ts";

let converter: MathConverter | null = null;
let loading: Promise<void> | null = null;
const cache = new Map<string, MathBox | Error>();
const CACHE_MAX = 2000;

/** Lädt MathJax (einmalig, idempotent). */
export function loadMathSupport(): Promise<void> {
  if (converter) return Promise.resolve();
  if (!loading) {
    loading = import("./mathjax.ts").then((m) => {
      converter = m.createMathJaxConverter();
    });
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

export function isMathSupportLoaded(): boolean {
  return converter !== null;
}

/** Setzt TeX (gecacht). `null` = Unterstützung nicht geladen; Error = TeX-Fehler. */
export function convertTex(tex: string, display: boolean): MathBox | Error | null {
  if (!converter) return null;
  const key = `${display ? "D" : "T"}${tex}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let res: MathBox | Error;
  // Steuerzeichen (z. B. `\f` aus "\frac" in einem JS-String) bringen MathJax 3.2.1 zum Absturz
  // („null is not an object (evaluating 'range[4]')“) → vorher abfangen.
  const ctrl = /[\u0000-\u0008\u000b-\u001f]/.exec(tex);
  if (ctrl) {
    const cp = ctrl[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, "0");
    res = new Error(`Steuerzeichen U+${cp} in der Formel (Backslash verloren?)`);
  } else {
    try {
      res = converter(tex, display);
    } catch (e) {
      // TeX-Fehler (MathJax-TexError: kein Error-Objekt, aber `id` + `message`) behalten ihre
      // Meldung, interne Fehler werden neutral gemeldet.
      const te = e as { id?: unknown; message?: unknown } | null;
      res =
        te && typeof te.id === "string" && typeof te.message === "string"
          ? new Error(te.message)
          : new Error("Formel konnte nicht gesetzt werden (interner MathJax-Fehler)");
    }
  }
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, res);
  return res;
}
