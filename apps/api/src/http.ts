import { ProblemCode } from "@gng/api-contract";
import type { Context } from "hono";
import type { z } from "zod";
import type { AppEnv } from "./app.ts";
import { ProblemError } from "./errors.ts";

/** Validiert mit einem Zod-Schema und wirft sonst 400 `validation_failed` mit Feldfehlern. */
export function parseWith<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  throw new ProblemError(400, ProblemCode.validationFailed, "Ungültige Anfrage.", {
    errors: r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
  });
}

export async function jsonBody<S extends z.ZodType>(
  c: Context<AppEnv>,
  schema: S,
  maxBytes = 2 * 1024 * 1024,
): Promise<z.infer<S>> {
  const raw = await c.req.text();
  if (raw.length > maxBytes)
    throw new ProblemError(413, ProblemCode.payloadTooLarge, "Anfrage zu groß.");
  let data: unknown = {};
  if (raw.trim() !== "") {
    try {
      data = JSON.parse(raw);
    } catch {
      throw new ProblemError(400, ProblemCode.validationFailed, "Kein gültiges JSON.");
    }
  }
  return parseWith(schema, data);
}

export const params = <S extends z.ZodType>(c: Context<AppEnv>, schema: S): z.infer<S> =>
  parseWith(schema, c.req.param());

export const query = <S extends z.ZodType>(c: Context<AppEnv>, schema: S): z.infer<S> =>
  parseWith(schema, c.req.query());

export const iso = (d: Date): string => d.toISOString();
