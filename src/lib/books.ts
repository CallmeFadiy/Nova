import type { Track } from "../types";

export interface BookChapter {
  id: string;
  title: string;
  trackId: number;
  startMs: number;
  endMs: number;
}

export interface BookGroup {
  key: string;
  title: string;
  author: string;
  coverTrack: Track;
  tracks: Track[];
  chapters: BookChapter[];
  durationMs: number;
  genre: string | null;
  folderPath: string;
  addedAt: number;
}

export function isBookTrack(track: Track): boolean {
  return track.mediaType === "book";
}

export function bookTracks(tracks: Track[]): Track[] {
  return tracks.filter((track) => !track.missing && isBookTrack(track));
}

function normalizeKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9]+/gi, " ")
    .trim();
}

function parentFolder(path: string): string {
  const parts = path.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length < 2) return "";
  return parts[parts.length - 2] ?? "";
}

function fileStem(path: string, fallback: string): string {
  const name = path.replace(/\\/g, "/").split("/").pop() ?? "";
  const stem = name.replace(/\.[^.]+$/, "");
  return stem || fallback;
}

function isGenericAlbum(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return (
    !lower ||
    lower === "без альбома" ||
    lower === "unknown album" ||
    lower === "unknown" ||
    lower === "неизвестный альбом"
  );
}

function isGenericArtist(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return (
    !lower ||
    lower === "неизвестный исполнитель" ||
    lower === "неизвестный автор" ||
    lower === "unknown artist" ||
    lower === "unknown"
  );
}

function identityFor(track: Track): {
  key: string;
  title: string;
  author: string;
  embedded: boolean;
} {
  const embedded = (track.chapters?.length ?? 0) > 0;
  const folder = parentFolder(track.path);
  const album = track.album?.trim() ?? "";
  const title = isGenericAlbum(album) ? folder || track.title : album;
  const rawAuthor = (track.albumArtist || track.artist || "").trim();
  const author = isGenericArtist(rawAuthor)
    ? folder || "Неизвестный автор"
    : rawAuthor;
  const key = embedded
    ? `embedded:${track.id}`
    : `book:${normalizeKey(author)}::${normalizeKey(title)}`;
  return { key, title, author, embedded };
}

export function groupBooks(tracks: Track[]): BookGroup[] {
  const books = new Map<
    string,
    {
      key: string;
      title: string;
      author: string;
      tracks: Track[];
      embedded: boolean;
    }
  >();

  for (const track of bookTracks(tracks)) {
    const identity = identityFor(track);
    const existing = books.get(identity.key);
    if (existing) {
      existing.tracks.push(track);
    } else {
      books.set(identity.key, {
        key: identity.key,
        title: identity.title,
        author: identity.author,
        tracks: [track],
        embedded: identity.embedded,
      });
    }
  }

  const result: BookGroup[] = [];
  for (const group of books.values()) {
    const sorted = [...group.tracks].sort((a, b) => {
      const noA = a.trackNo ?? Number.MAX_SAFE_INTEGER;
      const noB = b.trackNo ?? Number.MAX_SAFE_INTEGER;
      if (noA !== noB) return noA - noB;
      return a.filename.localeCompare(b.filename, "ru", {
        numeric: true,
        sensitivity: "base",
      });
    });

    let chapters: BookChapter[];
    if (group.embedded && sorted.length === 1) {
      const track = sorted[0];
      const embeddedChapters = track.chapters ?? [];
      const duration = Math.max(0, track.durationMs);
      chapters = embeddedChapters
        .map((chapter, index) => ({
          id: `${track.id}:chapter:${index}`,
          title: chapter.title || `Глава ${index + 1}`,
          trackId: track.id,
          startMs: Math.max(0, chapter.startMs),
          endMs:
            chapter.endMs > chapter.startMs
              ? Math.min(chapter.endMs, duration || chapter.endMs)
              : chapter.startMs < duration
                ? duration
                : chapter.startMs,
        }))
        .filter((chapter) => chapter.endMs > chapter.startMs);
      if (chapters.length === 0) {
        chapters = [
          {
            id: `${track.id}:single`,
            title: track.title || fileStem(track.path, "Аудиокнига"),
            trackId: track.id,
            startMs: 0,
            endMs: duration,
          },
        ];
      }
    } else {
      chapters = sorted.map((track, index) => ({
        id: `${track.id}:file`,
        title:
          track.title &&
          normalizeKey(track.title) !== normalizeKey(group.title)
            ? track.title
            : fileStem(track.path, `Глава ${index + 1}`),
        trackId: track.id,
        startMs: 0,
        endMs: Math.max(0, track.durationMs),
      }));
    }

    const coverTrack =
      sorted.find((track) => track.customCoverPath || track.coverPath) ??
      sorted[0];
    const durationMs = chapters.reduce(
      (sum, chapter) => sum + Math.max(0, chapter.endMs - chapter.startMs),
      0,
    );
    result.push({
      key: group.key,
      title: group.title,
      author: group.author,
      coverTrack,
      tracks: sorted,
      chapters,
      durationMs,
      genre: sorted.find((track) => track.genre)?.genre ?? null,
      folderPath: parentFolder(sorted[0]?.path ?? ""),
      addedAt: Math.max(...sorted.map((track) => track.addedAt), 0),
    });
  }

  return result.sort(
    (a, b) =>
      b.addedAt - a.addedAt || a.title.localeCompare(b.title, "ru"),
  );
}

export function findBookForTrack(
  books: BookGroup[],
  trackId: number | null,
): BookGroup | null {
  if (trackId === null) return null;
  return (
    books.find((book) => book.tracks.some((track) => track.id === trackId)) ??
    null
  );
}

export function chapterAtPosition(
  book: BookGroup,
  trackId: number | null,
  positionMs: number,
): { index: number; chapter: BookChapter } | null {
  if (trackId === null || book.chapters.length === 0) return null;
  const matching = book.chapters
    .map((chapter, index) => ({ chapter, index }))
    .filter((entry) => entry.chapter.trackId === trackId);
  if (matching.length === 0) return null;
  if (matching.length === 1) return matching[0];
  const inside = matching.find(
    (entry) =>
      positionMs >= entry.chapter.startMs && positionMs < entry.chapter.endMs,
  );
  if (inside) return inside;
  return (
    matching.find((entry) => entry.chapter.startMs >= positionMs) ??
    matching[matching.length - 1]
  );
}

export function bookProgressRatio(
  book: BookGroup,
  progress: { trackId: number; positionMs: number } | undefined,
): { ratio: number; chapterIndex: number; chapter: BookChapter | null } {
  if (!progress) return { ratio: 0, chapterIndex: 0, chapter: null };
  const found = chapterAtPosition(book, progress.trackId, progress.positionMs);
  if (!found) return { ratio: 0, chapterIndex: 0, chapter: null };
  const total = book.chapters.reduce(
    (sum, chapter) => sum + Math.max(0, chapter.endMs - chapter.startMs),
    0,
  );
  if (total <= 0) return { ratio: 0, chapterIndex: found.index, chapter: found.chapter };
  let before = 0;
  for (let index = 0; index < found.index; index += 1) {
    const chapter = book.chapters[index];
    before += Math.max(0, chapter.endMs - chapter.startMs);
  }
  const inside = Math.max(
    0,
    Math.min(
      progress.positionMs - found.chapter.startMs,
      found.chapter.endMs - found.chapter.startMs,
    ),
  );
  return {
    ratio: Math.max(0, Math.min(1, (before + inside) / total)),
    chapterIndex: found.index,
    chapter: found.chapter,
  };
}
