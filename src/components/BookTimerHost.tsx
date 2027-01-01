import { useEffect, useMemo, useRef } from "react";
import { findBookForTrack, groupBooks } from "../lib/books";
import { useBooksStore } from "../store/books";
import { useLibraryStore } from "../store/library";
import { usePlayerStore } from "../store/player";

/**
 * Keeps the sleep-timer countdown fresh and saves the listening position for
 * audiobook playback even when the full-screen book player is closed.
 */
export function BookTimerHost() {
  const timer = useBooksStore((state) => state.timer);
  const tracks = useLibraryStore((state) => state.tracks);
  const activeKind = usePlayerStore((state) => state.activeKind);
  const currentId = usePlayerStore((state) => state.currentId);
  const positionMs = usePlayerStore((state) => state.positionMs);
  const books = useMemo(() => groupBooks(tracks), [tracks]);
  const lastSaved = useRef({ key: "", at: 0 });

  useEffect(() => {
    if (!timer) return;
    const tick = () => {
      if (Date.now() >= timer.endsAt) {
        useBooksStore.getState().clearTimer();
      }
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [timer]);

  useEffect(() => {
    if (activeKind !== "book" || currentId === null) return;
    const book = findBookForTrack(books, currentId);
    if (!book) return;
    const now = Date.now();
    if (lastSaved.current.key === book.key && now - lastSaved.current.at < 1000) {
      return;
    }
    lastSaved.current = { key: book.key, at: now };
    useBooksStore.getState().saveProgress(book.key, currentId, positionMs);
  }, [activeKind, books, currentId, positionMs]);

  return null;
}
