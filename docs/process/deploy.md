# Deployment (production)

> **As of:** 2026-12-30 · Applies to `docker-compose.prod.yml`. For local development and the local Docker stack see [infra/README.md](../../infra/README.md) (German). Tried out: the stack without a domain (HTTP and HTTPS on localhost), backup, restore, remote upload. See “What has been tested” for what has not.

## Overview
One stack, two ways to run it. All services belong to the compose project `eigenhand` and have **no host ports** (except the gateway in standalone mode):

| Service | Purpose |
|---|---|
| `postgres`, `s3` (+ `s3-init`) | database and S3 storage (RustFS, ADR-0023; optional, external S3 is possible). `s3-init` creates the bucket through the S3 API |
| `migrate` | one-off job: database migrations (uses the `api` image) |
| `api`, `worker` | HTTP API, background jobs |
| `worksheet-worker` | sandbox for uploaded worksheets (network `sandbox`, `internal: true`, no internet, ADR-0018) |
| `web` | frontend (nginx) |
| `gateway` | Caddy: the only entry point, security headers, `/metrics` and `/readyz` answer 404 from outside |
| `backup` | daily encrypted backup, optional upload to S3 |

There is no built-in mail server. Signing in works by email, so an **external SMTP server** is required (`SMTP_HOST`).

## Requirements
- A server with Docker Engine ≥ 25 and Docker Compose v2 (≥ 2.24, because of `required: false` in `depends_on`), **at least 4 GB of RAM** (building the images with opencv/sharp; at runtime the sandbox worker uses up to 2 GB) and about 10 GB of disk space for images and data. If you only pull images from GHCR you do not need the memory for building, but still at least 2 GB.
- DNS: an A/AAAA record of the domain (e.g. `eigenhand.example.org`) that points to the server.
- Access to an external SMTP server (host, port, login) with a matching sender (SPF/DKIM).
- Option A only: the firewall allows incoming TCP 80 and 443 and UDP 443 (HTTP/3). Keep everything else closed (Postgres, S3 and the API are never published).

## Configuration (both options)
1. Copy `.env.production.example` (option A: to `.env`; option B: paste the values into the Dokploy environment).
2. Generate the secrets, the commands are in the template: `POSTGRES_PASSWORD`, `S3_SECRET_KEY`, `BETTER_AUTH_SECRET`, `DATA_MASTER_KEY` (`openssl rand -base64 32`), `BACKUP_PASSPHRASE`.
3. Set `EIGENHAND_DOMAIN`, the `SMTP_*` values and `ADMIN_EMAILS` (your own address, otherwise nobody can sign in).
4. **Keep `DATA_MASTER_KEY` and `BACKUP_PASSPHRASE` in separate places** (two entries in your password manager plus an offline copy, never together with the backups). Without `DATA_MASTER_KEY` all handwriting is unreadable, without `BACKUP_PASSPHRASE` every backup is.
5. Is a required value missing? `docker compose` stops with a clear message (e.g. “DATA_MASTER_KEY is missing”). In addition, the API and the worker check their configuration on startup (`NODE_ENV=production`) and exit if they find development values, missing https and so on.
6. These values are derived from `EIGENHAND_DOMAIN`: `APP_ORIGIN` and `API_ORIGIN` (`https://<domain>`), `PASSKEY_RP_ID` (the domain), `Secure` cookies, HSTS for one year. Changing the domain later makes existing passkeys unusable.

## Option A: docker compose on your own server (Let's Encrypt through Caddy)
```
git clone https://github.com/Ludoo0/eigenhand.git eigenhand && cd eigenhand
cp .env.production.example .env        # fill in
docker compose -f docker-compose.prod.yml -f docker-compose.standalone.yml --env-file .env up -d --build
```
From here on, `dc` is short for `docker compose -f docker-compose.prod.yml -f docker-compose.standalone.yml --env-file .env`.
- Caddy gets the certificate on the first request (ports 80/443 must be reachable and DNS must be correct). Certificates are stored in the volume `caddy_data`.
- `docker-compose.standalone.yml` also sets `TRUST_PROXY_HOPS=1` (only Caddy in front of the API) and makes Caddy ignore `X-Forwarded-*` headers sent by clients.
- **First sign-in:** addresses in `ADMIN_EMAILS` may always sign in. Open `https://<domain>/login`, enter the admin address and open the link from the email. Then create invitations for family and friends under `/admin` (registration is closed, `OPEN_SIGNUP` is not allowed in production).
- **Language:** the interface follows the browser until you sign in, and can be switched on the sign-in page and in the settings. For an invitation you choose the language of the email.
- **Status and logs:** `dc ps`, `dc logs -f api worker`, `curl -s https://<domain>/healthz`. If a service is `unhealthy`, look at `dc logs <service>`.
- **Update:** `git pull && dc up -d --build` (the `migrate` service applies migrations before the API starts). Clean up old images: `docker image prune`.
- **Stop:** `dc down` (the data stays in the volumes). Never use `down -v`, it deletes the database, the storage and the backups.
- **External S3 instead of RustFS:** leave `COMPOSE_PROFILES=` empty, set `S3_*` and add `docker-compose.external-s3.yml` as the third file. Note: the sandbox worker loses its network isolation there (the file explains why). Make that decision deliberately.

## Object storage (RustFS)
The bundled S3 storage is RustFS (image pinned by digest, currently 1.0.7; ADR-0023). Profile `s3` (default in `.env.production.example`); the old name `minio` still works as an alias. `S3_ENDPOINT` defaults to `http://s3:9000`; `http://minio:9000` keeps working through a network alias.
- Data: volume `s3data` (`/data`, user 10001). Access: `S3_ACCESS_KEY` (default `eigenhand`) and `S3_SECRET_KEY`. Health check: `GET /health/ready` on port 9000.
- **No host ports.** The web console (port 9001, sign in with `S3_ACCESS_KEY`/`S3_SECRET_KEY`) is only reachable inside the compose network. To open it, find the container IP on the server (`docker inspect -f "{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}" <project>-s3-1`), then run `ssh -L 9001:<container-ip>:9001 <server>` on your computer and open `http://127.0.0.1:9001/rustfs/console/` (untested). The contents are encrypted (ADR-0017) and cannot be read there.
- The sandbox (`worksheet-worker`) reaches `s3` through the internal network `sandbox`.
- Instances that ran with MinIO before version 0.2.0 need a one-time migration: [umstieg-minio-rustfs.md](umstieg-minio-rustfs.md) (German).

## Option B: Dokploy
Dokploy takes care of TLS and routing (Traefik). The gateway only speaks HTTP on port 80.
1. **New service → Compose.** Source: Git (repository URL, branch `main`), compose type **Docker Compose**, **Compose Path:** `docker-compose.prod.yml`.
2. **Environment:** paste the completed `.env.production.example`. Dokploy stores it as `.env` next to the compose file, which reads it through variable substitution (`${VAR}`), so no `env_file` is needed. Leave `TRUST_PROXY_HOPS` unset (default 2: Traefik → Caddy → API).
3. **Advanced → Isolated Deployments: leave it OFF.** With this option Dokploy attaches its own non-internal network to *every* service. The `worksheet-worker` would then reach the internet and api/web, which breaks the sandbox (REQ-NFR-022, ADR-0018). Without it Dokploy attaches `dokploy-network` only to the service with a domain, which is `gateway`.
4. **Domains:** add the domain only for **service `gateway`**, **port 80**, HTTPS on, certificate **Let's Encrypt**. Host = `EIGENHAND_DOMAIN`. Never add a domain to another service, least of all `worksheet-worker`. The gateway explicitly has `networks: [default]` in the compose file so that it still reaches `api` and `web` after `dokploy-network` is added.
5. **Deploy.** The first deployment builds all images on the server (at least 4 GB of RAM, about 5 to 10 minutes). Then continue as in option A: admin sign-in, invitations.
- **Update:** auto-deploy by webhook or “Deploy” in the UI. With `pull_policy: build` it builds every time (with layer cache), with GHCR images it only pulls.
- The compose file has no `ports:` (Traefik needs 80/443 itself) and no bind mounts to files of the repository (the gateway configuration is part of the image). Data lives in named volumes.
- **After the first deployment** always run “Check the sandbox” (Dokploy terminal or server shell).
- The `worksheet-worker` also checks itself on startup (`SANDBOX_REQUIRE_ISOLATION`, default true): if it can connect to the outside, it does not start. Only `docker-compose.external-s3.yml` deliberately sets this to `false`.

## Build images or pull them from GHCR
Every app service has `build:` **and** `image: ${EIGENHAND_IMAGE_REGISTRY}/<service>:${EIGENHAND_IMAGE_TAG}`, controlled by `EIGENHAND_PULL_POLICY`:

| Value | Behavior |
|---|---|
| `build` (default) | build from the repository on the server on `up` |
| `missing` / `always` | use the finished image from `EIGENHAND_IMAGE_REGISTRY` (`missing`: only if it is not there yet, `always`: check on every `up`) |

GHCR (the workflow `.github/workflows/images.yml` creates the images after a green CI on `main` and for tags `v*`; image tags `latest`, `sha-<short>`, `x.y.z`, `x.y`, `x`):
```
# in .env:
EIGENHAND_PULL_POLICY=always
EIGENHAND_IMAGE_REGISTRY=ghcr.io/<owner-in-lowercase>/eigenhand
EIGENHAND_IMAGE_TAG=latest         # for rollback/pinning: 1.2.3 or sha-abc1234
# private package: log in once (PAT with read:packages)
echo "$PAT" | docker login ghcr.io -u <github-user> --password-stdin
dc pull && dc up -d
```
Dokploy: add GHCR under Settings → Registry (user + PAT with `read:packages`) if the packages are private.
Note: `migrate` uses the image of `api`, `worksheet-worker` the one of `worker`. They have no `build` of their own, so that images with the same name are not built in parallel.

## Update and rollback
- **Update:** option A see above; option B “Deploy” in the UI. Create a backup first: `dc run --rm backup backup`.
- **Rollback (GHCR):** set `EIGENHAND_IMAGE_TAG` to the previous tag (`sha-…` or a version), then `dc up -d`. Migrations are additive; if in doubt, back a rollback across a migration with a restore (next section).
- **Rollback (build):** `git checkout <old-commit>` and `dc up -d --build`.

## MCP server (ADR-0026)
It runs at `https://<domain>/mcp` without any configuration. When you update to a version with the MCP server for the first time:

1. **Update all images, including the gateway.** Its configuration is baked in and forwards `/mcp` and `/.well-known/oauth-*` to the API. Migration `0010` is additive.
2. **Tell your users:** the privacy notice is now version 2, everybody confirms it once on their next visit.
3. **Check from outside:**
   ```
   curl -i -X POST https://<domain>/mcp                                  # 401 with WWW-Authenticate: Bearer resource_metadata=…
   curl https://<domain>/.well-known/oauth-authorization-server          # JSON, issuer = https://<domain>/
   ```
   If you get HTML instead, the gateway is still the old one. A reverse proxy in front has to pass on `/mcp` and `/.well-known/oauth-*` as well.
4. **Connect assistants:** see the [README](../../README.md#connect-an-ai-assistant-mcp).

## Backup and restore
The `backup` service runs every day at `BACKUP_TIME` (time zone `TZ`) and once immediately on the first start: `pg_dump` plus a mirror of the S3 bucket plus the key ring (ADR-0017), all encrypted with `BACKUP_PASSPHRASE`, into the volume `backups` (`/backups`, kept for `BACKUP_RETENTION_DAYS`). Every run removes the keys of deleted accounts from all local backups (crypto-shredding).
- **Remote copy (optional):** set `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY`, `BACKUP_S3_SECRET_KEY` (+ `BACKUP_S3_REGION`, `BACKUP_S3_PREFIX`). After each backup the folder is uploaded (already encrypted; without `BACKUP_PASSPHRASE` the script refuses to upload), old copies are deleted after the retention period, and **the remote `keys.json.enc` files are shredded too** (download, filter, upload again). If the upload fails, the backup counts as failed (monitor alert) and the local copy stays. **Not covered:** copies you make by hand.
- **Back up now:** `dc run --rm backup backup`
- **Restore test (changes nothing, uses a throwaway database and bucket):** `dc run --rm backup restore:test latest`. It should end with “RESTORE TEST PASSED”. Run it once a month.
- **Real restore** (e.g. on a new server): start the stack with the same `.env` values (especially `DATA_MASTER_KEY` and `BACKUP_PASSPHRASE`) and put the backup folder into the volume `backups` (remote: download the folder from the S3 target). Then restore into a **new** database and the bucket: `dc run --rm backup restore latest --db eigenhand_restored --bucket eigenhand`. After that set `POSTGRES_DB=eigenhand_restored` and run `dc up -d`. Restoring into the running source database is blocked.
- **Copy the backups:** `docker run --rm -v eigenhand_backups:/b -v "$PWD":/out alpine tar -C /b -czf /out/backups.tgz .` (volume name: `<project>_backups`).
- **Monitoring:** `curl https://<domain>/healthz` (liveness). `/readyz` and `/metrics` are blocked from outside. Full check (API, database, S3, fallback rate, age of the backup): `dc run --rm backup monitor` (uses `METRICS_TOKEN`; exits with 1 on a warning or alert, also when `METRICS_TOKEN` is not set, so you can call it from cron or an uptime monitor).

## Start page and demo (ADR-0025)
Optional: `DEMO_MODE=showcase` shows visitors who are not signed in a public landing page with a live demo, in German at `/` and in English at `/en` (runs in the browser, stores nothing). There is no automatic redirect by browser language, so share the address you want people to see. Signed-in users (session cookie present) still get the app. How it works: the web build creates `landing.html` and `privacy.html` plus the English `landing-en.html` and `privacy-en.html`; when the image is built, `infra/scripts/landing-template.ts` turns them into Caddy templates (`*.tpl.html`), which the **gateway** fills at runtime (values are HTML-escaped). The same gateway chooses the route and serves `robots.txt` and `sitemap.xml`.

| Variable | Default | Effect |
|---|---|---|
| `DEMO_MODE` | `off` | `off`: private instance, `noindex` everywhere, `robots.txt` = `Disallow: /`. `showcase`: landing page, `robots.txt` allows `/`, `/en`, `/privacy` and `/en/privacy`, `sitemap.xml` lists all four. **Any other value: the gateway does not start** (`docker logs <project>-gateway-1`: “File to import not found: demo_<value>”). |
| `DEMO_MAX_CHARS` | `600` | maximum length of the demo text, 100 to 2000; invalid = 600 |
| `LANDING_CONTACT_URL` | empty | `mailto:…` or `https://…` (anything else counts as not set). Empty: no contact button and no contact in the footer |
| `LANDING_CONTACT_LABEL` | “Zugang anfragen” | label of the button on the German page. The English page always says “Request access” |
| `LEGAL_IMPRINT_URL` | empty | link to your legal notice (“Impressum”) in the footer; empty: no link |

The absolute URLs (canonical, Open Graph, JSON-LD, sitemap) come from `EIGENHAND_DOMAIN`. In Dokploy set the variables in the “Environment” tab and deploy again (the gateway reads them on startup).
With `showcase`, `/privacy` (German) and `/en/privacy` (English) are served as pre-rendered pages to visitors without a session cookie (own title and `canonical`, readable without JavaScript, indexable); with a cookie the gateway serves the app. Nothing changes with `off`.

**Public configuration:** `GET /api/v1/public/config` (no sign-in, `Cache-Control: public, max-age=300`) returns `{ demoMode, imprintUrl, contactUrl, contactLabel }`; the app reads the link to the legal notice from it at runtime. `docker-compose.prod.yml` passes all four variables to the API **and** the gateway.

Headers: landing page `Cache-Control: public, max-age=300` and `Vary: Cookie`, hashed assets one year. All other responses (app, API, assets) carry `X-Robots-Tag: noindex`; the landing and privacy pages, `robots.txt` and `sitemap.xml` do not (with `off`: `noindex` everywhere). The raw files and templates (`/landing.html`, `/landing-en.tpl.html` and so on) answer 404.

**Check after the deployment** (insert your domain):
```
curl -sI https://<domain>/            # showcase: 200, Cache-Control public, no X-Robots-Tag; off: noindex
curl -s  https://<domain>/ | grep -c "__LANDING_|LANDING:IF"   # must be 0
curl -s  https://<domain>/privacy | grep -c "__LANDING_|LANDING:IF"   # must be 0; check title and canonical
curl -s  https://<domain>/api/v1/public/config   # {"demoMode":"showcase","imprintUrl":…}
curl -s  https://<domain>/robots.txt ; curl -s https://<domain>/sitemap.xml
curl -sI https://<domain>/login       # X-Robots-Tag: noindex
STACK_URL=https://<domain> STACK_EXPECT_ORIGIN=https://<domain> bun run e2e:landing-stack   # optional, see below
LH_URL=https://<domain>/,https://<domain>/en,https://<domain>/privacy bun run lighthouse:landing                   # mobile, all categories >= 95
```
Testing the stack locally: a compose project with throwaway secrets and an override file that puts `gateway` on a host port (`ports: ["18080:80"]`), plus `DEMO_MODE=showcase` and `EIGENHAND_DOMAIN=localhost`; then `STACK_URL=http://localhost:18080 STACK_EXPECT_ORIGIN=https://localhost bun run e2e:landing-stack`. Expectations (contact, legal notice, mode) are set with `STACK_EXPECT_*`/`STACK_DEMO_MODE` (see the top of `tests/e2e/landing-stack.spec.ts`). Afterwards remove only this test project with `down -v`.

## Check the sandbox
After every deployment and every change to networks or domains (option B: `docker compose -p <dokploy-project> …` or the container terminal in the UI):
```
dc exec worksheet-worker bun -e "fetch('https://example.com').then(() => console.log('INTERNET!'), () => console.log('no internet (ok)'))"
```

## What has been tested
On 2026-11-28 and 2026-11-29 on Docker Desktop, with throwaway secrets and a test mail server:
- all services healthy, migrations, `/healthz`, API through the gateway, headers (CSP, HSTS), `/metrics` and `/readyz` 404 from outside;
- HTTPS with Caddy's internal CA on `localhost`, the E2E flows `phase1-flow` and `worksheet-flow` (Chromium and WebKit/iPad) through `tests/e2e/playwright.stack.config.ts`;
- sandbox: no internet, no mail server, no API access, but postgres and s3;
- rate limit keys: standalone mode ignores forged `X-Forwarded-For` headers, Traefik mode (2 hops) separates clients by the first entry;
- backup in the container, restore test including key ring and sample, remote upload with shredding, monitor;
- images from a local registry (`pull_policy: always`);
- RustFS 1.0.7: E2E flows, backup with 30 objects, restore test and monitor.

On 2026-12-30, following this guide with `EIGENHAND_DOMAIN=localhost`: messages for missing values, build and start of all services, first admin sign-in in English (Chromium and WebKit/iPad), sandbox check, backup, restore test and monitor.

**Not covered by these tests:** real Let's Encrypt (ACME), Dokploy (only compose compatibility was checked), a real SMTP server with TLS/login, remote retention with old backups, external S3 (only the configuration was checked), the RustFS web console behind an SSH tunnel.

## Risks
- **RustFS is young** (1.0 since 2026-09). The image is pinned by digest; only take over updates after `restore:test` and a run of the export flows. The data is stored in RustFS's own format in the volume `s3data`: the backup (`objects.tar`) is the reliable copy, not the volume. The storage is never published.
- **RAM:** building needs at least 4 GB; otherwise use the GHCR images.
- **Losing `DATA_MASTER_KEY` or `BACKUP_PASSPHRASE`** cannot be undone.
