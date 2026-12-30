import { ProblemCode, type ProblemDetails, UPLOAD_LIMITS } from "@gng/api-contract";
import { fmtDecimal, tx } from "@/i18n";

const RESOURCE_LABEL: Record<string, string> = {
  profiles: tx.common.profiles,
  documents: tx.common.documents,
  storageBytes: tx.common.storage,
};

const fmtBytes = (n: number): string => {
  if (n >= 1024 ** 3) return `${fmtDecimal(n / 1024 ** 3)} GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / 1024 ** 2)} MB`;
  return `${Math.round(n / 1024)} KB`;
};

/** "in 45 Sekunden" / "in 3 Minuten" / "in 2 Stunden" */
export function formatWait(seconds: number): string {
  if (seconds < 90) return tx.errors.inSeconds(Math.max(1, Math.round(seconds)));
  if (seconds < 5400) return tx.errors.inMinutes(Math.round(seconds / 60));
  return tx.errors.inHours(Math.round(seconds / 3600));
}

/**
 * Verständliche Meldung für Fehlercodes der Phase 4 (Kontingent, Rate Limit, Konto gesperrt …).
 * `null`, wenn der Code hier nicht behandelt wird (dann greift die allgemeine Statusmeldung).
 */
export function problemMessage(p: ProblemDetails | null): string | null {
  if (!p) return null;
  switch (p.code) {
    case ProblemCode.quotaExceeded: {
      const q = p.quota;
      if (!q) return tx.errors.quotaReached;
      const label = RESOURCE_LABEL[q.resource] ?? q.resource;
      const [used, limit] =
        q.resource === "storageBytes" ? [fmtBytes(q.used), fmtBytes(q.limit)] : [q.used, q.limit];
      return tx.errors.quotaReachedFor(label, used, limit);
    }
    case ProblemCode.rateLimited:
      return p.retryAfterSeconds
        ? tx.errors.tooManyRetry(formatWait(p.retryAfterSeconds))
        : tx.errors.tooMany;
    case ProblemCode.accountDisabled:
      return tx.account.suspended;
    case ProblemCode.reauthRequired:
      return tx.errors.reauth;
    case ProblemCode.consentRequired:
      return tx.errors.consentMissing;
    case ProblemCode.invitationInvalid:
      return tx.errors.invitationInvalid;
    case ProblemCode.invitationAlreadyMember:
      return tx.errors.alreadyMember;
    case ProblemCode.invitationCodeInvalid:
      return tx.errors.codeInvalidNew;
    case ProblemCode.invitationEmailMismatch:
      return tx.errors.emailMismatch;
    case ProblemCode.dataExportInProgress:
      return tx.errors.exportInProgress;
    case ProblemCode.deletionPending:
      return tx.errors.deletionPending;
    case ProblemCode.exportExpired:
      return tx.errors.downloadExpired;
    case ProblemCode.payloadTooLarge:
      return tx.errors.fileTooLarge(
        Math.round(UPLOAD_LIMITS.pdf.maxBytes / 1024 ** 2),
        Math.round(UPLOAD_LIMITS.image.maxBytes / 1024 ** 2),
      );
    case ProblemCode.unsupportedMediaType:
      return tx.errors.fileType;
    case ProblemCode.uploadHeicUnsupported:
      return tx.errors.heic;
    case ProblemCode.uploadTooManyPages:
      return tx.errors.tooManyPages(UPLOAD_LIMITS.pdf.maxPages);
    case ProblemCode.uploadTooManyFiles:
      return tx.errors.tooManyFiles(UPLOAD_LIMITS.maxImagesPerUpload);
    case ProblemCode.uploadTooManyPixels:
      return tx.errors.tooManyPixels(UPLOAD_LIMITS.image.maxPixels / 1_000_000);
    case ProblemCode.uploadUnreadable:
      return tx.errors.unreadable;
    case ProblemCode.worksheetNotPhoto:
      return tx.errors.notPhoto;
    case ProblemCode.worksheetInUse:
      return tx.errors.worksheetInUse;
    case ProblemCode.worksheetBusy:
      return tx.errors.worksheetBusy;
    default:
      return null;
  }
}
