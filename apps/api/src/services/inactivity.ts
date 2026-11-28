/**
 * Inaktive Konten (ADR-0017 §3, Spec 09 §6): pro Person nach 12 Monaten ohne Aktivität eine Erinnerung,
 * 30 Tage später wird gelöscht. Personen aus `ADMIN_EMAILS` sind ausgenommen.
 *
 * Aktivität setzt `user.last_active_at` (neue Session, höchstens 1×/Tag bei Anfragen, siehe `touchActivity`)
 * und die Erinnerung zurück (`inactivity_notice_at = null`).
 */
import { and, eq, lt } from "drizzle-orm";
import { type Db, schema } from "../db/index.ts";
import type { Storage } from "../storage.ts";
import { purgeAccount } from "./account-purge.ts";
import { audit } from "./audit.ts";

const { user, accountMembers } = schema;

/** Erinnerung nach so vielen Tagen ohne Aktivität. Im Test überschreibbar (`opts.noticeDays`). */
export const INACTIVITY_NOTICE_DAYS = 365;
/** Löschung so viele Tage nach der Erinnerung. Im Test überschreibbar (`opts.graceDays`). */
export const INACTIVITY_GRACE_DAYS = 30;

const DAY = 86_400_000;
/** Im Prozess höchstens stündlich je Person überhaupt die DB fragen. */
const ACTIVITY_MEMO_MS = 3_600_000;

/** Wie oft pro Person die Aktivität höchstens in die DB geschrieben wird. */
export const ACTIVITY_TOUCH_INTERVAL_MS = DAY;

export interface InactivityDeps {
  db: Db;
  storage: Storage;
  sendMail(to: string, subject: string, text: string): Promise<void>;
  /** Kleingeschriebene Admin-Adressen (ausgenommen). */
  adminEmails: string[];
  /** Öffentliche App-Adresse für den Link in der Mail. */
  appOrigin: string;
}

export interface InactivityOptions {
  now?: Date;
  noticeDays?: number;
  graceDays?: number;
}

export interface InactivityResult {
  /** Erinnerungsmails verschickt */
  notices: number;
  /** Erinnerungen zurückgesetzt (Person war inzwischen aktiv) */
  resets: number;
  /** Fällige Mitglieder entfernt (Nutzer gelöscht) */
  membersRemoved: number;
  /** Komplett fällige Konten gelöscht */
  accountsDeleted: number;
  /** Fällige Owner, die bleiben, weil im Konto noch jemand aktiv ist */
  ownersKept: number;
  /** Fällige Personen ohne Konto gelöscht */
  usersDeleted: number;
  /** Erinnerungsmails, die nicht rausgingen (neuer Versuch am nächsten Tag) */
  mailErrors: number;
}

const fmtDate = (d: Date) =>
  d.toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Berlin",
  });

/** Text der Erinnerungsmail (Deutsch). */
export function noticeMail(args: { appOrigin: string; deleteOn: Date; hasAccount: boolean }): {
  subject: string;
  text: string;
} {
  return {
    subject: "Du hast dich lange nicht angemeldet",
    text: [
      "Hallo,",
      "",
      "du hast dich seit über einem Jahr nicht mehr bei Handschrift → GoodNotes angemeldet.",
      "",
      `Anmelden genügt, dann bleibt alles, wie es ist: ${args.appOrigin}`,
      "",
      `Meldest du dich bis zum ${fmtDate(args.deleteOn)} nicht an, wird dein Zugang gelöscht.`,
      args.hasAccount
        ? "Ist im Konto niemand mehr aktiv, werden außerdem das Konto mit allen Handschriftproben, Dokumenten und Exporten gelöscht."
        : "",
      "",
      "Diese Nachricht wird nur einmal verschickt.",
    ]
      .filter((l, i, a) => l !== "" || a[i - 1] !== "")
      .join("\n"),
  };
}

/**
 * Täglicher Lauf. Reihenfolge: Erinnerungen zurücksetzen bzw. verschicken, danach fällige Personen
 * pro Konto auswerten (Mitglied entfernen, ganzes Konto löschen oder Owner behalten).
 */
export async function runInactivityJob(
  deps: InactivityDeps,
  opts: InactivityOptions = {},
): Promise<InactivityResult> {
  const { db } = deps;
  const now = opts.now ?? new Date();
  const noticeMs = (opts.noticeDays ?? INACTIVITY_NOTICE_DAYS) * DAY;
  const graceMs = (opts.graceDays ?? INACTIVITY_GRACE_DAYS) * DAY;
  const admins = new Set(deps.adminEmails.map((e) => e.toLowerCase()));
  const result: InactivityResult = {
    notices: 0,
    resets: 0,
    membersRemoved: 0,
    accountsDeleted: 0,
    ownersKept: 0,
    usersDeleted: 0,
    mailErrors: 0,
  };

  const users = await db
    .select({
      id: user.id,
      email: user.email,
      lastActiveAt: user.lastActiveAt,
      noticeAt: user.inactivityNoticeAt,
    })
    .from(user);
  const memberships = await db
    .select({
      accountId: accountMembers.accountId,
      userId: accountMembers.userId,
      role: accountMembers.role,
    })
    .from(accountMembers);
  const accountOf = new Map(memberships.map((m) => [m.userId, m.accountId]));

  // 1. Erinnerungen zurücksetzen oder verschicken; fällige Personen sammeln.
  const due = new Set<string>();
  for (const u of users) {
    if (admins.has(u.email.toLowerCase())) continue;
    let noticeAt = u.noticeAt;
    if (noticeAt && u.lastActiveAt.getTime() > noticeAt.getTime()) {
      await db.update(user).set({ inactivityNoticeAt: null }).where(eq(user.id, u.id));
      noticeAt = null;
      result.resets++;
    }
    if (!noticeAt) {
      if (now.getTime() - u.lastActiveAt.getTime() < noticeMs) continue;
      const mail = noticeMail({
        appOrigin: deps.appOrigin,
        deleteOn: new Date(now.getTime() + graceMs),
        hasAccount: accountOf.has(u.id),
      });
      try {
        await deps.sendMail(u.email, mail.subject, mail.text);
      } catch (err) {
        result.mailErrors++;
        console.error(
          JSON.stringify({ level: "warn", msg: "inactivity mail failed", err: String(err) }),
        );
        continue;
      }
      await db.update(user).set({ inactivityNoticeAt: now }).where(eq(user.id, u.id));
      await audit(db, {
        accountId: accountOf.get(u.id) ?? null,
        action: "inactivity.notice_sent",
        subjectType: "user",
        meta: { userId: u.id },
      });
      result.notices++;
      continue;
    }
    if (now.getTime() - noticeAt.getTime() >= graceMs) due.add(u.id);
  }
  if (due.size === 0) return result;

  // 2. Fällige Personen pro Konto auswerten.
  const byAccount = new Map<string, typeof memberships>();
  for (const m of memberships) {
    const list = byAccount.get(m.accountId) ?? [];
    list.push(m);
    byAccount.set(m.accountId, list);
  }
  for (const [accountId, members] of byAccount) {
    const dueMembers = members.filter((m) => due.has(m.userId));
    if (dueMembers.length === 0) continue;
    const someoneActive = members.some((m) => !due.has(m.userId));
    if (!someoneActive) {
      await audit(db, {
        accountId,
        action: "inactivity.account_deleted",
        subjectType: "account",
        subjectId: accountId,
        meta: { members: members.length },
      });
      await purgeAccount(deps, accountId);
      result.accountsDeleted++;
      continue;
    }
    for (const m of dueMembers) {
      if (m.role === "owner") {
        // Das Konto darf nicht ohne Owner sein.
        result.ownersKept++;
        continue;
      }
      await audit(db, {
        accountId,
        action: "inactivity.member_removed",
        subjectType: "user",
        meta: { userId: m.userId },
      });
      await db.delete(user).where(eq(user.id, m.userId));
      result.membersRemoved++;
    }
  }

  // 3. Fällige Personen ohne Konto: Nutzer löschen.
  for (const id of due) {
    if (accountOf.has(id)) continue;
    await audit(db, {
      action: "inactivity.user_deleted",
      subjectType: "user",
      meta: { userId: id },
    });
    await db.delete(user).where(eq(user.id, id));
    result.usersDeleted++;
  }
  return result;
}

// ---------------------------------------------------------------------------
// Aktivität erfassen
// ---------------------------------------------------------------------------

/** Neue Session: Aktivität jetzt, Erinnerung zurücksetzen (immer, ohne Drossel). */
export async function markActive(db: Db, userId: string, now = new Date()): Promise<void> {
  await db
    .update(user)
    .set({ lastActiveAt: now, inactivityNoticeAt: null })
    .where(eq(user.id, userId));
}

const lastAttempt = new Map<string, number>();

/**
 * Authentifizierte Anfrage: `last_active_at` höchstens einmal pro Tag und Person schreiben.
 * Ein Prozess-Merker verhindert, dass jede Anfrage die DB berührt; die Bedingung im UPDATE sichert
 * die Drossel auch über mehrere Prozesse (API, Test) hinweg. Fehler werden geschluckt.
 */
export async function touchActivity(db: Db, userId: string, now = new Date()): Promise<void> {
  const last = lastAttempt.get(userId);
  if (last !== undefined && now.getTime() - last < ACTIVITY_MEMO_MS) return;
  lastAttempt.set(userId, now.getTime());
  try {
    const cutoff = new Date(now.getTime() - ACTIVITY_TOUCH_INTERVAL_MS);
    await db
      .update(user)
      .set({ lastActiveAt: now, inactivityNoticeAt: null })
      .where(and(eq(user.id, userId), lt(user.lastActiveAt, cutoff)));
  } catch (err) {
    console.error(JSON.stringify({ level: "warn", msg: "touchActivity failed", err: String(err) }));
  }
}

/** Nur für Tests: Prozess-Merker leeren. */
export const resetActivityThrottle = (): void => lastAttempt.clear();
