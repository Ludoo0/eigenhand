import { describe, expect, test } from "bun:test";
import {
  endpoints,
  InvitationEmailCodeBody,
  InvitationEmailCodeResponse,
  InvitationInfo,
  InvitationRegisterBody,
  InvitationRegisterResponse,
  ProblemCode,
  paths,
  problemStatus,
} from "../src/index.ts";

const token = "a".repeat(32);
const now = "2026-11-27T10:00:00.000Z";
const validRegister = {
  token,
  email: "a@b.de",
  acceptTerms: true,
  acceptPrivacy: true,
  adult: true,
};

describe("Einladung ohne Anmeldung", () => {
  test("InvitationInfo: emailLocked ist Pflicht", () => {
    expect(InvitationInfo.safeParse({ email: null, expiresAt: now }).success).toBe(false);
    expect(
      InvitationInfo.safeParse({ email: "a@b.de", emailLocked: true, expiresAt: now }).success,
    ).toBe(true);
  });
  test("EmailCodeBody: Token- und E-Mail-Regeln", () => {
    expect(InvitationEmailCodeBody.safeParse({ token, email: "a@b.de" }).success).toBe(true);
    expect(InvitationEmailCodeBody.safeParse({ token: "kurz", email: "a@b.de" }).success).toBe(
      false,
    );
    expect(InvitationEmailCodeBody.safeParse({ token, email: "keine-mail" }).success).toBe(false);
    expect(InvitationEmailCodeResponse.safeParse({ ok: true, expiresAt: now }).success).toBe(true);
    expect(InvitationEmailCodeResponse.safeParse({ ok: true }).success).toBe(false);
  });
  test("RegisterBody: Code genau 6 Ziffern, optional", () => {
    expect(InvitationRegisterBody.safeParse(validRegister).success).toBe(true);
    expect(InvitationRegisterBody.safeParse({ ...validRegister, code: "123456" }).success).toBe(
      true,
    );
    for (const code of ["12345", "1234567", "12345a", ""]) {
      expect(InvitationRegisterBody.safeParse({ ...validRegister, code }).success).toBe(false);
    }
  });
  test("RegisterBody: Häkchen müssen true sein", () => {
    for (const key of ["acceptTerms", "acceptPrivacy", "adult"]) {
      expect(InvitationRegisterBody.safeParse({ ...validRegister, [key]: false }).success).toBe(
        false,
      );
      const { [key]: _omit, ...rest } = validRegister as Record<string, unknown>;
      expect(InvitationRegisterBody.safeParse(rest).success).toBe(false);
    }
  });
  test("RegisterBody: displayName getrimmt, 1..60", () => {
    expect(
      InvitationRegisterBody.parse({ ...validRegister, displayName: "  Mia " }).displayName,
    ).toBe("Mia");
    expect(InvitationRegisterBody.safeParse({ ...validRegister, displayName: "   " }).success).toBe(
      false,
    );
    expect(
      InvitationRegisterBody.safeParse({ ...validRegister, displayName: "x".repeat(61) }).success,
    ).toBe(false);
  });
  test("RegisterResponse, Pfade, Endpunkte, ProblemCodes", () => {
    expect(InvitationRegisterResponse.safeParse({ ok: true }).success).toBe(true);
    expect(InvitationRegisterResponse.safeParse({ ok: false }).success).toBe(false);
    expect(paths.auth.invitationEmailCode).toBe("/api/auth/invitation/email-code");
    expect(paths.auth.invitationRegister).toBe("/api/auth/invitation/register");
    for (const p of [paths.auth.invitationEmailCode, paths.auth.invitationRegister]) {
      const e = endpoints.find((x) => x.path === p);
      expect(e?.method).toBe("POST");
      expect(e?.auth).toBe("none");
    }
    expect(problemStatus[ProblemCode.invitationCodeInvalid]).toBe(400);
    expect(problemStatus[ProblemCode.invitationEmailMismatch]).toBe(400);
  });
});
