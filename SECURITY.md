# Sicherheit / Security

## Schwachstellen melden / Reporting a vulnerability
Bitte **keine öffentlichen Issues** für Sicherheitslücken. Melde sie vertraulich über GitHub: **Security → Report a vulnerability** (Private Vulnerability Reporting) in diesem Repository.

*Please do not open public issues for security problems. Report them privately via GitHub's “Report a vulnerability” button in the Security tab of this repository.*

Hilfreich sind: betroffene Version bzw. Commit, Schritte zum Nachstellen, erwartete und tatsächliche Wirkung.

## Umfang
Eigenhand ist ein privat betriebenes Projekt für einen kleinen Kreis (siehe [ADR-0009](docs/architecture/decisions/ADR-0009-betrieb-engerer-kreis-open-source.md)). Es gibt keine Garantie für Reaktionszeiten; Meldungen werden nach bestem Wissen geprüft. Unterstützt wird nur der aktuelle Stand von `main`.

Relevante Schutzmaßnahmen sind dokumentiert in:
- [ADR-0014](docs/architecture/decisions/ADR-0014-konten-sicherheit-phase4.md) – Konten, Sessions, Rate Limits, Security-Header
- [ADR-0017](docs/architecture/decisions/ADR-0017-crypto-shredding-aufbewahrung.md) – Verschlüsselung pro Konto, Crypto-Shredding
- [ADR-0018](docs/architecture/decisions/ADR-0018-arbeitsblatt-pipeline.md) – Sandbox für hochgeladene Dateien
- [ADR-0020](docs/architecture/decisions/ADR-0020-produktion-docker-dokploy.md) – Produktionsbetrieb, Start-Prüfung der Konfiguration
