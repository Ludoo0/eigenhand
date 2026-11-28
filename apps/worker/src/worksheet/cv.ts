/**
 * Schmale Adapter-Schicht zu `@gng/worksheet` (ADR-0018). Die Handler hängen nur an diesem Interface;
 * Tests setzen eine Attrappe, der Worker lädt das Paket (und damit opencv/pdfjs) erst bei Bedarf.
 */
import type {
  AnalyzeOptions,
  CornerSuggestion,
  Corners,
  ImagePage,
  NormalizedPdf,
  NormalizedPhotos,
  NormalizePhotosOptions,
  PageAnalysis,
  RasterImage,
  RasterizeOptions,
  RectifiedImage,
  RectifyOptions,
} from "@gng/worksheet";

export interface WorksheetCv {
  /** opencv einmal pro Prozess initialisieren (idempotent) */
  init(): Promise<void>;
  normalizePdf(bytes: Uint8Array, opts?: { maxPages?: number }): Promise<NormalizedPdf>;
  normalizePhotos(
    images: readonly Uint8Array[],
    opts?: NormalizePhotosOptions,
  ): Promise<NormalizedPhotos>;
  imagesToPdf(pages: readonly ImagePage[]): Promise<Uint8Array>;
  rasterizePage(pdf: Uint8Array, pageIndex: number, opts?: RasterizeOptions): Promise<RasterImage>;
  suggestCorners(image: Uint8Array): Promise<CornerSuggestion>;
  rectify(image: Uint8Array, corners: Corners, opts?: RectifyOptions): Promise<RectifiedImage>;
  analyzePage(pdf: Uint8Array, pageIndex: number, opts?: AnalyzeOptions): Promise<PageAnalysis>;
  /** Threads beenden (Prozessende) */
  close?(): void;
}

export interface RealCvOptions {
  /** Anzahl Worker-Threads (= WORKSHEET_CONCURRENCY, 1–2) */
  threads?: number;
  /** Hartes Zeitlimit je Aufruf (Standard 60 s, ADR-0018) */
  timeoutMs?: number;
}

/**
 * Echte Implementierung: lädt `@gng/worksheet` lazy (nur im Worksheet-Worker nötig). Rechenintensive Aufrufe
 * laufen in abbrechbaren Threads (`createWorksheetThread`): bei Timeout wird der Thread beendet und neu gestartet.
 * Jeder Aufruf geht an den Thread mit den wenigsten laufenden Aufrufen (ein Thread arbeitet seriell).
 */
export function createRealCv(opts: RealCvOptions = {}): WorksheetCv {
  const timeoutMs = opts.timeoutMs ?? 55_000; // knapp unter dem 60-s-Limit der Handler
  const count = Math.max(1, opts.threads ?? 1);
  let mod: Promise<typeof import("@gng/worksheet")> | undefined;
  const m = () => {
    mod ??= import("@gng/worksheet");
    return mod;
  };
  type Thread = ReturnType<typeof import("@gng/worksheet")["createWorksheetThread"]>;
  let pool: { thread: Thread; busy: number }[] | undefined;
  const getPool = async () => {
    if (!pool) {
      const { createWorksheetThread } = await m();
      pool = Array.from({ length: count }, () => ({
        thread: createWorksheetThread({ timeoutMs }),
        busy: 0,
      }));
    }
    return pool;
  };
  async function run<T>(fn: (t: Thread) => Promise<T>): Promise<T> {
    const slot = [...(await getPool())].sort((a, b) => a.busy - b.busy)[0];
    if (!slot) throw new Error("kein Worksheet-Thread");
    slot.busy++;
    try {
      return await fn(slot.thread);
    } finally {
      slot.busy--;
    }
  }
  return {
    init: async () => {
      await Promise.all((await getPool()).map((s) => s.thread.warmUp()));
    },
    normalizePdf: (b, o) => run((t) => t.normalizePdf(b, o, { timeoutMs })),
    normalizePhotos: (i, o) =>
      run((t) => t.normalizePhotos(i, o, { timeoutMs: timeoutMs * Math.max(1, i.length) })),
    imagesToPdf: async (p) => (await m()).imagesToPdf(p),
    rasterizePage: (p, i, o) => run((t) => t.rasterizePage(p, i, o, { timeoutMs })),
    suggestCorners: (i) => run((t) => t.suggestCorners(i, { timeoutMs })),
    rectify: (i, c, o) => run((t) => t.rectify(i, c, o, { timeoutMs })),
    analyzePage: (p, i, o) => run((t) => t.analyzePage(p, i, o, { timeoutMs })),
    close: () => {
      for (const s of pool ?? []) s.thread.terminate();
      pool = undefined;
    },
  };
}
