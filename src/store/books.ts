import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface BookProgress {
  trackId: number;
  positionMs: number;
  updatedAt: number;
}

export interface BookBookmark {
  id: string;
  trackId: number;
  positionMs: number;
  chapterTitle: string;
  createdAt: number;
}

export interface BookTimerState {
  type: "duration" | "chapter";
  label: string;
  endsAt: number;
  fadeSec: number;
}

interface BooksState {
  progress: Record<string, BookProgress>;
  bookmarks: Record<string, BookBookmark[]>;
  speed: number;
  speedBookKey: string | null;
  timer: BookTimerState | null;
  saveProgress: (key: string, trackId: number, positionMs: number) => void;
  addBookmark: (key: string, bookmark: BookBookmark) => void;
  removeBookmark: (key: string, id: string) => void;
  activateBook: (key: string) => void;
  setSpeed: (speed: number) => void;
  setTimer: (timer: BookTimerState | null) => void;
  clearTimer: () => void;
}

let bookmarkCounter = 0;

export const useBooksStore = create<BooksState>()(
  persist(
    (set, get) => ({
      progress: {},
      bookmarks: {},
      speed: 1,
      speedBookKey: null,
      timer: null,

      saveProgress: (key, trackId, positionMs) => {
        const previous = get().progress[key];
        if (
          previous &&
          previous.trackId === trackId &&
          Math.abs(previous.positionMs - positionMs) < 750
        ) {
          return;
        }
        set((state) => ({
          progress: {
            ...state.progress,
            [key]: {
              trackId,
              positionMs: Math.max(0, Math.floor(positionMs)),
              updatedAt: Date.now(),
            },
          },
        }));
      },

      addBookmark: (key, bookmark) =>
        set((state) => ({
          bookmarks: {
            ...state.bookmarks,
            [key]: [...(state.bookmarks[key] ?? []), bookmark],
          },
        })),

      removeBookmark: (key, id) =>
        set((state) => ({
          bookmarks: {
            ...state.bookmarks,
            [key]: (state.bookmarks[key] ?? []).filter(
              (bookmark) => bookmark.id !== id,
            ),
          },
        })),

      activateBook: (key) => {
        if (get().speedBookKey === key) return;
        set({ speedBookKey: key, speed: 1 });
      },

      setSpeed: (speed) =>
        set({ speed: Math.max(0.5, Math.min(2, speed)) }),

      setTimer: (timer) => set({ timer }),
      clearTimer: () => set({ timer: null }),
    }),
    {
      name: "nova-books",
      partialize: (state) => ({
        progress: state.progress,
        bookmarks: state.bookmarks,
      }),
    },
  ),
);

export function newBookmarkId(): string {
  bookmarkCounter += 1;
  return `bookmark-${Date.now()}-${bookmarkCounter}`;
}
