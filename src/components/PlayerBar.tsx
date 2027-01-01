import {
  Bookmark as BookmarkIcon,
  Clock,
  Heart,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  ScrollText,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { CSSProperties } from "react";
import {
  currentBookPlaybackInfo,
  resumeOrStartBook,
  stepChapter,
} from "../lib/bookPlayback";
import { groupBooks } from "../lib/books";
import { formatDuration } from "../lib/format";
import { useBooksStore } from "../store/books";
import { useLibraryStore } from "../store/library";
import { useModeStore } from "../store/mode";
import { useCurrentTrack, usePlayerStore } from "../store/player";
import { useUiStore } from "../store/ui";
import { Cover } from "./Cover";

export function PlayerBar() {
  const current = useCurrentTrack();
  const tracks = useLibraryStore((state) => state.tracks);
  const mode = useModeStore((state) => state.mode);
  const activeKind = usePlayerStore((state) => state.activeKind);
  const currentId = usePlayerStore((state) => state.currentId);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const positionMs = usePlayerStore((state) => state.positionMs);
  const durationMs = usePlayerStore((state) => state.durationMs);
  const volume = usePlayerStore((state) => state.volume);
  const muted = usePlayerStore((state) => state.muted);
  const repeat = usePlayerStore((state) => state.repeat);
  const togglePlay = usePlayerStore((state) => state.togglePlay);
  const next = usePlayerStore((state) => state.next);
  const prev = usePlayerStore((state) => state.prev);
  const seek = usePlayerStore((state) => state.seek);
  const setVolume = usePlayerStore((state) => state.setVolume);
  const toggleMute = usePlayerStore((state) => state.toggleMute);
  const reshuffle = usePlayerStore((state) => state.reshuffle);
  const cycleRepeat = usePlayerStore((state) => state.cycleRepeat);
  const toggleFavorite = useLibraryStore((state) => state.toggleFavorite);
  const setNowPlayingOpen = useUiStore((state) => state.setNowPlayingOpen);
  const setBookPlayerOpen = useUiStore((state) => state.setBookPlayerOpen);
  const openLyrics = useUiStore((state) => state.openLyrics);
  const queueOpen = useUiStore((state) => state.queueOpen);
  const setQueueOpen = useUiStore((state) => state.setQueueOpen);
  const setEqualizerOpen = useUiStore((state) => state.setEqualizerOpen);
  const speed = useBooksStore((state) => state.speed);
  const timer = useBooksStore((state) => state.timer);

  const booksMode = mode === "books";
  const bookInfo =
    booksMode && activeKind === "book"
      ? currentBookPlaybackInfo(tracks, currentId, positionMs)
      : null;
  const book = bookInfo?.book ?? null;
  const chapter = bookInfo?.chapter ?? null;
  const chapterIndex = bookInfo?.chapterIndex ?? 0;
  const displayTrack = booksMode ? (book?.coverTrack ?? null) : current;
  const playing = isPlaying;
  const canPlay = booksMode ? Boolean(book) : Boolean(current);
  const duration = durationMs || current?.durationMs || 0;
  const progress = duration > 0 ? (positionMs / duration) * 100 : 0;
  const title = booksMode
    ? chapter
      ? `Глава ${chapterIndex + 1} · ${chapter.title}`
      : "Аудиокнига не выбрана"
    : (current?.title ?? "Ничего не играет");
  const subtitle = booksMode
    ? book
      ? `${book.title}${book.author ? ` · ${book.author}` : ""} · ${speed}×${
          timer ? ` · таймер ${timer.label}` : ""
        }`
      : "Откройте книгу в разделе «Книги»"
    : current
      ? `${current.artist} · ${current.album}`
      : "Выберите трек в библиотеке";

  const openPlayer = () => {
    if (booksMode) {
      setBookPlayerOpen(true);
      return;
    }
    if (current) setNowPlayingOpen(true);
  };

  const handlePlay = () => {
    if (booksMode) {
      if (book) {
        togglePlay();
        return;
      }
      const first = groupBooks(tracks)[0];
      if (first) resumeOrStartBook(first);
      return;
    }
    togglePlay();
  };

  const handlePrev = () => {
    if (booksMode) {
      if (book) stepChapter(book, -1, true);
      return;
    }
    prev();
  };

  const handleNext = () => {
    if (booksMode) {
      if (book) stepChapter(book, 1, true);
      return;
    }
    next(false);
  };

  return (
    <footer className={`player-bar${booksMode ? " is-books-mode" : ""}`}>
      <div className="player-track">
        <button
          className="player-cover-button"
          onClick={openPlayer}
          aria-label="Открыть сейчас играет"
        >
          <Cover track={displayTrack} className="player-cover" />
        </button>
        <button
          className="player-track-text"
          onClick={openPlayer}
          disabled={!canPlay}
          aria-label="Открыть сейчас играет"
        >
          <strong>{title}</strong>
          <span>{subtitle}</span>
        </button>
        {!booksMode && current ? (
          <button
            className={`icon-button heart-button${current.favorite ? " is-favorite" : ""}`}
            onClick={() => void toggleFavorite(current.id)}
            aria-label={
              current.favorite ? "Убрать из избранного" : "Добавить в избранное"
            }
          >
            <Heart
              size={15}
              fill={current.favorite ? "currentColor" : "none"}
            />
          </button>
        ) : null}
      </div>

      <div className="player-center">
        <div className="player-controls">
          <button
            className="icon-button control-small"
            onClick={reshuffle}
            title="Перемешать заново"
            aria-label="Перемешать заново"
            style={booksMode ? { display: "none" } : undefined}
          >
            <Shuffle size={15} />
          </button>
          <button
            className="icon-button control"
            onClick={handlePrev}
            title={booksMode ? "Предыдущая глава" : "Предыдущий трек"}
            aria-label={booksMode ? "Предыдущая глава" : "Предыдущий трек"}
          >
            <SkipBack size={17} fill="currentColor" />
          </button>
          <button
            className="play-button"
            onClick={handlePlay}
            title={isPlaying ? "Пауза" : "Играть"}
            aria-label={isPlaying ? "Пауза" : "Играть"}
          >
            {playing ? (
              <Pause size={17} fill="currentColor" />
            ) : (
              <Play size={17} fill="currentColor" className="play-icon" />
            )}
          </button>
          <button
            className="icon-button control"
            onClick={handleNext}
            title={booksMode ? "Следующая глава" : "Следующий трек"}
            aria-label={booksMode ? "Следующая глава" : "Следующий трек"}
          >
            <SkipForward size={17} fill="currentColor" />
          </button>
          <button
            className={`icon-button control-small${repeat !== "off" ? " is-active" : ""}`}
            onClick={cycleRepeat}
            title={
              repeat === "one"
                ? "Повтор одного трека"
                : repeat === "all"
                  ? "Повтор очереди"
                  : "Повтор выключен"
            }
            aria-label="Режим повтора"
            style={booksMode ? { display: "none" } : undefined}
          >
            {repeat === "one" ? <Repeat1 size={15} /> : <Repeat size={15} />}
          </button>
        </div>

        <div className="player-seek">
          <span>{formatDuration(positionMs)}</span>
          <input
            className="range seek-range"
            type="range"
            min={0}
            max={Math.max(1, duration)}
            value={Math.min(positionMs, Math.max(1, duration))}
            onChange={(event) => seek(Number(event.target.value))}
            aria-label="Позиция трека"
            style={{ "--range-progress": `${progress}%` } as CSSProperties}
          />
          <span>{formatDuration(duration)}</span>
        </div>
      </div>

      <div className="player-right">
        {current ? <span className="quality-badge">{current.format || "AUDIO"}</span> : null}
        <div className="volume">
          <button
            className="icon-button"
            onClick={toggleMute}
            aria-label={muted ? "Включить звук" : "Выключить звук"}
          >
            {muted || volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <input
            className="range volume-range"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={(event) => setVolume(Number(event.target.value))}
            aria-label="Громкость"
            style={
              {
                "--range-progress": `${(muted ? 0 : volume) * 100}%`,
              } as CSSProperties
            }
          />
          <span className="volume-value">
            {Math.round((muted ? 0 : volume) * 100)}%
          </span>
        </div>
        {!booksMode ? (
          <>
            <button
              className="icon-button"
              onClick={() => current && openLyrics(current.id)}
              disabled={!current}
              title="Текст песни"
              aria-label="Текст песни"
            >
              <ScrollText size={16} />
            </button>
            <button
              className="icon-button"
              onClick={() => setEqualizerOpen(true)}
              title="Эквалайзер"
              aria-label="Эквалайзер"
            >
              <SlidersHorizontal size={16} />
            </button>
          </>
        ) : (
          <button
            className="icon-button"
            onClick={() => setBookPlayerOpen(true)}
            title="Таймер и скорость"
            aria-label="Таймер и скорость"
          >
            {timer ? <Clock size={16} /> : <BookmarkIcon size={16} />}
          </button>
        )}
        <button
          className={`icon-button${queueOpen ? " is-active" : ""}`}
          onClick={() => setQueueOpen(!queueOpen)}
          title="Очередь"
          aria-label="Очередь"
        >
          <ListMusic size={16} />
        </button>
      </div>
    </footer>
  );
}
