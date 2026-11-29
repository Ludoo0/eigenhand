import { ACCOUNT_LIMITS, ProblemCode } from "@gng/api-contract";
import { eq } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import type { AppEnv } from "../app.ts";
import { schema } from "../db/index.ts";
import type { SessionUser } from "../deps.ts";
import { forbidden, ProblemError, reauthRequired, unauthenticated } from "../errors.ts";
import { missingRequiredConsents } from "../services/consents.ts";
import { touchActivity } from "../services/inactivity.ts";
import { appConfig } from "./rate-limit.ts";

const { accountMembers, tenantAccount } = schema;

async function loadCtx(c: Context<AppEnv>): Promise<void> {
  if (c.get("ctx")) return;
  const deps = c.get("deps");
  const user = await deps.getSession(c.req.raw.headers);
  if (!user) throw unauthenticated();
  await touchActivity(deps.db, user.userId);
  const [m] = await deps.db
    .select({
      accountId: accountMembers.accountId,
      role: accountMembers.role,
      disabledAt: tenantAccount.disabledAt,
    })
    .from(accountMembers)
    .innerJoin(tenantAccount, eq(tenantAccount.id, accountMembers.accountId))
    .where(eq(accountMembers.userId, user.userId))
    .limit(1);
  if (!m) throw forbidden("Kein Konto vorhanden.");
  if (m.disabledAt)
    throw new ProblemError(403, ProblemCode.accountDisabled, "Dieses Konto ist deaktiviert.");
  c.set("ctx", { ...user, accountId: m.accountId, role: m.role });
}

/**
 * Setzt `c.var.ctx` (Nutzer + Konto + Rolle) oder antwortet 401/403. Verlangt die aktuellen
 * Versionen von Nutzungsbedingungen und Datenschutz (REQ-ACC-030): sonst 422 `consent.required`.
 */
export const requireMember: MiddlewareHandler<AppEnv> = async (c, next) => {
  await loadCtx(c);
  const ctx = c.get("ctx");
  const missing = await missingRequiredConsents(c.get("deps").db, ctx.accountId, ctx.userId);
  if (missing.length > 0)
    throw new ProblemError(
      422,
      ProblemCode.consentRequired,
      "Bitte bestätige zuerst die aktuellen Nutzungsbedingungen und die Datenschutzerklärung.",
      { requiredConsents: missing },
    );
  await next();
};

/** Wie `requireMember`, aber ohne Einwilligungsprüfung (Einwilligungen selbst, /me, Sessions, Konto-Status). */
export const requireMemberLoose: MiddlewareHandler<AppEnv> = async (c, next) => {
  await loadCtx(c);
  await next();
};

/** Nur angemeldet (Konto nicht nötig), z. B. /me und Einladung annehmen. */
export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await c.get("deps").getSession(c.req.raw.headers);
  if (!user) throw unauthenticated();
  await touchActivity(c.get("deps").db, user.userId);
  c.set("user", user);
  await next();
};

export const requireOwner: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (c.get("ctx").role !== "owner") throw forbidden("Nur der Kontoinhaber darf das.");
  await next();
};

type FreshInput = Pick<SessionUser, "authenticatedAt" | "viaLoginCode">;

/**
 * Ende des Zeitfensters für frische Authentifizierung oder null (REQ-ACC-013).
 * Einmal-Code-Sitzungen sind nie frisch (ADR-0016, ADR-0021).
 */
export function freshUntil(user: FreshInput, now = Date.now()): Date | null {
  if (!user.authenticatedAt || user.viaLoginCode) return null;
  const until = user.authenticatedAt.getTime() + ACCOUNT_LIMITS.freshAuthMinutes * 60_000;
  return until > now ? new Date(until) : null;
}

/** Wirft 403 `auth.reauth_required`, wenn die Anmeldung älter als 10 Minuten ist. */
export function assertFreshAuth(user: FreshInput): void {
  if (!freshUntil(user)) throw reauthRequired();
}

/** Middleware-Variante für Endpunkte aus `REAUTH_REQUIRED_ENDPOINTS` (nach `requireMember*`). */
export const requireFreshAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  assertFreshAuth(c.get("ctx"));
  await next();
};

export const isAdminEmail = (c: Context<AppEnv>, email: string): boolean =>
  appConfig(c).adminEmails.includes(email.toLowerCase());

/** Instanz-Admin (E-Mail in ADMIN_EMAILS, REQ-ACC-007): ohne Kontomitgliedschaft nötig. */
export const requireAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  const user = await c.get("deps").getSession(c.req.raw.headers);
  if (!user) throw unauthenticated();
  await touchActivity(c.get("deps").db, user.userId);
  if (!isAdminEmail(c, user.email)) throw forbidden("Nur für Instanz-Admins.");
  c.set("user", user);
  await next();
};
