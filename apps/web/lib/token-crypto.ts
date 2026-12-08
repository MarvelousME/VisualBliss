import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

function deriveKey(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error("AUTH_SECRET (at least 32 bytes) is required for token encryption");
  }
  return createHash("sha256").update(`vb-token-enc:${secret}`).digest();
}

export function encryptToken(plaintext: string): string {
  const key = deriveKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptToken(encoded: string): string {
  const [ivB64, tagB64, dataB64, extra] = encoded.split(".");
  if (!ivB64 || !tagB64 || !dataB64 || extra) throw new Error("Invalid encrypted token format");
  const key = deriveKey();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64url")),
    decipher.final()
  ]);
  return decrypted.toString("utf8");
}

export function signOAuthState(payload: { tenantId: string; subject: string; provider: string; nonce: string; exp: number }): string {
  const key = deriveKey();
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", key).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyOAuthState(state: string): { tenantId: string; subject: string; provider: string; nonce: string; exp: number } | null {
  const [encoded, sig, extra] = state.split(".");
  if (!encoded || !sig || extra) return null;
  const key = deriveKey();
  const expected = createHmac("sha256", key).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as {
      tenantId: string;
      subject: string;
      provider: string;
      nonce: string;
      exp: number;
    };
    if (parsed.exp <= Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}
