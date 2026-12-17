import "server-only";
import { hash, verify } from "@node-rs/argon2";
import { ObjectId } from "mongodb";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { adminDb, type UserDoc, type SessionDoc } from "../db/admin";
import { env } from "../env";
import { randomToken, sha256 } from "../lib/crypto";
import { ApiError, clientInfo } from "../lib/http";
import { audit } from "./audit";
import { notify, notifyAdmins } from "./notify";
import { ACCESS_COOKIE, ACCESS_TTL_SEC, REFRESH_COOKIE, REFRESH_TTL_SEC, signAccess, verifyAccess } from "./tokens";

export const MAX_DEVICES = 3;
// OWASP-recommended argon2id parameters (m=19 MiB, t=2, p=1).
const ARGON = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
// Used to spend the same time when the email does not exist (prevents user enumeration by timing).
let dummyHash: Promise<string> | null = null;

export function publicUser(u: UserDoc) {
  return { id: String(u._id), email: u.email, displayName: u.displayName, role: u.role, status: u.status, settings: u.settings };
}

function deviceName(ua: string) {
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "Thiết bị";
  const br = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Trình duyệt";
  return `${br} trên ${os}`;
}

export async function register(req: NextRequest, input: { email: string; password: string; displayName: string }) {
  const { users } = await adminDb();
  const info = clientInfo(req);
  const email = input.email.toLowerCase().trim();
  const isAdmin = !!env.adminEmail && email === env.adminEmail;
  const now = new Date();
  try {
    const res = await users.insertOne({
      _id: new ObjectId(), email, passwordHash: await hash(input.password, ARGON), displayName: input.displayName.trim(),
      role: isAdmin ? "admin" : "user", status: isAdmin ? "approved" : "pending",
      ...(isAdmin ? { approvedAt: now } : {}),
      settings: { targetLang: "vi", readMode: "translated", fontSize: 18, keyStorage: "server" },
      createdAt: now, updatedAt: now,
    });
    await audit("register", res.insertedId, info, { autoAdmin: isAdmin });
    if (!isAdmin) await notifyAdmins({ type: "signup_pending", title: "Có tài khoản chờ duyệt", body: `${input.displayName} (${email})`, url: "/admin" });
    return { userId: res.insertedId, status: isAdmin ? "approved" : "pending" };
  } catch (e: any) {
    if (e?.code === 11000) throw new ApiError(409, "Email này đã được đăng ký.");
    throw e;
  }
}

async function setAuthCookies(access: string, refresh?: string) {
  const jar = await cookies();
  const secure = env.isProd;
  jar.set(ACCESS_COOKIE, access, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: ACCESS_TTL_SEC });
  if (refresh) jar.set(REFRESH_COOKIE, refresh, { httpOnly: true, secure, sameSite: "lax", path: "/api/auth", maxAge: REFRESH_TTL_SEC });
}

export async function clearAuthCookies() {
  const jar = await cookies();
  jar.delete(ACCESS_COOKIE);
  jar.set(REFRESH_COOKIE, "", { httpOnly: true, path: "/api/auth", maxAge: 0 });
}

export async function login(req: NextRequest, input: { email: string; password: string }) {
  const { users, sessions } = await adminDb();
  const info = clientInfo(req);
  const email = input.email.toLowerCase().trim();
  const user = await users.findOne({ email });
  if (!user) {
    dummyHash ??= hash("dummy-password-for-timing", ARGON);
    await verify(await dummyHash, input.password).catch(() => false);
    await audit("login_failed", null, info, { reason: "no_user" });
    throw new ApiError(401, "Email hoặc mật khẩu không đúng.");
  }
  if (!(await verify(user.passwordHash, input.password).catch(() => false))) {
    await audit("login_failed", user._id, info, { reason: "bad_password" });
    throw new ApiError(401, "Email hoặc mật khẩu không đúng.");
  }
  if (user.status === "pending") throw new ApiError(403, "Tài khoản đang chờ admin duyệt.", "pending");
  if (user.status === "rejected") throw new ApiError(403, "Tài khoản đã bị từ chối.", "rejected");
  if (user.status === "locked") throw new ApiError(403, "Tài khoản đã bị khoá.", "locked");

  const now = new Date();
  // Enforce the device limit: sign out the oldest sessions so that the new one is the 3rd.
  const active = await sessions.find({ userId: user._id, revokedAt: null, expiresAt: { $gt: now } }).sort({ lastUsedAt: 1 }).toArray();
  const toRevoke = active.slice(0, Math.max(0, active.length - (MAX_DEVICES - 1)));
  if (toRevoke.length) {
    await sessions.updateMany({ _id: { $in: toRevoke.map((s) => s._id) } }, { $set: { revokedAt: now, revokeReason: "device_limit" } });
  }

  const refresh = randomToken();
  const session: SessionDoc = {
    _id: new ObjectId(), userId: user._id, refreshTokenHash: sha256(refresh),
    ip: info.ip, userAgent: info.userAgent, deviceName: deviceName(info.userAgent),
    createdAt: now, lastUsedAt: now, expiresAt: new Date(now.getTime() + REFRESH_TTL_SEC * 1000), revokedAt: null,
  };
  await sessions.insertOne(session);
  await users.updateOne({ _id: user._id }, { $set: { lastLoginAt: now } });
  await setAuthCookies(await signAccess({ sub: String(user._id), sid: String(session._id), role: user.role }), refresh);
  await audit("login", user._id, info, { sessionId: String(session._id) });

  if (active.length > 0) {
    await notify(user._id, {
      type: "new_device", title: "Đăng nhập từ thiết bị mới",
      body: `${session.deviceName} (IP ${info.ip})${toRevoke.length ? `. Đã tự đăng xuất ${toRevoke.map((s) => s.deviceName).join(", ")} vì vượt quá ${MAX_DEVICES} thiết bị.` : ""}`,
      url: "/settings?tab=devices",
    });
  }
  return publicUser(user);
}

/** Rotates the refresh token. Re-use of an old token revokes the whole session (token theft). */
export async function refresh(req: NextRequest) {
  const jar = await cookies();
  const token = jar.get(REFRESH_COOKIE)?.value;
  if (!token) throw new ApiError(401, "Phiên đăng nhập đã hết hạn.", "no_session");
  const { sessions, users } = await adminDb();
  const info = clientInfo(req);
  const h = sha256(token);
  const now = new Date();

  let session = await sessions.findOne({ refreshTokenHash: h });
  if (!session) {
    const reused = await sessions.findOne({ prevRefreshTokenHash: h });
    if (reused && !reused.revokedAt && reused.rotatedAt && now.getTime() - reused.rotatedAt.getTime() < 30_000) {
      // Two tabs refreshed at the same time: the browser already holds the new cookie. Issue an access token only.
      session = reused;
      const user = await users.findOne({ _id: session.userId });
      if (!user || user.status !== "approved") throw new ApiError(401, "Phiên đăng nhập không hợp lệ.", "no_session");
      await setAuthCookies(await signAccess({ sub: String(user._id), sid: String(session._id), role: user.role }));
      return publicUser(user);
    }
    if (reused) {
      await sessions.updateOne({ _id: reused._id }, { $set: { revokedAt: now, revokeReason: "refresh_reuse" } });
      await audit("refresh_reuse_detected", reused.userId, info, { sessionId: String(reused._id) });
    }
    await clearAuthCookies();
    throw new ApiError(401, "Phiên đăng nhập không hợp lệ.", "no_session");
  }
  if (session.revokedAt || session.expiresAt < now) {
    await clearAuthCookies();
    throw new ApiError(401, session.revokeReason === "device_limit" ? "Bạn đã bị đăng xuất vì đăng nhập trên thiết bị khác." : session.revokeReason === "refresh_reuse" ? "Phiên bị thu hồi vì nghi bị đánh cắp. Hãy đăng nhập lại." : "Phiên đăng nhập đã hết hạn.", "no_session");
  }
  const user = await users.findOne({ _id: session.userId });
  if (!user || user.status !== "approved") {
    await clearAuthCookies();
    throw new ApiError(401, "Tài khoản không còn hoạt động.", "no_session");
  }
  const next = randomToken();
  await sessions.updateOne({ _id: session._id, refreshTokenHash: h }, {
    $set: { refreshTokenHash: sha256(next), prevRefreshTokenHash: h, rotatedAt: now, lastUsedAt: now, ip: info.ip, expiresAt: new Date(now.getTime() + REFRESH_TTL_SEC * 1000) },
  });
  await setAuthCookies(await signAccess({ sub: String(user._id), sid: String(session._id), role: user.role }), next);
  return publicUser(user);
}

export async function logout(req: NextRequest) {
  const auth = await getAuth().catch(() => null);
  if (auth) {
    const { sessions, pushSubs } = await adminDb();
    await sessions.updateOne({ _id: auth.sessionId }, { $set: { revokedAt: new Date(), revokeReason: "logout" } });
    await pushSubs.deleteMany({ sessionId: auth.sessionId });
    await audit("logout", auth.userId, clientInfo(req));
  }
  await clearAuthCookies();
}

export interface Auth { userId: ObjectId; sessionId: ObjectId; role: "user" | "admin"; user: UserDoc }

// Small per-instance cache so every API call does not hit Mongo twice. Revocation takes effect within 20s.
const authCache = new Map<string, { at: number; auth: Auth }>();

export async function getAuth(): Promise<Auth> {
  const jar = await cookies();
  const token = jar.get(ACCESS_COOKIE)?.value;
  const claims = token ? await verifyAccess(token) : null;
  if (!claims) throw new ApiError(401, "Chưa đăng nhập.", "unauthorized");
  const cached = authCache.get(claims.sid);
  if (cached && Date.now() - cached.at < 20_000) return cached.auth;
  const { sessions, users } = await adminDb();
  const sessionId = new ObjectId(claims.sid);
  const [session, user] = await Promise.all([
    sessions.findOne({ _id: sessionId }, { projection: { revokedAt: 1, lastUsedAt: 1 } }),
    users.findOne({ _id: new ObjectId(claims.sub) }),
  ]);
  if (!session || session.revokedAt) throw new ApiError(401, "Phiên đã bị đăng xuất.", "unauthorized");
  if (!user || user.status !== "approved") throw new ApiError(401, "Tài khoản không còn hoạt động.", "unauthorized");
  if (Date.now() - session.lastUsedAt.getTime() > 5 * 60_000) {
    void sessions.updateOne({ _id: sessionId }, { $set: { lastUsedAt: new Date() } });
  }
  const auth: Auth = { userId: user._id, sessionId, role: user.role, user };
  if (authCache.size > 500) authCache.clear();
  authCache.set(claims.sid, { at: Date.now(), auth });
  return auth;
}

export async function requireAdmin(): Promise<Auth> {
  const a = await getAuth();
  if (a.role !== "admin") throw new ApiError(403, "Chỉ admin mới được phép.");
  return a;
}

export function forgetSessionCache(sid?: string) {
  if (sid) authCache.delete(sid); else authCache.clear();
}
