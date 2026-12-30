import {
  ArrowRight,
  FolderPlus,
  ListMusic,
  Pause,
  Play,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
} from "lucide-react";
import type { CSSProperties } from "react";
import { Link } from "react-router-dom";
import { Cover } from "../components/Cover";
import { MobileMenuButton } from "../components/MobileMenuButton";
import { ScanButton } from "../components/ScanButton";
import {
  formatDuration,
  formatWeekdayDate,
  pluralRu,
  trackCountLabel,
} from "../lib/format";
import { errorText } from "../lib/errors";
import { shareTrackFiles } from "../lib/share";
import { pickFolder } from "../lib/tauri";
import { isAndroid } from "../lib/platform";
import { groupAlbums, useLibraryStore, visibleTracks } from "../store/library";
import { useCurrentTrack, usePlayerStore } from "../store/player";
import { useUiStore } from "../store/ui";
import type { Track } from "../types";

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 6) return "Доброй ночи";
  if (hour < 12) return "Доброе утро";
  if (hour < 18) return "Добрый день";
  return "Добрый вечер";
}

export function Home() {
  const tracks = useLibraryStore((state) => state.tracks);
  const folders = useLibraryStore((state) => state.folders);
  const addFolder = useLibraryStore((state) => state.addFolder);
  const setContext = usePlayerStore((state) => state.setContext);
  const reshuffle = usePlayerStore((state) => state.reshuffle);
  const togglePlay = usePlayerStore((state) => state.togglePlay);
  const next = usePlayerStore((state) => state.next);
  const previousTrack = usePlayerStore((state) => state.previousTrack);
  const order = usePlayerStore((state) => state.order);
  const currentId = usePlayerStore((state) => state.currentId);
  const shuffle = usePlayerStore((state) => state.shuffle);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const positionMs = usePlayerStore((state) => state.positionMs);
  const durationMs = usePlayerStore((state) => state.durationMs);
  const seek = usePlayerStore((state) => state.seek);
  const current = useCurrentTrack();
  const notify = useUiStore((state) => state.notify);
  const setQueueOpen = useUiStore((state) => state.setQueueOpen);

  const visible = visibleTracks(tracks);
  const albums = groupAlbums(tracks);
  const recent = [...visible]
    .sort((a, b) => b.addedAt - a.addedAt)
    .slice(0, 4);
  const hero = current ?? recent[0] ?? null;
  const heroIsCurrent = Boolean(current && hero && current.id === hero.id);
  const heroDuration = heroIsCurrent
    ? durationMs || hero?.durationMs || 0
    : hero?.durationMs || 0;
  const heroProgress =
    heroDuration > 0 ? (positionMs / heroDuration) * 100 : 0;
  const queueIndex =
    currentId !== null && order.length > 0 ? order.indexOf(currentId) : -1;
  const queueCount =
    queueIndex >= 0 ? Math.max(0, order.length - queueIndex - 1) : order.length;

  const playHero = () => {
    if (!hero) return;
    if (heroIsCurrent) {
      togglePlay();
      return;
    }
    setContext(
      visible.map((track) => track.id),
      hero.id,
      "Библиотека",
    );
  };

  const stepHero = (direction: -1 | 1) => {
    if (!hero) return;

    // The hero can be a recently added track while nothing is playing. In
    // that case start a library context from it and step to the neighbour.
    if (!heroIsCurrent) {
      const index = visible.findIndex((track) => track.id === hero.id);
      const targetIndex = index < 0 ? -1 : index + direction;
      const target = visible[targetIndex] ?? hero;
      setContext(
        visible.map((track) => track.id),
        target.id,
        "Библиотека",
      );
      return;
    }

    if (direction > 0) {
      next(false);
    } else {
      previousTrack();
    }
  };

  const shuffleHero = () => {
    if (!hero) return;
    if (heroIsCurrent) {
      // Every press builds a brand-new order; the current track keeps playing
      // at a random position in it.
      reshuffle();
      return;
    }

    // Nothing is playing yet: start the library from a random track and then
    // shuffle the whole queue, including that track.
    const ids = visible.map((track) => track.id);
    if (ids.length === 0) return;
    const start = ids[Math.floor(Math.random() * ids.length)];
    setContext(ids, start, "Перемешать", true);
    reshuffle();
  };

  const playLibrary = () => {
    if (visible.length === 0) return;
    const startId =
      current && visible.some((track) => track.id === current.id)
        ? current.id
        : (hero?.id ?? visible[0].id);
    setContext(
      visible.map((track) => track.id),
      startId,
      "Вся библиотека",
      true,
    );
  };

  const playTrack = (track: Track) => {
    setContext(
      visible.map((item) => item.id),
      track.id,
      "Библиотека",
    );
  };

  const renderHeroActions = (compact = false) => (
    <>
      {compact ? (
        <button
          className={`hero-action hero-shuffle-button${
            shuffle ? " is-active" : ""
          }`}
          onClick={shuffleHero}
          aria-label="Перемешать заново"
          title="Перемешать заново"
        >
          <Shuffle size={17} />
        </button>
      ) : null}
      <button
        className="hero-action hero-prev"
        onClick={() => stepHero(-1)}
        aria-label="Прошлая песня"
        title="Прошлая песня"
      >
        <SkipBack size={17} fill="currentColor" />
      </button>
      <button
        className="play-hero"
        onClick={playHero}
        aria-label={heroIsCurrent && isPlaying ? "Пауза" : "Играть"}
      >
        {heroIsCurrent && isPlaying ? (
          <Pause size={18} fill="currentColor" />
        ) : (
          <Play size={18} fill="currentColor" />
        )}
      </button>
      <button
        className="hero-action hero-next"
        onClick={() => stepHero(1)}
        aria-label="Следующая песня"
        title="Следующая песня"
      >
        <SkipForward size={17} fill="currentColor" />
      </button>
      {compact ? (
        <button
          className="hero-action hero-queue-button"
          onClick={() => setQueueOpen(true)}
          aria-label="Очередь"
          title="Очередь"
        >
          <ListMusic size={17} />
          {queueCount > 0 ? (
            <span className="hero-queue-badge">
              {queueCount > 99 ? "99+" : queueCount}
            </span>
          ) : null}
        </button>
      ) : (
        <button
          className={`hero-action hero-shuffle-button${
            shuffle ? " is-active" : ""
          }`}
          onClick={shuffleHero}
          aria-label="Перемешать заново"
          title="Перемешать заново"
        >
          <Shuffle size={17} />
        </button>
      )}
      {compact ? null : (
        <>
          <button
            className="ghost-button hero-library-button"
            onClick={playLibrary}
          >
            <ListMusic size={14} />
            Вся библиотека
          </button>
          <Link to="/library" className="ghost-button">
            Открыть
            <ArrowRight size={14} />
          </Link>
        </>
      )}
    </>
  );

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

  if (visible.length === 0) {
    return (
      <div className="page">
        <header className="page-head">
          <div>
            <p className="page-date date-line">{formatWeekdayDate()}</p>
            <h1 className="serif">{greeting()}</h1>
            <p className="page-sub">Локальная библиотека пока пуста</p>
          </div>
        </header>

        <section className="onboarding">
          <img src="/icon.png" alt="" className="onboarding-icon" />
          <div>
            <h2 className="serif">Добавьте папку с музыкой</h2>
            <p>
              Nova читает файлы на месте и не копирует их. Подойдут MP3, FLAC,
              WAV, OGG, M4A и AAC.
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
                Папка уже добавлена, но треков в ней не найдено.
              </p>
            ) : null}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="page home-page">
      <header className="page-head home-head">
        <div>
          <p className="page-date date-line">{formatWeekdayDate()}</p>
          <div className="home-title-row">
            <h1 className="serif">{greeting()}</h1>
            <MobileMenuButton className="home-menu" />
          </div>
          <p className="page-sub">
            {trackCountLabel(visible.length)} · {albums.length}{" "}
            {pluralRu(albums.length, ["альбом", "альбома", "альбомов"])}
          </p>
        </div>
        <div className="head-actions">
          <button
            className={`icon-button${shuffle ? " is-active" : ""}`}
            onClick={reshuffle}
            title="Перемешать заново"
          >
            <Shuffle size={17} />
          </button>
          <ScanButton />
        </div>
      </header>

      {hero ? (
        <section className="home-hero">
          <button
            type="button"
            className="hero-share-button"
            onClick={() => {
              void shareTrackFiles([hero.id]).catch((error) =>
                notify(errorText(error), "error"),
              );
            }}
            aria-label="Поделиться"
            title="Поделиться"
          >
            <span className="hero-share-circle">
              <Share2 size={16} />
            </span>
          </button>
          <div className="home-hero-art">
            <Cover track={hero} className="hero-cover" />
          </div>
          <div className="home-hero-body">
            <span className="eyebrow">
              {heroIsCurrent ? (
                <>
                  <span
                    className={`playing-bars${isPlaying ? "" : " is-paused"}`}
                    aria-hidden="true"
                  >
                    <i />
                    <i />
                    <i />
                  </span>
                  Продолжить слушать
                </>
              ) : (
                "Недавно добавлено"
              )}
            </span>
            <span className="hero-catalog">
              NOVA / {String(hero.id).padStart(4, "0")}
            </span>
            <h2 className="serif">{hero.title}</h2>
            <p className="hero-artist">{hero.artist}</p>
            <div className="hero-meta">
              <span className="hero-meta-album">
                {hero.album || "Без альбома"}
              </span>
              <span className="hero-meta-divider" />
              {hero.year ? (
                <span className="hero-chip">{hero.year}</span>
              ) : null}
              <span className="hero-chip">{formatDuration(hero.durationMs)}</span>
              <span className="hero-chip">{hero.format || "AUDIO"}</span>
            </div>

            {heroIsCurrent ? (
              <div className="hero-progress hero-seek">
                <span>{formatDuration(positionMs)}</span>
                <input
                  className="range seek-range hero-seek-range"
                  type="range"
                  min={0}
                  max={Math.max(1, heroDuration)}
                  value={Math.min(positionMs, Math.max(1, heroDuration))}
                  onChange={(event) => seek(Number(event.target.value))}
                  onInput={(event) =>
                    seek(Number(event.currentTarget.value))
                  }
                  aria-label="Перемотка трека на главной"
                  style={
                    {
                      "--range-progress": `${heroProgress}%`,
                    } as CSSProperties
                  }
                />
                <span>{formatDuration(heroDuration)}</span>
              </div>
            ) : null}

            <div className="hero-actions hero-actions-inline">
              {renderHeroActions()}
            </div>
          </div>
          <div className="hero-actions hero-actions-compact">
            {renderHeroActions(true)}
          </div>

        </section>
      ) : null}

      <section className="home-section">
        <div className="section-head">
          <h3 className="serif">Недавно добавленные</h3>
          <Link to="/library" className="section-link">
            Все треки <ArrowRight size={13} />
          </Link>
        </div>
        <div className="album-grid">
          {recent.map((track, index) => (
            <article className="album-card" key={track.id}>
              <button className="album-card-art" onClick={() => playTrack(track)}>
                <Cover track={track} className="album-card-cover" />
                <span className="album-card-index">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="album-card-format">
                  {track.format || "AUDIO"}
                </span>
                <span className="album-play">
                  <Play size={14} fill="currentColor" />
                </span>
              </button>
              <div className="album-card-copy">
                <strong>{track.title}</strong>
                <span>{track.artist}</span>
                <small>{track.album}</small>
              </div>
            </article>
          ))}
        </div>
      </section>

    </div>
  );
}
