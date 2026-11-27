/**
 * Einmal-Code zum Anmelden (Admin erzeugt ihn für eine Person, z. B. bei verlorenem Gerät).
 * 8 Zeichen aus einem eindeutig lesbaren Alphabet (31^8 ≈ 2^39.6), 15 Minuten gültig, einmal einlösbar.
 * In der DB steht nur ein HMAC-SHA256 mit dem Server-Geheimnis (ein DB-Leak allein verrät keinen Code).
 */
import { createHmac, randomInt } from "node:crypto";
import { ACCOUNT_LIMITS } from "@gng/api-contract";
import { and, eq, gt, isNull } from "drizzle-orm";
import { newId } from "../db/ids.ts";
import { type Db, schema } from "../db/index.ts";

/** Ohne 0/O, 1/I/L (Verwechslungsgefahr). */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 8;

export function generateLoginCode(): string {
  let s = "";
  for (let i = 0; i < CODE_LENGTH; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return s;
}

/** Eingabe tolerant normalisieren: Groß-/Kleinschreibung, Bindestrich und Leerzeichen egal. */
export const normalizeLoginCode = (input: string): string =>
  input.toUpperCase().replace(/[^A-Z0-9]/g, "");

export const formatLoginCode = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

export const hashLoginCode = (secret: string, code: string): string =>
  createHmac("sha256", secret)
    .update(`gng-login-code:${normalizeLoginCode(code)}`)
    .digest("hex");

/** Erzeugt einen Code für `userId`; ältere offene Codes derselben Person werden ungültig. */
export async function issueLoginCode(
  db: Db,
  secret: string,
  userId: string,
  createdByUserId: string,
): Promise<{ code: string; expiresAt: Date; id: string }> {
  const code = generateLoginCode();
  const expiresAt = new Date(Date.now() + ACCOUNT_LIMITS.loginCodeMinutes * 60_000);
  const id = newId();
  await db.transaction(async (tx) => {
    await tx
      .delete(schema.loginCodes)
      .where(and(eq(schema.loginCodes.userId, userId), isNull(schema.loginCodes.usedAt)));
    await tx.insert(schema.loginCodes).values({
      id,
      userId,
      codeHash: hashLoginCode(secret, code),
      createdByUserId,
      expiresAt,
    });
  });
  return { code, expiresAt, id };
}

/** Verbraucht den Code atomar (genau ein Einlösen gewinnt) und liefert Nutzer und Aussteller. */
export async function consumeLoginCode(
  db: Db,
  secret: string,
  code: string,
): Promise<{ userId: string; createdByUserId: string | null } | null> {
  const [row] = await db
    .update(schema.loginCodes)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(schema.loginCodes.codeHash, hashLoginCode(secret, code)),
        isNull(schema.loginCodes.usedAt),
        gt(schema.loginCodes.expiresAt, new Date()),
      ),
    )
    .returning({
      userId: schema.loginCodes.userId,
      createdByUserId: schema.loginCodes.createdByUserId,
    });
  return row ?? null;
}
