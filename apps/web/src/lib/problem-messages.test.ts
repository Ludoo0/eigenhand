import { afterEach, describe, expect, test } from "bun:test";
import { ApiError, api, errorMessage } from "./api";
import { onApiProblem } from "./problem-bus";
import { formatWait, problemMessage } from "./problem-messages";

const problem = (code: string, extra: Record<string, unknown> = {}, status = 422) => ({
  type: `https://gng.invalid/problems/${code}`,
  title: "Titel",
  status,
  code,
  ...extra,
});

describe("problemMessage", () => {
  test("quota.exceeded nennt Ressource, Stand und Limit", () => {
    const m = problemMessage(
      problem("quota.exceeded", { quota: { resource: "profiles", used: 10, limit: 10 } }),
    );
    expect(m).toContain("Profile");
    expect(m).toContain("10 von 10");
  });
  test("quota.exceeded für Speicher in GB/MB", () => {
    const m = problemMessage(
      problem("quota.exceeded", {
        quota: { resource: "storageBytes", used: 2 * 1024 ** 3, limit: 2 * 1024 ** 3 },
      }),
    );
    expect(m).toContain("2,0 GB von 2,0 GB");
  });
  test("rate_limited nennt die Wartezeit", () => {
    expect(problemMessage(problem("rate_limited", { retryAfterSeconds: 45 }, 429))).toContain(
      "in 45 Sekunden",
    );
    expect(problemMessage(problem("rate_limited", { retryAfterSeconds: 600 }, 429))).toContain(
      "in 10 Minuten",
    );
    expect(problemMessage(problem("rate_limited", {}, 429))).toContain("Warte kurz");
  });
  test("weitere Codes", () => {
    expect(problemMessage(problem("account.disabled", {}, 403))).toContain("gesperrt");
    expect(problemMessage(problem("invitation.invalid", {}, 404))).toContain("abgelaufen");
    expect(problemMessage(problem("invitation.code_invalid", {}, 400))).toContain("Code");
    expect(problemMessage(problem("invitation.email_mismatch", {}, 400))).toContain(
      "andere Adresse",
    );
    expect(problemMessage(problem("data_export.in_progress", {}, 409))).toContain("läuft bereits");
  });
  test("unbekannte Codes und fehlendes Problem ergeben null", () => {
    expect(problemMessage(problem("document.last_page"))).toBeNull();
    expect(problemMessage(null)).toBeNull();
  });
  test("formatWait", () => {
    expect(formatWait(5400)).toBe("in 2 Stunden");
  });
});

describe("errorMessage mit Problem-Codes", () => {
  test("nutzt die spezifische Meldung vor der Statusmeldung", () => {
    const e = new ApiError(429, problem("rate_limited", { retryAfterSeconds: 30 }, 429) as never);
    expect(errorMessage(e)).toContain("in 30 Sekunden");
  });
  test("ohne Code gilt weiter die Statusmeldung", () => {
    expect(errorMessage(new ApiError(403, null))).toBe("Dafür fehlt dir die Berechtigung.");
  });
});

describe("problem bus", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  test("api() meldet consent.required an Listener", async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify(problem("consent.required", { requiredConsents: ["terms"] })), {
        status: 422,
      })) as unknown as typeof fetch;
    const seen: string[] = [];
    const off = onApiProblem((p) => seen.push(p.code));
    await api("/x").catch(() => undefined);
    off();
    expect(seen).toEqual(["consent.required"]);
  });
});
