# infra – Betrieb und LAN-Zugriff

## Entwicklung (empfohlen)
```
cp .env.example .env
bun run infra:up        # Postgres, MinIO (+Bucket), Mailpit
bun run db:migrate
bun run dev             # api :3000, worker, web https://<LAN-IP>:5173
```
Vite lauscht auf allen Interfaces (`host: true`) mit selbstsigniertem Zertifikat und leitet `/api` an `http://localhost:3000` weiter. Das iPad ruft `https://<LAN-IP>:5173` auf (IP steht in der Vite-Ausgabe unter „Network“). Mails (Magic Link) landen in Mailpit: http://localhost:8025.

## Vollständiger Stack (Docker, mit Caddy)
```
GNG_HOSTS="localhost, 192.168.x.y" bun run stack:up   # baut api/worker/web und startet alles inkl. Caddy
```
`GNG_HOSTS` (Komma-Liste, auch in `.env`) bestimmt, für welche Namen/IPs Caddy ein Zertifikat ausstellt. Danach: `https://localhost` bzw. `https://<LAN-IP>`. Migrationen laufen automatisch (Service `migrate`). Stoppen: `bun run infra:down`.
Windows-Firewall: eingehend TCP 443 (und 5173 für Dev) im Privatnetz erlauben.

## APP_ORIGIN und API_ORIGIN
- `APP_ORIGIN` (`.env`): Origin(s), über die die Web-App geöffnet wird; sonst lehnt Better Auth mit „Invalid origin“ ab. Mehrere Origins kommagetrennt, z. B. `https://localhost:5173,https://<LAN-IP>:5173,https://<LAN-IP>`.
- `API_ORIGIN`: Origin, unter dem die API aus Sicht des Browsers erreichbar ist (Basis der Magic Links). Dev über den Vite-Proxy: derselbe Origin wie die Web-App (`https://<LAN-IP>:5173`); hinter Caddy der Caddy-Origin (`https://<LAN-IP>`).
- Die E2E-Config setzt beide auf `https://localhost:5180`. Eine schon laufende API (Port 3000, `reuseExistingServer`) muss mit diesen Werten laufen; der Docker-`api`-Container vorher stoppen (`docker stop gng-api-1 gng-worker-1`).

## Zertifikatswarnung auf dem iPad
Beide Varianten nutzen eigene Zertifikate (Caddy: interne CA, Vite: selbstsigniert), deshalb zeigt Safari eine Warnung.
- **Schnell:** Warnung bestätigen („Details“ → „Webseite trotzdem öffnen“). Für `getCoalescedEvents`/Secure Context reicht das.
- **Sauber (Caddy):** Root-CA exportieren und auf dem iPad installieren:
  1. `docker cp gng-caddy-1:/data/caddy/pki/authorities/local/root.crt caddy-root.crt`
  2. Per AirDrop/Mail aufs iPad, öffnen, „Profil laden“ (Einstellungen → Allgemein → VPN & Geräteverwaltung → installieren).
  3. Einstellungen → Allgemein → Info → Zertifikatsvertrauenseinstellungen → Root vollständig vertrauen.
  Die CA gehört nicht ins Repo (`caddy-root.crt` ist in `.gitignore`). Wird die LAN-IP geändert, `GNG_HOSTS` anpassen und Caddy neu starten.

## Hinweise
- MinIO-Image: `bitnamilegacy/minio` (die offiziellen Images sind nicht mehr abrufbar); Bun ist auf 1.4.4 gepinnt.
- Ports sind nur an 127.0.0.1 gebunden (Postgres, MinIO, Mailpit); nach außen sind nur Caddy (80/443) bzw. Vite offen.
