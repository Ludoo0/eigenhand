/**
 * Wandelt die vorgerenderten Seiten `apps/web/dist/landing.html` und `privacy.html` samt englischer Fassung
 * `*-en.html` (Platzhalter laut ADR-0025) beim Bauen des Web-Images in Caddy-Templates (`*.tpl.html`), das das Gateway zur Laufzeit füllt
 * (infra/Caddyfile.prod, Direktive `templates`, Delimiter `@@{ … }@@`).
 *
 * Aufruf: bun infra/scripts/landing-template.ts <dist-Ordner>
 * Schreibt <dist>/*.tpl.html und löscht die Rohdateien (die Rohdatei mit Platzhaltern soll nie
 * ausgeliefert werden). Fehlt eine der Dateien oder bleibt ein Platzhalter übrig, bricht der Build ab.
 *
 * Die Validierung der Werte (nur https:/mailto:, Zahl 100–2000, Standard-Label) steht im Prelude und läuft
 * zur Laufzeit im Template; alle Ausgaben laufen durch `html`.
 */
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const OPEN = "@@{";
export const CLOSE = "}@@";
const act = (s: string) => `${OPEN}${s}${CLOSE}`;

/** Gültige URL: nur https: oder mailto:, ohne Leerraum. Sonst gilt der Wert als nicht gesetzt. */
const URL_RE = "^(?i:https://|mailto:)[^[:space:]]+$";

export const PRELUDE = [
  act('- $origin := env "PUBLIC_ORIGIN" | trim | trimSuffix "/" -'),
  act('- $contact := env "LANDING_CONTACT_URL" | trim -'),
  act(`- if not (regexMatch "${URL_RE}" $contact) -`),
  act('- $contact = "" -'),
  act("- end -"),
  act('- $imprint := env "LEGAL_IMPRINT_URL" | trim -'),
  act(`- if not (regexMatch "${URL_RE}" $imprint) -`),
  act('- $imprint = "" -'),
  act("- end -"),
  act('- $label := env "LANDING_CONTACT_LABEL" | trim -'),
  act('- if eq $label "" -'),
  act('- $label = "Zugang anfragen" -'),
  act("- end -"),
  act("- $max := 600 -"),
  act('- $m := env "DEMO_MAX_CHARS" | trim -'),
  act('- if regexMatch "^[0-9]{3,4}$" $m -'),
  act("- $n := int $m -"),
  act("- if and (ge $n 100) (le $n 2000) -"),
  act("- $max = $n -"),
  act("- end -"),
  act("- end -"),
].join("");

const REPLACEMENTS: [string, string][] = [
  ["__LANDING_ORIGIN__", act("$origin")],
  ["__LANDING_CONTACT_URL__", act("html $contact")],
  ["__LANDING_CONTACT_LABEL__", act("html $label")],
  ["__LANDING_IMPRINT_URL__", act("html $imprint")],
  ["__DEMO_MAX_CHARS__", act("$max")],
  ["<!--LANDING:IF:CONTACT-->", act("if $contact")],
  ["<!--LANDING:ENDIF:CONTACT-->", act("end")],
  ["<!--LANDING:IF:NOCONTACT-->", act("if not $contact")],
  ["<!--LANDING:ENDIF:NOCONTACT-->", act("end")],
  ["<!--LANDING:IF:IMPRINT-->", act("if $imprint")],
  ["<!--LANDING:ENDIF:IMPRINT-->", act("end")],
];

/** Erlaubte Platzhalter je Seite (alles andere, was nach Ersetzen übrig bleibt, bricht den Build ab). */
const PRIVACY_ALLOWED = new Set(["__LANDING_ORIGIN__", "__LANDING_IMPRINT_URL__", "IMPRINT"]);

export type Page = "landing" | "privacy";

export function toTemplate(html: string, page: Page = "landing", name = `${page}.html`): string {
  if (html.includes(OPEN) || html.includes(CLOSE)) {
    throw new Error(`${name} enthält den Template-Delimiter ${OPEN} / ${CLOSE}`);
  }
  if (page === "privacy") {
    const used = html.match(
      /__LANDING_[A-Z_]*__|__DEMO_[A-Z_]*__|<!--LANDING:(?:END)?IF:([A-Z]+)-->/g,
    );
    const bad = (used ?? []).filter((m) => {
      const block = m.match(/^<!--LANDING:(?:END)?IF:([A-Z]+)-->$/)?.[1];
      return !PRIVACY_ALLOWED.has(block ?? m);
    });
    if (bad.length)
      throw new Error(`${name}: unbekannter Platzhalter ${[...new Set(bad)].join(", ")}`);
  }
  let out = html;
  for (const [from, to] of REPLACEMENTS) out = out.split(from).join(to);
  const rest = out.match(/__LANDING_[A-Z_]*__|__DEMO_[A-Z_]*__|<!--LANDING:[^>]*-->/g);
  if (rest) throw new Error(`${name}: unbekannter Platzhalter ${[...new Set(rest)].join(", ")}`);
  // Prelude hinter <!doctype …>, damit sein (leerer) Output nichts vor den Doctype stellt: Trim-Marker
  // schlucken den Leerraum, das Prelude erzeugt keine Ausgabe.
  return PRELUDE + out;
}

if (import.meta.main) {
  const dist = process.argv[2];
  if (!dist) {
    console.error("Aufruf: bun infra/scripts/landing-template.ts <dist-Ordner>");
    process.exit(2);
  }
  const pages = [
    ["landing", "landing"],
    ["landing-en", "landing"],
    ["privacy", "privacy"],
    ["privacy-en", "privacy"],
  ] as const;
  for (const [file, page] of pages) {
    const src = join(dist, `${file}.html`);
    if (!existsSync(src)) {
      console.error(
        `${src} fehlt. Der Web-Build muss die vorgerenderte Seite erzeugen (ADR-0025, Schnittstelle Frontend/Platform).`,
      );
      process.exit(1);
    }
    writeFileSync(
      join(dist, `${file}.tpl.html`),
      toTemplate(readFileSync(src, "utf8"), page, `${file}.html`),
    );
    rmSync(src);
    console.log(`${file}.tpl.html erzeugt, ${file}.html entfernt`);
  }
}
