/**
 * better-auth-Plugin: Einmal-Code einlösen (`POST /api/auth/login-code/redeem`).
 *
 * Die Sitzung entsteht über den normalen `internalAdapter.createSession` (also mit den Session-Hooks:
 * gesperrte Konten/Nutzer scheitern, Audit `auth.login`). Sie trägt `viaLoginCode = true` (ADR-0021):
 * - better-auth sieht ein echtes `createdAt`, daher erlaubt sein `freshAge` in den ersten 10 Minuten das
 *   Registrieren eines neuen Passkeys (Wiederherstellung nach verlorenem Gerät).
 * - Für die App zählt sie nie als frisch (`freshUntil` → null): Löschung, Export, Mitglieder und
 *   Admin-Aktionen verlangen eine eigene Anmeldung per Passkey oder Magic Link.
 * - Die übrigen frische-pflichtigen better-auth-Endpunkte (`/unlink-account`) sperrt der Hook unten.
 */
import { RedeemLoginCodeBody } from "@gng/api-contract";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { Db } from "./db/index.ts";
import { audit } from "./services/audit.ts";
import { consumeLoginCode } from "./services/login-codes.ts";

/** better-auth-Pfade mit `freshSessionMiddleware`, die eine Code-Session trotzdem nicht nutzen darf. */
const BLOCKED_FOR_CODE_SESSIONS = new Set(["/unlink-account"]);

export function loginCodePlugin(opts: { db: Db; secret: string }) {
  const invalid = () =>
    new APIError("BAD_REQUEST", {
      code: "LOGIN_CODE_INVALID",
      message: "Der Code ist ungültig oder abgelaufen.",
    });
  return {
    id: "gng-login-code",
    hooks: {
      before: [
        {
          matcher: (ctx: { path?: string }) => BLOCKED_FOR_CODE_SESSIONS.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            const s = await getSessionFromCtx(ctx);
            if ((s?.session as { viaLoginCode?: boolean } | undefined)?.viaLoginCode)
              throw new APIError("FORBIDDEN", {
                code: "SESSION_NOT_FRESH",
                message: "Bitte melde dich dafür erneut per Passkey oder Link an.",
              });
          }),
        },
      ],
    },
    endpoints: {
      redeemLoginCode: createAuthEndpoint(
        "/login-code/redeem",
        { method: "POST", body: RedeemLoginCodeBody },
        async (ctx) => {
          const used = await consumeLoginCode(opts.db, opts.secret, ctx.body.code);
          if (!used) throw invalid();
          const user = await ctx.context.internalAdapter.findUserById(used.userId);
          if (!user) throw invalid();
          const session = await ctx.context.internalAdapter.createSession(
            user.id,
            false,
            { viaLoginCode: true },
            true, // overrideAll: sonst setzt better-auth den Default (false) darüber
          );
          if (!session) throw invalid();
          await setSessionCookie(ctx, { session, user });
          await audit(opts.db, {
            actorUserId: user.id,
            action: "auth.code_login",
            subjectType: "session",
            meta: { issuedBy: used.createdByUserId },
            ip: session.ipAddress ?? undefined,
          });
          return ctx.json({ ok: true });
        },
      ),
    },
  };
}
