import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";

const PUBLIC = ["/login", "/register", "/offline"];

/** Page guard: no valid access token -> try a silent refresh (the refresh cookie only goes to /api/auth). */
export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + "/"))) return NextResponse.next();
  const token = req.cookies.get("at")?.value;
  if (token && process.env.JWT_SECRET) {
    try {
      const { payload } = await jwtVerify(token, new TextEncoder().encode(process.env.JWT_SECRET), { issuer: "truyen-ai", algorithms: ["HS256"] });
      if (pathname.startsWith("/admin") && payload.role !== "admin") return NextResponse.redirect(new URL("/", req.url));
      return NextResponse.next();
    } catch { /* expired -> refresh */ }
  }
  const url = new URL("/api/auth/refresh", req.url);
  url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|icons|sw.js|manifest.webmanifest|robots.txt).*)"],
};
