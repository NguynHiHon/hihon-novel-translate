import "server-only";
import { getAuth } from "../services/auth";
import { userDb } from "../db/userDb";
import { oid } from "./http";

/** Auth + open the caller's bookshelf DB in one step for /api/shelves/[shelfId]/... routes. */
export async function shelfCtx(shelfId: string) {
  const auth = await getAuth();
  const u = await userDb(auth.userId, oid(shelfId, "shelfId"));
  return { auth, u };
}
