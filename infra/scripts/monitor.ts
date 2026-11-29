/**
 * Lokales, schlankes Monitoring (REQ-NFR-041/042) ohne externe Dienste. Aufruf: bun run monitor
 * (einmal; per Aufgabenplanung z. B. alle 15 Minuten, siehe infra/schedule.ps1).
 *
 * Prüft: API /healthz + /readyz, Metriken (/metrics mit METRICS_TOKEN: Datenbank/S3, Fallback-Rate des
 * .goodnotes-Exports im Zeitfenster), Docker-Healthstatus der Dienste, Alter des letzten Backups.
 * Schreibt Zeilen nach ./logs/monitor.log (MONITOR_LOG) und endet mit Exit-Code 1 bei Alarm (WARN/ALERT).
 *
 * Umgebung: MONITOR_API_URL (Standard http://localhost:3001 = API-Container; Dev-API: :3000,
 * hinter Caddy ist /metrics gesperrt), METRICS_TOKEN, BACKUP_DIR, MONITOR_FALLBACK_THRESHOLD (Standard 0.05),
 * MONITOR_FALLBACK_WINDOW_MIN (Standard 60), MONITOR_BACKUP_MAX_AGE_H (Standard 26).
 */
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { run } from "./lib.ts";

type Level = "OK" | "WARN" | "ALERT";
const findings: { level: Level; check: string; msg: string }[] = [];
const add = (level: Level, check: string, msg: string) => findings.push({ level, check, msg });

const apiUrl = (process.env.MONITOR_API_URL ?? "http://localhost:3001").replace(/\/$/, "");
const token = process.env.METRICS_TOKEN ?? "";
const logPath = resolve(process.env.MONITOR_LOG ?? "./logs/monitor.log");
const threshold = Number(process.env.MONITOR_FALLBACK_THRESHOLD ?? 0.05);
const windowMin = Number(process.env.MONITOR_FALLBACK_WINDOW_MIN ?? 60);
const backupMaxH = Number(process.env.MONITOR_BACKUP_MAX_AGE_H ?? 26);
const MIN_SAMPLE = 5; // darunter ist eine Rate nicht aussagekräftig

async function get(path: string, headers: Record<string, string> = {}) {
  return fetch(`${apiUrl}${path}`, { headers, signal: AbortSignal.timeout(5000) });
}

/** Liest einen Wert aus dem Prometheus-Text (Metrik ohne Labels). */
export function metric(text: string, name: string): number | undefined {
  const m = text.match(new RegExp(`^${name}(?:\\{\\})?\\s+([0-9.eE+-]+)\\s*$`, "m"));
  return m?.[1] === undefined ? undefined : Number(m[1]);
}

/** Klartextzeilen aus der /readyz-Antwort (ADR-0017); tolerant gegenüber dem Feldnamen (plaintext-/klartext-Präfix). */
export function plaintextRows(body: string): number {
  try {
    const j = JSON.parse(body) as Record<string, unknown>;
    let sum = 0;
    const walk = (o: unknown) => {
      if (!o || typeof o !== "object") return;
      for (const [k, v] of Object.entries(o)) {
        if (/plaintext|klartext/i.test(k) && typeof v === "number") sum += v;
        else walk(v);
      }
    };
    walk(j);
    return sum;
  } catch {
    return 0;
  }
}

/** Fehlt DATA_MASTER_KEY in der .env, starten API/Worker nicht (ADR-0017). */
function checkMasterKey() {
  const k = process.env.DATA_MASTER_KEY ?? "";
  if (!k)
    return add(
      "WARN",
      "master-key",
      "DATA_MASTER_KEY fehlt in der .env (API/Worker starten nicht)",
    );
  if (Buffer.from(k, "base64").length !== 32)
    return add("WARN", "master-key", "DATA_MASTER_KEY ist kein 32-Byte-base64-Wert");
  add("OK", "master-key", "DATA_MASTER_KEY gesetzt");
}

interface Snap {
  at: number;
  goodnotes: number;
  fallback: number;
}

async function checkHealth() {
  for (const path of ["/healthz", "/readyz"]) {
    try {
      const r = await get(path);
      const body = await r.text();
      if (r.ok) add("OK", path, `HTTP ${r.status}`);
      else add("ALERT", path, `HTTP ${r.status} ${body.slice(0, 200)}`);
      if (path === "/readyz") {
        const n = plaintextRows(body);
        if (n > 0)
          add(
            "WARN",
            "klartext",
            `${n} Zeile(n) Handschrift noch unverschlüsselt: bun run crypto:migrate`,
          );
      }
    } catch (e) {
      add("ALERT", path, `nicht erreichbar (${apiUrl}): ${e instanceof Error ? e.message : e}`);
    }
  }
}

async function checkMetrics() {
  if (!token)
    return add("WARN", "/metrics", "METRICS_TOKEN nicht gesetzt: Metriken-Check übersprungen");
  let text: string;
  try {
    const r = await get("/metrics", { authorization: `Bearer ${token}` });
    if (!r.ok) return add("ALERT", "/metrics", `HTTP ${r.status}`);
    text = await r.text();
  } catch (e) {
    return add("ALERT", "/metrics", `nicht erreichbar: ${e instanceof Error ? e.message : e}`);
  }
  for (const [name, label] of [
    ["gng_database_up", "Datenbank"],
    ["gng_storage_up", "S3"],
  ] as const) {
    const v = metric(text, name);
    if (v === 1) add("OK", name, `${label} erreichbar`);
    else add("ALERT", name, `${label} nicht erreichbar (${v ?? "Metrik fehlt"})`);
  }
  const goodnotes = metric(text, "gng_exports_goodnotes_total");
  const fallback = metric(text, "gng_exports_pdf_fallback_total");
  if (goodnotes === undefined || fallback === undefined) {
    return add("WARN", "fallback", "Fallback-Metriken fehlen in /metrics");
  }
  // Fenster über gespeicherte Zählerstände (die Metriken sind Summen seit Beginn)
  const statePath = join(dirname(logPath), "monitor-state.json");
  let history: Snap[] = [];
  try {
    history = JSON.parse(await readFile(statePath, "utf8")) as Snap[];
  } catch {}
  const now = Date.now();
  history.push({ at: now, goodnotes, fallback });
  history = history.filter((s) => now - s.at <= 48 * 3_600_000);
  await writeFile(statePath, JSON.stringify(history));
  const target = now - windowMin * 60_000;
  const base = [...history].reverse().find((s) => s.at <= target) ?? history[0];
  const dGood = goodnotes - (base?.goodnotes ?? 0);
  const dFall = fallback - (base?.fallback ?? 0);
  const windowed = base !== undefined && base.at !== now;
  const total = windowed ? dGood : goodnotes;
  const fb = windowed ? dFall : fallback;
  const scope = windowed
    ? `letzte ${Math.round((now - base.at) / 60_000)} min`
    : "seit Start (kein Verlauf)";
  if (total < MIN_SAMPLE) {
    add("OK", "fallback", `${total} .goodnotes-Exporte (${scope}), zu wenig für eine Rate`);
  } else {
    const rate = fb / total;
    const msg = `Fallback-Rate ${(rate * 100).toFixed(1)} % (${fb}/${total}, ${scope}), Schwelle ${(threshold * 100).toFixed(0)} %`;
    add(rate > threshold ? "ALERT" : "OK", "fallback", msg);
  }
}

async function checkDocker() {
  // Im Backup-Container (Direktmodus) gibt es keinen Docker-Zugriff; die Container-Gesundheit meldet Compose
  if (process.env.BACKUP_MODE === "direct") return;
  try {
    const r = await run([
      "docker",
      "ps",
      "-a",
      "--filter",
      "label=com.docker.compose.project=gng",
      "--format",
      '{{.Label "com.docker.compose.service"}}|{{.State}}|{{.Status}}',
    ]);
    const lines = r.stdout.trim().split("\n").filter(Boolean);
    if (lines.length === 0) return add("WARN", "docker", "keine gng-Container gefunden");
    for (const l of lines) {
      const [svc, state, status] = l.split("|");
      if (svc === "migrate" || svc === "s3-init" || svc === "minio-init") continue; // Einmal-Jobs
      if (state !== "running") add("ALERT", `docker:${svc}`, `Zustand ${state} (${status})`);
      else if (/unhealthy/.test(status ?? ""))
        add("ALERT", `docker:${svc}`, `unhealthy (${status})`);
      else add("OK", `docker:${svc}`, status ?? state ?? "");
    }
  } catch (e) {
    add("WARN", "docker", `Docker nicht abfragbar: ${e instanceof Error ? e.message : e}`);
  }
}

async function checkBackup() {
  const p = resolve(process.env.BACKUP_DIR || "./backups", "last-backup.json");
  try {
    const s = JSON.parse(await readFile(p, "utf8")) as { ok: boolean; at: string; detail: string };
    const ageH = (Date.now() - new Date(s.at).getTime()) / 3_600_000;
    if (!s.ok) add("ALERT", "backup", `letztes Backup fehlgeschlagen: ${s.detail}`);
    else if (ageH > backupMaxH)
      add(
        "ALERT",
        "backup",
        `letztes erfolgreiches Backup ist ${ageH.toFixed(1)} h alt (max. ${backupMaxH} h)`,
      );
    else add("OK", "backup", `${ageH.toFixed(1)} h alt: ${s.detail}`);
  } catch {
    add("ALERT", "backup", `kein Backup-Status gefunden (${p}); bun run backup ausführen`);
  }
}

checkMasterKey();
await checkHealth();
await checkMetrics();
await checkDocker();
await checkBackup();

await mkdir(dirname(logPath), { recursive: true });
const ts = new Date().toISOString();
const lines = findings.map((f) => `${ts} ${f.level.padEnd(5)} ${f.check}: ${f.msg}`);
await appendFile(logPath, `${lines.join("\n")}\n`);
for (const l of lines) console.log(l);
const bad = findings.filter((f) => f.level !== "OK");
if (bad.length > 0) {
  console.error(`\n${bad.length} Warnung(en)/Alarm(e), siehe ${logPath}`);
  process.exit(1);
}
console.log("\nAlles in Ordnung");
