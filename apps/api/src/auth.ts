import { passkey } from "@better-auth/passkey";
import { ACCOUNT_LIMITS, ProblemCode } from "@gng/api-contract";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { magicLink } from "better-auth/plugins/magic-link";
import { and, eq, isNotNull } from "drizzle-orm";
import type { Db } from "./db/index.ts";
import { schema } from "./db/index.ts";
import type { SessionUser } from "./deps.ts";
import type { Env } from "./env.ts";
import { adminEmails, appOrigins, secureCookies } from "./env.ts";
import { invitationRegisterPlugin } from "./invitation-register-plugin.ts";
import { langOfEmail, requestLang } from "./lang.ts";
import { loginCodePlugin } from "./login-code-plugin.ts";
import { magicLinkMail } from "./mail/render.ts";
import {
  isSignupAllowed,
  mayReceiveMagicLink,
  provisionAccountRestricted,
} from "./services/accounts.ts";
import { audit } from "./services/audit.ts";
import { markActive } from "./services/inactivity.ts";

/** Interner Header, mit dem die API die ermittelte Client-IP an better-auth reicht. */
export const CLIENT_IP_HEADER = "x-gng-client-ip";

/** Inaktivitäts-Timeout 30 Tage, absolute Laufzeit 90 Tage (REQ-ACC-012). */
export const SESSION_IDLE_SECONDS = 60 * 60 * 24 * 30;
export const SESSION_ABSOLUTE_MS = 90 * 24 * 60 * 60 * 1000;

/** Name des gehärteten Session-Cookies (`__Host-`: Secure, Path=/, ohne Domain). */
export const SESSION_COOKIE_HOST = "__Host-gng_session";

/**
 * better-auth: Magic Link (Dev: Mailpit) und Passkeys (WebAuthn), Cookie-Sessions. Kontoanlage über
 * `databaseHooks`: vor dem Anlegen wird die Einladungs-Regel geprüft, danach das Mandantenkonto erzeugt.
 * Anmeldungen deaktivierter Konten werden abgelehnt (REQ-ACC-007).
 */
export function createAuth(
  db: Db,
  e: Env,
  sendMail: (to: string, subject: string, text: string, html?: string) => Promise<void>,
) {
  const secure = secureCookies(e);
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
        passkey: schema.passkey,
      },
    }),
    advanced: {
      // Die Client-IP ermittelt `app.ts` (X-Forwarded-For nur bei TRUST_PROXY, sonst Verbindungsadresse)
      // und schreibt sie in diesen Header (überschreibt Client-Werte); so gibt es nie einen geteilten Bucket.
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      database: { generateId: () => crypto.randomUUID() },
      useSecureCookies: secure,
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", secure, path: "/" },
      ...(secure
        ? {
            cookies: {
              session_token: {
                name: SESSION_COOKIE_HOST,
                attributes: { httpOnly: true, sameSite: "lax" as const, secure: true, path: "/" },
              },
            },
          }
        : {}),
    },
    session: {
      expiresIn: SESSION_IDLE_SECONDS,
      updateAge: 60 * 60 * 24,
      // Frische Anmeldung (REQ-ACC-013): auch für das Registrieren weiterer Passkeys.
      freshAge: ACCOUNT_LIMITS.freshAuthMinutes * 60,
      // Einmal-Code-Sitzung (ADR-0021): für better-auth frisch (Passkey anlegen), für die App nie.
      additionalFields: {
        viaLoginCode: { type: "boolean", required: false, defaultValue: false, input: false },
      },
    },
    rateLimit: {
      enabled: e.RATE_LIMIT_ENABLED,
      window: 10,
      max: 100,
      customRules: {
        "/sign-in/magic-link": { window: 3600, max: 20 },
        "/magic-link/verify": { window: 60, max: 20 },
        "/passkey/generate-authenticate-options": { window: 60, max: 20 },
        "/passkey/verify-authentication": { window: 60, max: 20 },
      },
    },
    plugins: [
      magicLink({
        expiresIn: 60 * 15,
        sendMagicLink: async ({ email, url, metadata }, ctx) => {
          // Enumerationsschutz: Die Antwort an den Client ist immer gleich. Ohne Konto und ohne
          // gültige Einladung geht schlicht keine Mail raus.
          const invite =
            typeof metadata?.invite === "string" ? (metadata.invite as string) : undefined;
          if (!(await mayReceiveMagicLink(db, e, email, invite))) return;
          const lang = (await langOfEmail(db, email)) ?? requestLang(ctx?.headers);
          const mail = magicLinkMail({ url }, lang);
          await sendMail(email, mail.subject, mail.text, mail.html);
        },
      }),
      passkey({
        rpID: e.PASSKEY_RP_ID,
        rpName: e.PASSKEY_RP_NAME,
        origin: appOrigins(e),
      }),
      loginCodePlugin({ db, secret: e.BETTER_AUTH_SECRET }),
      invitationRegisterPlugin({ db, secret: e.BETTER_AUTH_SECRET, sendMail }),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (!(await isSignupAllowed(db, e, user.email.toLowerCase())))
              throw new APIError("FORBIDDEN", {
                code: "INVITE_REQUIRED",
                message: "Die Anmeldung ist nur mit Einladung möglich.",
              });
            const email = user.email.toLowerCase();
            return { data: { ...user, email, name: user.name || email.split("@")[0] } };
          },
          after: async (user, ctx) => {
            const email = user.email.toLowerCase();
            await provisionAccountRestricted(
              db,
              { id: user.id, email: user.email, name: user.name ?? "" },
              e.OPEN_SIGNUP || adminEmails(e).includes(email),
              requestLang(ctx?.headers),
            );
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const [u] = await db
              .select({ disabledAt: schema.user.disabledAt })
              .from(schema.user)
              .where(eq(schema.user.id, session.userId));
            if (u?.disabledAt)
              throw new APIError("FORBIDDEN", {
                code: ProblemCode.accountDisabled,
                message: "Dieser Zugang ist gesperrt.",
              });
            const [blocked] = await db
              .select({ id: schema.tenantAccount.id })
              .from(schema.accountMembers)
              .innerJoin(
                schema.tenantAccount,
                eq(schema.tenantAccount.id, schema.accountMembers.accountId),
              )
              .where(
                and(
                  eq(schema.accountMembers.userId, session.userId),
                  isNotNull(schema.tenantAccount.disabledAt),
                ),
              )
              .limit(1);
            if (blocked)
              throw new APIError("FORBIDDEN", {
                code: ProblemCode.accountDisabled,
                message: "Dieses Konto ist deaktiviert.",
              });
          },
          after: async (session) => {
            // Aktivität für die Inaktivitäts-Löschung (ADR-0017 §3): setzt auch die Erinnerung zurück.
            await markActive(db, session.userId).catch(() => {});
            await audit(db, {
              actorUserId: session.userId,
              action: "auth.login",
              subjectType: "session",
              ip: session.ipAddress ?? undefined,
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
  const authenticatedAt = new Date(s.session.createdAt);
  // Absolute Laufzeit (REQ-ACC-012): ältere Sessions gelten nicht mehr, auch wenn sie verlängert wurden.
  if (Date.now() - authenticatedAt.getTime() > SESSION_ABSOLUTE_MS) return null;
  return {
    userId: s.user.id,
    email: s.user.email,
    name: s.user.name,
    sessionId: s.session.id,
    authenticatedAt,
    viaLoginCode: s.session.viaLoginCode === true,
  };
}
