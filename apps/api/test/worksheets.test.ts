import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { inflateRawSync } from "node:zlib";
import { UPLOAD_LIMITS } from "@gng/api-contract";
import { readGoodnotes, validateGoodnotes } from "@gng/goodnotes";
import { createDemoLibrary } from "@gng/handwriting-engine";
import { eq, inArray } from "drizzle-orm";
import { handleExport } from "../../worker/src/handlers/export.ts";
import {
  handleWorksheetAnalyze,
  handleWorksheetRectify,
} from "../../worker/src/handlers/worksheet.ts";
import { createApp } from "../src/app.ts";
import { isSealed } from "../src/crypto/index.ts";
import { newId } from "../src/db/ids.ts";
import { createDb, schema } from "../src/db/index.ts";
import { createMemoryQueue } from "../src/queue.ts";
import { purgeAccount } from "../src/services/account-purge.ts";
import { provisionAccount } from "../src/services/accounts.ts";
import { buildDataExportZip } from "../src/services/data-export.ts";
import { storeLibrary } from "../src/services/library.ts";
import { getSealed, loadWorksheetPdf } from "../src/services/worksheets.ts";
import { createMemoryStorage } from "../src/storage.ts";
import { createFakeCv, FAKE_FIELDS, samplePdf } from "./fake-cv.ts";
import { grantLegal, testCrypto } from "./helpers.ts";

const url = process.env.DATABASE_URL;

/** Einträge eines ZIP (Name → Text) lesen. */
function listZip(zip: Uint8Array): Map<string, string> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    const csize = v.getUint32(p + 20, true);
    const nlen = v.getUint16(p + 28, true);
    const elen = v.getUint16(p + 30, true);
    const clen = v.getUint16(p + 32, true);
    const lho = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(zip.subarray(p + 46, p + 46 + nlen));
    const start = lho + 30 + v.getUint16(lho + 26, true) + v.getUint16(lho + 28, true);
    out.set(
      name,
      new TextDecoder("latin1").decode(inflateRawSync(zip.subarray(start, start + csize))),
    );
    p += 46 + nlen + elen + clen;
  }
  return out;
}

const JPEG = (n = 64) => {
  const b = new Uint8Array(n);
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  return b;
};
const HEIC = () => {
  const b = new Uint8Array(64);
  b.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]); // ....ftypheic
  return b;
};

describe.skipIf(!url)("Arbeitsblätter (Upload, Analyse, Felder, Export)", () => {
  const db = createDb(url ?? "");
  const queue = createMemoryQueue();
  const storage = createMemoryStorage();
  const crypto2 = testCrypto(db);
  const tag = crypto.randomUUID().slice(0, 8);
  const users = {
    a: { userId: `wa-${tag}`, accountId: "" },
    b: { userId: `wb-${tag}`, accountId: "" },
  };
  const app = createApp({
    db,
    dataCrypto: crypto2,
    queue,
    storage,
    sendMail: async () => {},
    config: { rateLimitEnabled: false },
    getSession: async (h) => {
      const who = h.get("x-test-user");
      if (who !== "a" && who !== "b") return null;
      const u = users[who];
      return { userId: u.userId, email: `${u.userId}@test.local`, name: u.userId };
    },
  });
  const deps = { db, storage, dataCrypto: crypto2 };
  const call = (who: "a" | "b", method: string, path: string, body?: unknown) =>
    app.request(`/api/v1${path}`, {
      method,
      headers: { "x-test-user": who, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const upload = (who: "a" | "b", files: { bytes: Uint8Array; name: string }[], theApp = app) => {
    const fd = new FormData();
    for (const f of files) fd.append("file", new File([f.bytes as BlobPart], f.name));
    return theApp.request("/api/v1/worksheets", {
      method: "POST",
      headers: { "x-test-user": who },
      body: fd,
    });
  };
  type Ws = { id: string; analysisStatus: string; pageCount: number; usedByDocuments: number };
  const uploadPdf = async (who: "a" | "b" = "a") => {
    const res = await upload(who, [{ bytes: await samplePdf(), name: "blatt.pdf" }]);
    expect(res.status).toBe(202);
    return (await res.json()) as { worksheet: Ws; jobId: string };
  };
  const analyze = async (id: string, who: "a" | "b" = "a") => {
    await handleWorksheetAnalyze(
      { ...deps, cv: createFakeCv() },
      { accountId: users[who].accountId, worksheetId: id },
    );
  };

  beforeAll(async () => {
    for (const u of Object.values(users)) {
      await db
        .insert(schema.user)
        .values({ id: u.userId, name: u.userId, email: `${u.userId}@test.local` });
      u.accountId = (
        await provisionAccount(db, {
          id: u.userId,
          email: `${u.userId}@test.local`,
          name: u.userId,
        })
      ).accountId;
      await grantLegal(db, u.accountId, u.userId);
    }
  });
  afterAll(async () => {
    await db.delete(schema.tenantAccount).where(
      inArray(
        schema.tenantAccount.id,
        Object.values(users).map((u) => u.accountId),
      ),
    );
    await db.delete(schema.user).where(
      inArray(
        schema.user.id,
        Object.values(users).map((u) => u.userId),
      ),
    );
    await db.close();
  });

  test("Upload: 202, Quarantäne verschlüsselt, Job analyze, Original entschlüsselbar", async () => {
    const pdf = await samplePdf();
    const { worksheet, jobId } = await uploadPdf();
    expect(worksheet.analysisStatus).toBe("pending");
    expect(queue.jobs.find((j) => j.id === jobId)?.name).toBe("worksheet.analyze");
    const key = `worksheets/${users.a.accountId}/${worksheet.id}/quarantine/0.pdf`;
    const stored = storage.objects.get(key);
    expect(stored).toBeDefined();
    expect(isSealed(stored as Uint8Array)).toBe(true);
    // Klartext darf nirgends im Objekt vorkommen
    expect(new TextDecoder("latin1").decode(stored).includes("%PDF-")).toBe(false);
    expect(await getSealed(deps, users.a.accountId, key)).toEqual(pdf);
    // Alle Objekte des Arbeitsblatts sind Chiffrat
    for (const [k, v] of storage.objects)
      if (k.startsWith(`worksheets/${users.a.accountId}/${worksheet.id}/`))
        expect(isSealed(v)).toBe(true);
  });

  test("Upload-Grenzen: 415 (Typ, HEIC), 413 (Größe), 422 (gemischt, zu viele), 400 ohne Datei", async () => {
    const text = await upload("a", [
      { bytes: new TextEncoder().encode("hallo welt"), name: "a.pdf" },
    ]);
    expect(text.status).toBe(415);
    expect(((await text.json()) as { code: string }).code).toBe("upload.unsupported_type");

    const heic = await upload("a", [{ bytes: HEIC(), name: "foto.jpg" }]);
    expect(heic.status).toBe(415);
    expect(((await heic.json()) as { code: string }).code).toBe("upload.heic_unsupported");

    const bigPdf = new Uint8Array(UPLOAD_LIMITS.pdf.maxBytes + 1);
    bigPdf.set(new TextEncoder().encode("%PDF-1.7\n"));
    const r1 = await upload("a", [{ bytes: bigPdf, name: "gross.pdf" }]);
    expect(r1.status).toBe(413);
    expect(((await r1.json()) as { code: string }).code).toBe("upload.too_large");

    const bigImg = JPEG(UPLOAD_LIMITS.image.maxBytes + 1);
    expect((await upload("a", [{ bytes: bigImg, name: "gross.jpg" }])).status).toBe(413);

    const mixed = await upload("a", [
      { bytes: await samplePdf(), name: "a.pdf" },
      { bytes: JPEG(), name: "b.jpg" },
    ]);
    expect(mixed.status).toBe(422);
    expect(((await mixed.json()) as { code: string }).code).toBe("upload.too_many_files");

    const many = await upload(
      "a",
      Array.from({ length: UPLOAD_LIMITS.maxImagesPerUpload + 1 }, (_, i) => ({
        bytes: JPEG(),
        name: `${i}.jpg`,
      })),
    );
    expect(many.status).toBe(422);

    // Gesamtgröße (7 × 14,9 MB > 100 MB)
    const total = await upload(
      "a",
      Array.from({ length: 7 }, (_, i) => ({ bytes: JPEG(14.9 * 1024 * 1024), name: `${i}.jpg` })),
    );
    expect(total.status).toBe(413);

    const empty = await app.request("/api/v1/worksheets", {
      method: "POST",
      headers: { "x-test-user": "a" },
      body: new FormData(),
    });
    expect(empty.status).toBe(400);
    // Fehlgeschlagene Uploads hinterlassen keine Zeilen/Objekte
    const rows = await db
      .select()
      .from(schema.worksheets)
      .where(eq(schema.worksheets.accountId, users.a.accountId));
    for (const r of rows) expect(r.originalName.endsWith("gross.pdf")).toBe(false);
  });

  test("Rate Limit: höchstens 30 Uploads pro Stunde und Konto", async () => {
    const limited = createApp({
      db,
      dataCrypto: crypto2,
      queue: createMemoryQueue(),
      storage: createMemoryStorage(),
      sendMail: async () => {},
      getSession: async () => ({
        userId: users.b.userId,
        email: `${users.b.userId}@test.local`,
        name: users.b.userId,
      }),
    });
    let last = 0;
    for (let i = 0; i < 31; i++) {
      const r = await upload("b", [{ bytes: JPEG(), name: "x.jpg" }], limited);
      last = r.status;
      if (i < 30) expect(r.status).toBe(202);
    }
    expect(last).toBe(429);
  });

  test("mehrere Fotos ergeben ein Arbeitsblatt, Analyse legt Seiten, Ecken und Felder an", async () => {
    const res = await upload("a", [
      { bytes: JPEG(80), name: "s1.jpg" },
      { bytes: JPEG(90), name: "s2.jpg" },
    ]);
    expect(res.status).toBe(202);
    const { worksheet } = (await res.json()) as { worksheet: Ws };
    expect(worksheet.pageCount).toBe(2);
    await analyze(worksheet.id);
    const w = (await (await call("a", "GET", `/worksheets/${worksheet.id}`)).json()) as {
      analysisStatus: string;
      pages: { isPhoto?: boolean; suggestedCorners?: { confidence: number }; snap?: unknown }[];
    };
    expect(w.analysisStatus).toBe("done");
    expect(w.pages).toHaveLength(2);
    expect(w.pages[0]?.isPhoto).toBe(true);
    expect(w.pages[0]?.suggestedCorners?.confidence).toBe(0.7);
    expect(w.pages[0]?.snap).toBeDefined();
    const fields = (await (
      await call("a", "GET", `/worksheets/${worksheet.id}/fields`)
    ).json()) as {
      items: { pageIndex: number; status: string; source: string; orderIndex: number }[];
    };
    expect(fields.items).toHaveLength(FAKE_FIELDS.length * 2);
    expect(fields.items.every((f) => f.status === "suggested" && f.source === "detected")).toBe(
      true,
    );
    expect(fields.items.map((f) => f.orderIndex)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  test("Analyse-Job: Seitenbild entschlüsselt (WebP, ETag/304), Liste, Fehler → failed + analysis_error", async () => {
    const { worksheet } = await uploadPdf();
    await analyze(worksheet.id);
    const img = await call("a", "GET", `/worksheets/${worksheet.id}/pages/0/image?w=600`);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/webp");
    const etag = img.headers.get("etag") ?? "";
    expect(etag).not.toBe("");
    expect(img.headers.get("cache-control")).toContain("private");
    expect([...new Uint8Array(await img.arrayBuffer()).slice(0, 4)]).toEqual([
      0x52, 0x49, 0x46, 0x46,
    ]);
    const again = await app.request(`/api/v1/worksheets/${worksheet.id}/pages/0/image?w=600`, {
      headers: { "x-test-user": "a", "if-none-match": etag },
    });
    expect(again.status).toBe(304);
    expect((await call("a", "GET", `/worksheets/${worksheet.id}/pages/5/image`)).status).toBe(404);

    const list = (await (await call("a", "GET", "/worksheets?limit=2")).json()) as {
      items: { id: string }[];
      nextCursor: string | null;
    };
    expect(list.items.length).toBe(2);
    expect(list.nextCursor).not.toBeNull();

    const bad = await uploadPdf();
    await expect(
      handleWorksheetAnalyze(
        { ...deps, cv: createFakeCv({ failAnalyze: true }) },
        { accountId: users.a.accountId, worksheetId: bad.worksheet.id },
      ),
    ).rejects.toThrow();
    const failed = (await (await call("a", "GET", `/worksheets/${bad.worksheet.id}`)).json()) as {
      analysisStatus: string;
      analysisError?: string;
    };
    expect(failed.analysisStatus).toBe("failed");
    expect(failed.analysisError).toContain("PDF");
  });

  test("Analyse-Job: 60-s-Limit je Seite (hier 50 ms) führt zu failed", async () => {
    const { worksheet } = await uploadPdf();
    await expect(
      handleWorksheetAnalyze(
        { ...deps, cv: createFakeCv({ hangAnalyze: true }), pageTimeoutMs: 50 },
        { accountId: users.a.accountId, worksheetId: worksheet.id },
      ),
    ).rejects.toThrow(/Zeitlimit/);
    const w = (await (await call("a", "GET", `/worksheets/${worksheet.id}`)).json()) as {
      analysisStatus: string;
      analysisError?: string;
    };
    expect(w.analysisStatus).toBe("failed");
    expect(w.analysisError).toContain("zu lange");
  });

  test("Rectify: PDF → 422 not_photo; Foto: Job, manuelle und bestätigte Felder bleiben erhalten", async () => {
    const pdf = await uploadPdf();
    await analyze(pdf.worksheet.id);
    const r0 = await call("a", "POST", `/worksheets/${pdf.worksheet.id}/rectify`, {
      corners: [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: 1 },
        { x: 0, y: 1 },
      ],
    });
    expect(r0.status).toBe(422);
    expect(((await r0.json()) as { code: string }).code).toBe("worksheet.not_photo");

    const up = await upload("a", [{ bytes: JPEG(), name: "foto.jpg" }]);
    const { worksheet } = (await up.json()) as { worksheet: Ws };
    expect(
      (await call("a", "POST", `/worksheets/${worksheet.id}/rectify`, { corners: [] })).status,
    ).toBe(400);
    await analyze(worksheet.id);
    const manual = (await (
      await call("a", "POST", `/worksheets/${worksheet.id}/fields`, {
        pageIndex: 0,
        kind: "line",
        rect: { x: 10, y: 200, w: 100, h: 8 },
      })
    ).json()) as { id: string; source: string; status: string };
    expect(manual.source).toBe("manual");
    expect(manual.status).toBe("confirmed");
    const list = (await (await call("a", "GET", `/worksheets/${worksheet.id}/fields`)).json()) as {
      items: { id: string; source: string }[];
    };
    const detected = list.items.filter((f) => f.source === "detected");
    const confirmed = detected[0];
    if (!confirmed) throw new Error("kein Vorschlag");
    await call("a", "PATCH", `/worksheets/${worksheet.id}/fields/${confirmed.id}`, {
      status: "confirmed",
    });

    const res = await call("a", "POST", `/worksheets/${worksheet.id}/rectify`, {
      corners: [
        { x: 0.1, y: 0.1 },
        { x: 0.9, y: 0.1 },
        { x: 0.9, y: 0.9 },
        { x: 0.1, y: 0.9 },
      ],
      scanLook: true,
    });
    expect(res.status).toBe(202);
    const { job } = (await res.json()) as { job: { id: string; kind: string } };
    expect(job.kind).toBe("worksheet.rectify");
    expect(
      ((await (await call("a", "GET", `/worksheets/${worksheet.id}`)).json()) as Ws).analysisStatus,
    ).toBe("pending");
    // Zweiter Entzerr-Job während der Analyse wird abgewiesen
    expect(
      (
        await call("a", "POST", `/worksheets/${worksheet.id}/rectify`, {
          corners: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
            { x: 0, y: 1 },
          ],
        })
      ).status,
    ).toBe(409);

    const data = queue.jobs.find((j) => j.id === job.id)?.data as {
      accountId: string;
      worksheetId: string;
      pageIndex: number;
      corners: [never, never, never, never];
      scanLook: boolean;
    };
    expect(data.scanLook).toBe(true);
    const cv = createFakeCv();
    await handleWorksheetRectify({ ...deps, cv }, data);
    expect(cv.calls).toContain("rectify");
    expect(cv.calls).toContain("imagesToPdf");

    const after = (await (await call("a", "GET", `/worksheets/${worksheet.id}/fields`)).json()) as {
      items: { id: string; source: string; status: string; orderIndex: number }[];
    };
    const ids = after.items.map((f) => f.id);
    expect(ids).toContain(manual.id); // manuell angelegt
    expect(ids).toContain(confirmed.id); // bestätigt
    // Nicht bestätigte Vorschläge wurden ersetzt: 2 frische + bestätigter + manuelles
    const suggested = after.items.filter((f) => f.status === "suggested");
    expect(suggested).toHaveLength(FAKE_FIELDS.length - 1);
    expect(after.items).toHaveLength(FAKE_FIELDS.length - 1 + 2);
    expect(after.items.map((f) => f.orderIndex)).toEqual(after.items.map((_, i) => i));
    const w = (await (await call("a", "GET", `/worksheets/${worksheet.id}`)).json()) as Ws;
    expect(w.analysisStatus).toBe("done");
  });

  test("Felder-CRUD und Löschsperre (409 worksheet.in_use)", async () => {
    const { worksheet } = await uploadPdf();
    await analyze(worksheet.id);
    const f1 = (await (
      await call("a", "POST", `/worksheets/${worksheet.id}/fields`, {
        pageIndex: 0,
        kind: "box",
        rect: { x: 1, y: 2, w: 30, h: 10 },
        linePitchMm: 5,
      })
    ).json()) as { id: string; linePitchMm: number };
    expect(f1.linePitchMm).toBe(5);
    expect(
      (
        await call("a", "POST", `/worksheets/${worksheet.id}/fields`, {
          pageIndex: 9,
          kind: "box",
          rect: { x: 1, y: 2, w: 30, h: 10 },
        })
      ).status,
    ).toBe(422);
    const patched = await call("a", "PATCH", `/worksheets/${worksheet.id}/fields/${f1.id}`, {
      rect: { x: 5, y: 5, w: 40, h: 12 },
      orderIndex: 0,
    });
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as { rect: { x: number } }).rect.x).toBe(5);
    expect(
      (await call("a", "PATCH", `/worksheets/${worksheet.id}/fields/${newId()}`, { kind: "line" }))
        .status,
    ).toBe(404);
    expect((await call("a", "DELETE", `/worksheets/${worksheet.id}/fields/${f1.id}`)).status).toBe(
      204,
    );
    expect((await call("a", "DELETE", `/worksheets/${worksheet.id}/fields/${f1.id}`)).status).toBe(
      404,
    );

    const profile = (await (await call("a", "POST", "/profiles", { displayName: "P" })).json()) as {
      id: string;
    };
    const doc = (await (
      await call("a", "POST", "/documents", {
        profileId: profile.id,
        title: "Blatt",
        background: { kind: "worksheet", worksheetId: worksheet.id },
      })
    ).json()) as {
      id: string;
      pages: { background: { kind: string }; format: { widthMm: number } }[];
    };
    expect(doc.pages).toHaveLength(1);
    expect(doc.pages[0]?.background.kind).toBe("worksheet");
    expect(doc.pages[0]?.format.widthMm).toBe(210);
    const w = (await (await call("a", "GET", `/worksheets/${worksheet.id}`)).json()) as Ws;
    expect(w.usedByDocuments).toBe(1);
    const del = await call("a", "DELETE", `/worksheets/${worksheet.id}`);
    expect(del.status).toBe(409);
    expect(((await del.json()) as { code: string }).code).toBe("worksheet.in_use");

    expect((await call("a", "DELETE", `/documents/${doc.id}`)).status).toBe(204);
    const prefix = `worksheets/${users.a.accountId}/${worksheet.id}/`;
    expect([...storage.objects.keys()].some((k) => k.startsWith(prefix))).toBe(true);
    expect((await call("a", "DELETE", `/worksheets/${worksheet.id}`)).status).toBe(204);
    expect([...storage.objects.keys()].some((k) => k.startsWith(prefix))).toBe(false);
    expect((await call("a", "GET", `/worksheets/${worksheet.id}`)).status).toBe(404);
  });

  test("Mandantentrennung: Konto B sieht und ändert nichts von Konto A", async () => {
    const { worksheet } = await uploadPdf("a");
    await analyze(worksheet.id);
    const f = (await (await call("a", "GET", `/worksheets/${worksheet.id}/fields`)).json()) as {
      items: { id: string }[];
    };
    const fid = f.items[0]?.id ?? newId();
    const id = worksheet.id;
    for (const [m, p, b] of [
      ["GET", `/worksheets/${id}`, undefined],
      ["GET", `/worksheets/${id}/fields`, undefined],
      ["GET", `/worksheets/${id}/pages/0/image`, undefined],
      ["PATCH", `/worksheets/${id}/fields/${fid}`, { kind: "line" }],
      ["DELETE", `/worksheets/${id}/fields/${fid}`, undefined],
      ["DELETE", `/worksheets/${id}`, undefined],
    ] as const)
      expect((await call("b", m, p, b)).status, `${m} ${p}`).toBe(404);
    expect(
      (
        await call("b", "POST", `/worksheets/${id}/fields`, {
          pageIndex: 0,
          kind: "line",
          rect: { x: 1, y: 1, w: 5, h: 5 },
        })
      ).status,
    ).toBe(404);
    const list = (await (await call("b", "GET", "/worksheets?limit=100")).json()) as {
      items: { id: string }[];
    };
    expect(list.items.some((x) => x.id === id)).toBe(false);
    const pb = (await (await call("b", "POST", "/profiles", { displayName: "B" })).json()) as {
      id: string;
    };
    const stolen = await call("b", "POST", "/documents", {
      profileId: pb.id,
      background: { kind: "worksheet", worksheetId: id },
    });
    expect(stolen.status).toBe(404);
    // Feld von A bleibt unverändert
    expect((await call("a", "GET", `/worksheets/${id}/fields`)).status).toBe(200);
  });

  test("Dokument mit Arbeitsblatt: Seiten, extraPages, fieldOptions/fieldTexts, AddPage; Export .goodnotes", async () => {
    const { worksheet } = await uploadPdf();
    await analyze(worksheet.id);
    const profile = (await (
      await call("a", "POST", "/profiles", { displayName: "Demo" })
    ).json()) as {
      id: string;
    };
    await storeLibrary(
      { db, dataCrypto: crypto2 },
      {
        accountId: users.a.accountId,
        library: { ...createDemoLibrary(7), id: newId(), profileId: profile.id, version: 1 },
      },
    );
    const created = await call("a", "POST", "/documents", {
      profileId: profile.id,
      title: "Arbeitsblatt",
      background: { kind: "worksheet", worksheetId: worksheet.id },
      extraPages: { count: 2, paper: { kind: "ruled", lineatur: "adult", marginMm: 0 } },
    });
    expect(created.status).toBe(201);
    const doc = (await created.json()) as {
      id: string;
      revision: number;
      pages: { background: { kind: string } }[];
    };
    expect(doc.pages.map((p) => p.background.kind)).toEqual(["worksheet", "paper", "paper"]);

    // Arbeitsblatt, das es nicht gibt oder von dem keine Seite existiert
    expect(
      (
        await call("a", "POST", "/documents", {
          profileId: profile.id,
          background: { kind: "worksheet", worksheetId: worksheet.id, pageIndex: 3 },
        })
      ).status,
    ).toBe(422);

    const fields = (await (
      await call("a", "GET", `/worksheets/${worksheet.id}/fields`)
    ).json()) as {
      items: { id: string; kind: string }[];
    };
    const line = fields.items[0];
    const ghost = newId();
    if (!line) throw new Error("kein Feld");
    const patched = await call("a", "PATCH", `/documents/${doc.id}`, {
      revision: doc.revision,
      fieldTexts: {
        [line.id]: "Hallo Welt, das ist ein sehr langer Text, der nie in ein kleines Feld passt.",
        [ghost]: "Text ohne Feld",
      },
      fieldOptions: { [line.id]: { xHeightMm: 2.5 } },
      source: "Freier Text auf den Zusatzseiten.",
    });
    expect(patched.status).toBe(200);
    const pd = (await patched.json()) as {
      fieldOptions: Record<string, unknown>;
      revision: number;
    };
    expect(pd.fieldOptions[line.id]).toEqual({ xHeightMm: 2.5 });
    // PATCH ersetzt die Map als Ganzes
    const replaced = await call("a", "PATCH", `/documents/${doc.id}`, {
      revision: pd.revision,
      fieldOptions: {},
    });
    expect(((await replaced.json()) as { fieldOptions: object }).fieldOptions).toEqual({});
    const rev = pd.revision + 1;
    await call("a", "PATCH", `/documents/${doc.id}`, {
      revision: rev,
      fieldOptions: { [line.id]: { xHeightMm: 2.5 } },
    });

    const added = await call("a", "POST", `/documents/${doc.id}/pages`, {
      background: { kind: "worksheet", worksheetId: worksheet.id, pageIndex: 0 },
    });
    expect(added.status).toBe(201);
    expect(((await added.json()) as { background: { kind: string } }).background.kind).toBe(
      "worksheet",
    );
    expect(
      (
        await call("a", "POST", `/documents/${doc.id}/pages`, {
          background: { kind: "worksheet", worksheetId: worksheet.id },
        })
      ).status,
    ).toBe(400);

    const res = await call("a", "POST", `/documents/${doc.id}/exports`, { format: "goodnotes" });
    expect(res.status).toBe(202);
    const exp = (await res.json()) as { export: { id: string }; job: { id: string } };
    const job = queue.jobs.find((j) => j.id === exp.job.id);
    await handleExport(
      { db, storage, dataCrypto: crypto2, goodnotesEnabled: true },
      job?.data as { exportId: string; accountId: string },
    );
    const meta = (await (await call("a", "GET", `/exports/${exp.export.id}`)).json()) as {
      format: string;
      fallbackReason: string | null;
      warnings: { code: string; fieldId?: string; pageIndex: number | null }[];
      fieldOverflows?: { fieldId: string; pageIndex: number }[];
    };
    expect(meta.format, String(meta.fallbackReason)).toBe("goodnotes");
    const file = new Uint8Array(
      await (await call("a", "GET", `/exports/${exp.export.id}/file`)).arrayBuffer(),
    );
    const v = validateGoodnotes(file);
    expect(v.ok, v.issues.join("; ")).toBe(true);
    expect(readGoodnotes(file).pages.length).toBe(4); // Blatt, 2 Zusatzseiten, angehängte Blattseite
    expect(v.strokes).toBeGreaterThan(0);
    // Text für ein unbekanntes Feld wird gemeldet (mit fieldId)
    expect(meta.warnings.some((w) => w.code === "unknown_field" && w.fieldId === ghost)).toBe(true);
    // Text zu lang für das Feld: Warnung/Überlauf mit fieldId und pageIndex
    expect(
      meta.warnings.some((w) => w.fieldId === line.id && w.pageIndex === 0) ||
        meta.fieldOverflows?.some((o) => o.fieldId === line.id && o.pageIndex === 0),
    ).toBe(true);
  });

  test("Datenexport: Original entschlüsselt im ZIP; Purge entfernt alle Arbeitsblatt-Objekte", async () => {
    const { worksheet } = await uploadPdf("b");
    await analyze(worksheet.id, "b");
    const zip = await buildDataExportZip(deps, users.b.accountId);
    const files = listZip(zip);
    const original = files.get(`worksheets/${worksheet.id}/original.pdf`);
    expect(original?.startsWith("%PDF-")).toBe(true); // entschlüsselt
    const prefix = `worksheets/${users.b.accountId}/`;
    expect([...storage.objects.keys()].some((k) => k.startsWith(prefix))).toBe(true);
    await purgeAccount({ db, storage }, users.b.accountId);
    expect([...storage.objects.keys()].some((k) => k.startsWith(prefix))).toBe(false);
  });

  test("Neu analysieren: Vorschläge ersetzt, manuelle/bestätigte/abgelehnte Felder bleiben; Liste mit worksheetId", async () => {
    const { worksheet } = await uploadPdf();
    await analyze(worksheet.id);
    const first = (await (await call("a", "GET", `/worksheets/${worksheet.id}/fields`)).json()) as {
      items: { id: string }[];
    };
    const [keep, reject] = first.items;
    if (!keep || !reject) throw new Error("zu wenige Felder");
    await call("a", "PATCH", `/worksheets/${worksheet.id}/fields/${keep.id}`, {
      status: "confirmed",
    });
    await call("a", "PATCH", `/worksheets/${worksheet.id}/fields/${reject.id}`, {
      status: "rejected",
    });
    const res = await call("a", "POST", `/worksheets/${worksheet.id}/analyze`);
    expect(res.status).toBe(202);
    expect(((await res.json()) as { job: { kind: string } }).job.kind).toBe("worksheet.analyze");
    expect((await call("a", "POST", `/worksheets/${worksheet.id}/analyze`)).status).toBe(409);
    expect((await call("a", "POST", `/worksheets/${newId()}/analyze`)).status).toBe(404);
    const cv = createFakeCv();
    await handleWorksheetAnalyze(
      { ...deps, cv },
      { accountId: users.a.accountId, worksheetId: worksheet.id },
    );
    expect(cv.calls).not.toContain("normalizePdf"); // keine erneute Normalisierung
    const after = (await (await call("a", "GET", `/worksheets/${worksheet.id}/fields`)).json()) as {
      items: { id: string; status: string }[];
    };
    expect(after.items.find((f) => f.id === keep.id)?.status).toBe("confirmed");
    expect(after.items.find((f) => f.id === reject.id)?.status).toBe("rejected");
    expect(after.items).toHaveLength(FAKE_FIELDS.length); // 3 = bestätigt + abgelehnt + 1 neuer Vorschlag

    const profile = (await (await call("a", "POST", "/profiles", { displayName: "L" })).json()) as {
      id: string;
    };
    await call("a", "POST", "/documents", {
      profileId: profile.id,
      background: { kind: "worksheet", worksheetId: worksheet.id },
    });
    const list = (await (await call("a", "GET", `/documents?profileId=${profile.id}`)).json()) as {
      items: { worksheetId?: string }[];
    };
    expect(list.items[0]?.worksheetId).toBe(worksheet.id);
  });

  test("Permissions-Policy erlaubt die Kamera für die eigene Origin", async () => {
    const res = await app.request("/healthz");
    expect(res.headers.get("permissions-policy")).toContain("camera=(self)");
  });

  test("3-Seiten-Blatt: page_count stammt aus dem normalisierten PDF, Export hat 3 Seiten und einen Anhang", async () => {
    const { PDFDocument } = await import("pdf-lib");
    const d = await PDFDocument.create();
    for (let i = 0; i < 3; i++) d.addPage([595.28, 841.89]);
    const pdf3 = new Uint8Array(await d.save());
    const up = await upload("a", [{ bytes: pdf3, name: "drei.pdf" }]);
    const { worksheet } = (await up.json()) as { worksheet: Ws };
    expect(worksheet.pageCount).toBe(0); // frischer Upload, noch nicht normalisiert
    await handleWorksheetAnalyze(
      { ...deps, cv: createFakeCv({ pages: 3 }) },
      { accountId: users.a.accountId, worksheetId: worksheet.id },
    );
    const w = (await (await call("a", "GET", `/worksheets/${worksheet.id}`)).json()) as Ws;
    expect(w.pageCount).toBe(3);
    const loaded = await loadWorksheetPdf(deps, users.a.accountId, worksheet.id);
    expect(loaded.pageCount).toBe(3);

    const profile = (await (
      await call("a", "POST", "/profiles", { displayName: "D3" })
    ).json()) as {
      id: string;
    };
    await storeLibrary(
      { db, dataCrypto: crypto2 },
      {
        accountId: users.a.accountId,
        library: { ...createDemoLibrary(9), id: newId(), profileId: profile.id, version: 1 },
      },
    );
    const doc = (await (
      await call("a", "POST", "/documents", {
        profileId: profile.id,
        title: "Drei",
        background: { kind: "worksheet", worksheetId: worksheet.id },
      })
    ).json()) as { id: string; pages: unknown[] };
    expect(doc.pages).toHaveLength(3);
    const res = await call("a", "POST", `/documents/${doc.id}/exports`, { format: "goodnotes" });
    const exp = (await res.json()) as { export: { id: string }; job: { id: string } };
    await handleExport(
      { db, storage, dataCrypto: crypto2, goodnotesEnabled: true },
      queue.jobs.find((j) => j.id === exp.job.id)?.data as { exportId: string; accountId: string },
    );
    const file = new Uint8Array(
      await (await call("a", "GET", `/exports/${exp.export.id}/file`)).arrayBuffer(),
    );
    const v = validateGoodnotes(file);
    expect(v.ok, v.issues.join("; ")).toBe(true);
    const read = readGoodnotes(file);
    expect(read.pages.length).toBe(3);
    expect(read.attachments.size).toBe(1); // AK-EXP-7: Hintergrund-PDF einmal
  });
});
