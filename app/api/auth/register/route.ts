import { route, body, clientInfo } from "@/server/lib/http";
import { registerSchema } from "@/lib/schemas";
import { register } from "@/server/services/auth";
import { rateLimit } from "@/server/lib/rateLimit";
import { adminDb } from "@/server/db/admin";

export const POST = route(async (req) => {
  const { ip, userAgent } = clientInfo(req);
  await rateLimit(`register:${ip}`, 5, 3600, "Bạn đăng ký quá nhiều lần, thử lại sau 1 giờ.");
  const input = await body(req, registerSchema);
  const res = await register(req, input);
  // Optional: the browser subscribed to push before having an account, so it can hear "account approved".
  if (input.push) {
    const { pushSubs } = await adminDb();
    await pushSubs.updateOne({ endpoint: input.push.endpoint },
      { $set: { userId: res.userId, keys: input.push.keys, userAgent }, $setOnInsert: { createdAt: new Date() }, $unset: { sessionId: "" } }, { upsert: true });
  }
  return { status: res.status };
});
