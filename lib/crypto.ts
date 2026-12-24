import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Kryptering av hemligheter i databasen (AES-256-GCM).
 * Nyckel: CONFIG_ENCRYPTION_KEY (valfri sträng, minst 32 tecken rekommenderas).
 */
const PREFIX = "enc:v1:";
let warned = false;

function key(): Buffer {
  const raw = process.env.CONFIG_ENCRYPTION_KEY;
  if (!raw) {
    if (!warned) {
      console.warn("⚠️  CONFIG_ENCRYPTION_KEY saknas – använder NEXTAUTH_SECRET för kryptering av konfiguration.");
      warned = true;
    }
  }
  const material = raw || process.env.NEXTAUTH_SECRET;
  if (!material) throw new Error("CONFIG_ENCRYPTION_KEY eller NEXTAUTH_SECRET måste vara satt");
  return createHash("sha256").update(material).digest();
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + [iv, tag, ct].map((b) => b.toString("base64")).join(":");
}

export function decryptSecret(value: string): string {
  if (!value.startsWith(PREFIX)) return value;
  const [iv, tag, ct] = value.slice(PREFIX.length).split(":").map((p) => Buffer.from(p, "base64"));
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
}
