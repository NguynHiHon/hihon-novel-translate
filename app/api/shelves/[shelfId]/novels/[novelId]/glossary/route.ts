import { novelCrud } from "@/server/lib/crud";
import { glossarySchema } from "@/lib/schemas";
const h = novelCrud("glossary", glossarySchema, "term");
export const GET = h.list;
export const POST = h.create;
