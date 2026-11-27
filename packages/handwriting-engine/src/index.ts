export { createDemoLibrary, type DemoLibraryOptions } from "./demo.ts";
export { layout } from "./layout.ts";
export { buildLibrary, computeCoverage } from "./library.ts";
export { isMathSupportLoaded, loadMathSupport } from "./math/support.ts";
export {
  computeProfileMetrics,
  estimateStrokeWidthMm,
  type ProfileMetrics,
  profileMetricsToParams,
} from "./metrics.ts";
export { normalizeSample } from "./normalize.ts";
export * from "./sample-types.ts";
export * from "./templates.ts";
export * from "./types.ts";
export { ENGINE_VERSION } from "./version.ts";
