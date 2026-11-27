import { paths, SampleSession } from "@gng/api-contract";
import { useCallback, useEffect, useState } from "react";
import { api, isApiError } from "@/lib/api";
import { demoCellsForSet, loadDemoStrokes } from "./demo-cells.ts";
import type { CellInput } from "./store.ts";

export type SessionState =
  | { phase: "loading" }
  | { phase: "error"; error: unknown }
  | { phase: "ready"; sessionId: string | null; demo: boolean; cells: CellInput[] };

const sessionKey = (profileId: string, set: string) => `gng:recorder:session:${profileId}:${set}`;

const inflight = new Map<string, Promise<SampleSession>>();

async function loadOrCreate(profileId: string, set: string): Promise<SampleSession> {
  const key = sessionKey(profileId, set);
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(key);
  } catch {
    stored = null;
  }
  if (stored) {
    try {
      const s = await api(paths.sampleSessions.byId(stored), { schema: SampleSession });
      if (s.status === "open" && s.profileId === profileId && s.templateKey === set) return s;
    } catch (e) {
      if (isApiError(e) && e.status === 0) throw e;
      // Sitzung weg oder unbrauchbar: neu anlegen.
    }
  }
  const s = await api(paths.profiles.sampleSessions(profileId), {
    method: "POST",
    body: { templateKey: set },
    schema: SampleSession,
  });
  try {
    localStorage.setItem(key, s.id);
  } catch {
    // ohne Speicher gibt es beim Neuladen eine neue Sitzung
  }
  return s;
}

/** Vergisst die gemerkte Sitzung (nach dem Abschließen). */
export function forgetSession(profileId: string, set: string): void {
  try {
    localStorage.removeItem(sessionKey(profileId, set));
  } catch {
    // ignorieren
  }
}

export function useRecorderSession(profileId: string, set: string, demo: boolean) {
  const [state, setState] = useState<SessionState>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    void attempt;
    let cancelled = false;
    if (demo) {
      const stored = loadDemoStrokes(localStorage, profileId, set);
      setState({
        phase: "ready",
        sessionId: null,
        demo: true,
        cells: demoCellsForSet(set, stored),
      });
      return;
    }
    setState({ phase: "loading" });
    const k = `${profileId}:${set}`;
    let p = inflight.get(k);
    if (!p) {
      p = loadOrCreate(profileId, set).finally(() => inflight.delete(k));
      inflight.set(k, p);
    }
    p.then(
      (s) => {
        if (cancelled) return;
        setState({
          phase: "ready",
          sessionId: s.id,
          demo: false,
          cells: s.cells.map((c) => ({
            cellKey: c.cellKey,
            label: c.label,
            guide: c.guide,
            strokes: c.strokes,
            minVariants: c.minVariants,
          })),
        });
      },
      (error: unknown) => {
        if (!cancelled) setState({ phase: "error", error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [profileId, set, demo, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}
