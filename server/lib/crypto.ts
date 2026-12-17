import "server-only";
import crypto from "node:crypto";
import { env } from "../env";

export interface Encrypted { iv: string; tag: string; ciphertext: string; keyVersion: number }

const KEY_VERSION = 1;

/** AES-256-GCM. keyVersion lets us rotate ENCRYPTION_KEY later (add ENCRYPTION_KEY_V2 and re-encrypt). */
export function encrypt(plain: string): Encrypted {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", env.encryptionKey, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return { iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), ciphertext: ciphertext.toString("base64"), keyVersion: KEY_VERSION };
}

export function decrypt(e: Encrypted): string {
  const decipher = crypto.createDecipheriv("aes-256-gcm", env.encryptionKey, Buffer.from(e.iv, "base64"));
  decipher.setAuthTag(Buffer.from(e.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(e.ciphertext, "base64")), decipher.final()]).toString("utf8");
}

export const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString("base64url");
