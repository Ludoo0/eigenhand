# Security

## Reporting a vulnerability
Please **do not open public issues** for security problems. Report them privately on GitHub: **Security → Report a vulnerability** (private vulnerability reporting) in this repository. English and German are both fine.

*Bitte keine öffentlichen Issues für Sicherheitslücken. Melde sie vertraulich über „Report a vulnerability“ im Reiter „Security“ dieses Repositorys, gern auf Deutsch.*

Helpful details: the affected version or commit, steps to reproduce, expected and actual behavior.

## Scope
Eigenhand is a privately run project for a small circle (see [ADR-0009](docs/architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md)). There is no guaranteed response time; reports are checked on a best-effort basis. Only the current state of `main` is supported.

The relevant safeguards are documented (in German) in:
- [ADR-0014](docs/architecture/decisions/ADR-0014-konten-sicherheit-phase4.md) – accounts, sessions, rate limits, security headers
- [ADR-0017](docs/architecture/decisions/ADR-0017-crypto-shredding-aufbewahrung.md) – encryption per account, crypto-shredding
- [ADR-0018](docs/architecture/decisions/ADR-0018-arbeitsblatt-pipeline.md) – sandbox for uploaded files
- [ADR-0020](docs/architecture/decisions/ADR-0020-produktion-docker-dokploy.md) – production setup, configuration check on startup
