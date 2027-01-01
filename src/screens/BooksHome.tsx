import {
  ArrowRight,
  BookOpen,
  Bookmark as BookmarkIcon,
  Clock,
  FolderPlus,
  Gauge,
  Pause,
  Play,
} from "lucide-react";
import { Link } from "react-router-dom";
import { MobileMenuButton } from "../components/MobileMenuButton";
import { Cover } from "../components/Cover";
import { ScanButton } from "../components/ScanButton";
import {
  bookProgressRatio,
  groupBooks,
  type BookGroup,
} from "../lib/books";
import {
  addBookmarkForCurrent,
  currentBookPlaybackInfo,
  jumpToBookmark,
  resumeOrStartBook,
} from "../lib/bookPlayback";
import { errorText } from "../lib/errors";
import {
  formatDuration,
  formatWeekdayDate,
  pluralRu,
} from "../lib/format";
import { isAndroid } from "../lib/platform";
import { pickFolder } from "../lib/tauri";
import { useBooksStore } from "../store/books";
import { useLibraryStore } from "../store/library";
import { usePlayerStore } from "../store/player";
import { useUiStore } from "../store/ui";

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 6) return "Доброй ночи";
  if (hour < 12) return "Доброе утро";
  if (hour < 18) return "Добрый день";
  return "Добрый вечер";
}

export function BooksHome() {
  const tracks = useLibraryStore((state) => state.tracks);
  const folders = useLibraryStore((state) => state.folders);
  const addFolder = useLibraryStore((state) => state.addFolder);
  const progress = useBooksStore((state) => state.progress);
  const bookmarks = useBooksStore((state) => state.bookmarks);
  const speed = useBooksStore((state) => state.speed);
  const timer = useBooksStore((state) => state.timer);
  const activeKind = usePlayerStore((state) => state.activeKind);
  const currentId = usePlayerStore((state) => state.currentId);
  const positionMs = usePlayerStore((state) => state.positionMs);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const togglePlay = usePlayerStore((state) => state.togglePlay);
  const setBookPlayerOpen = useUiStore((state) => state.setBookPlayerOpen);
  const notify = useUiStore((state) => state.notify);

  const books = groupBooks(tracks);
  const playback = currentBookPlaybackInfo(tracks, currentId, positionMs);
  const continueBook =
    (playback && activeKind === "book" ? playback.book : null) ??
    [...books]
      .filter((book) => progress[book.key])
      .sort(
        (a, b) =>
          (progress[b.key]?.updatedAt ?? 0) - (progress[a.key]?.updatedAt ?? 0),
      )[0] ??
    books[0] ??
    null;
  const continueInfo =
    continueBook && playback && playback.book.key === continueBook.key
      ? { chapter: playback.chapter, chapterIndex: playback.chapterIndex }
      : continueBook
        ? (() => {
            const saved = progress[continueBook.key];
            const found = bookProgressRatio(continueBook, saved);
            if (found.chapter && saved) {
              return {
                chapter: found.chapter,
                chapterIndex: found.chapterIndex,
              };
            }
            return {
              chapter: continueBook.chapters[0] ?? null,
              chapterIndex: 0,
            };
          })()
        : null;
  const continueRatio = continueBook
    ? bookProgressRatio(continueBook, progress[continueBook.key]).ratio
    : 0;
  const bookIsCurrent =
    Boolean(continueBook) &&
    activeKind === "book" &&
    currentId !== null &&
    Boolean(continueBook?.tracks.some((track) => track.id === currentId));
  const bookIsPlaying = bookIsCurrent && isPlaying;

  const recent = [...books].sort((a, b) => b.addedAt - a.addedAt).slice(0, 4);
  const allBookmarks = books.flatMap((book) =>
    (bookmarks[book.key] ?? []).map((bookmark) => ({ book, bookmark })),
  );
  allBookmarks.sort((a, b) => b.bookmark.createdAt - a.bookmark.createdAt);

  const handleAddFolder = async () => {
    try {
      const path = await pickFolder();
      if (!path) {
        notify(
          isAndroid
            ? "Выбор отменён"
            : "Выбор папки доступен в приложении Nova",
          "info",
        );
        return;
      }
      await addFolder(path);
    } catch (error) {
      notify(errorText(error), "error");
    }
  };

  const openBook = (book: BookGroup) => {
    if (bookIsCurrent && continueBook?.key === book.key) {
      setBookPlayerOpen(true);
      return;
    }
    resumeOrStartBook(book);
    setBookPlayerOpen(true);
  };

  const resumeContinue = () => {
    if (!continueBook) return;
    if (bookIsCurrent) {
      togglePlay();
      return;
    }
    resumeOrStartBook(continueBook);
  };

  if (books.length === 0) {
    return (
      <div className="page">
        <header className="page-head">
          <div>
            <p className="page-date date-line">{formatWeekdayDate()}</p>
            <h1 className="serif">{greeting()}</h1>
            <p className="page-sub">Режим «Книги» · аудиокниги на устройстве</p>
          </div>
          <MobileMenuButton className="page-menu" />
        </header>
        <section className="onboarding">
          <BookOpen size={34} className="onboarding-icon" />
          <div>
            <h2 className="serif">Добавьте папку с аудиокнигами</h2>
            <p>
              Nova ищет книги так же, как музыку: в папках{" "}
              <code>Audiobooks</code>, <code>Books</code>,{" "}
              <code>Аудиокниги</code>, <code>Книги</code> и в выбранных вручную
              папках. Поддерживаются MP3, M4B, FLAC, OPUS, M4A и WAV; главы из
              M4B читаются автоматически.
            </p>
            <div className="onboarding-actions">
              <button
                className="primary-button"
                onClick={() => void handleAddFolder()}
              >
                <FolderPlus size={16} />
                Добавить папку
              </button>
              {folders.length > 0 ? <ScanButton /> : null}
            </div>
            {folders.length > 0 ? (
              <p className="onboarding-note">
                Папки уже добавлены, но аудиокниг в них не найдено. Проверьте,
                что файлы лежат в папке с «книжным» названием или имеют формат
                M4B / жанр Audiobook.
              </p>
            ) : null}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="page home-page books-home">
      <header className="page-head home-head">
        <div>
          <p className="page-date date-line">{formatWeekdayDate()}</p>
          <div className="home-title-row">
            <h1 className="serif">{greeting()}</h1>
            <MobileMenuButton className="home-menu" />
          </div>
          <p className="page-sub">
            Книг: {books.length} ·{" "}
            {books.reduce((sum, book) => sum + book.chapters.length, 0)}{" "}
            {pluralRu(
              books.reduce((sum, book) => sum + book.chapters.length, 0),
              ["глава", "главы", "глав"],
            )}{" "}
            · всего{" "}
            {formatDuration(
              books.reduce((sum, book) => sum + book.durationMs, 0),
            )}
          </p>
        </div>
        <div className="head-actions">
          <ScanButton />
        </div>
      </header>

      {continueBook && continueInfo?.chapter ? (
        <>
          <div className="section-head books-section-head">
            <h3 className="serif">Продолжить слушать</h3>
            <Link to="/library" className="section-link">
              Книги <ArrowRight size={13} />
            </Link>
          </div>
          <section className="home-hero book-hero">
            <div className="home-hero-art">
              <Cover
                track={continueBook.coverTrack}
                className="hero-cover"
                label={continueBook.title}
              />
            </div>
            <div className="home-hero-body">
              <span className="eyebrow">
                {bookIsCurrent && isPlaying ? (
                  <>
                    <span className="playing-bars" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    Сейчас играет
                  </>
                ) : (
                  "Аудиокнига"
                )}
              </span>
              <h2 className="serif">{continueBook.title}</h2>
              <p className="hero-artist">{continueBook.author}</p>
              <div className="book-hero-chapter">
                Глава {continueInfo.chapterIndex + 1} из{" "}
                {continueBook.chapters.length} · {continueInfo.chapter.title}
              </div>
              <div className="book-hero-progress">
                <div className="book-progress-track">
                  <i style={{ width: `${Math.round(continueRatio * 100)}%` }} />
                </div>
                <div className="book-hero-progress-meta">
                  <span>{Math.round(continueRatio * 100)}%</span>
                  <span>
                    {formatDuration(
                      Math.max(0, continueInfo.chapter.endMs - continueInfo.chapter.startMs),
                    )}{" "}
                    в главе
                  </span>
                </div>
              </div>
              <div className="book-hero-chips">
                <button
                  type="button"
                  className={`book-chip${timer ? " is-on" : ""}`}
                  onClick={() => setBookPlayerOpen(true)}
                >
                  <Clock size={13} />
                  {timer ? timer.label : "Таймер"}
                </button>
                <button
                  type="button"
                  className="book-chip"
                  onClick={() => setBookPlayerOpen(true)}
                >
                  <Gauge size={13} />
                  {speed}×
                </button>
              </div>
              <div className="hero-actions hero-actions-inline book-hero-actions">
                <button
                  className="play-hero"
                  onClick={resumeContinue}
                  aria-label={bookIsPlaying ? "Пауза" : "Слушать"}
                >
                  {bookIsPlaying ? (
                    <Pause size={18} fill="currentColor" />
                  ) : (
                    <Play size={18} fill="currentColor" />
                  )}
                </button>
                <button
                  className="ghost-button"
                  onClick={() => setBookPlayerOpen(true)}
                >
                  Открыть плеер
                </button>
                {bookIsCurrent && currentId !== null ? (
                  <button
                    className="hero-action book-hero-bookmark"
                    title="Добавить закладку"
                    aria-label="Добавить закладку"
                    onClick={() =>
                      addBookmarkForCurrent(
                        continueBook,
                        currentId,
                        usePlayerStore.getState().positionMs,
                      )
                    }
                  >
                    <BookmarkIcon size={16} />
                  </button>
                ) : null}
              </div>
            </div>
          </section>
        </>
      ) : null}

      <section className="home-section">
        <div className="section-head">
          <h3 className="serif">Недавно добавленные книги</h3>
        </div>
        <div className="books-row-list">
          {recent.map((book) => {
            const ratio = bookProgressRatio(book, progress[book.key]).ratio;
            return (
              <button
                key={book.key}
                type="button"
                className="book-row-card"
                onClick={() => openBook(book)}
              >
                <Cover
                  track={book.coverTrack}
                  className="book-row-cover"
                  label={book.title}
                />
                <span className="book-row-meta">
                  <strong>{book.title}</strong>
                  <span>{book.author}</span>
                  <span className="book-row-sub">
                    {book.chapters.length}{" "}
                    {pluralRu(book.chapters.length, ["глава", "главы", "глав"])} ·{" "}
                    {formatDuration(book.durationMs)}
                  </span>
                  <span className="book-row-progress">
                    <i style={{ width: `${Math.round(ratio * 100)}%` }} />
                  </span>
                </span>
                <span className="book-row-state">
                  {ratio > 0 ? `${Math.round(ratio * 100)}%` : "новая"}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {allBookmarks.length > 0 ? (
        <section className="home-section">
          <div className="section-head">
            <h3 className="serif">Закладки</h3>
          </div>
          <div className="books-row-list">
            {allBookmarks.slice(0, 4).map(({ book, bookmark }) => (
              <button
                key={bookmark.id}
                type="button"
                className="book-bookmark-row"
                onClick={() => {
                  jumpToBookmark(book, bookmark);
                  setBookPlayerOpen(true);
                }}
              >
                <BookmarkIcon size={15} />
                <span className="book-row-meta">
                  <strong>{bookmark.chapterTitle}</strong>
                  <span>
                    {book.title} · {formatDuration(bookmark.positionMs)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
