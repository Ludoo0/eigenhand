import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { findServerTextEn, serverTextEn } from "../src/index.ts";

const ROOT = join(import.meta.dir, "../../..");
const GERMAN =
  /[äöüßÄÖÜ„]|\b(der|die|das|den|dem|ein|eine|kein|keine|nicht|ist|hat|nur|gefunden|gibt|wird|nach|noch|angemeldet)\b/i;

/** Quelltexte, deren deutsche Meldungen in der Oberfläche oder bei MCP-Assistenten ankommen. */
const SOURCES = [
  "packages/handwriting-engine/src/layout/*.ts",
  "packages/handwriting-engine/src/math/support.ts",
  "packages/markup/src/*.ts",
  "apps/worker/src/handlers/worksheet.ts",
  "apps/api/src/{app,http,errors,auth}.ts",
  "apps/api/src/{routes,services,middleware,mcp,oauth}/**/*.ts",
];
/** Kein Meldungstext für Nutzer. */
const IGNORED = [
  /^Datenexport - Eigenhand/, // README im Datenexport, dort zweisprachig
  /^Die Bibliothek konnte nicht exportiert werden/, // dito
  /^Konto von /, // interner Kontoname
  // Interne Fehler der Analyse: gelangen nur ins Log, Nutzer sehen `describeError`
  /Zeitlimit von|Quarantäne|^(PDF|Fotos) prüfen$|^keine Foto-Seite$|^Seite 3 ist kein Foto$/,
  // Satzteile, zusammengesetzt mit „… ist zu groß.“ (eigener Test unten)
  /^(Der Upload|Das PDF|Das Foto|3 ist zu groß\.)$/,
];

/** Zeichenketten eines Quelltexts ohne Kommentare; \`\${…}\` wird durch eine Zahl ersetzt. */
function literals(code: string): string[] {
  const out: string[] = [];
  const re =
    /\/\*[\s\S]*?\*\/|\/\/[^\n]*|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`|\/(?![/*\s])(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/g;
  for (const m of code.matchAll(re)) {
    const raw = m[1] ?? m[2];
    if (raw === undefined) continue;
    out.push(
      raw
        .replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, "3")
        .replace(/\\(["`\\])/g, "$1")
        .replace(/\\n/g, "\n"),
    );
  }
  return out;
}

describe("Servertexte auf Englisch", () => {
  test("jede deutsche Meldung im Code hat eine englische Fassung", async () => {
    const missing: string[] = [];
    let known = 0;
    for (const pattern of SOURCES)
      for await (const file of new Bun.Glob(pattern).scan({ cwd: ROOT })) {
        for (const s of literals(await Bun.file(join(ROOT, file)).text())) {
          if (!/\s/.test(s) || !GERMAN.test(s) || IGNORED.some((r) => r.test(s))) continue;
          if (findServerTextEn(s) === null) missing.push(`${file}: ${s}`);
          else known++;
        }
      }
    expect(missing).toEqual([]);
    expect(known).toBeGreaterThan(60);
  });

  test("Platzhalter bleiben erhalten, auch verschachtelt", () => {
    expect(serverTextEn("Keine Glyphe für „é“ im Profil – Platzhalter (im Export leer)")).toContain(
      "“é”",
    );
    expect(
      serverTextEn("Der TeX-Befehl \\foo wird nicht unterstützt – Formel wird als Text gesetzt"),
    ).toBe("The TeX command \\foo is not supported – the formula is written as plain text");
    expect(serverTextEn("Das PDF hat mehr als 20 Seiten.")).toBe("The PDF has more than 20 pages.");
  });

  test("Zusammengesetzte Upload-Meldungen", () => {
    for (const s of ["Der Upload", "Das PDF", "Das Foto"])
      expect(findServerTextEn(`${s} ist zu groß.`)).not.toBeNull();
  });

  test("Unbekanntes bleibt stehen", () => {
    expect(serverTextEn("Missing close brace")).toBe("Missing close brace");
    expect(findServerTextEn("toString")).toBeNull();
  });
});
