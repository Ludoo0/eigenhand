/**
 * better-auth-Plugin: Einladung ohne Anmeldung annehmen (ADR-0024).
 *
 * - `POST /invitation/email-code`: 6-stelliger Code an die Adresse eines Links ohne feste Adresse.
 * - `POST /invitation/register`: legt Nutzer, Konto (Hooks in `auth.ts`), Einwilligungen und eine normale
 *   Session an; das Cookie setzt better-auth. Danach kann der Client `passkey.addPasskey` aufrufen.
 *
 * Fehlercodes stehen als `code` im Body (Werte aus `ProblemCode`, z. B. `invitation.code_invalid`).
 */
import { createHmac, randomInt } from "node:crypto";
import { InvitationEmailCodeBody, InvitationRegisterBody, ProblemCode } from "@gng/api-contract";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { newId } from "./db/ids.ts";
import { type Db, schema } from "./db/index.ts";
import { localeOf, requestLang } from "./lang.ts";
import { emailCodeMail } from "./mail/render.ts";
import {
  bindInvitationEmail,
  findInvitationByToken,
  type InvitationRow,
  invitationVia,
} from "./services/accounts.ts";
import { audit } from "./services/audit.ts";
import { currentVersion } from "./services/consents.ts";

export const EMAIL_CODE_MINUTES = 10;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
/** Höchstens so viele Codes je Einladung und Stunde. */
export const EMAIL_CODE_MAX_PER_HOUR = 5;

export const hashInvitationCode = (secret: string, invId: string, email: string, code: string) =>
  createHmac("sha256", secret)
    .update(`gng-invitation-code:${invId}:${email}:${code}`)
    .digest("hex");

const generateCode = (): string => String(randomInt(0, 1_000_000)).padStart(6, "0");

const err = (
  status: "BAD_REQUEST" | "NOT_FOUND" | "CONFLICT" | "TOO_MANY_REQUESTS",
  code: string,
  message: string,
) => new APIError(status, { code, message });
const invalid = () =>
  err("NOT_FOUND", ProblemCode.invitationInvalid, "Einladung ungültig oder abgelaufen.");
const codeInvalid = () =>
  err("BAD_REQUEST", ProblemCode.invitationCodeInvalid, "Der Code ist ungültig oder abgelaufen.");

export function invitationRegisterPlugin(opts: {
  db: Db;
  secret: string;
  sendMail: (to: string, subject: string, text: string, html?: string) => Promise<void>;
}) {
  const { db, secret } = opts;
  /** Gesendete Codes je Einladung im Speicher (eine API-Instanz, wie die übrigen Rate Limits). */
  const sent = new Map<string, number[]>();

  async function loadOpen(token: string): Promise<InvitationRow> {
    const inv = await findInvitationByToken(db, token);
    if (!inv || inv.acceptedAt || inv.expiresAt <= new Date()) throw invalid();
    return inv;
  }
  const userExists = async (email: string) => {
    const [u] = await db
      .select({ id: schema.user.id })
      .from(schema.user)
      .where(eq(schema.user.email, email))
      .limit(1);
    return u !== undefined;
  };
  const alreadyMember = () =>
    err("CONFLICT", ProblemCode.invitationAlreadyMember, "Diese Adresse hat schon einen Zugang.");

  return {
    id: "gng-invitation-register",
    endpoints: {
      invitationEmailCode: createAuthEndpoint(
        "/invitation/email-code",
        { method: "POST", body: InvitationEmailCodeBody },
        async (ctx) => {
          const inv = await loadOpen(ctx.body.token);
          const email = ctx.body.email.trim().toLowerCase();
          if (inv.emailLocked)
            throw err(
              "BAD_REQUEST",
              ProblemCode.validationFailed,
              "Diese Einladung hat schon eine feste Adresse.",
            );
          if (await userExists(email)) throw alreadyMember();
          const now = Date.now();
          const recent = (sent.get(inv.id) ?? []).filter((t) => now - t < 3_600_000);
          if (recent.length >= EMAIL_CODE_MAX_PER_HOUR)
            throw err(
              "TOO_MANY_REQUESTS",
              ProblemCode.rateLimited,
              "Zu viele Codes für diese Einladung. Bitte warte etwas.",
            );
          recent.push(now);
          sent.set(inv.id, recent);
          const code = generateCode();
          const expiresAt = new Date(now + EMAIL_CODE_MINUTES * 60_000);
          await db
            .update(schema.invitations)
            .set({
              emailCodeHash: hashInvitationCode(secret, inv.id, email, code),
              emailCodeEmail: email,
              emailCodeExpiresAt: expiresAt,
              emailCodeAttempts: 0,
            })
            .where(eq(schema.invitations.id, inv.id));
          const mail = emailCodeMail(
            { code, minutes: EMAIL_CODE_MINUTES },
            requestLang(ctx.headers),
          );
          await opts.sendMail(email, mail.subject, mail.text, mail.html);
          await audit(db, {
            actorUserId: null,
            action: "invitation.email_code_sent",
            subjectType: "invitation",
            subjectId: inv.id,
            ip: ctx.request?.headers.get("x-gng-client-ip") ?? undefined,
          });
          return ctx.json({ ok: true as const, expiresAt: expiresAt.toISOString() });
        },
      ),

      invitationRegister: createAuthEndpoint(
        "/invitation/register",
        { method: "POST", body: InvitationRegisterBody },
        async (ctx) => {
          const b = ctx.body;
          const inv = await loadOpen(b.token);
          const email = b.email.trim().toLowerCase();
          let emailVerified: boolean;
          if (inv.emailLocked) {
            if (inv.email !== email)
              throw err(
                "BAD_REQUEST",
                ProblemCode.invitationEmailMismatch,
                "Die Adresse passt nicht zur Einladung.",
              );
            // Ob die Einladung per Mail ging, steht nicht in der DB; Adresse gilt als bestätigt (ADR-0024).
            emailVerified = true;
          } else {
            if (!b.code) throw codeInvalid();
            if (await userExists(email)) throw alreadyMember();
            const hash = hashInvitationCode(secret, inv.id, email, b.code);
            // Atomar einlösen: nur ein gültiger, noch nicht gesperrter Code passt.
            const used = await db
              .update(schema.invitations)
              .set({
                emailCodeHash: null,
                emailCodeEmail: null,
                emailCodeExpiresAt: null,
                emailCodeAttempts: 0,
              })
              .where(
                and(
                  eq(schema.invitations.id, inv.id),
                  eq(schema.invitations.emailCodeHash, hash),
                  eq(schema.invitations.emailCodeEmail, email),
                  gt(schema.invitations.emailCodeExpiresAt, new Date()),
                  sql`${schema.invitations.emailCodeAttempts} < ${EMAIL_CODE_MAX_ATTEMPTS}`,
                  isNull(schema.invitations.acceptedAt),
                ),
              )
              .returning({ id: schema.invitations.id });
            if (used.length === 0) {
              // Fehlversuch zählen; ab 5 ist der Code verbraucht (neuen anfordern).
              await db
                .update(schema.invitations)
                .set({ emailCodeAttempts: sql`${schema.invitations.emailCodeAttempts} + 1` })
                .where(
                  and(
                    eq(schema.invitations.id, inv.id),
                    sql`${schema.invitations.emailCodeHash} is not null`,
                  ),
                );
              await db
                .update(schema.invitations)
                .set({ emailCodeHash: null, emailCodeEmail: null, emailCodeExpiresAt: null })
                .where(
                  and(
                    eq(schema.invitations.id, inv.id),
                    sql`${schema.invitations.emailCodeAttempts} >= ${EMAIL_CODE_MAX_ATTEMPTS}`,
                  ),
                );
              throw codeInvalid();
            }
            emailVerified = true;
          }
          if (await userExists(email)) throw alreadyMember();
          // Hooks in auth.ts erlauben das Anlegen nur mit offener Einladung für genau diese Adresse.
          if (!inv.emailLocked && !(await bindInvitationEmail(db, inv.id, email))) throw invalid();

          const user = await invitationVia.run("form", () =>
            ctx.context.internalAdapter.createUser(
              {
                email,
                name: b.displayName ?? email.split("@")[0] ?? email,
                emailVerified,
              },
              { method: "invitation-form" },
            ),
          );
          const [member] = await db
            .select({ accountId: schema.accountMembers.accountId })
            .from(schema.accountMembers)
            .where(eq(schema.accountMembers.userId, user.id))
            .limit(1);
          if (!member) throw new Error("invitation register: no account created");
          // Sprache des Formulars ins neue Konto übernehmen (ADR-0027).
          await db
            .update(schema.tenantAccount)
            .set({ locale: localeOf(requestLang(ctx.headers)) })
            .where(eq(schema.tenantAccount.id, member.accountId));
          for (const kind of ["terms", "privacy"] as const) {
            const id = newId();
            await db.insert(schema.consents).values({
              id,
              accountId: member.accountId,
              kind,
              version: currentVersion(kind),
              granted: true,
              grantedByUserId: user.id,
            });
            await audit(db, {
              accountId: member.accountId,
              actorUserId: user.id,
              action: "consent.granted",
              subjectType: "consent",
              subjectId: id,
              meta: { kind, version: currentVersion(kind), via: "invitation_form" },
            });
          }
          const session = await ctx.context.internalAdapter.createSession(user.id, false);
          if (!session)
            throw err("BAD_REQUEST", ProblemCode.invitationInvalid, "Anmeldung nicht möglich.");
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ ok: true as const });
        },
      ),
    },
  };
}
