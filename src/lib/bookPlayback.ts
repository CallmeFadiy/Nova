import { useBooksStore, newBookmarkId } from "../store/books";
import { usePlayerStore } from "../store/player";
import { audioEngine } from "./audio";
import {
  chapterAtPosition,
  findBookForTrack,
  groupBooks,
  type BookChapter,
  type BookGroup,
} from "./books";
import type { Track } from "../types";

export function currentBook(
  tracks: Track[],
  trackId: number | null,
): BookGroup | null {
  return findBookForTrack(groupBooks(tracks), trackId);
}

export interface BookPlaybackInfo {
  book: BookGroup;
  chapterIndex: number;
  chapter: BookChapter;
}

export function currentBookPlaybackInfo(
  tracks: Track[],
  trackId: number | null,
  positionMs: number,
): BookPlaybackInfo | null {
  const book = currentBook(tracks, trackId);
  if (!book) return null;
  const found = chapterAtPosition(book, trackId, positionMs);
  if (!found) return null;
  return { book, chapterIndex: found.index, chapter: found.chapter };
}

function ensureBookKind(): void {
  const player = usePlayerStore.getState();
  if (player.activeKind !== "book") player.switchKind("book");
}

export function playBook(
  book: BookGroup,
  options: {
    trackId?: number;
    positionMs?: number;
    chapterIndex?: number;
    autoplay?: boolean;
  } = {},
): void {
  if (book.tracks.length === 0) return;
  ensureBookKind();
  const autoplay = options.autoplay ?? true;
  let trackId = options.trackId;
  let positionMs = options.positionMs ?? 0;
  if (trackId === undefined && options.chapterIndex !== undefined) {
    const chapter = book.chapters[options.chapterIndex];
    if (chapter) {
      trackId = chapter.trackId;
      positionMs = chapter.startMs;
    }
  }
  if (trackId === undefined || !book.tracks.some((t) => t.id === trackId)) {
    const first = book.chapters[0];
    trackId = first?.trackId ?? book.tracks[0].id;
    positionMs = first?.startMs ?? 0;
  }
  const booksStore = useBooksStore.getState();
  booksStore.activateBook(book.key);
  usePlayerStore.getState().setContext(
    book.tracks.map((track) => track.id),
    trackId,
    `Книга «${book.title}»`,
    autoplay,
    false,
    positionMs,
  );
  audioEngine.setSpeed(useBooksStore.getState().speed);
}

export function resumeOrStartBook(book: BookGroup): void {
  const saved = useBooksStore.getState().progress[book.key];
  if (
    saved &&
    book.tracks.some((track) => track.id === saved.trackId) &&
    saved.positionMs >= 0
  ) {
    playBook(book, {
      trackId: saved.trackId,
      positionMs: saved.positionMs,
    });
  } else {
    playBook(book);
  }
}

export function playChapter(
  book: BookGroup,
  chapterIndex: number,
  autoplay = true,
): void {
  const chapter = book.chapters[chapterIndex];
  if (!chapter) return;
  ensureBookKind();
  const player = usePlayerStore.getState();
  const sameBook = book.tracks.some((track) => track.id === player.currentId);
  if (sameBook && player.currentId === chapter.trackId) {
    player.seek(chapter.startMs);
    if (autoplay && !player.isPlaying) player.togglePlay();
    return;
  }
  if (sameBook && player.order.includes(chapter.trackId)) {
    player.playTrackById(chapter.trackId, autoplay, chapter.startMs);
    return;
  }
  playBook(book, { chapterIndex, autoplay });
}

export function stepChapter(
  book: BookGroup,
  direction: -1 | 1,
  autoplay = true,
): void {
  const player = usePlayerStore.getState();
  const found = chapterAtPosition(
    book,
    player.currentId,
    player.positionMs,
  );
  if (!found) {
    playChapter(book, direction > 0 ? 0 : book.chapters.length - 1, autoplay);
    return;
  }
  const nextIndex = Math.max(
    0,
    Math.min(book.chapters.length - 1, found.index + direction),
  );
  if (nextIndex === found.index) {
    if (direction < 0) player.seek(found.chapter.startMs);
    return;
  }
  playChapter(book, nextIndex, autoplay);
}

export function addBookmarkForCurrent(
  book: BookGroup,
  trackId: number,
  positionMs: number,
): void {
  const found = chapterAtPosition(book, trackId, positionMs);
  const chapterTitle = found?.chapter.title ?? book.title;
  useBooksStore.getState().addBookmark(book.key, {
    id: newBookmarkId(),
    trackId,
    positionMs: Math.max(0, Math.floor(positionMs)),
    chapterTitle,
    createdAt: Date.now(),
  });
}

export function jumpToBookmark(
  book: BookGroup,
  bookmark: { trackId: number; positionMs: number },
): void {
  ensureBookKind();
  const player = usePlayerStore.getState();
  const sameBook = book.tracks.some((track) => track.id === player.currentId);
  if (sameBook && player.currentId === bookmark.trackId) {
    player.seek(bookmark.positionMs);
    if (!player.isPlaying) player.togglePlay();
    return;
  }
  if (sameBook && player.order.includes(bookmark.trackId)) {
    player.playTrackById(bookmark.trackId, true, bookmark.positionMs);
    return;
  }
  playBook(book, {
    trackId: bookmark.trackId,
    positionMs: bookmark.positionMs,
  });
}

export function setBookSpeed(speed: number): void {
  const value = Math.max(0.5, Math.min(2, speed));
  useBooksStore.getState().setSpeed(value);
  audioEngine.setSpeed(value);
}

export function startSleepTimerDuration(
  minutes: number,
  fadeSec: number,
): void {
  const durationMs = Math.max(1, Math.round(minutes * 60_000));
  const fadeMs = Math.max(0, Math.min(durationMs, fadeSec * 1000));
  audioEngine.setSleepTimer(durationMs, fadeMs);
  useBooksStore.getState().setTimer({
    type: "duration",
    label: formatTimerMinutes(minutes),
    endsAt: Date.now() + durationMs,
    fadeSec,
  });
}

export function startSleepTimerEndOfChapter(
  book: BookGroup,
  trackId: number | null,
  positionMs: number,
  fadeSec: number,
): void {
  const found = chapterAtPosition(book, trackId, positionMs);
  if (!found || trackId === null) return;
  const speed = useBooksStore.getState().speed || 1;
  const remainingAudioMs = Math.max(0, found.chapter.endMs - positionMs);
  const wallMs = Math.max(1, Math.round(remainingAudioMs / speed));
  const fadeMs = Math.max(0, Math.min(wallMs, fadeSec * 1000));
  audioEngine.setSleepTimer(wallMs, fadeMs);
  useBooksStore.getState().setTimer({
    type: "chapter",
    label: "До конца главы",
    endsAt: Date.now() + wallMs,
    fadeSec,
  });
}

export function stopSleepTimer(): void {
  audioEngine.cancelSleepTimer();
  useBooksStore.getState().clearTimer();
}

function formatTimerMinutes(minutes: number): string {
  if (minutes >= 60 && minutes % 60 === 0) return `${minutes / 60} ч`;
  return `${Math.round(minutes)} мин`;
}
