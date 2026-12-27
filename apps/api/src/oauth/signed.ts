import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Kleine signierte Werte (`<base64url JSON>.<HMAC>`). Damit gibt der Server Client-IDs und offene
 * Zugriffsanfragen heraus, ohne etwas zu speichern: Anonyme Anfragen können die Datenbank nie füllen.
 */
function mac(secret: string, purpose: string, payload: string): Buffer {
  return createHmac("sha256", secret).update(`eigenhand:${purpose}:${payload}`).digest();
}

/** `purpose` verhindert, dass ein Wert der einen Art als andere durchgeht. */
export function sign(secret: string, purpose: string, data: unknown): string {
  const payload = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${payload}.${mac(secret, purpose, payload).toString("base64url")}`;
}

/** Die signierten Daten oder null, wenn der Wert kaputt oder gefälscht ist. */
export function unsign(secret: string, purpose: string, value: string): unknown {
  const [payload, signature, ...rest] = value.split(".");
  if (!payload || !signature || rest.length > 0) return null;
  const given = Buffer.from(signature, "base64url");
  const expected = mac(secret, purpose, payload);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");
