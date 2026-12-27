import { describe, expect, test } from "bun:test";
import { titleForPath } from "./page-title";

describe("titleForPath", () => {
  test("jede Route hat einen Titel", () => {
    const cases: [string, string][] = [
      ["/", "Eigenhand"],
      ["/login", "Anmelden – Eigenhand"],
      ["/auth/callback", "Anmeldung – Eigenhand"],
      ["/privacy", "Datenschutz – Eigenhand"],
      ["/consent", "Einwilligung – Eigenhand"],
      ["/connect", "Zugriff erlauben – Eigenhand"],
      ["/onboarding", "Willkommen – Eigenhand"],
      ["/invitations/abc", "Einladung – Eigenhand"],
      ["/profiles", "Profile – Eigenhand"],
      ["/profiles/p1", "Profil – Eigenhand"],
      ["/profiles/p1/record", "Handschrift aufnehmen – Eigenhand"],
      ["/documents/d1", "Dokument – Eigenhand"],
      ["/documents/d1/worksheet", "Arbeitsblatt – Eigenhand"],
      ["/settings", "Einstellungen – Eigenhand"],
      ["/admin", "Verwaltung – Eigenhand"],
      ["/gibt-es-nicht", "Eigenhand"],
    ];
    for (const [path, title] of cases) expect(titleForPath(path)).toBe(title);
  });

  test("Schrägstrich am Ende ändert nichts", () => {
    expect(titleForPath("/settings/")).toBe("Einstellungen – Eigenhand");
  });
});
