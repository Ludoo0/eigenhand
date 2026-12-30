<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/og-en-dark.png">
    <img src="assets/brand/og-en.png" alt="Eigenhand – typed text in your own handwriting, exported as editable strokes for Goodnotes" width="840">
  </picture>
</p>

<p align="center">
  <a href="https://github.com/Ludoo0/eigenhand/actions/workflows/ci.yml"><img src="https://github.com/Ludoo0/eigenhand/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2443C9" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/self--hosted-Docker%20%C2%B7%20Dokploy-1B1D23" alt="Self-hosted with Docker or Dokploy">
</p>

# Eigenhand

**English** · [Deutsch](README.de.md)

**Typed text in your own handwriting – exported as real, editable strokes for Goodnotes.**

You write a set of handwriting samples once on your iPad. After that you type or paste text, and Eigenhand sets it in your handwriting on a blank, ruled or squared page, or right into the fields of a worksheet. The result is a `.goodnotes` file with native pen strokes that you can keep editing in Goodnotes as if you had written them yourself.

> [!NOTE]
> **Unofficial.** Eigenhand is not affiliated with, endorsed by or reviewed by Goodnotes Ltd. “Goodnotes” is only used here to describe compatibility. The file format is not officially documented, and a Goodnotes update can break the import. A PDF is always available as a fallback.

## What Eigenhand can do
- **Your handwriting, no AI.** You write the samples live in the browser, with Apple Pencil or any other stylus, with or without pressure. They become a glyph library made of real strokes, and the engine composes text from it with natural variation. There is no machine learning and no cloud AI ([ADR-0004](docs/architecture/decisions/ADR-0004-keine-ki.md), [ADR-0005](docs/architecture/decisions/ADR-0005-glyphen-bibliothek.md)).
- **Pages and paper:** blank, ruled (including German primary school ruling) or squared, A4 and A5, with handwriting and layout settings per document. US Letter is not supported yet.
- **Math:** everyday notation and TeX, fractions, roots, exponents and written arithmetic on squared paper.
- **Worksheets:** upload a PDF or a photo and straighten it with four points. The writing fields are detected, you type into each field and export onto the original sheet ([ADR-0018](docs/architecture/decisions/ADR-0018-arbeitsblatt-pipeline.md)).
- **Export:** a dedicated TypeScript writer for `.goodnotes`. Every file is checked before the download; if something is wrong you get a PDF instead ([ADR-0006](docs/architecture/decisions/ADR-0006-goodnotes-export-pdf-fallback.md)).
- **MCP server:** connect your own AI assistant, for example Claude. It can read your documents and, if you allow it, create texts for you ([how to](#connect-an-ai-assistant-mcp), [ADR-0026](docs/architecture/decisions/ADR-0026-mcp-server.md)). Eigenhand itself never calls an AI.
- **English and German:** interface and emails are available in both languages, switchable per account ([ADR-0027](docs/architecture/decisions/ADR-0027-zweisprachigkeit.md)).
- **For a small circle:** accounts by invitation only, passkeys and one-time codes, an admin area ([ADR-0009](docs/architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md), [ADR-0014](docs/architecture/decisions/ADR-0014-konten-sicherheit-phase4.md)).
- **Privacy:**
  - Handwriting is encrypted per account. Deleting an account destroys its key (crypto-shredding), in backups too.
  - Inactive accounts are deleted.
  - You can export all your data.
  - Uploaded files are processed in a sandbox without network access ([ADR-0017](docs/architecture/decisions/ADR-0017-crypto-shredding-aufbewahrung.md)).

## How it works
1. **Write samples:** in the recorder you write the characters with your stylus. You can see at any time which characters are still missing. Umlauts and German quotation marks are optional if you use the app in English.
2. **Enter text:** type or paste text into a document, or fill in the fields of an imported worksheet. The preview shows your handwriting live.
3. **Export:** download the `.goodnotes` file and open it in Goodnotes. You can select, move, recolor and erase the strokes there.

Characters you have not recorded stay empty in the export, and the app tells you which ones. Accented letters such as `é` or `ñ` cannot be recorded yet.

## Connect an AI assistant (MCP)
In Claude Code, with the address of your instance:

```bash
claude mcp add --transport http --scope user eigenhand https://<your-domain>/mcp
claude mcp login eigenhand
```

Your browser opens, you sign in as usual and choose read-only access or read and write access. Other assistants only need the address `https://<your-domain>/mcp` (Streamable HTTP, OAuth).

Then you can say, for example: “Create a study sheet about fractions in Eigenhand, on squared paper, with three examples.” Claude can:
- list your profiles and documents and read their texts,
- create new documents, including formulas and written arithmetic,
- change the title and text of existing documents (not on worksheets).

You get a link, check the result in your handwriting and export it yourself. Deleting and exporting stay in the app.

**Privacy:** the provider of the assistant receives the titles and texts of your documents and the names of your profiles, but no handwriting samples. You can disconnect it at any time in the settings of the app.

## Self-hosting
Eigenhand runs as a Docker stack on your own server:
- with `docker compose`; Caddy gets the certificates from Let's Encrypt
- or with [Dokploy](https://dokploy.com)

It comes with Postgres, RustFS as S3 storage, and a backup container: daily encrypted backups, optionally copied to an S3 target, with a restore test. You need a domain and an SMTP server, because signing in works by email. You build the images on your server or pull them from the GitHub Container Registry.

```sh
git clone https://github.com/Ludoo0/eigenhand.git && cd eigenhand
cp .env.production.example .env     # fill in domain, secrets, SMTP
docker compose -f docker-compose.prod.yml -f docker-compose.standalone.yml --env-file .env up -d --build
```

Step by step, including Dokploy: **[docs/process/deploy.md](docs/process/deploy.md)** ([ADR-0020](docs/architecture/decisions/ADR-0020-produktion-docker-dokploy.md)).

## Development
You need [Bun](https://bun.sh) 1.4 and Docker.

```sh
bun install
cp .env.example .env          # set DATA_MASTER_KEY (openssl rand -base64 32) and ADMIN_EMAILS=you@example.org
bun run infra:up              # Postgres, RustFS (S3), Mailpit
bun run db:migrate
bun run dev                   # api :3000, worker, web https://localhost:5173
```

Sign in with the address from `ADMIN_EMAILS`. In development, emails with sign-in links end up in Mailpit (http://localhost:8025). To test on an iPad the page needs HTTPS in your local network, because pencil events require a secure context.

| Command | Purpose |
|---|---|
| `bun run check` | type check, lint and all tests (must be green) |
| `bun run e2e` | Playwright against the dev server (Chromium and WebKit/iPad) |
| `bun run e2e:flow` | complete flow with API, database and storage |
| `bun run e2e:english` | complete flow in English, scans every view for German leftovers |
| `bun run format` | Biome formats the code and sorts imports |
| `bun run stack:up` | local Docker stack with Caddy ([infra/README.md](infra/README.md), German) |
| `bun run brand:render` | re-render logos, icons and preview images (`assets/brand/`) |

### Layout
```
apps/
  web/        React + Vite + Tailwind + shadcn/ui
  api/        Hono + Drizzle + better-auth
  worker/     pg-boss jobs (export, analysis, cleanup)
packages/
  ink-core/            types, units (mm), seeded RNG
  markup/              text and math parser
  handwriting-engine/  layout from the glyph library (isomorphic)
  paper/               rulings, squares, paper PDFs
  goodnotes/           reader, writer and validator for .goodnotes
  pdf-export/          PDF fallback
  worksheet/           worksheet analysis (pdf.js, OpenCV.js, sharp)
  api-contract/        shared zod schemas and endpoints
infra/        compose, Dockerfiles, Caddy, backup scripts
docs/         specs, ADRs, research, operations
```

The specs, architecture decisions (ADRs), research on the file format and code comments are in German: [docs/](docs/README.md), overview in [docs/architecture/overview.md](docs/architecture/overview.md), current state in [docs/STATUS.md](docs/STATUS.md).

## Contributing
Contributions are welcome, in English or German. Please read **[CONTRIBUTING.md](CONTRIBUTING.md)** first (German). The most important rule: never commit or attach real handwriting samples, worksheets or `.goodnotes` files of real people. Please report security issues privately as described in [SECURITY.md](SECURITY.md).

## Project status
Background and design decisions are described on the [project page](https://ludoo.dev/en/projects/eigenhand). How the `.goodnotes` export works is explained in the article [Writing editable Goodnotes strokes from code](https://ludoo.dev/en/blog/editable-goodnotes-strokes).

Eigenhand is a private project for family and friends that is shared openly. There is no public service and no promise of support. Issues and pull requests are handled as time and interest allow. It is tested with Goodnotes 7.1.36 on an iPad; syncing through iCloud or the Goodnotes cloud is untested.

## License
[MIT](LICENSE). Notes on third-party projects and fonts are in [NOTICE](NOTICE).
