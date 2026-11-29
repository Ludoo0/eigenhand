import { describe, expect, test } from "bun:test";
import {
  buildRegisterBody,
  canSendCode,
  canSubmitInvite,
  codeSentForCurrentEmail,
  type InviteFormState,
  resendSecondsLeft,
} from "./invite-form";

const base: InviteFormState = {
  emailLocked: false,
  email: "a@example.org",
  codeSentTo: null,
  code: "",
  acceptTerms: true,
  acceptPrivacy: true,
  adult: true,
};

describe("Einladungsformular", () => {
  test("gesperrte Adresse: nur Häkchen nötig", () => {
    expect(canSubmitInvite({ ...base, emailLocked: true })).toBe(true);
    expect(canSubmitInvite({ ...base, emailLocked: true, adult: false })).toBe(false);
    expect(canSubmitInvite({ ...base, emailLocked: true, acceptTerms: false })).toBe(false);
    expect(canSubmitInvite({ ...base, emailLocked: true, acceptPrivacy: false })).toBe(false);
  });
  test("freie Adresse: Code gesendet und 6 Ziffern nötig", () => {
    expect(canSubmitInvite(base)).toBe(false);
    const sent = { ...base, codeSentTo: "a@example.org" };
    expect(canSubmitInvite({ ...sent, code: "12345" })).toBe(false);
    expect(canSubmitInvite({ ...sent, code: "123456" })).toBe(true);
    expect(canSubmitInvite({ ...sent, code: "123 456" })).toBe(true);
  });
  test("andere Adresse setzt den Code-Zustand zurück", () => {
    const s = { ...base, codeSentTo: "a@example.org", code: "123456" };
    expect(codeSentForCurrentEmail(s)).toBe(true);
    expect(codeSentForCurrentEmail({ ...s, email: " A@Example.org " })).toBe(true);
    expect(codeSentForCurrentEmail({ ...s, email: "b@example.org" })).toBe(false);
    expect(canSubmitInvite({ ...s, email: "b@example.org" })).toBe(false);
  });
  test("Code senden braucht gültige Adresse, nie bei gesperrter", () => {
    expect(canSendCode(base)).toBe(true);
    expect(canSendCode({ ...base, email: "kaputt" })).toBe(false);
    expect(canSendCode({ ...base, emailLocked: true })).toBe(false);
  });
  test("Sperre vor erneutem Senden", () => {
    expect(resendSecondsLeft(null, 1000)).toBe(0);
    expect(resendSecondsLeft(0, 1000)).toBe(29);
    expect(resendSecondsLeft(0, 30_000)).toBe(0);
    expect(resendSecondsLeft(0, 60_000)).toBe(0);
  });
  test("Body: Code nur bei freier Adresse, Name nur wenn gesetzt", () => {
    const free = buildRegisterBody("tok", "  ", { ...base, code: "123 456" });
    expect(free).toEqual({
      token: "tok",
      email: "a@example.org",
      code: "123456",
      acceptTerms: true,
      acceptPrivacy: true,
      adult: true,
    });
    const locked = buildRegisterBody("tok", " Mia ", { ...base, emailLocked: true, code: "" });
    expect("code" in locked).toBe(false);
    expect(locked.displayName).toBe("Mia");
  });
});
