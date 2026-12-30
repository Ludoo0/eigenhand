import { ProblemCode, type ProblemDetails } from "@gng/api-contract";
import { lang, serverText, tx } from "@/i18n";
import { notifyApiProblem } from "@/lib/problem-bus";
import { problemMessage } from "@/lib/problem-messages";

/** Fehler der API. `problem` ist das RFC-9457-Objekt (application/problem+json), falls vorhanden. */
export class ApiError extends Error {
  readonly status: number;
  readonly problem: ProblemDetails | null;

  constructor(status: number, problem: ProblemDetails | null, message?: string) {
    super(message ?? problem?.detail ?? problem?.title ?? `HTTP ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.problem = problem;
  }

  get code(): string | null {
    return this.problem?.code ?? null;
  }
}

export const isApiError = (e: unknown): e is ApiError => e instanceof ApiError;
export const isUnauthenticated = (e: unknown): boolean =>
  isApiError(e) && (e.status === 401 || e.code === ProblemCode.unauthenticated);
export const isRevisionConflict = (e: unknown): boolean =>
  isApiError(e) && e.code === ProblemCode.documentRevisionConflict;

/** Minimales Schema-Interface (zod), um die Antwort zur Laufzeit zu prüfen. */
export interface ResponseSchema<T> {
  parse(data: unknown): T;
}

export interface ApiOptions<T> {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  schema?: ResponseSchema<T>;
  signal?: AbortSignal;
}

/** Erkennt Problem+JSON und die better-auth-Form `{ code, message }` (ohne `title`). */
export function toProblem(json: unknown, status: number): ProblemDetails | null {
  if (!json || typeof json !== "object" || Array.isArray(json)) return null;
  const o = json as Record<string, unknown>;
  if (typeof o.code !== "string") return null;
  if (typeof o.title === "string") return { status, ...o } as ProblemDetails;
  if (typeof o.message !== "string") return null;
  const { message, ...rest } = o;
  return { status, ...rest, title: message, detail: message } as ProblemDetails;
}

export async function api<T = unknown>(path: string, options: ApiOptions<T> = {}): Promise<T> {
  const { method = "GET", body, schema, signal } = options;
  const headers: Record<string, string> = {
    Accept: "application/json, application/problem+json",
    // Sprache der Oberfläche, nicht des Browsers: für Mails und neue Konten (ADR-0027)
    "Accept-Language": lang,
    "X-Requested-With": "gng",
  };
  const init: RequestInit = { method, headers, credentials: "same-origin" };
  if (signal) init.signal = signal;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, null, tx.errors.offlineShort);
  }
  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (!res.ok) {
    const problem = toProblem(json, res.status);
    notifyApiProblem(problem, res.status);
    throw new ApiError(res.status, problem);
  }
  return schema ? schema.parse(json) : (json as T);
}

/** Klartext für Toasts (Spec 01 §6: keine Fachbegriffe, technische Details separat). */
export function errorMessage(e: unknown): string {
  if (isApiError(e)) {
    const specific = problemMessage(e.problem);
    if (specific) return specific;
    if (e.status === 0) return tx.errors.offline;
    if (e.status === 401) return tx.errors.signInAgain;
    if (e.status === 403) return tx.errors.forbidden;
    if (e.status === 404) return tx.errors.notFound;
    if (e.status === 409) return tx.errors.conflict;
    if (e.status === 429) return tx.errors.tooMany;
    if (e.status >= 500) return tx.errors.server;
    return serverText(e.problem?.title ?? e.message);
  }
  return e instanceof Error ? e.message : tx.errors.generic;
}
