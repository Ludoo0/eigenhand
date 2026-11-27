import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { magicLink } from "better-auth/plugins/magic-link";
import type { Db } from "./db/index.ts";
import { schema } from "./db/index.ts";
import type { SessionUser } from "./deps.ts";
import type { Env } from "./env.ts";
import { appOrigins } from "./env.ts";
import { isSignupAllowed, provisionAccount } from "./services/accounts.ts";

/**
 * better-auth: Magic Link (Dev: Mailpit), Cookie-Sessions. Kontoanlage über `databaseHooks`:
 * vor dem Anlegen wird die Einladungs-Regel geprüft, danach das Mandantenkonto erzeugt.
 * Passkeys folgen in Phase 4.
 */
export function createAuth(
  db: Db,
  e: Env,
  sendMail: (to: string, subject: string, text: string) => Promise<void>,
) {
  return betterAuth({
    baseURL: e.API_ORIGIN,
    secret: e.BETTER_AUTH_SECRET,
    trustedOrigins: appOrigins(e),
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.authAccount,
        verification: schema.verification,
      },
    }),
    advanced: { database: { generateId: () => crypto.randomUUID() } },
    session: { expiresIn: 60 * 60 * 24 * 30 },
    plugins: [
      magicLink({
        expiresIn: 60 * 15,
        sendMagicLink: async ({ email, url }) => {
          await sendMail(
            email,
            "Dein Anmelde-Link",
            `Hier anmelden (15 Minuten gültig, einmal verwendbar):\n\n${url}\n`,
          );
        },
      }),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!(await isSignupAllowed(db, e, user.email.toLowerCase())))
              throw new APIError("FORBIDDEN", { message: "Registrierung nur per Einladung." });
            const email = user.email.toLowerCase();
            return { data: { ...user, email, name: user.name || email.split("@")[0] } };
          },
          after: async (user) => {
            await provisionAccount(db, {
              id: user.id,
              email: user.email,
              name: user.name ?? "",
            });
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

export async function sessionFromAuth(auth: Auth, headers: Headers): Promise<SessionUser | null> {
  const s = await auth.api.getSession({ headers });
  if (!s) return null;
  return { userId: s.user.id, email: s.user.email, name: s.user.name };
}
