import {
  BookOpen,
  Bookmark as BookmarkIcon,
  ChevronDown,
  Clock,
  Gauge,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  addBookmarkForCurrent,
  currentBookPlaybackInfo,
  jumpToBookmark,
  playChapter,
  setBookSpeed,
  startSleepTimerDuration,
  startSleepTimerEndOfChapter,
  stepChapter,
  stopSleepTimer,
} from "../lib/bookPlayback";
import { bookProgressRatio } from "../lib/books";
import { formatDuration, pluralRu } from "../lib/format";
import { coverUrl } from "../lib/tauri";
import { useBooksStore } from "../store/books";
import { useLibraryStore } from "../store/library";
import { usePlayerStore } from "../store/player";
import { useUiStore } from "../store/ui";
import { Cover } from "./Cover";

type Sheet = "timer" | "speed" | "chapters" | "bookmarks" | null;
type TimerChoice = "15" | "30" | "45" | "60" | "custom" | "chapter";

function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function BookPlayer() {
  const open = useUiStore((state) => state.bookPlayerOpen);
  const setOpen = useUiStore((state) => state.setBookPlayerOpen);
  const tracks = useLibraryStore((state) => state.tracks);
  const currentId = usePlayerStore((state) => state.currentId);
  const activeKind = usePlayerStore((state) => state.activeKind);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const positionMs = usePlayerStore((state) => state.positionMs);
  const togglePlay = usePlayerStore((state) => state.togglePlay);
  const seek = usePlayerStore((state) => state.seek);
  const bookmarks = useBooksStore((state) => state.bookmarks);
  const speed = useBooksStore((state) => state.speed);
  const timer = useBooksStore((state) => state.timer);
  const removeBookmark = useBooksStore((state) => state.removeBookmark);

  const touchStart = useRef<number | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [timerChoice, setTimerChoice] = useState<TimerChoice>("30");
  const [customHours, setCustomHours] = useState("0");
  const [customMinutes, setCustomMinutes] = useState("45");
  const [fadeEnabled, setFadeEnabled] = useState(true);
  const [fadeSec, setFadeSec] = useState(30);
  const [, setTick] = useState(0);

  const info =
    activeKind === "book"
      ? currentBookPlaybackInfo(tracks, currentId, positionMs)
      : null;
  const book = info?.book ?? null;
  const chapter = info?.chapter ?? null;
  const chapterIndex = info?.chapterIndex ?? 0;

  useEffect(() => {
    if (!open) setSheet(null);
  }, [open]);

  useEffect(() => {
    if (!open || !timer) return;
    const id = window.setInterval(() => setTick((value) => value + 1), 500);
    return () => window.clearInterval(id);
  }, [open, timer]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (sheet) setSheet(null);
        else setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, sheet, setOpen]);

  if (!open) return null;

  if (!book || !chapter || currentId === null || activeKind !== "book") {
    return (
      <div className="book-player">
        <header className="book-player-head">
          <button
            className="icon-button"
            onClick={() => setOpen(false)}
            aria-label="Закрыть плеер книги"
          >
            <ChevronDown size={20} />
          </button>
          <span>Аудиокнига</span>
          <span style={{ width: 36 }} />
        </header>
        <div className="book-player-empty">
          <BookOpen size={34} />
          <h2 className="serif">Книга не выбрана</h2>
          <p>Откройте аудиокнигу в разделе «Книги» или «Коллекции».</p>
        </div>
      </div>
    );
  }

  const chapterLength = Math.max(1, chapter.endMs - chapter.startMs);
  const chapterPosition = Math.max(
    chapter.startMs,
    Math.min(positionMs, chapter.endMs),
  );
  const chapterProgress =
    ((chapterPosition - chapter.startMs) / chapterLength) * 100;
  const bookRatio = bookProgressRatio(book, {
    trackId: currentId,
    positionMs,
  }).ratio;
  const elapsedInChapter = chapterPosition - chapter.startMs;
  const remainingInChapter = Math.max(0, chapter.endMs - chapterPosition);
  const timerRemaining = timer ? Math.max(0, timer.endsAt - Date.now()) : 0;
  const bookBookmarks = [...(bookmarks[book.key] ?? [])].sort(
    (a, b) => b.createdAt - a.createdAt,
  );

  const refreshChapterTimer = (newPosition: number) => {
    if (timer?.type === "chapter") {
      startSleepTimerEndOfChapter(
        book,
        currentId,
        newPosition,
        timer.fadeSec,
      );
    }
  };

  const handleSeek = (value: number) => {
    const clamped = Math.max(chapter.startMs, Math.min(value, chapter.endMs));
    seek(clamped);
    refreshChapterTimer(clamped);
  };

  const nudge = (deltaMs: number) => {
    const next = Math.max(
      chapter.startMs,
      Math.min(chapter.endMs, positionMs + deltaMs),
    );
    seek(next);
    refreshChapterTimer(next);
  };

  const handleChapter = (index: number) => {
    playChapter(book, index, true);
    setSheet(null);
    const nextChapter = book.chapters[index];
    if (timer?.type === "chapter" && nextChapter) {
      startSleepTimerEndOfChapter(
        book,
        nextChapter.trackId,
        nextChapter.startMs,
        timer.fadeSec,
      );
    }
  };

  const handleStepChapter = (direction: -1 | 1) => {
    stepChapter(book, direction, true);
    const nextIndex = Math.max(
      0,
      Math.min(book.chapters.length - 1, chapterIndex + direction),
    );
    const nextChapter = book.chapters[nextIndex];
    if (timer?.type === "chapter" && nextChapter && nextIndex !== chapterIndex) {
      startSleepTimerEndOfChapter(
        book,
        nextChapter.trackId,
        nextChapter.startMs,
        timer.fadeSec,
      );
    }
  };

  const openTimerSheet = () => {
    if (timer?.type === "chapter") setTimerChoice("chapter");
    else if (timer?.type === "duration") {
      if (
        timer.label === "15 мин" ||
        timer.label === "30 мин" ||
        timer.label === "45 мин" ||
        timer.label === "60 мин"
      ) {
        setTimerChoice(timer.label.split(" ")[0] as TimerChoice);
      } else {
        setTimerChoice("custom");
      }
    }
    setFadeEnabled((timer?.fadeSec ?? 30) > 0);
    if (timer?.fadeSec) setFadeSec(timer.fadeSec);
    setSheet("timer");
  };

  const startTimer = () => {
    const fade = fadeEnabled ? fadeSec : 0;
    if (timerChoice === "chapter") {
      startSleepTimerEndOfChapter(book, currentId, positionMs, fade);
    } else if (timerChoice === "custom") {
      const hours = Math.max(0, Number(customHours) || 0);
      const minutes = Math.max(0, Number(customMinutes) || 0);
      const total = hours * 60 + minutes;
      if (total <= 0) return;
      startSleepTimerDuration(total, fade);
    } else {
      startSleepTimerDuration(Number(timerChoice), fade);
    }
    setSheet(null);
  };

  const background = coverUrl(book.coverTrack);

  return (
    <div
      className={`book-player${background ? " has-background" : ""}`}
      onTouchStart={(event) => {
        if (sheet) {
          touchStart.current = null;
          return;
        }
        touchStart.current = event.touches[0]?.clientY ?? null;
      }}
      onTouchEnd={(event) => {
        if (sheet) return;
        const start = touchStart.current;
        touchStart.current = null;
        if (start === null) return;
        const end = event.changedTouches[0]?.clientY ?? start;
        if (end - start > 90) setOpen(false);
      }}
    >
      {background ? (
        <div
          className="now-playing-background"
          style={{ backgroundImage: `url(${background})` }}
        />
      ) : null}
      <div className="now-playing-scrim" />

      <header className="book-player-head">
        <button
          className="icon-button"
          onClick={() => setOpen(false)}
          aria-label="Свернуть плеер книги"
        >
          <ChevronDown size={20} />
        </button>
        <span>Аудиокнига · {Math.round(bookRatio * 100)}%</span>
        <button
          className="icon-button"
          onClick={() => setSheet("bookmarks")}
          aria-label="Закладки"
        >
          <BookmarkIcon size={18} />
        </button>
      </header>

      <div className="book-player-body">
        <div className="book-player-art">
          <Cover
            track={book.coverTrack}
            className="book-player-cover"
            label={book.title}
          />
        </div>

        <div className="book-player-info">
          <h1 className="serif">{book.title}</h1>
          <p className="book-player-author">{book.author}</p>
          <button
            type="button"
            className="book-chapter-pill"
            onClick={() => setSheet("chapters")}
          >
            <BookOpen size={13} />
            Глава {chapterIndex + 1} из {book.chapters.length} ·{" "}
            {chapter.title}
          </button>

          <div className="book-player-seek">
            <div className="book-progress-track book-player-track">
              <i style={{ width: `${chapterProgress}%` }} />
            </div>
            <input
              className="range seek-range book-player-range"
              type="range"
              min={chapter.startMs}
              max={chapter.endMs}
              step={1000}
              value={chapterPosition}
              onChange={(event) => handleSeek(Number(event.target.value))}
              aria-label="Позиция в главе"
              style={
                {
                  "--range-progress": `${chapterProgress}%`,
                } as CSSProperties
              }
            />
            <div className="book-player-times">
              <span>{formatClock(elapsedInChapter)}</span>
              <span>−{formatClock(remainingInChapter)} до конца главы</span>
            </div>
          </div>

          <div className="book-player-controls">
            <button
              type="button"
              className="book-side-control"
              onClick={() => nudge(-15_000)}
              aria-label="Назад на 15 секунд"
            >
              −15с
            </button>
            <button
              type="button"
              className="icon-button book-chapter-button"
              onClick={() => handleStepChapter(-1)}
              disabled={chapterIndex <= 0}
              aria-label="Предыдущая глава"
            >
              <SkipBack size={19} fill="currentColor" />
            </button>
            <button
              type="button"
              className="play-hero book-player-play"
              onClick={togglePlay}
              aria-label={isPlaying ? "Пауза" : "Слушать"}
            >
              {isPlaying ? (
                <Pause size={22} fill="currentColor" />
              ) : (
                <Play size={22} fill="currentColor" />
              )}
            </button>
            <button
              type="button"
              className="icon-button book-chapter-button"
              onClick={() => handleStepChapter(1)}
              disabled={chapterIndex >= book.chapters.length - 1}
              aria-label="Следующая глава"
            >
              <SkipForward size={19} fill="currentColor" />
            </button>
            <button
              type="button"
              className="book-side-control"
              onClick={() => nudge(15_000)}
              aria-label="Вперёд на 15 секунд"
            >
              +15с
            </button>
          </div>

          <div className="book-player-tools">
            <button
              type="button"
              className={`book-chip book-tool-chip${timer ? " is-on" : ""}`}
              onClick={openTimerSheet}
            >
              <Clock size={14} />
              {timer
                ? `Таймер: ${timer.label}${
                    timerRemaining > 0
                      ? ` · ${formatClock(timerRemaining)}`
                      : ""
                  }`
                : "Таймер"}
            </button>
            <button
              type="button"
              className="book-chip book-tool-chip"
              onClick={() => setSheet("speed")}
            >
              <Gauge size={14} />
              {speed}× Скорость
            </button>
          </div>

          <div className="book-player-bottom-links">
            <button
              type="button"
              onClick={() => setSheet("chapters")}
            >
              <BookOpen size={18} />
              Главы
            </button>
            <button
              type="button"
              onClick={() => setSheet("bookmarks")}
            >
              <BookmarkIcon size={18} />
              Закладки
            </button>
          </div>
        </div>
      </div>

      {sheet ? (
        <>
          <div
            className="book-sheet-scrim"
            onClick={() => setSheet(null)}
            aria-hidden="true"
          />
          <div className="book-sheet" role="dialog" aria-modal="true">
            <div className="book-sheet-handle" />
            {sheet === "timer" ? (
              <>
                <h3 className="serif">Таймер сна</h3>
                <p className="book-sheet-copy">
                  Остановит книгу автоматически. После срабатывания позиция
                  сохранится.
                </p>
                <div className="book-sheet-label">Быстрый выбор</div>
                <div className="book-option-grid">
                  {(["15", "30", "45", "60"] as TimerChoice[]).map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={`book-opt${timerChoice === value ? " on" : ""}`}
                      onClick={() => setTimerChoice(value)}
                    >
                      {value} мин
                    </button>
                  ))}
                </div>
                <div className="book-sheet-label">Своя длительность</div>
                <div
                  className={`book-custom-time${timerChoice === "custom" ? " on" : ""}`}
                  onClick={() => setTimerChoice("custom")}
                >
                  <label>
                    <span>ч</span>
                    <input
                      type="number"
                      min={0}
                      max={12}
                      value={customHours}
                      onChange={(event) => {
                        setCustomHours(event.target.value);
                        setTimerChoice("custom");
                      }}
                    />
                  </label>
                  <label>
                    <span>мин</span>
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={customMinutes}
                      onChange={(event) => {
                        setCustomMinutes(event.target.value);
                        setTimerChoice("custom");
                      }}
                    />
                  </label>
                  <span className="book-custom-hint">своё время</span>
                </div>
                <button
                  type="button"
                  className={`book-wide-opt${timerChoice === "chapter" ? " on" : ""}`}
                  onClick={() => setTimerChoice("chapter")}
                >
                  <span>
                    До конца главы
                    <small> · осталось {formatClock(remainingInChapter)}</small>
                  </span>
                  <span className="book-radio" />
                </button>
                <div className="book-sheet-label">Плавное затухание</div>
                <button
                  type="button"
                  className={`book-wide-opt${fadeEnabled ? " on" : ""}`}
                  onClick={() => setFadeEnabled((value) => !value)}
                >
                  <span>Плавно уменьшать громкость</span>
                  <span className={`book-switch${fadeEnabled ? " on" : ""}`} />
                </button>
                <div className="book-option-grid three" style={{ marginTop: 7 }}>
                  {[15, 30, 60].map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={`book-opt${fadeSec === value ? " on" : ""}`}
                      disabled={!fadeEnabled}
                      onClick={() => setFadeSec(value)}
                    >
                      {value} сек
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="primary-button book-sheet-primary"
                  onClick={startTimer}
                >
                  {timer
                    ? "Перезапустить таймер"
                    : `Запустить таймер${
                        timerChoice === "chapter"
                          ? " · до конца главы"
                          : timerChoice === "custom"
                            ? ""
                            : ` · ${timerChoice} мин`
                      }`}
                </button>
                {timer ? (
                  <button
                    type="button"
                    className="ghost-button book-sheet-ghost"
                    onClick={() => {
                      stopSleepTimer();
                      setSheet(null);
                    }}
                  >
                    Остановить таймер
                  </button>
                ) : null}
              </>
            ) : null}

            {sheet === "speed" ? (
              <>
                <h3 className="serif">Скорость воспроизведения</h3>
                <p className="book-sheet-copy">
                  Действует только сейчас, между книгами и запусками не
                  запоминается. Сохранять высоту тона не требуется.
                </p>
                <div className="book-speed-grid">
                  {[0.5, 1, 1.5, 2].map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={`book-speed-opt${speed === value ? " on" : ""}`}
                      onClick={() => {
                        setBookSpeed(value);
                        if (timer?.type === "chapter") {
                          startSleepTimerEndOfChapter(
                            book,
                            currentId,
                            positionMs,
                            timer.fadeSec,
                          );
                        }
                      }}
                    >
                      {value}×
                    </button>
                  ))}
                </div>
                <p className="book-speed-note">
                  Шаг 0.5×. При 2.0× оставшееся время главы пересчитывается.
                </p>
                <button
                  type="button"
                  className="primary-button book-sheet-primary"
                  onClick={() => setSheet(null)}
                >
                  Готово
                </button>
              </>
            ) : null}

            {sheet === "chapters" ? (
              <>
                <h3 className="serif">Главы</h3>
                <p className="book-sheet-copy">
                  {book.title} · {book.chapters.length}{" "}
                  {pluralRu(book.chapters.length, ["глава", "главы", "глав"])}
                </p>
                <div className="book-sheet-list">
                  {book.chapters.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`book-list-row${index === chapterIndex ? " on" : ""}`}
                      onClick={() => handleChapter(index)}
                    >
                      <span className="book-list-index">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="book-list-text">
                        <strong>{item.title}</strong>
                        <small>{formatDuration(item.endMs - item.startMs)}</small>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            ) : null}

            {sheet === "bookmarks" ? (
              <>
                <h3 className="serif">Закладки</h3>
                <p className="book-sheet-copy">
                  {book.title} · текущая позиция {formatClock(positionMs)}
                </p>
                <button
                  type="button"
                  className="primary-button book-sheet-primary"
                  style={{ marginTop: 0 }}
                  onClick={() =>
                    addBookmarkForCurrent(book, currentId, positionMs)
                  }
                >
                  <Plus size={15} />
                  Добавить закладку на {formatClock(positionMs)}
                </button>
                {bookBookmarks.length === 0 ? (
                  <p className="book-sheet-empty">
                    Закладок пока нет. Добавьте первую на текущей позиции.
                  </p>
                ) : (
                  <div className="book-sheet-list">
                    {bookBookmarks.map((bookmark) => (
                      <div key={bookmark.id} className="book-bookmark-item">
                        <button
                          type="button"
                          className="book-list-row"
                          onClick={() => {
                            jumpToBookmark(book, bookmark);
                            setSheet(null);
                          }}
                        >
                          <BookmarkIcon size={15} />
                          <span className="book-list-text">
                            <strong>{bookmark.chapterTitle}</strong>
                            <small>{formatClock(bookmark.positionMs)}</small>
                          </span>
                        </button>
                        <button
                          type="button"
                          className="icon-button book-bookmark-remove"
                          onClick={() =>
                            removeBookmark(book.key, bookmark.id)
                          }
                          aria-label="Удалить закладку"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}


