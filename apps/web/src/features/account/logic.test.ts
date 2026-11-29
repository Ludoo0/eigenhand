import { describe, expect, test } from "bun:test";
import type { ConsentVersion } from "@gng/api-contract";
import {
  adminUserStatus,
  consentGranted,
  daysLeft,
  deletionEmailMatches,
  exportIsBusy,
  formatBytes,
  inviteTokenFromPath,
  isValidEmail,
  matchesSearch,
  missingRequiredConsents,
  normalizeCodeInput,
} from "./logic";
import { quotaRows } from "./quota";

describe("Admin-Hilfen", () => {
  test("Status, Suche, Bytes, Code-Eingabe", () => {
    expect(adminUserStatus({ disabledAt: null, deletionRequestedAt: null })).toBe("active");
    expect(adminUserStatus({ disabledAt: "x", deletionRequestedAt: null })).toBe("disabled");
    expect(adminUserStatus({ disabledAt: "x", deletionRequestedAt: "y" })).toBe("deletion");
    expect(matchesSearch("anna fam", "Anna Beispiel", "familie@x.de")).toBe(true);
    expect(matchesSearch("bert", "Anna Beispiel")).toBe(false);
    expect(matchesSearch("", "x")).toBe(true);
    expect(formatBytes(512)).toBe("1 KB");
    expect(formatBytes(5 * 1024 ** 2)).toBe("5 MB");
    expect(normalizeCodeInput(" abcd-ef2g ")).toBe("ABCDEF2G");
  });
});

describe("consents", () => {
  const items: ConsentVersion[] = [
    { kind: "terms", version: "1", required: true, perProfile: false, granted: false },
    { kind: "privacy", version: "1", required: true, perProfile: false, granted: true },
    {
      kind: "handwriting_storage",
      version: "1",
      required: true,
      perProfile: true,
      granted: false,
    },
    { kind: "research_use", version: "1", required: false, perProfile: false, granted: false },
  ];
  test("fehlend sind nur erforderliche, kontoweite, nicht erteilte", () => {
    expect(missingRequiredConsents(items).map((c) => c.kind)).toEqual(["terms"]);
  });
  test("consentGranted nimmt den jüngsten Eintrag je Art und Profil", () => {
    const s = [
      {
        kind: "handwriting_storage",
        version: "1",
        granted: true,
        profileId: "p1",
        createdAt: "2026-01-01T00:00:00Z",
      },
      {
        kind: "handwriting_storage",
        version: "1",
        granted: false,
        profileId: "p1",
        createdAt: "2026-02-01T00:00:00Z",
      },
      {
        kind: "handwriting_storage",
        version: "1",
        granted: true,
        profileId: "p2",
        createdAt: "2026-01-01T00:00:00Z",
      },
    ] as never;
    expect(consentGranted(s, "handwriting_storage", "p1")).toBe(false);
    expect(consentGranted(s, "handwriting_storage", "p2")).toBe(true);
    expect(consentGranted(s, "terms", null)).toBe(false);
  });
});

describe("Hilfsfunktionen", () => {
  test("Einladungstoken aus dem Pfad", () => {
    expect(inviteTokenFromPath("/invitations/abcdefghijklmnop1234")).toBe("abcdefghijklmnop1234");
    expect(inviteTokenFromPath("/invitations/kurz")).toBeNull();
    expect(inviteTokenFromPath("/settings")).toBeNull();
  });
  test("daysLeft rundet auf und ist nie negativ", () => {
    const now = new Date("2026-01-01T12:00:00Z");
    expect(daysLeft("2026-01-08T00:00:00Z", now)).toBe(7);
    expect(daysLeft("2025-12-01T00:00:00Z", now)).toBe(0);
  });
  test("exportIsBusy", () => {
    expect(exportIsBusy("queued")).toBe(true);
    expect(exportIsBusy("running")).toBe(true);
    expect(exportIsBusy("ready")).toBe(false);
    expect(exportIsBusy(undefined)).toBe(false);
  });
  test("isValidEmail", () => {
    expect(isValidEmail(" a@b.de ")).toBe(true);
    expect(isValidEmail("a@b")).toBe(false);
  });
});

describe("quotaRows", () => {
  const u = (used: number, limit: number) => ({ used, limit });
  test("Prozent, Speicher-Format, nur drei Zeilen", () => {
    const base = {
      profiles: u(5, 10),
      documents: u(0, 2000),
      storageBytes: u(1024 ** 3, 2 * 1024 ** 3),
    };
    const rows = quotaRows(base);
    expect(rows.map((r) => r.key)).toEqual(["profiles", "documents", "storageBytes"]);
    expect(rows[0]?.percent).toBe(50);
    expect(rows[2]?.text).toBe("1,0 GB von 2,0 GB");
  });
});

describe("deletionEmailMatches", () => {
  test("vergleicht die eigene E-Mail ohne Groß/Klein und Randleerzeichen", () => {
    expect(deletionEmailMatches(" Anna@Example.de ", "anna@example.de")).toBe(true);
    expect(deletionEmailMatches("anna@example.de", "anna@example.de")).toBe(true);
  });
  test("andere Adresse oder Kontoname passt nicht", () => {
    expect(deletionEmailMatches("bert@example.de", "anna@example.de")).toBe(false);
    expect(deletionEmailMatches("Anna", "anna@example.de")).toBe(false);
  });
  test("ohne bekannte Adresse (noch nicht geladen) passt nichts, auch nicht leer", () => {
    expect(deletionEmailMatches("", "")).toBe(false);
    expect(deletionEmailMatches("", null)).toBe(false);
    expect(deletionEmailMatches("x@y.de", undefined)).toBe(false);
  });
});
