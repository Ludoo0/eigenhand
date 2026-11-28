export { createDemoLibrary, type DemoLibraryOptions } from "./demo.ts";
export {
  estimateFieldSize,
  type FieldSizeEstimate,
  fieldFits,
  fieldXHeightMm,
  fitFieldXHeight,
  MIN_FIELD_X_HEIGHT_MM,
} from "./fields.ts";
export { fieldBaselineLiftMm } from "./layout/rows.ts";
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
export {
  type DocumentLayoutInput,
  LAYOUT_FIELD_PATHS,
  type LayoutFieldPath,
  layoutFieldApplies,
  MIN_TEXT_AREA_MM,
  type ProfileStyle,
  type ResolvedLayout,
  type ResolveLayoutInput,
  resolveLayoutOptions,
} from "./resolve.ts";
export * from "./sample-types.ts";
export * from "./templates.ts";
export * from "./types.ts";
export { ENGINE_VERSION } from "./version.ts";
