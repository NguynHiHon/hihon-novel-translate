import { route } from "@/server/lib/http";
import { logout } from "@/server/services/auth";

export const POST = route(async (req) => { await logout(req); return { ok: true }; });
