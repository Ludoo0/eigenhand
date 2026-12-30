import type { Arg } from "../arg";
import type { exporting as De } from "../de/exporting";

export const exporting: typeof De = {
  failed: "The export did not work. Please try again.",
  shareFailed: "Sharing did not work. Download the file instead.",
  title: "Export",
  intro: "Choose a format and name the file.",
  format: "Format",
  goodnotes: "Goodnotes (recommended)",
  goodnotesHint: "Strokes stay editable",
  pdfHint: "For viewing and printing",
  filename: "File name",
  stepActive: " (in progress)",
  ready: "Done! Your file is ready.",
  notes: "Notes on this export",
  pagePrefix: (a: Arg) => `Page ${a}: `,
  toField: "Go to field",
  asPdf: "Exported as PDF – the strokes are not editable.",
  hideDetails: "Hide details",
  showDetails: "Show details",
  share: "Share / open in Goodnotes",
  download: "Download",
  start: "Start export",
  noGlyphs: "Your handwriting has no characters for this text yet. Write samples first.",
  disabled: "Export is currently turned off. Try again later.",
  stepRender: "Rendering",
  stepPackage: "Packaging",
  stepValidate: "Checking",
  stepDone: " (done)",
  fallbackNotice:
    "The file was created as a PDF because the Goodnotes export is not available right now. The handwriting in it cannot be edited as pen strokes.",
};
