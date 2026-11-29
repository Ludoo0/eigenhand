import { z } from "zod";

/** Stabile, maschinenlesbare Fehlercodes (Spec 07 §5). */
export const ProblemCode = {
  validationFailed: "validation_failed",
  unauthenticated: "auth.unauthenticated",
  forbidden: "auth.forbidden",
  notFound: "not_found",
  documentRevisionConflict: "document.revision_conflict",
  sessionNotOpen: "session.not_open",
  sessionEmpty: "session.empty",
  exportNotReady: "export.not_ready",
  exportExpired: "export.expired",
  documentLastPage: "document.last_page",
  invitationAlreadyMember: "invitation.already_member",
  payloadTooLarge: "upload.too_large",
  unsupportedMediaType: "upload.unsupported_type",
  /** HEIC/HEIF (ftypheic, ftypheix, ftypmif1, ftyphevc): Server lehnt ab (415), der Browser wandelt vorher in JPEG um */
  uploadHeicUnsupported: "upload.heic_unsupported",
  /** PDF mit mehr als UPLOAD_LIMITS.pdf.maxPages Seiten (422) */
  uploadTooManyPages: "upload.too_many_pages",
  /** Mehr als UPLOAD_LIMITS.maxImagesPerUpload Fotos oder PDF und Bilder gemischt (422) */
  uploadTooManyFiles: "upload.too_many_files",
  /** Bild über UPLOAD_LIMITS.image.maxPixels (422) */
  uploadTooManyPixels: "upload.too_many_pixels",
  /** Datei lässt sich nicht lesen (beschädigt, verschlüsseltes PDF) (422) */
  uploadUnreadable: "upload.unreadable",
  /** Entzerren nur für Foto-Arbeitsblätter, nicht für PDF (422) */
  worksheetNotPhoto: "worksheet.not_photo",
  /** Arbeitsblatt wird noch von einem Dokument verwendet (409) */
  worksheetInUse: "worksheet.in_use",
  /** Rectify/Analyze während einer laufenden Analyse (409) */
  worksheetBusy: "worksheet.busy",
  exportNoGlyphs: "export.no_glyphs",
  exportDisabled: "export.disabled",
  quotaExceeded: "quota.exceeded",
  rateLimited: "rate_limited",
  maintenance: "maintenance",
  invitationInvalid: "invitation.invalid",
  inviteRequired: "auth.invite_required",
  /** Code falsch, abgelaufen oder verbraucht (400) */
  invitationCodeInvalid: "invitation.code_invalid",
  /** Adresse passt nicht zur vorgegebenen Adresse der Einladung (400) */
  invitationEmailMismatch: "invitation.email_mismatch",
  adminSelfAction: "admin.self_action",
  loginCodeInvalid: "auth.login_code_invalid",
  reauthRequired: "auth.reauth_required",
  consentRequired: "consent.required",
  accountDisabled: "account.disabled",
  dataExportInProgress: "data_export.in_progress",
  deletionPending: "account.deletion_pending",
  internal: "internal",
} as const;
export type ProblemCode = (typeof ProblemCode)[keyof typeof ProblemCode];

export const PROBLEM_TYPE_BASE = "https://gng.invalid/problems/";

/** Baut die type-URI zu einem Code. */
export const problemType = (code: string): string => `${PROBLEM_TYPE_BASE}${code}`;

export const ProblemFieldError = z.object({
  path: z.string(),
  message: z.string(),
});
export type ProblemFieldError = z.infer<typeof ProblemFieldError>;

/** RFC 9457 Problem Details (application/problem+json). */
export const ProblemDetails = z.object({
  type: z.string().startsWith(PROBLEM_TYPE_BASE),
  title: z.string().min(1),
  status: z.number().int().min(400).max(599),
  code: z.string().min(1),
  detail: z.string().optional(),
  /** Request-ID */
  instance: z.string().optional(),
  errors: z.array(ProblemFieldError).optional(),
  /** rate_limited (429): Sekunden bis zum nächsten Versuch; gleich dem Header Retry-After. */
  retryAfterSeconds: z.number().int().positive().optional(),
  /** quota.exceeded (422): betroffene Ressource mit Stand und Limit. */
  quota: z
    .object({
      resource: z.enum(["profiles", "documents", "storageBytes"]),
      used: z.number().int().nonnegative(),
      limit: z.number().int().nonnegative(),
    })
    .optional(),
  /** consent.required (422): Einwilligungen, die erteilt werden müssen. */
  requiredConsents: z.array(z.string()).optional(),
});
export type ProblemDetails = z.infer<typeof ProblemDetails>;

/** Standard-Statuscode je Code. */
export const problemStatus: Record<ProblemCode, number> = {
  [ProblemCode.validationFailed]: 400,
  [ProblemCode.unauthenticated]: 401,
  [ProblemCode.forbidden]: 403,
  [ProblemCode.notFound]: 404,
  [ProblemCode.documentRevisionConflict]: 409,
  [ProblemCode.sessionNotOpen]: 409,
  [ProblemCode.sessionEmpty]: 422,
  [ProblemCode.exportNotReady]: 409,
  [ProblemCode.exportExpired]: 410,
  [ProblemCode.documentLastPage]: 422,
  [ProblemCode.invitationAlreadyMember]: 409,
  [ProblemCode.payloadTooLarge]: 413,
  [ProblemCode.unsupportedMediaType]: 415,
  [ProblemCode.uploadHeicUnsupported]: 415,
  [ProblemCode.uploadTooManyPages]: 422,
  [ProblemCode.uploadTooManyFiles]: 422,
  [ProblemCode.uploadTooManyPixels]: 422,
  [ProblemCode.uploadUnreadable]: 422,
  [ProblemCode.worksheetNotPhoto]: 422,
  [ProblemCode.worksheetInUse]: 409,
  [ProblemCode.worksheetBusy]: 409,
  [ProblemCode.exportNoGlyphs]: 422,
  [ProblemCode.exportDisabled]: 503,
  [ProblemCode.quotaExceeded]: 422,
  [ProblemCode.rateLimited]: 429,
  [ProblemCode.maintenance]: 503,
  [ProblemCode.invitationInvalid]: 404,
  [ProblemCode.inviteRequired]: 403,
  [ProblemCode.invitationCodeInvalid]: 400,
  [ProblemCode.invitationEmailMismatch]: 400,
  [ProblemCode.adminSelfAction]: 403,
  [ProblemCode.loginCodeInvalid]: 400,
  [ProblemCode.reauthRequired]: 403,
  [ProblemCode.consentRequired]: 422,
  [ProblemCode.accountDisabled]: 403,
  [ProblemCode.dataExportInProgress]: 409,
  [ProblemCode.deletionPending]: 409,
  [ProblemCode.internal]: 500,
};
