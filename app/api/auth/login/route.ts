import { route, body, clientInfo } from "@/server/lib/http";
import { loginSchema } from "@/lib/schemas";
import { login } from "@/server/services/auth";
import { rateLimit } from "@/server/lib/rateLimit";

export const POST = route(async (req) => {
  const { ip } = clientInfo(req);
  const input = await body(req, loginSchema);
  await rateLimit(`login:ip:${ip}`, 20, 900, "Đăng nhập sai quá nhiều lần, thử lại sau 15 phút.");
  await rateLimit(`login:email:${input.email.toLowerCase()}`, 10, 900, "Đăng nhập sai quá nhiều lần, thử lại sau 15 phút.");
  return { user: await login(req, input) };
});
