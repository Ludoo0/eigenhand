import { describe, expect, test } from "bun:test";
import {
  ACCOUNT_LIMITS,
  AcceptInvitationResponse,
  AdminUser,
  CreateProfileBody,
  CurrentConsents,
  DataExportAccepted,
  DeletionBody,
  Export,
  endpoints,
  InvitationInfo,
  Me,
  PatchProfileBody,
  ProblemCode,
  ProblemDetails,
  problemStatus,
  problemType,
  REAUTH_REQUIRED_ENDPOINTS,
  SAMPLE_SET_KEYS,
  SampleSetKey,
  SessionList,
} from "../src/index.ts";

const uuid = "0190a8f0-7b3c-7d2e-8a41-3c5d6e7f8091";
const now = "2026-11-27T10:00:00.000Z";

describe("Händigkeit am Profil", () => {
  test("Default null, left/right erlaubt, anderes nicht", () => {
    expect(CreateProfileBody.parse({ displayName: "Mia" }).handedness).toBeNull();
    expect(CreateProfileBody.parse({ displayName: "Mia", handedness: "left" }).handedness).toBe(
      "left",
    );
    expect(PatchProfileBody.safeParse({ handedness: "both" }).success).toBe(false);
    expect(PatchProfileBody.parse({ handedness: null }).handedness).toBeNull();
  });
});

describe("Vorlagen-Sets", () => {
  test("mathe und griechisch sind gültige Set-Schlüssel", () => {
    expect(SAMPLE_SET_KEYS).toContain("mathe");
    expect(SampleSetKey.safeParse("griechisch").success).toBe(true);
    expect(SampleSetKey.safeParse("latein").success).toBe(false);
  });
});

describe("Export mit Warnungen", () => {
  const base = {
    id: uuid,
    documentId: uuid,
    requestedFormat: "goodnotes",
    format: "goodnotes",
    fallbackReason: null,
    libraryId: uuid,
    seed: 1,
    sizeBytes: 10,
    status: "ready",
    jobId: null,
    expiresAt: now,
    createdAt: now,
  };
  test("Defaults für Alt-Datensätze", () => {
    const e = Export.parse(base);
    expect(e.warnings).toEqual([]);
    expect(e.overflow).toBe(false);
    expect(e.documentRevision).toBeNull();
  });
  test("Warnung und Überlauf", () => {
    const e = Export.parse({
      ...base,
      overflow: true,
      documentRevision: 4,
      warnings: [{ code: "overflow", message: "Text ragt über Seite 2 hinaus", pageIndex: 1 }],
    });
    expect(e.warnings[0]?.pageIndex).toBe(1);
    expect(Export.safeParse({ ...base, warnings: [{ code: "x", message: "y" }] }).success).toBe(
      false,
    );
  });
});

describe("Konto (ein Nutzer, ein Konto), Sessions", () => {
  test("Me hat Defaults für isAdmin und freshUntil", () => {
    const me = Me.parse({
      userId: "u1",
      email: "a@b.de",
      displayName: "A",
      locale: "de",
      theme: "system",
      accountId: uuid,
      consents: [],
    });
    expect(me.isAdmin).toBe(false);
    expect(me.freshUntil).toBeNull();
  });
  test("Me hat keine Rolle mehr", () => {
    const me = Me.parse({
      userId: "u1",
      email: "a@b.de",
      displayName: "A",
      locale: "de",
      theme: "system",
      accountId: uuid,
      role: "owner",
      consents: [],
    });
    expect("role" in me).toBe(false);
  });
  test("Löschung wird mit der E-Mail bestätigt", () => {
    expect(DeletionBody.safeParse({ confirmEmail: "a@b.de" }).success).toBe(true);
    expect(DeletionBody.safeParse({ confirmEmail: "kein-mail" }).success).toBe(false);
    expect(DeletionBody.safeParse({ confirmName: "Name" }).success).toBe(false);
  });
  test("Einladung: Info ohne kind/accountName, Annahme nur ok", () => {
    const info = InvitationInfo.parse({
      email: null,
      emailLocked: false,
      expiresAt: now,
      kind: "member",
    });
    expect("kind" in info).toBe(false);
    expect(AcceptInvitationResponse.parse({ ok: true })).toEqual({ ok: true });
    expect(AcceptInvitationResponse.safeParse({ accountId: uuid }).success).toBe(false);
  });
  test("AdminUser mit Nutzungszahlen und Löschstatus", () => {
    const u = AdminUser.parse({
      id: "u1",
      email: "a@b.de",
      displayName: "A",
      passkeyCount: 1,
      activeSessions: 0,
      lastLoginAt: null,
      disabledAt: null,
      deletionRequestedAt: null,
      createdAt: now,
    });
    expect(u.profileCount).toBe(0);
    expect(u.storageBytes).toBe(0);
  });
  test("SessionList und CurrentConsents", () => {
    expect(
      SessionList.parse({
        items: [
          {
            id: "s1",
            createdAt: now,
            expiresAt: now,
            device: "Safari",
            ipHint: null,
            current: true,
          },
        ],
      }).items,
    ).toHaveLength(1);
    expect(
      CurrentConsents.parse({
        items: [
          { kind: "terms", version: "2026-11", required: true, perProfile: false, granted: false },
        ],
      }).items[0]?.version,
    ).toBe("2026-11");
  });
  test("Datenexport-Antwort enthält Job", () => {
    const job = {
      id: uuid,
      kind: "account.export",
      status: "queued",
      progress: null,
      resultRef: null,
      error: null,
    };
    const out = DataExportAccepted.parse({
      dataExport: {
        id: uuid,
        status: "queued",
        jobId: uuid,
        sizeBytes: null,
        downloadExpiresAt: null,
        deleteAt: null,
        createdAt: now,
      },
      job,
    });
    expect(out.job.kind).toBe("account.export");
  });
});

describe("Fehlercodes Wave 0", () => {
  test("reauth, quota, rate limit", () => {
    expect(ProblemCode.reauthRequired).toBe("auth.reauth_required");
    expect(problemStatus[ProblemCode.reauthRequired]).toBe(403);
    expect(problemStatus[ProblemCode.quotaExceeded]).toBe(422);
    expect(problemStatus[ProblemCode.rateLimited]).toBe(429);
  });
  test("429 mit retryAfterSeconds, 422 mit quota", () => {
    const rl = ProblemDetails.parse({
      type: problemType("rate_limited"),
      title: "Zu viele Anfragen",
      status: 429,
      code: "rate_limited",
      retryAfterSeconds: 30,
    });
    expect(rl.retryAfterSeconds).toBe(30);
    const q = ProblemDetails.parse({
      type: problemType("quota.exceeded"),
      title: "Kontingent erschöpft",
      status: 422,
      code: "quota.exceeded",
      quota: { resource: "profiles", used: 10, limit: 10 },
    });
    expect(q.quota?.resource).toBe("profiles");
  });
});

describe("Endpunkt-Tabelle Wave 0", () => {
  const has = (m: string, p: string) => endpoints.some((e) => e.method === m && e.path === p);
  test("neue Phase-4-Endpunkte vorhanden", () => {
    for (const [m, p] of [
      ["GET", "/api/v1/me/sessions"],
      ["DELETE", "/api/v1/me/sessions/:id"],
      ["GET", "/api/v1/account/consents/current"],
      ["GET", "/api/v1/account/data-export"],
      ["GET", "/api/v1/account/data-export/file"],
      ["GET", "/api/v1/account/deletion"],
      ["POST", "/api/v1/admin/invitations"],
      ["POST", "/api/v1/admin/users/:id/deletion"],
      ["DELETE", "/api/v1/admin/users/:id/deletion"],
      ["POST", "/api/v1/admin/users/:id/disable"],
      ["POST", "/api/v1/admin/users/:id/enable"],
    ] as const) {
      expect(has(m, p)).toBe(true);
    }
  });
  test("Mitglieder-, Konten- und Owner-Endpunkte sind entfernt", () => {
    expect(endpoints.some((e) => e.path.includes("/account/members"))).toBe(false);
    expect(endpoints.some((e) => e.path.includes("/account/invitations"))).toBe(false);
    expect(endpoints.some((e) => e.path.includes("/admin/accounts"))).toBe(false);
    expect(
      endpoints.some((e) => (e.auth as string) === "owner" || (e.auth as string) === "member"),
    ).toBe(false);
  });
  test("Reauth-Liste verweist nur auf existierende Endpunkte", () => {
    for (const r of REAUTH_REQUIRED_ENDPOINTS) {
      const [m, p] = r.split(" ") as [string, string];
      expect(has(m, p)).toBe(true);
    }
  });
  test("Karenzzeit und Frische sind konsistent mit Spec 09", () => {
    expect(ACCOUNT_LIMITS.deletionGraceDays).toBe(7);
    expect(ACCOUNT_LIMITS.freshAuthMinutes).toBe(10);
  });
});
