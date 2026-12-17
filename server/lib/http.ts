import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodType } from "zod";
import { ObjectId } from "mongodb";

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

export function clientInfo(req: NextRequest) {
  const ip = req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const userAgent = (req.headers.get("user-agent") || "").slice(0, 300);
  return { ip, userAgent };
}

/** Rejects cross-site state-changing requests (defence in depth on top of SameSite cookies). */
function checkOrigin(req: NextRequest) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  if (!origin) return; // same-origin fetch from older browsers / server-to-server; cookies are SameSite anyway
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  try {
    if (new URL(origin).host !== host) throw new ApiError(403, "Yêu cầu không hợp lệ (origin).");
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(403, "Yêu cầu không hợp lệ (origin).");
  }
}

type Ctx<P> = { params: Promise<P> };

/** Wraps a route handler: origin check, JSON errors, never leaks internals. */
export function route<P = Record<string, string>>(fn: (req: NextRequest, params: P) => Promise<Response | unknown>) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    try {
      checkOrigin(req);
      const out = await fn(req, (await ctx?.params) ?? ({} as P));
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof ApiError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
      if (e instanceof ZodError) {
        return NextResponse.json({ error: "Dữ liệu không hợp lệ", issues: e.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, { status: 400 });
      }
      console.error("[api]", req.method, req.nextUrl.pathname, e);
      const name = (e as any)?.name ?? "";
      if (/MongoServerSelectionError|MongoNetworkError|MongoAPIError|MongoParseError/.test(name) || /querySrv|ENOTFOUND|ECONNREFUSED/.test(String((e as any)?.message))) {
        return NextResponse.json({ error: "Máy chủ chưa kết nối được database admin. Kiểm tra MONGODB_URI và Network Access (0.0.0.0/0) trong Atlas.", code: "db_unavailable" }, { status: 503 });
      }
      if (/Thiếu biến môi trường|ENCRYPTION_KEY|JWT_SECRET/.test(String((e as any)?.message))) {
        return NextResponse.json({ error: "Máy chủ thiếu cấu hình bí mật (JWT_SECRET / ENCRYPTION_KEY). Xem DEPLOY.md.", code: "config_missing" }, { status: 503 });
      }
      return NextResponse.json({ error: "Lỗi máy chủ, vui lòng thử lại." }, { status: 500 });
    }
  };
}

export async function body<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try { raw = await req.json(); } catch { throw new ApiError(400, "Body phải là JSON."); }
  return schema.parse(raw);
}

export function oid(id: string | undefined, what = "id"): ObjectId {
  if (!id || !ObjectId.isValid(id) || String(new ObjectId(id)) !== id) throw new ApiError(400, `${what} không hợp lệ.`);
  return new ObjectId(id);
}
