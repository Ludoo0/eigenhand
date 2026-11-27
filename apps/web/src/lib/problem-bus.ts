import type { ProblemDetails } from "@gng/api-contract";

/** Kleiner Verteiler für Problem-Antworten der API (z. B. `consent.required` → Einwilligungsseite). */
type Listener = (problem: ProblemDetails, status: number) => void;
const listeners = new Set<Listener>();

export function onApiProblem(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function notifyApiProblem(problem: ProblemDetails | null, status: number): void {
  if (!problem) return;
  for (const l of listeners) l(problem, status);
}
