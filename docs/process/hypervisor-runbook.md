# Hypervisor-Runbook (Agenten-Hierarchie)

> **Status:** Beschlossen · **Stand:** 2026-11-27 · **Verwandt:** [STATUS](../STATUS.md), [CLAUDE.md](../../CLAUDE.md), [Roadmap](../specs/11-roadmap.md)

So wurde Phase 1 umgesetzt. Eine neue Sitzung, die weiterarbeiten soll, folgt diesem Ablauf.

## 1. Rollen
- **Hypervisor (Hauptsitzung):**
  - orchestriert nur und schreibt keinen Produktcode
  - pflegt `docs/STATUS.md`, die ADRs und `CLAUDE.md` (Zusammenarbeit)
  - spricht mit dem Inhaber und holt Commit-Freigaben ein
  - entscheidet Schnittstellen-Konflikte
- **Team Leads** (`general-purpose`-Agenten im Hintergrund, dasselbe Arbeitsverzeichnis, **keine Worktrees**, weil Merges eine Freigabe bräuchten):
  - zerlegen ihre Aufgabe und starten Worker
  - prüfen die Ergebnisse und berichten dem Hypervisor
- **Worker:** von den Leads gestartet, mit enger Datei-Zuständigkeit. Sie berichten nur an ihren Lead.
- **Kommunikation** immer über den nächsthöheren Agenten. Leads sprechen nicht miteinander. Der Hypervisor leitet weiter per `SendMessage` an die Agent-ID.

## 2. Teams, Zuständigkeiten, Modelle
| Lead | Modell | Schreibt nur in |
|---|---|---|
| Platform | sonnet | Root-Konfiguration (`package.json`, `bun.lock`, `tsconfig*`, `biome.json`), `packages/api-contract`, `infra/`, `.github/`, `tests/e2e/`, `.env.example`, `CLAUDE.md`-Abschnitte „Befehle“/„Repo-Layout“ |
| Engine | opus | `packages/markup`, `packages/handwriting-engine`, `packages/paper` |
| Backend | sonnet | `apps/api` (inkl. Drizzle-Schema/Migrationen), `apps/worker` |
| Frontend | sonnet | `apps/web` |
| Documents | opus | `packages/goodnotes`, `packages/pdf-export`, `packages/worksheet` |

**Worker-Modelle** (vom Inhaber ausdrücklich gewünscht, sparsam):
- `haiku` für Routine (Gerüste, Konfiguration, Migrations- und Seed-Skripte, Doku-Nachträge, Lint-Fixes, Suchen)
- `sonnet` für normalen Produktcode und Tests
- `opus` nur für Kernlogik: Engine-Layout/Variation, Mathe-Layout, Änderungen am `.goodnotes`-Writer

**Eskalation:** Scheitert ein Worker 2× an derselben Aufgabe, wird er eine Stufe stärker neu gestartet. Jeder Agent-Aufruf bekommt explizit `model`.

## 3. Feste Regeln für alle Agenten (in jedes Briefing kopieren)
- **Niemals committen oder pushen**, keine Git-Schreibvorgänge, keine Claude-Attribution.
- Keine KI-Anbindung (ADR-0004). Daten aus `fixtures/private/` nie in Code oder Tests kopieren (ADR-0009).
- Alle Geometrie in mm. TS strict, Biome. Deutsch in Doku und UI, Bezeichner Englisch.
- **Nur in den eigenen Verzeichnissen schreiben.** `bun add`/`bun install` macht **nur Platform**, sonst gibt es Konflikte in `bun.lock`. Die Dockerfiles bauen mit `--frozen-lockfile`.
- `biome check --write` nur auf eigene Verzeichnisse anwenden, nie repo-weit.
- Am Ende: Typecheck, Lint und Tests für das eigene Paket grün. Bericht als kompakte Liste (erledigte REQ-IDs, exportierte API/Signaturen, Tests, Abweichungen, Wünsche an andere Teams).
- Die Specs des eigenen Bereichs pflegen (`Stand`, Abschnitt „Umsetzungsstand und Abweichungen“). `STATUS.md` pflegt **nur der Hypervisor**.

## 4. Ablauf einer Phase
1. **Verträge zuerst:** Neue Schnittstellen legt Platform in `api-contract` fest. Engine-, Markup- und Documents-APIs beschreibt der jeweilige Lead im Bericht.
2. **Leads parallel briefen:** Phase, REQ-IDs, Pflichtlektüre, Schnittstellen zu anderen Teams, was zuerst geliefert werden muss (blockierende Teile wie Vorlagen oder Demo-Bibliothek zuerst).
3. **Berichte einsammeln:** Änderungswünsche gebündelt an den Besitzer weitergeben. Bei Konflikten entscheidet der Hypervisor kurz und begründet es, z. B. „Zellschlüssel am letzten `:` teilen“.
4. **Integrationsrunde:** Backend und Frontend auf die finalen APIs ziehen, dann E2E durch Platform.
5. **Gate:** Der Hypervisor prüft selbst `bun run check`, Platform meldet `bun run e2e:flow` grün. Danach startet Platform die iPad-Testumgebung, der Inhaber testet, und der Hypervisor holt die **Commit-Freigabe** ein.

## 5. Gelernte Fallstricke (Phase 1)
- **Regex-Escapes gehen verloren**, wenn Agenten Dateien über Node-/Shell-Skripte schreiben (`/^[^:\s]+:\d+$/` wurde zu `/^[^:s]+:d+$/`). Für Quelltext das Write- oder Edit-Tool nutzen.
- **Vorlagenfelder enthalten Satzzeichen** (`basis.:`). Zellschlüssel `<fieldKey>:<n>` werden deshalb immer am **letzten** `:` geteilt (`parseCellKey`).
- **ZIP-Datum:** `layout()` setzt `generatedAt` deterministisch auf 1970. Der Writer klemmt die ZIP-mtime auf 1980–2099, sonst gibt es einen stillen PDF-Fallback. Das Backend übergibt beim Export `now`/`date`.
- **Better Auth „Invalid origin“:** `APP_ORIGIN` (kommagetrennt) und `API_ORIGIN` müssen zum tatsächlich genutzten Origin passen (iPad: `https://<LAN-IP>:5173`). Die E2E-API läuft separat auf :3100 mit Origin `https://localhost:5180`.
- **Vite 8** startet keinen zweiten Dev-Server ohne `--bypass-lock`, und Port 5173 ist `strictPort`. Alte Dev-Prozesse vorher beenden (`bun run dev:stop`).
- **Freigabe von Mailpit fürs LAN** (Bindung 0.0.0.0) hat die Rechteprüfung abgelehnt. Nur mit ausdrücklicher Zustimmung des Inhabers. Bis dahin bringt der Inhaber den Magic Link manuell vom PC aufs iPad.
- **Asynchrone Jobs:** `glyphs.build` läuft im Worker. Die UI zeigt `library-building-banner`, E2E pollt den Job.
- **Agent-Berichte:** Ein Lead kann nur einen Abschlussbericht schicken. Folgeaufträge gehen per `SendMessage`, die Antwort ausdrücklich per `SendMessage` anfordern.

### Ergänzt in Phase 2/4 (parallel in Worktrees)
- **Worktrees:**
  - Die Shell eines Agenten startet immer im Haupt-Repo. Jeder Befehl braucht deshalb ein `cd <worktree> && …`, jeder Write und Edit absolute Pfade.
  - Jeder Worktree hat eine eigene `.env` (gitignored, nicht automatisch dabei) und ein eigenes `bun install --frozen-lockfile`.
- **Migrationen:**
  - `db:migrate`/drizzle-kit kann die Standard-DB `gng` treffen. In Phase 4 ist Migration 0002 so auch auf `gng` gelandet. Sie war additiv, die Daten blieben erhalten.
  - Immer `DATABASE_URL` explizit setzen.
  - Eine bereits angewendete Migration nie neu generieren.
- **E2E parallel:**
  - Es gibt nur ein Portpaar (5180/3100), und die Config nutzt `reuseExistingServer`. Deshalb gilt eine Sperre: `mkdir ../gng-wt/.e2e-lock` vor dem Lauf, `rmdir` danach.
  - Die E2E-API läuft ohne `--watch`.
  - Ein laufender Docker-Worker auf derselben DB beantwortet sonst unbemerkt Jobs mit altem Code.
- **Docker:**
  - `compose up` ohne `--no-deps` erstellt nach dem Pinning oder einer Env-Änderung auch die geteilten Container neu.
  - Im Alpine-Container ist `localhost` die Adresse `::1`, Caddy-Admin bindet aber an 127.0.0.1.
- **HSTS auf `localhost`** gilt im Browser für alle Ports. Lokal deshalb nur ein kurzes `max-age`.
- **better-auth Rate Limit** braucht eine konfigurierte Client-IP (`advanced.ipAddress`), sonst gibt es einen gemeinsamen Bucket pro Pfad für alle Clients.
- **TeX-Strings** (`\frac`) nie über Bash-Heredocs schreiben: `\f` wird dort zum Seitenvorschub.
- **Windows ist deutsch:**
  - `netstat` schreibt `ABHÖREN` statt `LISTEN`. Port-Prüfungen deshalb mit `grep -E 'ABH|LISTEN'`, sonst melden sie fälschlich „frei“.
  - Prozesse nur gezielt per PID beenden. Ein Filter auf die Kommandozeile trifft auch die eigene Shell, deren Kommandozeile den Skripttext enthält.
- **`vite preview` auf 5180** wird wegen `reuseExistingServer` von späteren E2E-Läufen wiederverwendet. Dort leitet der Proxy offenbar nicht an die E2E-API weiter, das Ergebnis ist ein 500 beim Magic Link. Nach einem Preview-Test den Prozess sicher beenden.
- **Unsignierte Commits bei Abwesenheit:** Mit `git -c commit.gpgsign=false commit` (global ist `commit.gpgsign=true`). Vor dem Merge neu signieren: die Basis mit `commit --amend -S`, danach `rebase -S --onto <neue Basis> <alte Basis>` in jedem Worktree. Anschließend prüfen, dass die Trees identisch sind.
- **E2E-Bucket:** `E2E_S3_BUCKET` (Standard `gng-e2e`) trennt E2E-Objekte vom Dev-Bucket `gng`; `tests/e2e/global-setup.ts` legt ihn an (Details `infra/README.md`).
- **E2E gegen eine Wegwerf-DB:** `E2E_DATABASE_URL` auf eine eigene DB setzen (anlegen, mit explizitem `DATABASE_URL` migrieren, danach löschen). Ohne diese Variable legt E2E Testkonten in der DB aus der `.env` an, also in `gng`.
- **Passkey-E2E:** Die Playwright-Config setzt `PASSKEY_RP_ID=localhost`. Eine `.env` mit Domain-rpID würde den Test sonst brechen.
- **`bun test` nutzt die DB aus der `.env`, also `gng`.** Die DB-Tests legen dort Testkonten an und räumen sie wieder auf. Am 2026-11-28 hat ein Lauf so 48 alte Testkonten aus `gng` entfernt. `bun run check` deshalb nur mit explizitem `DATABASE_URL` auf eine frisch migrierte Wegwerf-DB laufen lassen, auch im Briefing jedes Leads.
- **Krypto (ADR-0017):** API, Worker und `crypto:migrate` brauchen `DATA_MASTER_KEY`. E2E- und Test-DBs bekommen eigene Schlüssel (Playwright-Config und `helpers.ts`).
- **Flaky Test:** `autosave.test.ts` („debounce …“) fällt unter Last etwa einmal in fünf vollen Läufen. Vor einem Gate-Urteil wiederholen.

## 6. iPad-Testumgebung (Inhaber)
- Docker Desktop muss laufen. Dann `bun run infra:up` (postgres, minio, mailpit), `bun run db:migrate` und `bun run dev`.
- **iPad:** `https://<LAN-IP>:5173` (Zertifikatswarnung bestätigen, Windows-Firewall TCP 5173). **Magic Link:** Mailpit auf dem PC `http://localhost:8025`.
- Stoppen: `bun run dev:stop`, Docker-Dienste mit `bun run infra:down`.
- Testgerät: iPad 9. Gen., Goodnotes 7.1.36, No-Name-Stift ohne Druck (mit Neigung).

## 7. Agent-IDs
Agent-IDs gelten nur innerhalb einer Sitzung. In einer neuen Sitzung werden die Leads **neu gestartet**: Briefing nach §3, Pflichtlektüre `CLAUDE.md`, `docs/STATUS.md`, dieses Runbook und die Specs des Bereichs. Den Stand der Pakete liefert die Tabelle „Was es gibt“ in `STATUS.md`.
