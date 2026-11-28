/**
 * Minimale Kopie von parseMasterKey/openWithKey aus apps/api/src/crypto (Format ADR-0017:
 * 0x01 | IV(12) | Ciphertext | Tag(16), AAD `dek:<accountId>`), damit das Backup-Image ohne die API-Quellen
 * und deren Abhängigkeiten auskommt. Muss zum Format der API passen (Stichprobe im Restore-Test prüft das).
 */
import { createDecipheriv } from "node:crypto";

export function parseMasterKey(b64: string): Buffer {
  const t = b64.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(t)) throw new Error("DATA_MASTER_KEY ist kein base64.");
  const key = Buffer.from(t, "base64");
  if (key.length !== 32) throw new Error("DATA_MASTER_KEY muss 32 Byte (base64) lang sein.");
  return key;
}

export function openDek(master: Buffer, accountId: string, sealed: Uint8Array): Buffer {
  const b = Buffer.from(sealed);
  if (b.length < 29 || b[0] !== 0x01) throw new Error("kein gültiges Chiffrat");
  const d = createDecipheriv("aes-256-gcm", master, b.subarray(1, 13));
  d.setAAD(Buffer.from(`dek:${accountId}`, "utf8"));
  d.setAuthTag(b.subarray(b.length - 16));
  return Buffer.concat([d.update(b.subarray(13, b.length - 16)), d.final()]);
}
