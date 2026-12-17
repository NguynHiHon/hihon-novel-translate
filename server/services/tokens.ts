import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { env } from "../env";

export const ACCESS_TTL_SEC = 15 * 60;
export const REFRESH_TTL_SEC = 30 * 24 * 3600;
export const ACCESS_COOKIE = "at";
export const REFRESH_COOKIE = "rt";

export interface AccessClaims { sub: string; sid: string; role: "user" | "admin" }

export async function signAccess(c: AccessClaims) {
  return new SignJWT({ sid: c.sid, role: c.role })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(c.sub).setIssuedAt().setExpirationTime(`${ACCESS_TTL_SEC}s`).setIssuer("truyen-ai")
    .sign(env.jwtSecret);
}

export async function verifyAccess(token: string): Promise<AccessClaims | null> {
  try {
    const { payload } = await jwtVerify(token, env.jwtSecret, { issuer: "truyen-ai", algorithms: ["HS256"] });
    return { sub: String(payload.sub), sid: String(payload.sid), role: payload.role === "admin" ? "admin" : "user" };
  } catch {
    return null;
  }
}
