/**
 * Legt den Bucket über die S3-API an (kein `mc`, ADR-0023). Wartet, bis der Speicher antwortet, und ist
 * idempotent (ein vorhandener Bucket ist kein Fehler).
 *
 *   bun run s3:init                       (Entwicklung, liest .env)
 *   docker compose run --rm backup s3-init (Produktion; der Dienst s3-init ruft es automatisch auf)
 *
 * Umgebung: S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY, S3_BUCKET, S3_REGION; S3_INIT_TIMEOUT (Sekunden, 60).
 */
import { loadCfg } from "./lib.ts";
import { ensureBucket } from "./s3.ts";

const target = loadCfg().s3;
const deadline = Date.now() + Number(process.env.S3_INIT_TIMEOUT || 60) * 1000;
let last = "";
for (;;) {
  try {
    await ensureBucket(target);
    console.log(`bucket ready: ${target.bucket} @ ${target.endpoint}`);
    break;
  } catch (e) {
    last = e instanceof Error ? e.message : String(e);
    // Falsche Zugangsdaten sind kein vorübergehender Fehler
    if (/HTTP 40[13]/.test(last) || Date.now() > deadline) {
      console.error(`s3-init FEHLGESCHLAGEN: ${last}`);
      process.exit(1);
    }
    await Bun.sleep(1000);
  }
}
