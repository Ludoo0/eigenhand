import { ProblemCode, problemType } from "@gng/api-contract";

/** Wird von Routen und Services geworfen und in `app.onError` zu Problem+JSON (RFC 9457). */
export class ProblemError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly title: string,
    readonly extra: { detail?: string; errors?: { path: string; message: string }[] } = {},
  ) {
    super(title);
  }
}

export const notFound = (what = "Nicht gefunden.") =>
  new ProblemError(404, ProblemCode.notFound, what);
export const forbidden = (what = "Keine Berechtigung.") =>
  new ProblemError(403, ProblemCode.forbidden, what);
export const unauthenticated = () =>
  new ProblemError(401, ProblemCode.unauthenticated, "Nicht angemeldet.");
export const conflict = (code: string, title: string) => new ProblemError(409, code, title);

export function problemResponse(
  requestId: string,
  status: number,
  code: string,
  title: string,
  extra: Record<string, unknown> = {},
): Response {
  return new Response(
    JSON.stringify({
      type: problemType(code),
      title,
      status,
      code,
      instance: requestId,
      ...extra,
    }),
    { status, headers: { "content-type": "application/problem+json", "x-request-id": requestId } },
  );
}
