import { describe, expect, test } from "bun:test";
import { cleanClientName, isAllowedRedirectUri, redirectUriMatches } from "../src/oauth/clients.ts";
import { mcpConfigFromEnv } from "../src/oauth/config.ts";
import { REQUEST_TTL_MS, readRequest, signRequest } from "../src/oauth/requests.ts";
import { sign, unsign } from "../src/oauth/signed.ts";

const S = "test-secret";

describe("signierte Werte", () => {
  test("Rundreise; anderer Zweck, anderes Geheimnis und Manipulation ergeben null", () => {
    const v = sign(S, "a", { x: 1 });
    expect(unsign(S, "a", v)).toEqual({ x: 1 });
    expect(unsign(S, "b", v)).toBeNull();
    expect(unsign("anderes", "a", v)).toBeNull();
    const [, mac] = v.split(".");
    const forged = `${Buffer.from('{"x":2}').toString("base64url")}.${mac}`;
    expect(unsign(S, "a", forged)).toBeNull();
    for (const bad of ["", ".", "abc", `${v}.x`]) expect(unsign(S, "a", bad)).toBeNull();
  });

  test("Zugriffsanfrage läuft ab", () => {
    const r = signRequest(S, {
      clientHash: "h",
      clientName: "n",
      redirectUri: "http://localhost/cb",
      codeChallenge: "c",
      scope: "read",
    });
    expect(readRequest(S, r)?.clientName).toBe("n");
    expect(readRequest(S, r, Date.now() + REQUEST_TTL_MS + 1)).toBeNull();
  });
});

describe("Clients", () => {
  test("erlaubte Rücksprungadressen", () => {
    for (const ok of [
      "https://claude.ai/api/mcp/auth_callback",
      "http://localhost:1234/callback",
      "http://127.0.0.1/cb",
      "cursor://anysphere.cursor-mcp/oauth",
    ])
      expect(isAllowedRedirectUri(ok), ok).toBe(true);
    for (const bad of [
      "http://example.org/cb",
      "javascript:alert(1)",
      "data:text/html,x",
      "https://user:pw@example.org/",
      "https://example.org/#x",
      "kein url",
    ])
      expect(isAllowedRedirectUri(bad), bad).toBe(false);
  });

  test("Port darf nur bei Loopback abweichen", () => {
    expect(redirectUriMatches("http://localhost:5/cb", "http://localhost:9/cb")).toBe(true);
    expect(redirectUriMatches("http://localhost:5/x", "http://localhost:9/cb")).toBe(false);
    expect(redirectUriMatches("http://127.0.0.1/cb", "http://localhost/cb")).toBe(false);
    expect(redirectUriMatches("https://a.test:5/cb", "https://a.test/cb")).toBe(false);
    expect(redirectUriMatches("http://a@localhost:5/cb", "http://localhost/cb")).toBe(false);
  });

  test("Name ohne Tarnzeichen, gekürzt, mit Ersatz", () => {
    expect(cleanClientName("Cla\u202eude\n")).toBe("Claude");
    expect(cleanClientName("x".repeat(200))).toHaveLength(80);
    expect(cleanClientName(" \u200b ")).toBe("Unbekannte App");
  });
});

test("MCP nur mit HTTPS oder lokal; der erste Origin zählt", () => {
  const cfg = (APP_ORIGIN: string) => mcpConfigFromEnv({ APP_ORIGIN, BETTER_AUTH_SECRET: S });
  expect(cfg("https://a.test,https://b.test")?.appUrl.href).toBe("https://a.test/");
  expect(cfg("http://localhost:5173")?.appUrl.href).toBe("http://localhost:5173/");
  expect(cfg("http://a.test")).toBeUndefined();
  expect(cfg("")).toBeUndefined();
});
