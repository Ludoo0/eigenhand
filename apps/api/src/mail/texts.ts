/** Texte der Mails auf Deutsch und Englisch. `en` hat denselben Typ wie `de`, fehlende Texte fallen beim Typecheck auf. */
import type { Lang } from "../lang.ts";

const de = {
  fallbackLink: "Knopf geht nicht? Diese Adresse in den Browser kopieren:",
  invitation: {
    subject: "Einladung",
    title: "Du bist eingeladen",
    preheader: "Lege deinen Zugang an. Das dauert eine Minute.",
    intro:
      "Mit Eigenhand wird getippter Text zu deiner eigenen Handschrift – als Goodnotes-Datei mit echten, editierbaren Strichen.",
    steps:
      "Lege jetzt deinen Zugang an. Das dauert eine Minute: Einwilligungen bestätigen, Passkey anlegen, fertig.",
    button: "Zugang anlegen",
    valid: (days: number) =>
      `Der Link ist ${days} Tage gültig und funktioniert einmal. Öffne ihn am besten auf dem Gerät, mit dem du Eigenhand nutzen willst, zum Beispiel deinem iPad.`,
    footer:
      "Du bekommst diese Mail, weil dich jemand zu Eigenhand eingeladen hat. Wenn du das nicht erwartet hast, ignoriere sie einfach. Es passiert nichts.",
  },
  code: {
    subject: "Dein Bestätigungscode",
    preheader: (code: string, min: number) => `Dein Code: ${code}. ${min} Minuten gültig.`,
    intro: "Gib diesen Code im Einladungsformular ein, um deine Adresse zu bestätigen.",
    valid: (min: number) => `${min} Minuten gültig`,
    textCode: (code: string) => `Dein Bestätigungscode: ${code}`,
    textValid: (min: number) => `Er ist ${min} Minuten gültig.`,
    warning: "Gib den Code niemandem weiter. Eigenhand fragt nie per Mail oder Telefon danach.",
    footer:
      "Du hast keinen Code angefordert? Dann ignoriere diese Mail. Ohne den Code passiert nichts.",
  },
  signIn: {
    subject: "Dein Anmelde-Link",
    title: "Hier anmelden",
    preheader: "Dein Anmelde-Link für Eigenhand, 15 Minuten gültig.",
    intro: "Mit diesem Knopf meldest du dich bei Eigenhand an. Ein Passwort brauchst du nicht.",
    textIntro: "Mit diesem Link meldest du dich bei Eigenhand an. Ein Passwort brauchst du nicht.",
    button: "Anmelden",
    device:
      "Öffne den Link auf dem Gerät und im Browser, in dem du dich anmelden willst. Auf einem anderen Gerät klappt die Anmeldung nicht.",
    valid: "Der Link ist 15 Minuten gültig und funktioniert einmal.",
    footer:
      "Du wolltest dich nicht anmelden? Dann ignoriere diese Mail. Ohne Klick passiert nichts.",
  },
  deletion: {
    subject: "Löschung deines Kontos beantragt",
    preheader: (date: string) => `Dein Konto wird am ${date} endgültig gelöscht.`,
    intro:
      "Dein Konto und alle Daten darin werden gelöscht: Handschriftproben, Profile, Dokumente und Exporte.",
    dateLabel: "Endgültig gelöscht am",
    undo: "Bis dahin kannst du dich anmelden und die Löschung in den Einstellungen zurücknehmen",
    button: "Löschung zurücknehmen",
    footer:
      "Du hast die Löschung nicht beantragt? Melde dich an und nimm sie zurück, oder wende dich an die Person, die Eigenhand für dich betreibt.",
  },
  inactivity: {
    subject: "Du hast dich lange nicht angemeldet",
    preheader: (date: string) =>
      `Einmal anmelden genügt. Sonst wird dein Zugang am ${date} gelöscht.`,
    intro:
      "Hallo, du warst seit über einem Jahr nicht mehr bei Eigenhand. Einmal anmelden genügt, dann bleibt alles, wie es ist.",
    button: "Jetzt anmelden",
    until: (date: string) => `Ohne Anmeldung bis zum ${date}`,
    whatAccount: "wird dein Zugang gelöscht, mit allen Handschriftproben, Dokumenten und Exporten.",
    whatUser: "wird dein Zugang gelöscht.",
    once: "Diese Erinnerung schicken wir nur einmal.",
    textHello: "Hallo,",
    textIntro: "du hast dich seit über einem Jahr nicht mehr bei Eigenhand angemeldet.",
    textLink: (url: string) => `Anmelden genügt, dann bleibt alles, wie es ist: ${url}`,
    textUntil: (date: string, what: string) => `Meldest du dich bis zum ${date} nicht an, ${what}`,
    footer:
      "Daten, die niemand mehr nutzt, heben wir nicht ewig auf. So steht es in der Datenschutzinfo von Eigenhand.",
  },
};

export type MailTexts = typeof de;

const en: MailTexts = {
  fallbackLink: "Button not working? Copy this address into your browser:",
  invitation: {
    subject: "Your invitation to Eigenhand",
    title: "You are invited",
    preheader: "Create your account. It takes a minute.",
    intro:
      "Eigenhand turns typed text into your own handwriting – as a Goodnotes file with real, editable strokes.",
    steps:
      "Create your account now. It takes a minute: confirm the consents, set up a passkey, done.",
    button: "Create account",
    valid: (days) =>
      `The link is valid for ${days} days and works once. It is best to open it on the device you want to use Eigenhand on, for example your iPad.`,
    footer:
      "You are receiving this email because someone invited you to Eigenhand. If you did not expect it, just ignore it. Nothing will happen.",
  },
  code: {
    subject: "Your confirmation code",
    preheader: (code, min) => `Your code: ${code}. Valid for ${min} minutes.`,
    intro: "Enter this code in the invitation form to confirm your address.",
    valid: (min) => `Valid for ${min} minutes`,
    textCode: (code) => `Your confirmation code: ${code}`,
    textValid: (min) => `It is valid for ${min} minutes.`,
    warning:
      "Do not share this code with anyone. Eigenhand will never ask for it by email or phone.",
    footer: "You did not request a code? Then ignore this email. Nothing happens without the code.",
  },
  signIn: {
    subject: "Your sign-in link",
    title: "Sign in here",
    preheader: "Your sign-in link for Eigenhand, valid for 15 minutes.",
    intro: "Use this button to sign in to Eigenhand. You don’t need a password.",
    textIntro: "Use this link to sign in to Eigenhand. You don’t need a password.",
    button: "Sign in",
    device:
      "Open the link on the device and in the browser you want to sign in with. It does not work on a different device.",
    valid: "The link is valid for 15 minutes and works once.",
    footer:
      "You did not want to sign in? Then ignore this email. Nothing happens unless you open the link.",
  },
  deletion: {
    subject: "Deletion of your account requested",
    preheader: (date) => `Your account will be permanently deleted on ${date}.`,
    intro:
      "Your account and all data in it will be deleted: handwriting samples, profiles, documents and exports.",
    dateLabel: "Permanently deleted on",
    undo: "Until then you can sign in and cancel the deletion in the settings",
    button: "Cancel deletion",
    footer:
      "You did not request the deletion? Sign in and cancel it, or contact the person who runs Eigenhand for you.",
  },
  inactivity: {
    subject: "You have not signed in for a long time",
    preheader: (date) =>
      `Signing in once is enough. Otherwise your account will be deleted on ${date}.`,
    intro:
      "Hello, you have not used Eigenhand for over a year. Sign in once and everything stays as it is.",
    button: "Sign in now",
    until: (date) => `If you do not sign in by ${date}`,
    whatAccount:
      "your account will be deleted, including all handwriting samples, documents and exports.",
    whatUser: "your account will be deleted.",
    once: "We only send this reminder once.",
    textHello: "Hello,",
    textIntro: "You have not signed in to Eigenhand for over a year.",
    textLink: (url) => `Signing in is enough to keep everything as it is: ${url}`,
    textUntil: (date, what) => `If you do not sign in by ${date}, ${what}`,
    footer:
      "We do not keep data forever that nobody uses anymore, as described in the Eigenhand privacy notice.",
  },
};

export const mailTexts = (lang: Lang): MailTexts => (lang === "de" ? de : en);
