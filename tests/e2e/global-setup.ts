import { existsSync, readFileSync } from "node:fs";
import { ensureBucket } from "../../infra/scripts/s3.ts";

/**
 * Legt den E2E-Bucket über die S3-API an (kein `docker exec`/`mc`, ADR-0023), damit E2E-Objekte nicht im
 * Dev-Bucket `gng` landen. Nur für die Flows mit eigener API (E2E_FLOW=1). Endpoint und Zugangsdaten kommen
 * aus der Umgebung bzw. der `.env` (S3_ENDPOINT, S3_ACCESS_KEY, S3_SECRET_KEY, wie bei API und Worker).
 * Scheitert das Anlegen, ist es nur eine Warnung: der Bucket kann auch von Hand angelegt werden
 * (`bun run s3:init` mit S3_BUCKET=<name>, siehe infra/README.md).
 */
export const E2E_BUCKET_DEFAULT = "gng-e2e";

function envValue(name: string, fallback: string): string {
  if (process.env[name]) return process.env[name] as string;
  const envFile = new URL("../../.env", import.meta.url);
  if (existsSync(envFile)) {
    const m = readFileSync(envFile, "utf8").match(new RegExp(`^${name}=(.+)$`, "m"));
    if (m?.[1]?.trim()) return m[1].trim();
  }
  return fallback;
}

export default async function globalSetup(): Promise<void> {
  if (process.env.E2E_FLOW !== "1") return;
  const bucket = process.env.E2E_S3_BUCKET || E2E_BUCKET_DEFAULT;
  if (!/^[a-z0-9][a-z0-9.-]{2,62}$/.test(bucket)) {
    throw new Error(`E2E_S3_BUCKET ist kein gültiger Bucket-Name: ${bucket}`);
  }
  if (bucket === "gng") {
    throw new Error("E2E_S3_BUCKET darf nicht der Dev-Bucket `gng` sein.");
  }
  const target = {
    endpoint: envValue("S3_ENDPOINT", "http://localhost:9000"),
    accessKey: envValue("S3_ACCESS_KEY", "gng"),
    secretKey: envValue("S3_SECRET_KEY", "gng-dev-secret"),
    bucket,
    region: envValue("S3_REGION", "us-east-1"),
    prefix: "",
  };
  try {
    await ensureBucket(target);
  } catch (err) {
    console.warn(
      `[e2e] Bucket ${bucket} konnte nicht angelegt werden (${target.endpoint}): ${
        err instanceof Error ? err.message.split("\n")[0] : String(err)
      }. Von Hand anlegen, siehe infra/README.md.`,
    );
  }
}
