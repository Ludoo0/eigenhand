import { afterEach, describe, expect, test } from "bun:test";
import { ApiError } from "./api";
import { ReauthCancelledError, resolveReauth, useReauthStore, withReauth } from "./reauth";

const reauthError = () =>
  new ApiError(403, {
    type: "https://gng.invalid/problems/auth.reauth_required",
    title: "Frische Anmeldung nötig",
    status: 403,
    code: "auth.reauth_required",
  });

afterEach(() => resolveReauth(false));
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("withReauth", () => {
  test("ohne Fehler wird nur einmal ausgeführt und kein Dialog geöffnet", async () => {
    let calls = 0;
    const r = await withReauth(async () => {
      calls++;
      return "ok";
    });
    expect(r).toBe("ok");
    expect(calls).toBe(1);
    expect(useReauthStore.getState().open).toBe(false);
  });

  test("bei reauth_required: Dialog, nach Bestätigung genau eine Wiederholung", async () => {
    let calls = 0;
    const p = withReauth(async () => {
      calls++;
      if (calls === 1) throw reauthError();
      return "done";
    });
    await tick();
    expect(useReauthStore.getState().open).toBe(true);
    resolveReauth(true);
    expect(await p).toBe("done");
    expect(calls).toBe(2);
    expect(useReauthStore.getState().open).toBe(false);
  });

  test("Abbruch im Dialog ergibt ReauthCancelledError ohne Wiederholung", async () => {
    let calls = 0;
    const p = withReauth(async () => {
      calls++;
      throw reauthError();
    });
    await tick();
    resolveReauth(false);
    await expect(p).rejects.toBeInstanceOf(ReauthCancelledError);
    expect(calls).toBe(1);
  });

  test("schlägt die Wiederholung wieder mit reauth_required fehl, wird nicht endlos wiederholt", async () => {
    let calls = 0;
    const p = withReauth(async () => {
      calls++;
      throw reauthError();
    });
    await tick();
    resolveReauth(true);
    await expect(p).rejects.toBeInstanceOf(ApiError);
    expect(calls).toBe(2);
  });

  test("andere Fehler werden unverändert weitergereicht", async () => {
    const err = new ApiError(500, null);
    await expect(
      withReauth(async () => {
        throw err;
      }),
    ).rejects.toBe(err);
    expect(useReauthStore.getState().open).toBe(false);
  });

  test("gleichzeitige Anfragen teilen sich eine Bestätigung", async () => {
    const mk = () => {
      let n = 0;
      return withReauth(async () => {
        n++;
        if (n === 1) throw reauthError();
        return n;
      });
    };
    const a = mk();
    const b = mk();
    await tick();
    resolveReauth(true);
    expect(await Promise.all([a, b])).toEqual([2, 2]);
  });
});
