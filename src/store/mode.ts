import { create } from "zustand";
import { persist } from "zustand/middleware";

export type AppMode = "music" | "books";

interface ModeState {
  mode: AppMode;
  setMode: (mode: AppMode) => void;
}

export const useModeStore = create<ModeState>()(
  persist(
    (set) => ({
      mode: "music",
      setMode: (mode) => set({ mode }),
    }),
    { name: "nova-mode" },
  ),
);
