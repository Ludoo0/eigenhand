import { execFileSync } from "node:child_process";

/**
 * Legt den E2E-Bucket an (`mc mb --ignore-existing`), damit E2E-Objekte nicht im Dev-Bucket `gng` landen.
 * Nur für die Flows mit eigener API (E2E_FLOW=1). Der Container heißt standardmäßig `gng-minio-1`
 * (E2E_MINIO_CONTAINER überschreibt). Scheitert das Anlegen (kein Docker), ist es nur eine Warnung:
 * der Bucket kann auch von Hand angelegt werden (siehe infra/README.md).
 */
export const E2E_BUCKET_DEFAULT = "gng-e2e";

export default function globalSetup(): void {
  if (process.env.E2E_FLOW !== "1") return;
  const bucket = process.env.E2E_S3_BUCKET || E2E_BUCKET_DEFAULT;
  if (!/^[a-z0-9][a-z0-9.-]{2,62}$/.test(bucket)) {
    throw new Error(`E2E_S3_BUCKET ist kein gültiger Bucket-Name: ${bucket}`);
  }
  if (bucket === "gng") {
    throw new Error("E2E_S3_BUCKET darf nicht der Dev-Bucket `gng` sein.");
  }
  const container = process.env.E2E_MINIO_CONTAINER || "gng-minio-1";
  const script =
    `mc alias set local http://localhost:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null && ` +
    `mc mb --ignore-existing local/${bucket}`;
  try {
    execFileSync("docker", ["exec", container, "sh", "-c", script], { stdio: "pipe" });
  } catch (err) {
    console.warn(
      `[e2e] Bucket ${bucket} konnte nicht angelegt werden (docker exec ${container}): ${
        err instanceof Error ? err.message.split("\n")[0] : String(err)
      }. Von Hand anlegen, siehe infra/README.md.`,
    );
  }
}
