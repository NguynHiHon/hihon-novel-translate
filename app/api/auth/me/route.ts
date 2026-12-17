import { z } from "zod";
import { route, body } from "@/server/lib/http";
import { getAuth, publicUser, forgetSessionCache } from "@/server/services/auth";
import { adminDb } from "@/server/db/admin";

export const GET = route(async () => ({ user: publicUser((await getAuth()).user) }));

const settingsSchema = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  settings: z.object({
    targetLang: z.string().max(20).optional(),
    readMode: z.enum(["translated", "bilingual", "edit"]).optional(),
    fontSize: z.number().int().min(12).max(32).optional(),
    keyStorage: z.enum(["server", "browser"]).optional(),
  }).optional(),
});

export const PATCH = route(async (req) => {
  const a = await getAuth();
  const input = await body(req, settingsSchema);
  const $set: Record<string, unknown> = { updatedAt: new Date() };
  if (input.displayName) $set.displayName = input.displayName;
  for (const [k, v] of Object.entries(input.settings ?? {})) if (v !== undefined) $set[`settings.${k}`] = v;
  const { users } = await adminDb();
  const u = await users.findOneAndUpdate({ _id: a.userId }, { $set }, { returnDocument: "after" });
  forgetSessionCache(String(a.sessionId));
  return { user: publicUser(u!) };
});
