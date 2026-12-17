import { novelCrud } from "@/server/lib/crud";
import { glossarySchema } from "@/lib/schemas";
const h = novelCrud("glossary", glossarySchema, "term");
export const PATCH = h.update;
export const DELETE = h.remove;
