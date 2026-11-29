import { isValidEmail, normalizeCodeInput } from "@/features/account/logic";

/** Sperre vor erneutem Senden des Bestätigungscodes. */
export const RESEND_COOLDOWN_SECONDS = 30;

export interface InviteFormState {
  /** Einladung mit vorgegebener Adresse (kein Code nötig). */
  emailLocked: boolean;
  email: string;
  /** Adresse, an die zuletzt ein Code ging; `null` = noch keiner gesendet. */
  codeSentTo: string | null;
  code: string;
  acceptTerms: boolean;
  acceptPrivacy: boolean;
  adult: boolean;
}

export const normalizeEmail = (s: string): string => s.trim().toLowerCase();

export const isValidCode = (s: string): boolean => /^\d{6}$/.test(s);

/** Wurde für die aktuell eingegebene Adresse ein Code gesendet? Ändert man die Adresse, ist das false. */
export const codeSentForCurrentEmail = (s: InviteFormState): boolean =>
  s.codeSentTo !== null && s.codeSentTo === normalizeEmail(s.email);

export const canSendCode = (s: InviteFormState): boolean => !s.emailLocked && isValidEmail(s.email);

export function canSubmitInvite(s: InviteFormState): boolean {
  if (!isValidEmail(s.email)) return false;
  if (!(s.acceptTerms && s.acceptPrivacy && s.adult)) return false;
  if (s.emailLocked) return true;
  return codeSentForCurrentEmail(s) && isValidCode(normalizeCodeInput(s.code));
}

/** Verbleibende Sekunden der Sperre für „Code erneut senden“ (0 = frei). */
export function resendSecondsLeft(
  sentAt: number | null,
  now: number,
  cooldown = RESEND_COOLDOWN_SECONDS,
): number {
  if (sentAt === null) return 0;
  return Math.max(0, Math.ceil(cooldown - (now - sentAt) / 1000));
}

/** Body für `POST /api/auth/invitation/register`. */
export function buildRegisterBody(token: string, name: string, s: InviteFormState) {
  const displayName = name.trim();
  const code = normalizeCodeInput(s.code);
  return {
    token,
    email: s.email.trim(),
    ...(s.emailLocked ? {} : { code }),
    ...(displayName ? { displayName } : {}),
    acceptTerms: true as const,
    acceptPrivacy: true as const,
    adult: true as const,
  };
}
