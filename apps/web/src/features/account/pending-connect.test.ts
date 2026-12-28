import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  afterSignIn,
  clearPendingConnect,
  PENDING_CONNECT_TTL_MS,
  readPendingConnect,
  savePendingConnect,
} from "./pending-connect";

const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
beforeEach(() => {
  const m = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    },
  });
});
afterEach(() => {
  if (original) Object.defineProperty(globalThis, "localStorage", original);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

describe("offene Zugriffsanfrage", () => {
  test("merken, Ziel nach der Anmeldung, vergessen", () => {
    expect(afterSignIn()).toEqual({ to: "/" });
    savePendingConnect("a.b");
    expect(afterSignIn() as unknown).toEqual({ to: "/connect", search: { request: "a.b" } });
    clearPendingConnect();
    expect(readPendingConnect()).toBeNull();
  });

  test("läuft ab; erneutes Öffnen verlängert nicht, eine neue Anfrage schon", () => {
    savePendingConnect("a.b", 0);
    savePendingConnect("a.b", 60_000);
    expect(readPendingConnect(PENDING_CONNECT_TTL_MS - 1)).toBe("a.b");
    expect(readPendingConnect(PENDING_CONNECT_TTL_MS)).toBeNull();
    savePendingConnect("c.d", 60_000);
    expect(readPendingConnect(PENDING_CONNECT_TTL_MS)).toBe("c.d");
  });

  test("kaputter Speicherinhalt stört nicht", () => {
    localStorage.setItem("gng.pendingConnect", "{");
    expect(readPendingConnect()).toBeNull();
  });
});
