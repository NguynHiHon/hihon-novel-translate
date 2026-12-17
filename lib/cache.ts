"use client";
// IndexedDB cache of chapters for instant reopen and offline reading.
import { get, set, del, keys, createStore } from "idb-keyval";

const store = typeof indexedDB !== "undefined" ? createStore("truyen-ai", "chapters") : undefined;
const MAX_CACHED = 300;

export async function getCachedChapter<T>(chapterId: string): Promise<T | undefined> {
  if (!store) return undefined;
  const v = await get<{ data: T; at: number }>(chapterId, store).catch(() => undefined);
  return v?.data;
}

export async function cacheChapter<T>(chapterId: string, data: T) {
  if (!store) return;
  await set(chapterId, { data, at: Date.now() }, store).catch(() => {});
  // Rough cap: drop random old entries when we have too many.
  const all = await keys(store).catch(() => []);
  if (all.length > MAX_CACHED) for (const k of all.slice(0, all.length - MAX_CACHED)) await del(k, store).catch(() => {});
}

export async function dropCachedChapter(chapterId: string) {
  if (store) await del(chapterId, store).catch(() => {});
}
