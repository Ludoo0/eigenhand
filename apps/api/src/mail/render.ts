/**
 * Mails im Eigenhand-Design: ein gemeinsames Layout, je Mail eine Funktion mit `{ subject, text, html }`.
 *
 * Aufbau: Tabellen-Layout (600 px), nur Inline-Styles plus ein `<style>`-Block für den dunklen Modus
 * (`prefers-color-scheme` und Outlook.com-`[data-ogsc]`/`[data-ogsb]`). Keine externen Bilder, kein
 * Tracking. Das Logo hängt als CID-Anhang an (`logoAttachments` in `./logo.ts`). Alle Werte werden
 * HTML-escaped, URLs nur als `https?:` oder relativ zugelassen. Reines TS, keine Template-Engine.
 */

export interface RenderedMail {
  subject: string;
  text: string;
  html: string;
}

export const LOGO_CID_LIGHT = "eigenhand-mark";
export const LOGO_CID_DARK = "eigenhand-mark-dark";

const ESC: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => ESC[c] ?? c);

/** Nur absolute http(s)-URLs oder Pfade (`/…`) – alles andere (javascript:, data:, …) wird abgelehnt. */
export function safeUrl(url: string): string {
  const u = url.trim();
  if (/^https?:\/\/[^\s<>"']+$/i.test(u) || /^\/(?!\/)[^\s<>"']*$/.test(u)) return u;
  throw new Error("unsafe url in mail");
}

/** Datum auf Deutsch, z. B. „6. Dezember 2026“ (Europe/Berlin). */
export const formatDateDe = (d: Date): string =>
  d.toLocaleDateString("de-DE", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Berlin",
  });

// ---------------------------------------------------------------------------
// Farben und Schriften
// ---------------------------------------------------------------------------

const C = {
  ink: "#2443C9",
  rule: "#D9DCE4",
  bg: "#FAFAF9",
  card: "#FFFFFF",
  border: "#E7E5E4",
  text: "#1C1917",
  muted: "#6B6560",
  word: "#1B1D23",
  box: "#F4F4F2",
  boxText: "#44403C",
  warnBg: "#FDF6EC",
  warnBorder: "#F3D9B1",
  warnLabel: "#8A4B06",
} as const;

const SANS = "Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const HEAD = "Manrope, Inter, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

/** Dunkle Varianten je Klasse. `bg`-Eigenschaften gehen bei Outlook.com über `[data-ogsb]`, Farben über `[data-ogsc]`. */
const DARK: [cls: string, css: string][] = [
  ["bg", "background-color:#0C0C0E !important"],
  ["card", "background-color:#16161A !important;border-color:#2A2A31 !important"],
  ["tx", "color:#F5F5F4 !important"],
  ["mu", "color:#A1A1AA !important"],
  ["wm", "color:#F5F5F4 !important"],
  ["lnk", "color:#8EA2FF !important"],
  ["rule", "border-top-color:#3A3F4C !important"],
  ["btn", "background-color:#8EA2FF !important;border-color:#8EA2FF !important"],
  ["btn-t", "color:#0C0C0E !important"],
  ["btn2", "background-color:#16161A !important;border-color:#8EA2FF !important"],
  ["btn2-t", "color:#8EA2FF !important"],
  ["box", "background-color:#1E1E24 !important"],
  ["box-t", "color:#D6D3D1 !important"],
  ["warn", "background-color:#2A2218 !important;border-color:#5C4420 !important"],
  ["warn-l", "color:#F0B45F !important"],
];

const darkBlock = (): string => {
  const rules = DARK.map(([c, css]) => `.${c}{${css}}`).join("");
  const ogs = DARK.map(([c, css]) => {
    const bg = css
      .split(";")
      .filter((p) => /^(background|border)/.test(p))
      .join(";");
    const fg = css
      .split(";")
      .filter((p) => /^color/.test(p))
      .join(";");
    return (bg ? `[data-ogsb] .${c}{${bg}}` : "") + (fg ? `[data-ogsc] .${c}{${fg}}` : "");
  }).join("");
  return (
    `:root{color-scheme:light dark;supported-color-schemes:light dark}` +
    `.logo-d{display:none}` +
    `@media (max-width:620px){.card{padding:28px 22px !important}.code{font-size:32px !important}}` +
    `@media (prefers-color-scheme:dark){${rules}.logo-l{display:none !important}` +
    `.logo-d{display:inline-block !important}}` +
    `[data-ogsc] .logo-l{display:none !important}[data-ogsc] .logo-d{display:inline-block !important}` +
    ogs
  );
};

// ---------------------------------------------------------------------------
// Bausteine (liefern HTML; Eingaben sind schon escaped bzw. Klartext, wo vermerkt)
// ---------------------------------------------------------------------------

const p = (html: string, size = 16): string =>
  `<p class="tx" style="margin:0 0 20px 0;font-family:${SANS};font-size:${size}px;line-height:1.6;color:${C.text}">${html}</p>`;

const muted = (html: string, size = 14): string =>
  `<p class="mu" style="margin:0 0 20px 0;font-family:${SANS};font-size:${size}px;line-height:1.55;color:${C.muted}">${html}</p>`;

const rule = (): string =>
  `<div class="rule" style="height:0;line-height:0;font-size:0;margin:0 0 20px 0;border-top:2px solid ${C.rule};border-radius:1px">&nbsp;</div>`;

const link = (url: string, label?: string): string => {
  const u = escapeHtml(safeUrl(url));
  return `<a class="lnk" href="${u}" style="color:${C.ink};word-break:break-all">${label ?? u}</a>`;
};

/** „Bulletproof“-Button: Tabelle mit Hintergrund + Link. `secondary`: weiß mit Rahmen in Tintenfarbe. */
const button = (url: string, label: string, secondary = false): string => {
  const u = escapeHtml(safeUrl(url));
  const l = escapeHtml(label);
  const td = secondary
    ? `class="btn2" bgcolor="#FFFFFF" style="border-radius:10px;border:2px solid ${C.ink};background-color:#FFFFFF"`
    : `class="btn" bgcolor="${C.ink}" style="border-radius:10px;border:2px solid ${C.ink};background-color:${C.ink}"`;
  const a = secondary
    ? `class="btn2-t" style="display:inline-block;padding:12px 24px;font-family:${SANS};font-size:16px;font-weight:600;line-height:20px;color:${C.ink};text-decoration:none;border-radius:10px"`
    : `class="btn-t" style="display:inline-block;padding:12px 24px;font-family:${SANS};font-size:16px;font-weight:600;line-height:20px;color:#FFFFFF;text-decoration:none;border-radius:10px"`;
  return (
    `<table role="presentation" border="0" cellspacing="0" cellpadding="0" style="margin:0 0 20px 0"><tr>` +
    `<td ${td}><a href="${u}" ${a}>${l}</a></td></tr></table>`
  );
};

const fallbackLink = (url: string): string =>
  muted(`Knopf geht nicht? Diese Adresse in den Browser kopieren:<br>${link(url)}`, 13);

const noteBox = (html: string): string =>
  `<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin:0 0 20px 0"><tr>` +
  `<td class="box box-t" bgcolor="${C.box}" style="background-color:${C.box};border-radius:10px;padding:14px 16px;font-family:${SANS};font-size:14px;line-height:1.55;color:${C.boxText}">${html}</td></tr></table>`;

const warnBox = (label: string, valueHtml: string): string =>
  `<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin:0 0 20px 0"><tr>` +
  `<td class="warn" bgcolor="${C.warnBg}" style="background-color:${C.warnBg};border:1px solid ${C.warnBorder};border-radius:12px;padding:18px 20px">${label}${valueHtml}</td></tr></table>`;

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

export interface LayoutParts {
  /** Vorschautext im Posteingang (Klartext, wird escaped). */
  preheader: string;
  /** Titel der Mail, erscheint als Überschrift im Karton (Klartext, wird escaped). */
  title: string;
  /** Inhalt des Kartons (fertiges HTML aus den Bausteinen). */
  bodyHtml: string;
  /** Fußnote unter dem Karton (Klartext, wird escaped). */
  footer: string;
}

export function layout({ preheader, title, bodyHtml, footer }: LayoutParts): string {
  const t = escapeHtml(title);
  const pad = "&#847;&zwnj;&nbsp;".repeat(40);
  return `<!doctype html>
<html lang="de" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${t}</title>
<style>${darkBlock()}</style>
</head>
<body class="bg" style="margin:0;padding:0;background-color:${C.bg}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${C.bg}">${escapeHtml(preheader)}${pad}</div>
<table role="presentation" class="bg" width="100%" border="0" cellspacing="0" cellpadding="0" bgcolor="${C.bg}" style="background-color:${C.bg}"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width:600px">
<tr><td style="padding:0 8px 20px 8px">
<table role="presentation" border="0" cellspacing="0" cellpadding="0"><tr>
<td style="padding:0 10px 0 0;vertical-align:middle"><img class="logo-l" src="cid:${LOGO_CID_LIGHT}" width="34" height="34" alt="" style="display:block;border:0;outline:none"><img class="logo-d" src="cid:${LOGO_CID_DARK}" width="34" height="34" alt="" style="display:none;border:0;outline:none"></td>
<td class="wm" style="vertical-align:middle;font-family:${HEAD};font-weight:700;font-size:21px;letter-spacing:-0.01em;color:${C.word}">Eigenhand</td>
</tr></table>
</td></tr>
<tr><td class="card" bgcolor="${C.card}" style="background-color:${C.card};border:1px solid ${C.border};border-radius:14px;padding:40px 44px">
<h1 class="tx" style="margin:0 0 20px 0;font-family:${HEAD};font-weight:700;font-size:26px;line-height:1.25;letter-spacing:-0.015em;color:${C.text}">${t}</h1>
${bodyHtml}
</td></tr>
<tr><td class="mu" style="padding:20px 8px 0 8px;font-family:${SANS};font-size:12px;line-height:1.6;color:${C.muted}">${escapeHtml(footer)}</td></tr>
</table>
</td></tr></table>
</body>
</html>
`;
}

// ---------------------------------------------------------------------------
// Mails
// ---------------------------------------------------------------------------

export function invitationMail(a: { link: string; ttlDays: number }): RenderedMail {
  const footer =
    "Du bekommst diese Mail, weil dich jemand zu Eigenhand eingeladen hat. Wenn du das nicht erwartet hast, ignoriere sie einfach. Es passiert nichts.";
  const valid = `Der Link ist ${a.ttlDays} Tage gültig und funktioniert einmal. Öffne ihn am besten auf dem Gerät, mit dem du Eigenhand nutzen willst, zum Beispiel deinem iPad.`;
  const html = layout({
    preheader: "Lege deinen Zugang an. Das dauert eine Minute.",
    title: "Du bist eingeladen",
    bodyHtml:
      p(
        "Mit Eigenhand wird getippter Text zu deiner eigenen Handschrift – als Goodnotes-Datei mit echten, editierbaren Strichen.",
      ) +
      p(
        "Lege jetzt deinen Zugang an. Das dauert eine Minute: Einwilligungen bestätigen, Passkey anlegen, fertig.",
      ) +
      button(a.link, "Zugang anlegen") +
      rule() +
      muted(escapeHtml(valid)) +
      fallbackLink(a.link),
    footer,
  });
  const text = [
    "Du bist eingeladen",
    "",
    "Mit Eigenhand wird getippter Text zu deiner eigenen Handschrift – als Goodnotes-Datei mit echten, editierbaren Strichen.",
    "",
    "Lege jetzt deinen Zugang an. Das dauert eine Minute: Einwilligungen bestätigen, Passkey anlegen, fertig.",
    "",
    `Zugang anlegen: ${a.link}`,
    "",
    valid,
    "",
    footer,
    "",
  ].join("\n");
  return { subject: "Einladung", text, html };
}

export function emailCodeMail(a: { code: string; minutes: number }): RenderedMail {
  const footer =
    "Du hast keinen Code angefordert? Dann ignoriere diese Mail. Ohne den Code passiert nichts.";
  const shown = /^\d{6}$/.test(a.code) ? `${a.code.slice(0, 3)} ${a.code.slice(3)}` : a.code;
  const html = layout({
    preheader: `Dein Code: ${shown}. ${a.minutes} Minuten gültig.`,
    title: "Dein Bestätigungscode",
    bodyHtml:
      p("Gib diesen Code im Einladungsformular ein, um deine Adresse zu bestätigen.") +
      `<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin:0 0 20px 0"><tr>` +
      `<td class="box" align="center" bgcolor="${C.box}" style="background-color:${C.box};border-radius:12px;padding:26px 8px">` +
      `<div class="tx code" style="font-family:${MONO};font-weight:600;font-size:40px;line-height:1.2;letter-spacing:0.22em;color:${C.word};padding-left:0.22em">${escapeHtml(shown)}</div>` +
      `<div class="mu" style="margin-top:8px;font-family:${SANS};font-size:13px;color:${C.muted}">${a.minutes} Minuten gültig</div>` +
      `</td></tr></table>` +
      rule() +
      muted("Gib den Code niemandem weiter. Eigenhand fragt nie per Mail oder Telefon danach."),
    footer,
  });
  const text = [
    `Dein Bestätigungscode: ${a.code}`,
    "",
    `Gib diesen Code im Einladungsformular ein, um deine Adresse zu bestätigen. Er ist ${a.minutes} Minuten gültig.`,
    "",
    "Gib den Code niemandem weiter. Eigenhand fragt nie per Mail oder Telefon danach.",
    "",
    footer,
    "",
  ].join("\n");
  return { subject: "Dein Bestätigungscode", text, html };
}

export function magicLinkMail(a: { url: string }): RenderedMail {
  const footer =
    "Du wolltest dich nicht anmelden? Dann ignoriere diese Mail. Ohne Klick passiert nichts.";
  const device =
    "Öffne den Link auf dem Gerät und im Browser, in dem du dich anmelden willst. Auf einem anderen Gerät klappt die Anmeldung nicht.";
  const html = layout({
    preheader: "Dein Anmelde-Link für Eigenhand, 15 Minuten gültig.",
    title: "Hier anmelden",
    bodyHtml:
      p("Mit diesem Knopf meldest du dich bei Eigenhand an. Ein Passwort brauchst du nicht.") +
      button(a.url, "Anmelden") +
      noteBox(escapeHtml(device)) +
      rule() +
      muted("Der Link ist 15 Minuten gültig und funktioniert einmal.") +
      fallbackLink(a.url),
    footer,
  });
  const text = [
    "Hier anmelden",
    "",
    "Mit diesem Link meldest du dich bei Eigenhand an. Ein Passwort brauchst du nicht.",
    "",
    a.url,
    "",
    device,
    "",
    "Der Link ist 15 Minuten gültig und funktioniert einmal.",
    "",
    footer,
    "",
  ].join("\n");
  return { subject: "Dein Anmelde-Link", text, html };
}

export function deletionRequestedMail(a: { effectiveAt: Date; settingsUrl: string }): RenderedMail {
  const date = formatDateDe(a.effectiveAt);
  const footer =
    "Du hast die Löschung nicht beantragt? Melde dich an und nimm sie zurück, oder wende dich an die Person, die Eigenhand für dich betreibt.";
  const html = layout({
    preheader: `Dein Konto wird am ${date} endgültig gelöscht.`,
    title: "Löschung deines Kontos beantragt",
    bodyHtml:
      p(
        "Dein Konto und alle Daten darin werden gelöscht: Handschriftproben, Profile, Dokumente und Exporte.",
      ) +
      warnBox(
        `<div style="font-family:${SANS};font-size:13px;font-weight:600;color:${C.warnLabel};text-transform:uppercase;letter-spacing:0.04em;margin-bottom:4px" class="warn-l">Endgültig gelöscht am</div>`,
        `<div class="tx" style="font-family:${HEAD};font-size:22px;font-weight:700;color:${C.text}">${escapeHtml(date)}</div>`,
      ) +
      p("Bis dahin kannst du dich anmelden und die Löschung in den Einstellungen zurücknehmen.") +
      button(a.settingsUrl, "Löschung zurücknehmen", true),
    footer,
  });
  const text = [
    "Löschung deines Kontos beantragt",
    "",
    "Dein Konto und alle Daten darin werden gelöscht: Handschriftproben, Profile, Dokumente und Exporte.",
    "",
    `Endgültig gelöscht am: ${date}`,
    "",
    "Bis dahin kannst du dich anmelden und die Löschung in den Einstellungen zurücknehmen:",
    a.settingsUrl,
    "",
    footer,
    "",
  ].join("\n");
  return { subject: "Löschung deines Kontos beantragt", text, html };
}

export function inactivityNoticeMail(a: {
  appOrigin: string;
  deleteOn: Date;
  hasAccount: boolean;
}): RenderedMail {
  const date = formatDateDe(a.deleteOn);
  const what = a.hasAccount
    ? "wird dein Zugang gelöscht, mit allen Handschriftproben, Dokumenten und Exporten."
    : "wird dein Zugang gelöscht.";
  const footer =
    "Daten, die niemand mehr nutzt, heben wir nicht ewig auf. So steht es in der Datenschutzinfo von Eigenhand.";
  const html = layout({
    preheader: `Einmal anmelden genügt. Sonst wird dein Zugang am ${date} gelöscht.`,
    title: "Du hast dich lange nicht angemeldet",
    bodyHtml:
      p(
        "Hallo, du warst seit über einem Jahr nicht mehr bei Eigenhand. Einmal anmelden genügt, dann bleibt alles, wie es ist.",
      ) +
      button(a.appOrigin, "Jetzt anmelden") +
      warnBox(
        `<div class="tx" style="font-family:${SANS};font-size:15px;font-weight:600;color:${C.text};margin-bottom:6px">Ohne Anmeldung bis zum ${escapeHtml(date)}</div>`,
        `<div class="box-t" style="font-family:${SANS};font-size:14px;line-height:1.55;color:${C.boxText}">${escapeHtml(what)}</div>`,
      ) +
      rule() +
      muted("Diese Erinnerung schicken wir nur einmal."),
    footer,
  });
  const text = [
    "Hallo,",
    "",
    "du hast dich seit über einem Jahr nicht mehr bei Eigenhand angemeldet.",
    "",
    `Anmelden genügt, dann bleibt alles, wie es ist: ${a.appOrigin}`,
    "",
    `Meldest du dich bis zum ${date} nicht an, ${what}`,
    "",
    "Diese Erinnerung schicken wir nur einmal.",
    "",
    footer,
    "",
  ].join("\n");
  return { subject: "Du hast dich lange nicht angemeldet", text, html };
}
