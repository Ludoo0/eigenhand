import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { handleExport } from "../../worker/src/handlers/export.ts";
import { handleGlyphsBuild } from "../../worker/src/handlers/glyphs.ts";
import { createApp } from "../src/app.ts";
import { createDb, schema } from "../src/db/index.ts";
import { createMemoryQueue } from "../src/queue.ts";
import { provisionAccount } from "../src/services/accounts.ts";
import * as engine from "../src/services/engine.ts";
import { createMemoryStorage, createS3Storage, type Storage } from "../src/storage.ts";
import { grantHandwriting, grantLegal, testCrypto } from "./helpers.ts";

const url = process.env.DATABASE_URL;

const device = { pointerType: "pen", userAgent: "test" };

for (const mode of ["memory", "minio"] as const)
  describe.skipIf(!url || (mode === "minio" && !process.env.S3_ENDPOINT))(
    `API-Integration (Postgres, ${mode})`,
    () => {
      const db = createDb(url ?? "");
      const queue = createMemoryQueue();
      const memory = createMemoryStorage();
      const storage: Storage =
        mode === "minio"
          ? createS3Storage({
              endpoint: process.env.S3_ENDPOINT ?? "",
              accessKeyId: process.env.S3_ACCESS_KEY ?? "gng",
              secretAccessKey: process.env.S3_SECRET_KEY ?? "gng-dev-secret",
              bucket: process.env.S3_BUCKET ?? "gng",
            })
          : memory;
      const tag = crypto.randomUUID().slice(0, 8);
      const users = [`a-${tag}`, `b-${tag}`];
      let accounts: string[] = [];

      const app = createApp({
        db,
        dataCrypto: testCrypto(db),
        queue,
        storage,
        sendMail: async () => {},
        getSession: async (h) => {
          const id = h.get("x-test-user");
          return id ? { userId: id, email: `${id}@test.local`, name: id } : null;
        },
      });

      const call = async (as: string | null, method: string, path: string, body?: unknown) =>
        app.request(`/api/v1${path}`, {
          method,
          headers: { ...(as ? { "x-test-user": as } : {}), "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        });

      beforeAll(async () => {
        for (const id of users)
          await db.insert(schema.user).values({ id, name: id, email: `${id}@test.local` });
        accounts = [];
        for (const id of users)
          accounts.push(
            (await provisionAccount(db, { id, email: `${id}@test.local`, name: id })).accountId,
          );
        for (const [i, id] of users.entries()) await grantLegal(db, accounts[i] ?? "", id);
      });

      afterAll(async () => {
        await db.delete(schema.tenantAccount).where(inArray(schema.tenantAccount.id, accounts));
        await db.delete(schema.user).where(inArray(schema.user.id, users));
        await db.close();
      });

      const [A, B] = users as [string, string];

      test("ohne Session: 401 Problem+JSON", async () => {
        const res = await call(null, "GET", "/profiles");
        expect(res.status).toBe(401);
        expect(((await res.json()) as { code: string }).code).toBe("auth.unauthenticated");
      });

      test("readyz prüft DB und Speicher", async () => {
        const res = await app.request("/readyz");
        expect(res.status).toBe(200);
        expect(await res.json()).toEqual({
          status: "ok",
          checks: { database: true, storage: true, plaintextRows: 0 },
        });
      });

      test("Profil, Probe, Bibliothek, Dokument, Export und Mandantentrennung", async () => {
        const me = (await (await call(A, "GET", "/me")).json()) as Record<string, unknown>;
        expect(me.accountId).toBeTruthy();
        expect(me).not.toHaveProperty("role");

        const pRes = await call(A, "POST", "/profiles", { displayName: "Test" });
        expect(pRes.status).toBe(201);
        const profile = (await pRes.json()) as { id: string };
        // AK-ACC-1: ohne Einwilligung keine Probensitzung
        const noConsent = await call(A, "POST", `/profiles/${profile.id}/sample-sessions`, {
          templateKey: engine.listTemplates()[0]?.key,
        });
        expect(noConsent.status).toBe(422);
        expect(((await noConsent.json()) as { code: string }).code).toBe("consent.required");
        await grantHandwriting(db, accounts[0] ?? "", A, profile.id);

        const set = engine.listTemplates()[0];
        const tc = set ? engine.templateCells(set)[0] : undefined;
        expect(tc).toBeDefined();
        if (!set || !tc) return;
        const sRes = await call(A, "POST", `/profiles/${profile.id}/sample-sessions`, {
          templateKey: set.key,
        });
        expect(sRes.status).toBe(201);
        const session = (await sRes.json()) as { id: string };
        const strokes = [
          {
            points: Array.from({ length: 12 }, (_, i) => ({
              x: 4 + i * 0.8,
              y: tc.guide.baselineMm - Math.sin(i / 3) * 3 - 2,
              t: i * 8,
            })),
          },
        ];
        const cellPath = `/sample-sessions/${session.id}/cells/${encodeURIComponent(tc.cellKey)}`;
        const put1 = await call(A, "PUT", cellPath, { strokes, device });
        expect(put1.status, JSON.stringify(await put1.clone().json())).toBe(200);
        // idempotent
        const put2 = await call(A, "PUT", cellPath, { strokes, device });
        expect(put2.status, JSON.stringify(await put1.clone().json())).toBe(200);
        // ADR-0017: nur Chiffrat in der DB, Klartext-Spalte leer, GET liefert die Striche zurück
        const cellRows = await db
          .select()
          .from(schema.sampleCells)
          .where(eq(schema.sampleCells.sessionId, session.id));
        expect(cellRows.length).toBe(1);
        expect(cellRows[0]?.strokes).toBeNull();
        expect(cellRows[0]?.strokesEnc?.[0]).toBe(1);
        const back = (await (await call(A, "GET", `/sample-sessions/${session.id}`)).json()) as {
          cells: { cellKey: string; strokes: unknown[] }[];
        };
        expect(back.cells.find((x) => x.cellKey === tc.cellKey)?.strokes).toEqual(strokes);

        const complete = await call(A, "POST", `/sample-sessions/${session.id}/complete`);
        expect(complete.status).toBe(202);
        const job = (await complete.json()) as { id: string; kind: string };
        expect(job.kind).toBe("glyphs.build");
        const queued = queue.jobs.find((j) => j.id === job.id);
        expect(queued).toBeDefined();
        await handleGlyphsBuild(
          { db, dataCrypto: testCrypto(db) },
          queued?.data as { accountId: string; profileId: string },
        );

        const lib = await call(A, "GET", `/profiles/${profile.id}/glyph-library`);
        expect(lib.status).toBe(200);
        expect(lib.headers.get("etag")).toBeTruthy();
        const profBefore = (await (await call(A, "GET", `/profiles/${profile.id}`)).json()) as {
          coverage: { bySet: Record<string, { captured: number }> };
        };
        expect(profBefore.coverage.bySet.saetze?.captured ?? 0).toBe(0);

        // Kontrollsatz: erzeugt keine Glyphen, muss aber in der Abdeckung als geschrieben zählen
        const sentSet = engine.getTemplate("saetze");
        const sentCell = sentSet ? engine.templateCells(sentSet)[0] : undefined;
        expect(sentCell).toBeDefined();
        if (sentCell) {
          const s2 = (await (
            await call(A, "POST", `/profiles/${profile.id}/sample-sessions`, {
              templateKey: "saetze",
            })
          ).json()) as { id: string };
          const sPut = await call(
            A,
            "PUT",
            `/sample-sessions/${s2.id}/cells/${encodeURIComponent(sentCell.cellKey)}`,
            { strokes, device },
          );
          expect(sPut.status).toBe(200);
          const c2 = await call(A, "POST", `/sample-sessions/${s2.id}/complete`);
          expect(c2.status).toBe(202);
          const job2Id = ((await c2.json()) as { id: string }).id;
          const job2 = queue.jobs.find((j) => j.id === job2Id);
          await handleGlyphsBuild(
            { db, dataCrypto: testCrypto(db) },
            job2?.data as { accountId: string; profileId: string },
          );
          const profAfter = (await (await call(A, "GET", `/profiles/${profile.id}`)).json()) as {
            coverage: { bySet: Record<string, { captured: number }> };
          };
          expect(profAfter.coverage.bySet.saetze?.captured).toBe(1);
          // Wieder öffnen: neue Sitzung enthält den gespeicherten Satz schon
          const s3 = (await (
            await call(A, "POST", `/profiles/${profile.id}/sample-sessions`, {
              templateKey: "saetze",
            })
          ).json()) as { cells: { cellKey: string; strokes: unknown[] }[] };
          expect(s3.cells.find((x) => x.cellKey === sentCell.cellKey)?.strokes.length).toBe(
            strokes.length,
          );
        }

        const dRes = await call(A, "POST", "/documents", {
          profileId: profile.id,
          title: "Übung ä",
          background: { kind: "paper", paper: { kind: "ruled", lineatur: "adult", marginMm: 0 } },
        });
        expect(dRes.status).toBe(201);
        const doc = (await dRes.json()) as { id: string; revision: number };
        const p1 = await call(A, "PATCH", `/documents/${doc.id}`, {
          revision: doc.revision,
          source: "Hallo Welt",
        });
        expect(p1.status).toBe(200);
        const stale = await call(A, "PATCH", `/documents/${doc.id}`, {
          revision: doc.revision,
          source: "x",
        });
        expect(stale.status).toBe(409);
        expect(((await stale.json()) as { code: string }).code).toBe("document.revision_conflict");

        const eRes = await call(A, "POST", `/documents/${doc.id}/exports`, { format: "goodnotes" });
        expect(eRes.status).toBe(202);
        const exp = (await eRes.json()) as { export: { id: string }; job: { id: string } };
        expect((await call(A, "GET", `/exports/${exp.export.id}/file`)).status).toBe(409);
        const exportJob = queue.jobs.find((j) => j.id === exp.job.id);
        await handleExport(
          { db, storage, dataCrypto: testCrypto(db), goodnotesEnabled: true },
          exportJob?.data as { exportId: string; accountId: string },
        );
        const file = await call(A, "GET", `/exports/${exp.export.id}/file`);
        expect(file.status).toBe(200);
        expect(file.headers.get("content-disposition") ?? "").toStartWith("attachment; filename=");
        const st = (await (await call(A, "GET", `/exports/${exp.export.id}`)).json()) as {
          format: string;
        };
        expect(file.headers.get("content-type")).toBe(
          st.format === "pdf" ? "application/pdf" : "application/octet-stream",
        );
        const fileBytes = new Uint8Array(await file.arrayBuffer());
        expect(fileBytes.byteLength).toBeGreaterThan(100);
        // Im Speicher liegt das Chiffrat, der Download ist die entschlüsselte Datei (ZIP bzw. PDF)
        const stored = await storage.get(
          (await db.select().from(schema.exports).where(eq(schema.exports.id, exp.export.id)))[0]
            ?.storageKey as string,
        );
        expect(stored[0]).toBe(1);
        expect(fileBytes[0]).not.toBe(1);
        expect(fileBytes.byteLength).toBeLessThan(stored.byteLength);

        // Mandantentrennung: Konto B sieht nichts von A.
        for (const path of [
          `/profiles/${profile.id}`,
          `/profiles/${profile.id}/glyph-library`,
          `/sample-sessions/${session.id}`,
          `/documents/${doc.id}`,
          `/exports/${exp.export.id}`,
          `/exports/${exp.export.id}/file`,
          `/jobs/${job.id}`,
        ])
          expect((await call(B, "GET", path)).status, path).toBe(404);
        expect(
          (await call(B, "PATCH", `/documents/${doc.id}`, { revision: 2, title: "x" })).status,
        ).toBe(404);
        expect((await call(B, "DELETE", `/profiles/${profile.id}`)).status).toBe(404);
        const listB = (await (await call(B, "GET", "/profiles")).json()) as { items: unknown[] };
        expect(listB.items).toHaveLength(0);

        // Löschen räumt die Export-Datei auf
        expect((await call(A, "DELETE", `/documents/${doc.id}`)).status).toBe(204);
        if (mode === "memory") expect(memory.objects.size).toBe(0);
        else expect(await storage.ping()).toBe(true);
      });
    },
  );
