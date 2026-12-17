import { z } from "zod";
import { route, body, oid, clientInfo, ApiError } from "@/server/lib/http";
import { requireAdmin, forgetSessionCache } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";
import { audit } from "@/server/services/audit";
import { notify } from "@/server/services/notify";

const schema = z.object({ status: z.enum(["approved", "rejected", "locked"]) });

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const admin = await requireAdmin();
  const userId = oid(id);
  if (String(userId) === String(admin.userId)) throw new ApiError(400, "Không thể tự đổi trạng thái của chính mình.");
  const { status } = await body(req, schema);
  const { users, sessions } = await adminDb();
  const now = new Date();
  const u = await users.findOneAndUpdate({ _id: userId },
    { $set: { status, updatedAt: now, ...(status === "approved" ? { approvedBy: admin.userId, approvedAt: now } : {}) } }, { returnDocument: "after" });
  if (!u) throw new ApiError(404, "Không tìm thấy tài khoản.");
  if (status !== "approved") {
    await sessions.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: now, revokeReason: `admin_${status}` } });
    forgetSessionCache();
  }
  await audit(status === "approved" ? "approve_user" : status === "rejected" ? "reject_user" : "lock_user", admin.userId, clientInfo(req), { target: id });
  if (status === "approved") await notify(userId, { type: "account_approved", title: "Tài khoản đã được duyệt", body: "Bạn có thể đăng nhập và bắt đầu đọc truyện.", url: "/login" });
  if (status === "rejected") await notify(userId, { type: "account_rejected", title: "Đăng ký bị từ chối", body: "Liên hệ admin nếu bạn nghĩ đây là nhầm lẫn." });
  return { ok: true };
});
