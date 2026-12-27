/**
 * Versionierte Einwilligungen und Rechtstexte (Spec 09 §4, REQ-ACC-030/031).
 * Eine neue Version eines Rechtstexts wird hier hochgezählt; danach verlangt die API bei der
 * nächsten Anfrage `consent.required`, bis die Person die aktuelle Version bestätigt hat.
 */
import type { ConsentKind } from "@gng/api-contract";
import { and, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/index.ts";
import { schema } from "../db/index.ts";

export interface ConsentDef {
  kind: ConsentKind;
  version: string;
  /** Ohne Bestätigung ist die App nicht nutzbar. */
  required: boolean;
  perProfile: boolean;
}

export const CONSENT_DEFS: readonly ConsentDef[] = [
  { kind: "terms", version: "1", required: true, perProfile: false },
  // 2: Hinweis auf selbst verbundene KI-Assistenten (ADR-0026)
  { kind: "privacy", version: "2", required: true, perProfile: false },
  { kind: "handwriting_storage", version: "1", required: false, perProfile: true },
  { kind: "research_use", version: "1", required: false, perProfile: true },
];

export const currentVersion = (kind: ConsentKind): string =>
  CONSENT_DEFS.find((d) => d.kind === kind)?.version ?? "1";

/** Rechtstexte, die jede Person (auch Mitglieder) selbst bestätigen darf und muss. */
export const USER_LEVEL_KINDS: readonly ConsentKind[] = ["terms", "privacy"];

/** Aktuellster Eintrag je Art für diese Person (nur Rechtstexte, die jede Person selbst bestätigt). */
async function latestUserLevel(db: Db, accountId: string, userId: string) {
  const rows = await db
    .select({
      kind: schema.consents.kind,
      version: schema.consents.version,
      granted: schema.consents.granted,
    })
    .from(schema.consents)
    .where(
      and(
        eq(schema.consents.accountId, accountId),
        // Rechtstexte bestätigt jede Person selbst (Eintrag mit grantedByUserId = diese Person);
        // bestehende Owner-Einträge gelten damit weiter für den Owner.
        eq(schema.consents.grantedByUserId, userId),
        inArray(schema.consents.kind, [...USER_LEVEL_KINDS]),
      ),
    )
    .orderBy(desc(schema.consents.createdAt));
  const seen = new Map<string, { version: string; granted: boolean }>();
  for (const r of rows) if (!seen.has(r.kind)) seen.set(r.kind, r);
  return seen;
}

/** Rechtstexte, deren aktuelle Version diese Person noch nicht bestätigt hat. */
export async function missingRequiredConsents(
  db: Db,
  accountId: string,
  userId: string,
): Promise<ConsentKind[]> {
  const latest = await latestUserLevel(db, accountId, userId);
  return CONSENT_DEFS.filter((d) => d.required).flatMap((d) => {
    const l = latest.get(d.kind);
    return l?.granted && l.version === d.version ? [] : [d.kind];
  });
}

/** Aktueller Stand je Einwilligung für die Antwort von GET /account/consents/current. */
export async function currentConsentStatus(db: Db, accountId: string, userId: string) {
  const userLevel = await latestUserLevel(db, accountId, userId);
  const rows = await db
    .select({
      kind: schema.consents.kind,
      version: schema.consents.version,
      granted: schema.consents.granted,
      profileId: schema.consents.profileId,
    })
    .from(schema.consents)
    .where(eq(schema.consents.accountId, accountId))
    .orderBy(desc(schema.consents.createdAt));
  return CONSENT_DEFS.map((d) => {
    let granted = false;
    if (d.perProfile) {
      // Pro Profil: "erteilt", wenn mindestens ein Profil die aktuelle Version erteilt hat und
      // kein neuerer Widerruf für dasselbe Profil vorliegt.
      const seen = new Set<string>();
      for (const r of rows) {
        if (r.kind !== d.kind || !r.profileId || seen.has(r.profileId)) continue;
        seen.add(r.profileId);
        if (r.granted && r.version === d.version) granted = true;
      }
    } else {
      const l = userLevel.get(d.kind);
      granted = !!l?.granted && l.version === d.version;
    }
    return {
      kind: d.kind,
      version: d.version,
      required: d.required,
      perProfile: d.perProfile,
      granted,
    };
  });
}

/** Hat das Konto die Speicherung der Handschriftproben für dieses Profil erlaubt? (AK-ACC-1) */
export async function hasHandwritingConsent(
  db: Db,
  accountId: string,
  profileId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ granted: schema.consents.granted })
    .from(schema.consents)
    .where(
      and(
        eq(schema.consents.accountId, accountId),
        eq(schema.consents.profileId, profileId),
        eq(schema.consents.kind, "handwriting_storage"),
      ),
    )
    .orderBy(desc(schema.consents.createdAt))
    .limit(1);
  return row?.granted === true;
}
