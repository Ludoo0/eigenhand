/** opencv.js (WASM) einmal pro Prozess initialisieren und warm halten (ADR-0018). */

export type Cv = any;

let cvPromise: Promise<Cv> | undefined;
let cvInstance: Cv | undefined;

async function load(): Promise<Cv> {
  const mod: Cv = await import("@techstark/opencv-js");
  let cv: Cv = mod.default ?? mod;
  if (cv instanceof Promise) cv = await cv;
  else if (!cv.Mat)
    await new Promise<void>((resolve) => {
      cv.onRuntimeInitialized = () => resolve();
    });
  cvInstance = cv;
  return cv;
}

/** Idempotent; mehrfaches Aufrufen lädt das WASM nur einmal. */
export async function initCv(): Promise<void> {
  cvPromise ??= load();
  await cvPromise;
}

/** opencv-Instanz (initialisiert bei Bedarf). */
export async function getCv(): Promise<Cv> {
  if (cvInstance) return cvInstance;
  cvPromise ??= load();
  return cvPromise;
}

/** Ruft `.delete()` auf allen Mats/Vektoren auf, Fehler werden ignoriert. */
export function release(...objs: ({ delete(): void } | null | undefined)[]): void {
  for (const o of objs) {
    try {
      o?.delete();
    } catch {
      /* already deleted */
    }
  }
}
