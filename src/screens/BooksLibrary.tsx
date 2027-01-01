import { useMemo, useState } from "react";
import {
  BookOpen,
  ChevronLeft,
  FolderPlus,
  Play,
  Search,
} from "lucide-react";
import { Cover } from "../components/Cover";
import { MobileMenuButton } from "../components/MobileMenuButton";
import { ScanButton } from "../components/ScanButton";
import { TrackTable } from "../components/TrackTable";
import {
  bookProgressRatio,
  bookTracks,
  groupBooks,
  type BookGroup,
} from "../lib/books";
import { resumeOrStartBook } from "../lib/bookPlayback";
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

type View = "library" | "collections";
type LibraryTab = "books" | "files";
type CollectionTab = "books" | "authors" | "genres";

function pluralBook(count: number): string {
  if (count % 10 === 1 && count % 100 !== 11) return "книга";
  if (
    count % 10 >= 2 &&
    count % 10 <= 4 &&
    (count % 100 < 12 || count % 100 > 14)
  ) {
    return "книги";
  }
  return "книг";
}

export function BooksLibrary({ view }: { view: View }) {
  const tracks = useLibraryStore((state) => state.tracks);
  const addFolder = useLibraryStore((state) => state.addFolder);
  const progress = useBooksStore((state) => state.progress);
  const activeKind = usePlayerStore((state) => state.activeKind);
  const currentId = usePlayerStore((state) => state.currentId);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const setBookPlayerOpen = useUiStore((state) => state.setBookPlayerOpen);
  const notify = useUiStore((state) => state.notify);

  const [search, setSearch] = useState("");
  const [libraryTab, setLibraryTab] = useState<LibraryTab>("books");
  const [collectionTab, setCollectionTab] = useState<CollectionTab>("books");
  const [authorFilter, setAuthorFilter] = useState<string | null>(null);
  const [genreFilter, setGenreFilter] = useState<string | null>(null);

  const allBookTracks = useMemo(() => bookTracks(tracks), [tracks]);
  const books = useMemo(() => groupBooks(tracks), [tracks]);
  const query = search.trim().toLowerCase();

  const filteredBooks = useMemo(() => {
    if (!query) return books;
    return books.filter((book) => {
      if (
        book.title.toLowerCase().includes(query) ||
        book.author.toLowerCase().includes(query) ||
        (book.genre ?? "").toLowerCase().includes(query)
      ) {
        return true;
      }
      return book.tracks.some(
        (track) =>
          track.title.toLowerCase().includes(query) ||
          track.filename.toLowerCase().includes(query) ||
          track.album.toLowerCase().includes(query),
      );
    });
  }, [books, query]);

  const filteredFiles = useMemo(() => {
    if (!query) return allBookTracks;
    return allBookTracks.filter(
      (track) =>
        track.title.toLowerCase().includes(query) ||
        track.artist.toLowerCase().includes(query) ||
        track.album.toLowerCase().includes(query) ||
        track.filename.toLowerCase().includes(query),
    );
  }, [allBookTracks, query]);

  const authors = useMemo(() => {
    const map = new Map<string, BookGroup[]>();
    for (const book of filteredBooks) {
      const list = map.get(book.author) ?? [];
      list.push(book);
      map.set(book.author, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], "ru"));
  }, [filteredBooks]);

  const genres = useMemo(() => {
    const map = new Map<string, BookGroup[]>();
    for (const book of filteredBooks) {
      const genre = book.genre?.trim() || "Без жанра";
      const list = map.get(genre) ?? [];
      list.push(book);
      map.set(genre, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], "ru"));
  }, [filteredBooks]);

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
    const sameCurrent =
      activeKind === "book" &&
      currentId !== null &&
      book.tracks.some((track) => track.id === currentId);
    if (sameCurrent) {
      setBookPlayerOpen(true);
      return;
    }
    resumeOrStartBook(book);
    setBookPlayerOpen(true);
  };

  const renderBookCard = (book: BookGroup, tile = false) => {
    const ratio = bookProgressRatio(book, progress[book.key]).ratio;
    const isCurrent =
      activeKind === "book" &&
      currentId !== null &&
      book.tracks.some((track) => track.id === currentId);
    if (tile) {
      return (
        <button
          key={book.key}
          type="button"
          className="book-tile-card"
          onClick={() => openBook(book)}
        >
          <span className="book-tile-art">
            <Cover
              track={book.coverTrack}
              className="book-tile-cover"
              label={book.title}
            />
            <span className="album-play">
              <Play size={14} fill="currentColor" />
            </span>
          </span>
          <strong>{book.title}</strong>
          <span>
            {book.author} · {book.chapters.length}{" "}
            {pluralRu(book.chapters.length, ["глава", "главы", "глав"])}
          </span>
          <span className="book-row-progress">
            <i style={{ width: `${Math.round(ratio * 100)}%` }} />
          </span>
          {isCurrent ? (
            <span className="book-current-mark">
              {isPlaying ? "Играет" : "На паузе"}
            </span>
          ) : null}
        </button>
      );
    }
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
            {book.genre ? ` · ${book.genre}` : ""}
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
  };

  const headerTitle = view === "collections" ? "Коллекции" : "Библиотека";
  const filteredByAuthor = authorFilter
    ? filteredBooks.filter((book) => book.author === authorFilter)
    : filteredBooks;
  const filteredByGenre = genreFilter
    ? filteredBooks.filter(
        (book) => (book.genre?.trim() || "Без жанра") === genreFilter,
      )
    : filteredBooks;

  return (
    <div className="page books-library-page">
      <header className="page-head">
        <div>
          <p className="page-date date-line">
            {view === "collections" ? "Режим «Книги»" : formatWeekdayDate()}
          </p>
          <div className="page-title-row">
            <h1 className="serif">{headerTitle}</h1>
            <MobileMenuButton className="page-menu" />
          </div>
          <p className="page-sub">
            {books.length} {pluralBook(books.length)} ·{" "}
            {allBookTracks.length}{" "}
            {pluralRu(allBookTracks.length, ["файл", "файла", "файлов"])} ·{" "}
            {formatDuration(
              books.reduce((sum, book) => sum + book.durationMs, 0),
            )}
          </p>
        </div>
        {view === "library" ? (
          <div className="head-actions">
            <ScanButton className="library-scan-button" />
            <button
              className="primary-button"
              onClick={() => void handleAddFolder()}
            >
              <FolderPlus size={15} />
              Добавить папку
            </button>
          </div>
        ) : (
          <div className="head-actions">
            <ScanButton className="library-scan-button" />
          </div>
        )}
      </header>

      <div className="library-toolbar">
        <div className="search-field">
          <Search size={15} />
          <input
            placeholder="Поиск по книгам, авторам и главам…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>

      {view === "library" ? (
        <>
          <div className="library-tabs">
            {(
              [
                ["books", "Книги", books.length],
                ["files", "Файлы", allBookTracks.length],
              ] as Array<[LibraryTab, string, number]>
            ).map(([value, label, count]) => (
              <button
                key={value}
                className={`library-tab${libraryTab === value ? " active" : ""}`}
                onClick={() => setLibraryTab(value)}
              >
                {label}
                <span>{count}</span>
              </button>
            ))}
          </div>

          {libraryTab === "books" ? (
            filteredBooks.length === 0 && books.length === 0 ? (
              <div className="empty-block">
                <BookOpen size={28} />
                <h3 className="serif">Аудиокниг пока нет</h3>
                <p>
                  Добавьте папку с книгами или положите файлы в{" "}
                  <code>/storage/emulated/0/Audiobooks</code> и запустите
                  сканирование.
                </p>
                <button
                  className="primary-button"
                  onClick={() => void handleAddFolder()}
                >
                  <FolderPlus size={15} />
                  Добавить папку
                </button>
              </div>
            ) : filteredBooks.length === 0 ? (
              <div className="empty-block">
                <h3 className="serif">Ничего не найдено</h3>
                <p>Попробуйте изменить запрос.</p>
              </div>
            ) : (
              <div className="books-row-list">
                {filteredBooks.map((book) => renderBookCard(book))}
              </div>
            )
          ) : filteredFiles.length === 0 ? (
            <div className="empty-block">
              <h3 className="serif">Файлы не найдены</h3>
              <p>Попробуйте изменить запрос.</p>
            </div>
          ) : (
            <TrackTable
              tracks={filteredFiles}
              label="Файлы аудиокниг"
              emptyTitle="Файлов нет"
              emptyText="Добавьте папку с аудиокнигами."
            />
          )}
        </>
      ) : (
        <>
          <div className="library-tabs">
            {(
              [
                ["books", "Книги", books.length],
                ["authors", "Авторы", authors.length],
                ["genres", "Жанры", genres.length],
              ] as Array<[CollectionTab, string, number]>
            ).map(([value, label, count]) => (
              <button
                key={value}
                className={`library-tab${collectionTab === value ? " active" : ""}`}
                onClick={() => {
                  setCollectionTab(value);
                  setAuthorFilter(null);
                  setGenreFilter(null);
                }}
              >
                {label}
                <span>{count}</span>
              </button>
            ))}
          </div>

          {collectionTab === "books" ? (
            filteredBooks.length === 0 ? (
              <div className="empty-block">
                <h3 className="serif">Коллекция книг пуста</h3>
                <p>
                  Переключитесь в «Библиотеку» и добавьте папку с
                  аудиокнигами.
                </p>
              </div>
            ) : (
              <div className="album-grid library-album-grid books-grid">
                {filteredBooks.map((book) => renderBookCard(book, true))}
              </div>
            )
          ) : null}

          {collectionTab === "authors" ? (
            authorFilter ? (
              <>
                <button
                  className="back-button"
                  onClick={() => setAuthorFilter(null)}
                >
                  <ChevronLeft size={16} />
                  Все авторы
                </button>
                <h2 className="serif books-filter-title">{authorFilter}</h2>
                <div className="books-row-list">
                  {filteredByAuthor.map((book) => renderBookCard(book))}
                </div>
              </>
            ) : (
              <div className="books-filter-list">
                {authors.map(([author, list]) => (
                  <button
                    key={author}
                    type="button"
                    className="books-filter-row"
                    onClick={() => setAuthorFilter(author)}
                  >
                    <span>
                      <strong>{author}</strong>
                      <small>
                        {list.length} {pluralBook(list.length)}
                      </small>
                    </span>
                    <ChevronLeft size={15} className="books-filter-arrow" />
                  </button>
                ))}
              </div>
            )
          ) : null}

          {collectionTab === "genres" ? (
            genreFilter ? (
              <>
                <button
                  className="back-button"
                  onClick={() => setGenreFilter(null)}
                >
                  <ChevronLeft size={16} />
                  Все жанры
                </button>
                <h2 className="serif books-filter-title">{genreFilter}</h2>
                <div className="books-row-list">
                  {filteredByGenre.map((book) => renderBookCard(book))}
                </div>
              </>
            ) : (
              <div className="books-filter-list">
                {genres.map(([genre, list]) => (
                  <button
                    key={genre}
                    type="button"
                    className="books-filter-row"
                    onClick={() => setGenreFilter(genre)}
                  >
                    <span>
                      <strong>{genre}</strong>
                      <small>
                        {list.length} {pluralBook(list.length)}
                      </small>
                    </span>
                    <ChevronLeft size={15} className="books-filter-arrow" />
                  </button>
                ))}
              </div>
            )
          ) : null}
        </>
      )}
    </div>
  );
}
