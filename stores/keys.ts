"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Provider } from "@/lib/ai/providers";

/** Keys stored only in this browser ("Chỉ lưu key trên trình duyệt này"). Never sent to our server. */
export interface LocalKey {
  id: string; provider: Provider; key: string; label: string;
  primaryModel?: string; fallbackModel?: string; models: string[];
  status: "active" | "rate_limited" | "invalid"; cooldownUntil?: number; lastError?: string;
}

interface S {
  keys: LocalKey[];
  add: (k: LocalKey) => void;
  update: (id: string, patch: Partial<LocalKey>) => void;
  remove: (id: string) => void;
}

export const useLocalKeys = create<S>()(persist((set) => ({
  keys: [],
  add: (k) => set((s) => ({ keys: [...s.keys, k] })),
  update: (id, patch) => set((s) => ({ keys: s.keys.map((k) => (k.id === id ? { ...k, ...patch } : k)) })),
  remove: (id) => set((s) => ({ keys: s.keys.filter((k) => k.id !== id) })),
}), { name: "truyen-ai-local-keys" }));
