import "server-only";

function req(name: string): string {
  const v = process.env[name]?.trim();
  if (!v) throw new Error(`Thiếu biến môi trường ${name}. Xem .env.example`);
  return v;
}

/** Read lazily so `next build` works without secrets. */
export const env = {
  get mongoUri() { return req("MONGODB_URI"); },
  /** Prefix for every database the app creates, so they are easy to recognise in Atlas. */
  get dbPrefix() { return (process.env.APP_DB_PREFIX?.trim() || "HiHonNovel").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20) || "HiHonNovel"; },
  get mongoDb() { return process.env.MONGODB_DB?.trim() || `${this.dbPrefix}_Admin`; },
  get jwtSecret() {
    const s = req("JWT_SECRET");
    if (s.length < 32) throw new Error("JWT_SECRET phải dài ít nhất 32 ký tự");
    return new TextEncoder().encode(s);
  },
  get encryptionKey() {
    const k = Buffer.from(req("ENCRYPTION_KEY"), "base64");
    if (k.length !== 32) throw new Error("ENCRYPTION_KEY phải là 32 byte base64");
    return k;
  },
  get adminEmail() { return process.env.ADMIN_EMAIL?.trim().toLowerCase() || ""; },
  get vapid() {
    const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
    const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
    const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:admin@example.com";
    return publicKey && privateKey ? { publicKey, privateKey, subject } : null;
  },
  isProd: process.env.NODE_ENV === "production",
};
