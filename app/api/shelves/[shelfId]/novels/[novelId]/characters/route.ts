import { novelCrud } from "@/server/lib/crud";
import { characterSchema } from "@/lib/schemas";
const h = novelCrud("characters", characterSchema, "originalName");
export const GET = h.list;
export const POST = h.create;
