/**
 * better-auth-Plugin: Einmal-Code einlösen (`POST /api/auth/login-code/redeem`).
 *
 * Die Sitzung entsteht über den normalen `internalAdapter.createSession` (also mit den Session-Hooks:
 * gesperrte Konten/Nutzer scheitern, Audit `auth.login`). Sie zählt NICHT als frische Anmeldung: `createdAt`
 * wird hinter das Frische-Fenster zurückdatiert (`freshUntil` und better-auths `freshAge` rechnen ab
 * `createdAt`); Löschung/Export verlangen danach einen eigenen Login per Passkey oder Magic Link.
 */
import { ACCOUNT_LIMITS, RedeemLoginCodeBody } from "@gng/api-contract";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import type { Db } from "./db/index.ts";
import { audit } from "./services/audit.ts";
import { consumeLoginCode } from "./services/login-codes.ts";

export function loginCodePlugin(opts: { db: Db; secret: string }) {
  const invalid = () =>
    new APIError("BAD_REQUEST", {
      code: "LOGIN_CODE_INVALID",
      message: "Der Code ist ungültig oder abgelaufen.",
    });
  return {
    id: "gng-login-code",
    endpoints: {
      redeemLoginCode: createAuthEndpoint(
        "/login-code/redeem",
        { method: "POST", body: RedeemLoginCodeBody },
        async (ctx) => {
          const used = await consumeLoginCode(opts.db, opts.secret, ctx.body.code);
          if (!used) throw invalid();
          const user = await ctx.context.internalAdapter.findUserById(used.userId);
          if (!user) throw invalid();
          const notFreshCreatedAt = new Date(
            Date.now() - (ACCOUNT_LIMITS.freshAuthMinutes + 1) * 60_000,
          );
          const session = await ctx.context.internalAdapter.createSession(
            user.id,
            false,
            { createdAt: notFreshCreatedAt },
            true,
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
