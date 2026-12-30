/** Datenexport (Spec 09 REQ-ACC-040): ZIP mit allen Daten eines Kontos. Alles strikt über `inAccount`. */
import { and, asc, eq, gte } from "drizzle-orm";
import { aad, type DataCrypto, openObject, readStrokes } from "../crypto/index.ts";
import { type Db, schema } from "../db/index.ts";
import { langOf } from "../lang.ts";
import { inAccount } from "../scope.ts";
import type { Storage } from "../storage.ts";
import { strokesToInkml } from "./inkml.ts";
import { loadLibrary } from "./library.ts";
import { worksheetPrefix } from "./worksheets.ts";
import { createZip, type ZipEntry } from "./zip.ts";

const {
  tenantAccount,
  accountMembers,
  user,
  consents,
  profiles,
  sampleSessions,
  sampleCells,
  glyphLibraries,
  documents,
  pages,
  worksheets,
  auditLog,
} = schema;

const enc = new TextEncoder();
const json = (v: unknown) => enc.encode(JSON.stringify(v, null, 2));

const README_DE = `Datenexport - Eigenhand
======================================

Dieses Archiv enthaelt alle Daten deines Kontos.

Inhalt
------
account.json                          Konto, Mitglieder (E-Mail, Rolle), Einwilligungen
audit-log.json                        Protokoll des Kontos der letzten 12 Monate
profiles/<id>/profile.json            Profil mit Einstellungen
profiles/<id>/samples/<session>.json  Handschriftproben (Zellen mit Strichen, Koordinaten in mm)
profiles/<id>/samples/<session>.inkml Dieselben Proben im W3C-Format InkML
profiles/<id>/libraries/<id>.json     Glyphenbibliothek (Striche der Buchstaben)
documents/<id>.json                   Dokumente (Titel, Text, Stift, Seiten)
worksheets/<id>/original.<ext>        Hochgeladene Arbeitsblaetter (Originaldatei, bei Fotos original-<n>.<ext>)
worksheets/<id>/worksheet.json        Metadaten der Arbeitsblaetter

Formate
-------
JSON (UTF-8) und InkML (XML, http://www.w3.org/2003/InkML).
Alle Laengen sind in Millimetern, Zeiten in Millisekunden seit Strichbeginn.
Passwoerter, Tokens und Schluessel sind nicht enthalten.
`;

const README_EN = `Data export - Eigenhand
======================================

This archive contains all data of your account.

Contents
--------
account.json                          Account, members (email, role), consents
audit-log.json                        Activity log of the account for the last 12 months
profiles/<id>/profile.json            Profile with its settings
profiles/<id>/samples/<session>.json  Handwriting samples (cells with strokes, coordinates in mm)
profiles/<id>/samples/<session>.inkml The same samples in the W3C format InkML
profiles/<id>/libraries/<id>.json     Glyph library (strokes of the letters)
documents/<id>.json                   Documents (title, text, pen, pages)
worksheets/<id>/original.<ext>        Uploaded worksheets (original file, for photos original-<n>.<ext>)
worksheets/<id>/worksheet.json        Metadata of the worksheets

Formats
-------
JSON (UTF-8) and InkML (XML, http://www.w3.org/2003/InkML).
All lengths are in millimetres, times in milliseconds since the start of the stroke.
Passwords, tokens and keys are not included.
`;

function ext(name: string, mime: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name);
  if (m?.[1]) return m[1].toLowerCase();
  if (mime === "application/pdf") return "pdf";
  if (mime === "image/png") return "png";
  if (mime === "image/jpeg") return "jpg";
  return "bin";
}

export async function buildDataExportZip(
  deps: { db: Db; storage: Storage; dataCrypto: DataCrypto },
  accountId: string,
): Promise<Uint8Array> {
  const { db, storage, dataCrypto } = deps;
  const files: ZipEntry[] = [];
  const add = (name: string, data: Uint8Array) => files.push({ name, data });

  // Eigene Person (ein Nutzer, ein Konto), Konto, Einwilligungen
  const [me] = await db
    .select({ name: user.name, email: user.email })
    .from(accountMembers)
    .innerJoin(user, eq(user.id, accountMembers.userId))
    .where(eq(accountMembers.accountId, accountId));
  const [account] = await db.select().from(tenantAccount).where(eq(tenantAccount.id, accountId));
  const de = langOf(account?.locale) === "de";
  const consentRows = await db
    .select()
    .from(consents)
    .where(inAccount(consents, accountId))
    .orderBy(asc(consents.createdAt));
  add(
    "account.json",
    json({
      exportedAt: new Date().toISOString(),
      user: me,
      account: account && {
        id: account.id,
        locale: account.locale,
        createdAt: account.createdAt,
        deletionRequestedAt: account.deletionRequestedAt,
      },
      consents: consentRows.map((c) => ({
        id: c.id,
        profileId: c.profileId,
        kind: c.kind,
        version: c.version,
        granted: c.granted,
        grantedByUserId: c.grantedByUserId,
        createdAt: c.createdAt,
      })),
    }),
  );

  // Profile, Proben, Bibliotheken
  const profileRows = await db.select().from(profiles).where(inAccount(profiles, accountId));
  for (const p of profileRows) {
    add(`profiles/${p.id}/profile.json`, json(p));
    const sessions = await db
      .select()
      .from(sampleSessions)
      .where(inAccount(sampleSessions, accountId, eq(sampleSessions.profileId, p.id)));
    for (const s of sessions) {
      const cellRows = await db
        .select()
        .from(sampleCells)
        .where(inAccount(sampleCells, accountId, eq(sampleCells.sessionId, s.id)))
        .orderBy(asc(sampleCells.cellKey));
      // Der Export enthält die Striche im Klartext (Art. 20); das ZIP selbst wird beim Ablegen verschlüsselt.
      const cells = [];
      for (const { strokesEnc: _enc, ...row } of cellRows)
        cells.push({
          ...row,
          strokes: await readStrokes(dataCrypto, accountId, aad.sampleCell(row.id), {
            strokes: row.strokes,
            strokesEnc: _enc,
          }),
        });
      add(`profiles/${p.id}/samples/${s.id}.json`, json({ session: s, cells }));
      add(
        `profiles/${p.id}/samples/${s.id}.inkml`,
        enc.encode(
          strokesToInkml({
            title: `${p.displayName} - ${s.templateKey}`,
            cells: cells.map((c) => ({ label: c.label, cellKey: c.cellKey, strokes: c.strokes })),
            device: s.deviceInfo,
          }),
        ),
      );
    }
    const libs = await db
      .select({ id: glyphLibraries.id })
      .from(glyphLibraries)
      .where(inAccount(glyphLibraries, accountId, eq(glyphLibraries.profileId, p.id)));
    for (const l of libs) {
      try {
        add(
          `profiles/${p.id}/libraries/${l.id}.json`,
          json(await loadLibrary(deps, accountId, l.id)),
        );
      } catch (err) {
        add(
          `profiles/${p.id}/libraries/${l.id}.${de ? "FEHLER" : "ERROR"}.txt`,
          enc.encode(
            `${de ? "Die Bibliothek konnte nicht exportiert werden" : "The library could not be exported"}: ${String(err)}\n`,
          ),
        );
      }
    }
  }

  // Dokumente
  const docs = await db.select().from(documents).where(inAccount(documents, accountId));
  for (const d of docs) {
    const ps = await db
      .select()
      .from(pages)
      .where(inAccount(pages, accountId, eq(pages.documentId, d.id)))
      .orderBy(asc(pages.position));
    add(
      `documents/${d.id}.json`,
      json({
        id: d.id,
        profileId: d.profileId,
        title: d.title,
        source: d.source,
        fieldTexts: d.fieldTexts,
        fieldOptions: d.fieldOptions,
        pen: d.pen,
        seed: d.seed,
        revision: d.revision,
        libraryId: d.libraryId,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
        pages: ps.map((pg) => ({
          position: pg.position,
          format: pg.format,
          background: pg.background,
        })),
      }),
    );
  }

  // Arbeitsblaetter
  const ws = await db.select().from(worksheets).where(inAccount(worksheets, accountId));
  for (const w of ws) {
    const { storageKey, normalizedPdfKey, pagesMeta, ...meta } = w;
    add(
      `worksheets/${w.id}/worksheet.json`,
      json({
        ...meta,
        pagesMeta: pagesMeta.map(({ widthMm, heightMm, hasVectorLines }) => ({
          widthMm,
          heightMm,
          hasVectorLines,
        })),
      }),
    );
    // Originale (Quarantaene-Ablage, verschluesselt) entschluesselt ins ZIP; bei Fotos eine Datei je Seite.
    try {
      const keys = (await storage.list(`${worksheetPrefix(accountId, w.id)}quarantine/`)).sort(
        (a, b) =>
          (Number.parseInt(a.split("/").pop() ?? "0", 10) || 0) -
          (Number.parseInt(b.split("/").pop() ?? "0", 10) || 0),
      );
      if (keys.length === 0) keys.push(storageKey);
      for (const [i, key] of keys.entries()) {
        const bytes = await openObject(dataCrypto, accountId, key, await storage.get(key));
        const e = key.split(".").pop() || ext(w.originalName, w.mime);
        add(
          keys.length === 1
            ? `worksheets/${w.id}/original.${ext(w.originalName, w.mime)}`
            : `worksheets/${w.id}/original-${i + 1}.${e}`,
          bytes,
        );
      }
    } catch {
      // Original nicht (mehr) vorhanden: Export trotzdem fortsetzen
    }
  }

  // Audit-Auszug (12 Monate)
  const since = new Date();
  since.setMonth(since.getMonth() - 12);
  const audit = await db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.accountId, accountId), gte(auditLog.createdAt, since)))
    .orderBy(asc(auditLog.createdAt));
  add(
    "audit-log.json",
    json(
      audit.map((a) => ({
        at: a.createdAt,
        action: a.action,
        actorUserId: a.actorUserId,
        subjectType: a.subjectType,
        subjectId: a.subjectId,
        meta: a.meta,
      })),
    ),
  );
  add("README.txt", enc.encode(de ? README_DE : README_EN));

  return createZip(files);
}
