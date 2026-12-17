"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export type ReadMode = "translated" | "bilingual" | "edit";
export type Theme = "light" | "dark" | "sepia";

interface ReaderSettings {
  mode: ReadMode; fontSize: number; lineHeight: number; font: "serif" | "sans"; theme: Theme; width: "narrow" | "normal" | "wide";
  autoTranslate: boolean; prefetchNext: boolean; autoSummary: boolean;
  /** auto: after pressing Dịch, translate batch after batch to the end. manual: one batch per press. */
  translateMode: "manual" | "auto";
  /** Paragraphs per batch (also capped at ~3000 characters). */
  batchSize: number;
  /** true = "Tốc độ" (Flash-Lite first), false = "Chất lượng" (full Flash first, Lite as fallback). */
  speedFirst: boolean;
}

interface AppState {
  activeShelfId: string | null;
  setActiveShelf: (id: string | null) => void;
  reader: ReaderSettings;
  setReader: (patch: Partial<ReaderSettings>) => void;
}

export const useApp = create<AppState>()(persist((set) => ({
  activeShelfId: null,
  setActiveShelf: (id) => set({ activeShelfId: id }),
  reader: { mode: "translated", fontSize: 19, lineHeight: 1.8, font: "serif", theme: "light", width: "normal", autoTranslate: false, prefetchNext: false, autoSummary: true, translateMode: "auto", batchSize: 10, speedFirst: false },
  setReader: (patch) => set((s) => ({ reader: { ...s.reader, ...patch } })),
}), {
  name: "truyen-ai-app", version: 5,
  // v2: pre-translating the next chapter becomes opt-in.
  migrate: (state: any, version) => {
    if (version < 2 && state?.reader) state.reader.prefetchNext = false;
    // v3: never auto-start on open; translation runs batch by batch (saved after each) once the user presses Dịch.
    if (version < 3 && state?.reader) Object.assign(state.reader, { translateMode: "auto", batchSize: 10, autoTranslate: false });
    // v5: quality (full Flash) is the default, speed (Flash-Lite) is opt-in.
    if (version < 5 && state?.reader) state.reader.speedFirst = false;
    return state;
  },
}));
