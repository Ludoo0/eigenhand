import type { Arg } from "../arg";
import type { errors as De } from "../de/errors";

export const errors: typeof De = {
  offlineShort: "No connection to the server.",
  offline: "No connection to the server. Check your network.",
  signInAgain: "Please sign in again.",
  forbidden: "You don’t have permission to do that.",
  notFound: "This does not exist (anymore).",
  conflict: "Something changed in the meantime. Reload and try again.",
  tooMany: "Too many requests. Wait a moment and try again.",
  server: "The server has a problem. Try again in a moment.",
  generic: "Something went wrong.",
  inSeconds: (n) => `in ${n} ${n === 1 ? "second" : "seconds"}`,
  inMinutes: (a: Arg) => `in ${a} minutes`,
  inHours: (a: Arg) => `in ${a} hours`,
  quotaReached: "Your account has reached its limit.",
  quotaReachedFor: (a: Arg, b: Arg, c: Arg) =>
    `Limit reached: ${a} (${b} of ${c}). Delete something you no longer need.`,
  tooManyRetry: (a: Arg) => `Too many requests. Try again ${a}.`,
  reauth: "Please confirm that it’s you first.",
  consentMissing: "This needs your consent first. You will find it under Settings.",
  invitationInvalid: "This invitation is invalid or has expired. Please ask for a new one.",
  alreadyMember: "This address already has access or an open invitation.",
  codeInvalidNew: "The code is wrong or has expired. Request a new one.",
  emailMismatch: "This invitation is for a different address.",
  exportInProgress: "A data export is already running. Wait until it is finished.",
  deletionPending: "A deletion request is already pending for this account.",
  downloadExpired: "The download has expired. Start a new export.",
  fileTooLarge: (a: Arg, b: Arg) =>
    `The file is too large. The limit is ${a} MB for a PDF and ${b} MB per photo.`,
  fileType: "This file type is not supported. Use a PDF or a photo (JPEG, PNG, WebP).",
  heic: "This photo is in HEIC format and could not be converted. Choose a JPEG or set the camera to “Most Compatible”.",
  tooManyPages: (a: Arg) => `The PDF has too many pages. The limit is ${a} pages.`,
  tooManyFiles: (a: Arg) =>
    `Too many files. You can upload up to ${a} photos or one PDF, but not both.`,
  tooManyPixels: (a: Arg) =>
    `The photo has too many pixels (more than ${a} megapixels). Make it smaller or take it at a lower resolution.`,
  unreadable: "The file cannot be read. Is it damaged or password-protected?",
  notPhoto: "Only photos can be straightened, not PDF files.",
  worksheetInUse: "This worksheet is still used by documents. Delete those documents first.",
  worksheetBusy: "The worksheet is being analyzed. Wait a moment and try again.",
  reauthCancelled: "Confirmation cancelled.",
};
