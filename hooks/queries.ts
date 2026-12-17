"use client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, shelfApi } from "@/lib/api";

export interface Me { id: string; email: string; displayName: string; role: "user" | "admin"; status: string; settings: { targetLang: string; readMode: string; fontSize: number; keyStorage: "server" | "browser" } }
export interface Shelf { id: string; name: string; dbName: string; status: "ok" | "error"; lastError?: string }
export interface Novel {
  id: string; title: string; originalTitle?: string; author?: string; sourceUrl?: string; sourceSite?: string; sourceLang: string; targetLang: string;
  coverUrl?: string; description?: string; chapterCount: number; translationStyle: { genre: string; pronouns: string; notes: string; noteMode: boolean };
  lastReadAt?: string; updatedAt: string; progress?: { chapterId: string; chapterNumber: number; paragraphOrder: number; scrollPercent: number } | null;
}
export interface Chapter {
  id: string; novelId: string; number: number; title: string; translatedTitle?: string; sourceUrl?: string; nextUrl?: string; prevUrl?: string;
  paragraphCount: number; translatedCount: number; reviewCount?: number; status: "raw" | "translating" | "translated" | "edited"; model?: string; updatedAt: string;
}
export interface Paragraph { id: string; order: number; original: string; aiTranslation: string; edited: string | null; version: number; qaOk?: boolean }
export interface ChapterFull { chapter: Chapter; paragraphs: Paragraph[]; prev: { id: string; number: number; title: string } | null; next: { id: string; number: number; title: string; status: string } | null }

export const qk = {
  me: ["me"] as const,
  shelves: ["shelves"] as const,
  novels: (s: string) => ["novels", s] as const,
  novel: (s: string, n: string) => ["novel", s, n] as const,
  chapters: (s: string, n: string) => ["chapters", s, n] as const,
  chapter: (s: string, c: string) => ["chapter", s, c] as const,
  glossary: (s: string, n: string) => ["glossary", s, n] as const,
  characters: (s: string, n: string) => ["characters", s, n] as const,
  summaries: (s: string, n: string) => ["summaries", s, n] as const,
  notifications: ["notifications"] as const,
  keys: ["keys"] as const,
  sessions: ["sessions"] as const,
};

export const useMe = () => useQuery({ queryKey: qk.me, queryFn: () => api<{ user: Me }>("/api/auth/me").then((r) => r.user), staleTime: 5 * 60_000 });
export const useShelves = () => useQuery({ queryKey: qk.shelves, queryFn: () => api<{ shelves: Shelf[] }>("/api/shelves").then((r) => r.shelves) });
export const useNovels = (shelfId: string) => useQuery({ queryKey: qk.novels(shelfId), queryFn: () => api<{ novels: Novel[] }>(`${shelfApi(shelfId)}/novels`).then((r) => r.novels), enabled: !!shelfId });
export const useNovel = (shelfId: string, novelId: string) => useQuery({ queryKey: qk.novel(shelfId, novelId), queryFn: () => api<{ novel: Novel }>(`${shelfApi(shelfId)}/novels/${novelId}`).then((r) => r.novel) });
export const useChapters = (shelfId: string, novelId: string) => useQuery({ queryKey: qk.chapters(shelfId, novelId), queryFn: () => api<{ chapters: Chapter[] }>(`${shelfApi(shelfId)}/novels/${novelId}/chapters`).then((r) => r.chapters) });

export interface NotificationItem { id: string; type: string; title: string; body: string; url?: string; readAt: string | null; createdAt: string }
/** Polls every 60s while the tab is visible, and on focus (no websockets on Vercel). */
export const useNotifications = () => useQuery({
  queryKey: qk.notifications,
  queryFn: () => api<{ unread: number; notifications: NotificationItem[] }>("/api/notifications"),
  refetchInterval: 60_000, refetchIntervalInBackground: false, refetchOnWindowFocus: true, staleTime: 15_000,
});

export function useInvalidate() {
  const qc = useQueryClient();
  return (key: readonly unknown[]) => qc.invalidateQueries({ queryKey: key });
}

export function useApiMutation<TVars, TRes = any>(fn: (v: TVars) => Promise<TRes>, invalidate: (readonly unknown[])[] = []) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k })) });
}
