import { describe, expect, test } from "bun:test";
import { Autosave, type SavePatch } from "./autosave.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
class Conflict extends Error {}

function setup(impl?: (rev: number, patch: SavePatch) => Promise<{ revision: number }>) {
  const calls: { rev: number; patch: SavePatch }[] = [];
  let active = 0;
  let maxActive = 0;
  const auto = new Autosave({
    revision: 1,
    debounceMs: 5,
    isConflict: (e) => e instanceof Conflict,
    save: async (rev, patch) => {
      calls.push({ rev, patch });
      active++;
      maxActive = Math.max(maxActive, active);
      try {
        await sleep(10);
        return impl ? await impl(rev, patch) : { revision: rev + 1 };
      } finally {
        active--;
      }
    },
  });
  return { auto, calls, maxActive: () => maxActive };
}

describe("Autosave", () => {
  test("debounce fasst schnelle Änderungen zusammen", async () => {
    const { auto, calls } = setup();
    auto.update({ source: "a" });
    auto.update({ source: "ab" });
    auto.update({ title: "T" });
    await sleep(40);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.patch).toEqual({ source: "ab", title: "T" });
    expect(auto.currentStatus).toBe("saved");
    expect(auto.currentRevision).toBe(2);
  });

  test("keine parallelen Speicherungen, immer die letzte Revision", async () => {
    const { auto, calls, maxActive } = setup();
    auto.update({ source: "1" });
    await sleep(8); // Speichern läuft
    auto.update({ source: "2" });
    await auto.flush();
    expect(calls.map((c) => c.rev)).toEqual([1, 2]);
    expect(calls[1]?.patch.source).toBe("2");
    expect(maxActive()).toBe(1);
    expect(auto.currentRevision).toBe(3);
  });

  test("flush ohne Änderungen macht nichts", async () => {
    const { auto, calls } = setup();
    await auto.flush();
    expect(calls).toHaveLength(0);
  });

  test("Konflikt hält Änderungen, überschreiben nutzt neue Revision", async () => {
    let first = true;
    const { auto, calls } = setup(async (rev) => {
      if (first) {
        first = false;
        throw new Conflict();
      }
      return { revision: rev + 1 };
    });
    auto.update({ source: "mein Text" });
    await auto.flush();
    expect(auto.currentStatus).toBe("conflict");
    auto.update({ title: "neu" });
    await auto.flush();
    expect(calls).toHaveLength(1);
    await auto.overwrite(7);
    expect(calls[1]).toEqual({ rev: 7, patch: { source: "mein Text", title: "neu" } });
    expect(auto.currentStatus).toBe("saved");
    expect(auto.currentRevision).toBe(8);
  });

  test("Konflikt verwerfen", async () => {
    const { auto } = setup(async () => {
      throw new Conflict();
    });
    auto.update({ source: "x" });
    await auto.flush();
    auto.discard();
    expect(auto.hasUnsaved).toBe(false);
    expect(auto.currentStatus).toBe("saved");
  });

  test("Fehler: Änderungen bleiben, Retry speichert", async () => {
    let fail = true;
    const { auto, calls } = setup(async (rev) => {
      if (fail) throw new Error("offline");
      return { revision: rev + 1 };
    });
    auto.update({ source: "x" });
    await auto.flush();
    expect(auto.currentStatus).toBe("error");
    expect(auto.hasUnsaved).toBe(true);
    fail = false;
    await auto.retry();
    expect(calls).toHaveLength(2);
    expect(calls[1]?.patch.source).toBe("x");
    expect(auto.currentStatus).toBe("saved");
  });
});
