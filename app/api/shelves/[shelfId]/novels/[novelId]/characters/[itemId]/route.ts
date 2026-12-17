import { novelCrud } from "@/server/lib/crud";
import { characterSchema } from "@/lib/schemas";
const h = novelCrud("characters", characterSchema, "originalName");
export const PATCH = h.update;
export const DELETE = h.remove;
