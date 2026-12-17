import { NextResponse, type NextRequest } from "next/server";
import { route, clientInfo } from "@/server/lib/http";
import { refresh } from "@/server/services/auth";
import { rateLimit } from "@/server/lib/rateLimit";

export const POST = route(async (req) => {
  await rateLimit(`refresh:${clientInfo(req).ip}`, 60, 300);
  return { user: await refresh(req) };
});

/** Used by proxy.ts for page navigations: refresh then go back, or go to login. */
export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get("next") || "/";
  const next = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/";
  try {
    await rateLimit(`refresh:${clientInfo(req).ip}`, 60, 300);
    await refresh(req);
    return NextResponse.redirect(new URL(next, req.url));
  } catch {
    const login = new URL("/login", req.url);
    if (next !== "/") login.searchParams.set("next", next);
    return NextResponse.redirect(login);
  }
}
