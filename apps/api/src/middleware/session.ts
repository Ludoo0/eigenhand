import { eq } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../app.ts";
import { accountMembers } from "../db/schema.ts";
import { forbidden, unauthenticated } from "../errors.ts";

/** Setzt `c.var.ctx` (Nutzer + Konto + Rolle) oder antwortet 401. */
export const requireMember: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get("ctx")) return next();
  const deps = c.get("deps");
  const user = await deps.getSession(c.req.raw.headers);
  if (!user) throw unauthenticated();
  const [m] = await deps.db
    .select({ accountId: accountMembers.accountId, role: accountMembers.role })
    .from(accountMembers)
    .where(eq(accountMembers.userId, user.userId))
    .limit(1);
  if (!m) throw forbidden("Kein Konto vorhanden.");
  c.set("ctx", { ...user, accountId: m.accountId, role: m.role });
  await next();
};

/** Nur angemeldet (Konto nicht nötig), z. B. /me und Einladung annehmen. */
export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await c.get("deps").getSession(c.req.raw.headers);
  if (!user) throw unauthenticated();
  c.set("user", user);
  await next();
};

export const requireOwner: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get("ctx").role !== "owner") throw forbidden("Nur der Kontoinhaber darf das.");
  await next();
};
