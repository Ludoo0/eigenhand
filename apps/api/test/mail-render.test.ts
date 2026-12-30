import { describe, expect, test } from "bun:test";
import nodemailer from "nodemailer";
import {
  deletionRequestedMail,
  emailCodeMail,
  escapeHtml,
  formatDate,
  inactivityNoticeMail,
  invitationMail,
  magicLinkMail,
  safeUrl,
} from "../src/mail/render.ts";
import { createMailer } from "../src/mailer.ts";

const LINK = "https://eigenhand.example.org/invitations/abc123";

describe("Mail-Rendering", () => {
  test("Einladung: Betreff, Link in Text und HTML, Gültigkeit", () => {
    const m = invitationMail({ link: LINK, ttlDays: 7 });
    expect(m.subject).toBe("Einladung");
    expect(m.text).toContain(LINK);
    expect(m.text).toContain("7 Tage");
    expect(m.html).toContain(`href="${LINK}"`);
    expect(m.html).toContain("Zugang anlegen");
    expect(m.html).toContain('lang="de"');
    expect(m.html).toContain("prefers-color-scheme:dark");
    expect(m.html).toContain("cid:eigenhand-mark-dark");
    expect(m.html).not.toMatch(/src="https?:/);
  });

  test("Code: 6 Ziffern am Stück im Text, gruppiert im HTML", () => {
    const m = emailCodeMail({ code: "482913", minutes: 10 });
    expect(m.subject).toBe("Dein Bestätigungscode");
    expect(m.text).toContain("Dein Bestätigungscode: 482913");
    expect(/\b(\d{6})\b/.exec(m.text)?.[1]).toBe("482913");
    expect(m.html).toContain("482 913");
    expect(m.html).toContain("10 Minuten");
  });

  test("Magic Link: Link roh im Text, im HTML als Knopf und Klartext", () => {
    const url = "https://x.test/api/auth/magic-link/verify?token=a&callbackURL=%2F";
    const m = magicLinkMail({ url });
    expect(m.text).toContain(url);
    expect(m.html).toContain("token=a&amp;callbackURL=%2F");
    expect(m.html).not.toContain("token=a&callbackURL");
    expect(m.text).toContain("15 Minuten");
  });

  test("Löschung: deutsches Datum (Europe/Berlin) und Link", () => {
    const m = deletionRequestedMail({
      effectiveAt: new Date("2026-12-05T23:30:00Z"), // 00:30 am 6.12. in Berlin
      settingsUrl: "https://eigenhand.example.org/settings",
    });
    expect(m.text).toContain("6. Dezember 2026");
    expect(m.html).toContain("6. Dezember 2026");
    expect(m.text).toContain("https://eigenhand.example.org/settings");
    expect(m.html).toContain('href="https://eigenhand.example.org/settings"');
    expect(formatDate(new Date("2026-03-01T12:00:00Z"), "de")).toBe("1. März 2026");
  });

  test("Inaktivität: Datum, Link, Kontohinweis", () => {
    const deleteOn = new Date("2026-12-29T12:00:00Z");
    const a = inactivityNoticeMail({ appOrigin: "https://app.test", deleteOn, hasAccount: true });
    expect(a.text).toContain("https://app.test");
    expect(a.text).toContain("29. Dezember 2026");
    expect(a.text).toContain("Handschriftproben");
    expect(a.html).toContain("29. Dezember 2026");
    const b = inactivityNoticeMail({ appOrigin: "https://app.test", deleteOn, hasAccount: false });
    expect(b.text).not.toContain("Handschriftproben");
  });

  test("Englisch: alle Mails ohne deutsche Reste, gleiche Links und Werte", () => {
    const at = new Date("2026-12-05T23:30:00Z");
    const mails = [
      invitationMail({ link: LINK, ttlDays: 7 }, "en"),
      emailCodeMail({ code: "482913", minutes: 10 }, "en"),
      magicLinkMail({ url: LINK }, "en"),
      deletionRequestedMail({ effectiveAt: at, settingsUrl: "https://app.test/settings" }, "en"),
      inactivityNoticeMail({ appOrigin: "https://app.test", deleteOn: at, hasAccount: true }, "en"),
      inactivityNoticeMail(
        { appOrigin: "https://app.test", deleteOn: at, hasAccount: false },
        "en",
      ),
    ];
    for (const m of mails) {
      expect(m.html).toContain('<html lang="en"');
      const visible = `${m.subject} ${m.text} ${m.html.replace(/<style[\s\S]*?<\/style>|<[^>]+>/g, " ")}`;
      expect(visible).not.toMatch(/[äöüÄÖÜß]|\b(und|der|die|das|nicht|dein|deine|du|ist|für)\b/i);
    }
    expect(mails[0]?.text).toContain(LINK);
    expect(mails[0]?.text).toContain("7 days");
    expect(mails[1]?.text).toContain("Your confirmation code: 482913");
    expect(mails[3]?.text).toContain("6 December 2026");
    expect(mails[4]?.html).toContain("6 December 2026");
  });

  test("HTML-Escaping und URL-Prüfung", () => {
    expect(escapeHtml(`<script>"a"&'b'</script>`)).toBe(
      "&lt;script&gt;&quot;a&quot;&amp;&#39;b&#39;&lt;/script&gt;",
    );
    expect(() => safeUrl("javascript:alert(1)")).toThrow();
    expect(() => safeUrl("data:text/html,x")).toThrow();
    expect(() => safeUrl("//evil.test/x")).toThrow();
    expect(safeUrl("/settings")).toBe("/settings");
    expect(() => invitationMail({ link: "javascript:alert(1)", ttlDays: 7 })).toThrow();
    expect(() => invitationMail({ link: `https://a.test/"><script>`, ttlDays: 7 })).toThrow();
    const m = emailCodeMail({ code: "<script>x</script>", minutes: 5 });
    expect(m.html).not.toContain("<script>");
    expect(m.html).toContain("&lt;script&gt;");
    expect(() =>
      inactivityNoticeMail({
        appOrigin: "https://a.test/?q=<b>",
        deleteOn: new Date(),
        hasAccount: true,
      }),
    ).toThrow();
    const m3 = invitationMail({ link: "https://a.test/?a=1&b=2", ttlDays: 7 }).html;
    expect(m3).toContain("a=1&amp;b=2");
  });
});

describe("createMailer", () => {
  const smtp = { SMTP_FROM: "Eigenhand <noreply@example.test>" } as never;

  test("ohne html: nur Text, keine Anhänge", async () => {
    let sent: Record<string, unknown> = {};
    const send = createMailer(smtp, {
      sendMail: async (m: Record<string, unknown>) => {
        sent = m;
      },
    } as never);
    await send("a@example.test", "S", "T");
    expect(sent.html).toBeUndefined();
    expect(sent.attachments).toBeUndefined();
  });

  test("mit html: multipart/alternative-Inhalt mit CID-Logos", async () => {
    let raw = "";
    const stream = nodemailer.createTransport({ streamTransport: true, buffer: true });
    const send = createMailer(smtp, {
      sendMail: async (m: Record<string, unknown>) => {
        const info = (await stream.sendMail(m)) as unknown as { message: Buffer };
        raw = info.message.toString("utf8");
      },
    } as never);
    const m = magicLinkMail({ url: "https://x.test/v?t=1" });
    await send("a@example.test", m.subject, m.text, m.html);
    expect(raw).toContain("multipart/related");
    expect(raw).toContain("multipart/alternative");
    expect(raw).toContain("text/plain");
    expect(raw).toContain("text/html");
    expect(raw).toContain("Content-ID: <eigenhand-mark>");
    expect(raw).toContain("Content-ID: <eigenhand-mark-dark>");
    expect(raw).toContain("image/png");
  });
});
