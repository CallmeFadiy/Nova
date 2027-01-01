import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ArrowUpDown,
  ChevronLeft,
  Disc3,
  FolderPlus,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Search,
  Share2,
  Shuffle,
  Trash2,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { AlbumActions } from "../components/AlbumActions";
import { Cover } from "../components/Cover";
import { MobileMenuButton } from "../components/MobileMenuButton";
import { PlaylistMosaic } from "../components/PlaylistMosaic";
import { ScanButton } from "../components/ScanButton";
import { TrackTable } from "../components/TrackTable";
import {
  formatDate,
  formatMinutes,
  formatWeekdayDate,
  pluralRu,
  trackCountLabel,
} from "../lib/format";
import { errorText } from "../lib/errors";
import { pickFolder } from "../lib/tauri";
import { isAndroid } from "../lib/platform";
import { useConfirmStore } from "../store/confirm";
import {
  groupAlbums,
  useLibraryStore,
  visibleTracks,
  type AlbumGroup,
} from "../store/library";
import { usePlayerStore } from "../store/player";
import { useUiStore } from "../store/ui";
import type { SortMode, Track } from "../types";

type Tab = "tracks" | "albums" | "folders" | "playlists";

const SORT_OPTIONS: Array<{ value: SortMode; label: string }> = [
  { value: "az", label: "А – Я" },
  { value: "za", label: "Я – А" },
  { value: "artist", label: "По исполнителю" },
  { value: "album", label: "По альбому" },
  { value: "newest", label: "Сначала новые" },
  { value: "duration", label: "По длительности" },
];

function sortTracks(tracks: Track[], mode: SortMode): Track[] {
  const copy = [...tracks];
  switch (mode) {
    case "az":
      return copy.sort((a, b) => a.title.localeCompare(b.title, "ru"));
    case "za":
      return copy.sort((a, b) => b.title.localeCompare(a.title, "ru"));
    case "artist":
      return copy.sort(
        (a, b) =>
          a.artist.localeCompare(b.artist, "ru") ||
          a.title.localeCompare(b.title, "ru"),
      );
    case "album":
      return copy.sort(
        (a, b) =>
          a.album.localeCompare(b.album, "ru") ||
          (a.trackNo ?? 0) - (b.trackNo ?? 0),
      );
    case "newest":
      return copy.sort((a, b) => b.addedAt - a.addedAt);
    case "duration":
      return copy.sort((a, b) => b.durationMs - a.durationMs);
    default:
      return copy;
  }
}

export function Library({
  initialTab = "tracks",
  titleOverride,
}: {
  initialTab?: Tab;
  titleOverride?: string;
}) {
  const tracks = useLibraryStore((state) => state.tracks);
  const playlists = useLibraryStore((state) => state.playlists);
  const folders = useLibraryStore((state) => state.folders);
  const addFolder = useLibraryStore((state) => state.addFolder);
  const removeFolder = useLibraryStore((state) => state.removeFolder);
  const setContext = usePlayerStore((state) => state.setContext);
  const togglePlay = usePlayerStore((state) => state.togglePlay);
  const currentId = usePlayerStore((state) => state.currentId);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const openCreatePlaylist = useUiStore((state) => state.setCreatePlaylistOpen);
  const openShareTracks = useUiStore((state) => state.openShareTracks);
  const albumMenu = useUiStore((state) => state.albumMenu);
  const openAlbumMenu = useUiStore((state) => state.openAlbumMenu);
  const notify = useUiStore((state) => state.notify);
  const confirm = useConfirmStore((state) => state.confirm);
  const navigate = useNavigate();

  const [tab, setTab] = useState<Tab>(initialTab);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortMode>("newest");
  const [albumKey, setAlbumKey] = useState<string | null>(null);
  const albumPressTimer = useRef<number | null>(null);
  const albumPressStart = useRef<{ x: number; y: number } | null>(null);
  const albumPressFired = useRef(false);

  const visible = visibleTracks(tracks);
  const albums = groupAlbums(tracks);
  const menuAlbum = albumMenu
    ? (albums.find((album) => album.key === albumMenu.albumKey) ?? null)
    : null;

  useEffect(() => {
    if (!albumMenu) albumPressFired.current = false;
  }, [albumMenu]);

  useEffect(
    () => () => {
      openAlbumMenu(null);
      if (albumPressTimer.current !== null) {
        window.clearTimeout(albumPressTimer.current);
        albumPressTimer.current = null;
      }
    },
    [openAlbumMenu],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const source = query
      ? visible.filter(
          (track) =>
            track.title.toLowerCase().includes(query) ||
            track.artist.toLowerCase().includes(query) ||
            track.album.toLowerCase().includes(query),
        )
      : visible;
    return sortTracks(source, sort);
  }, [visible, search, sort]);

  const selectedAlbum = albums.find((album) => album.key === albumKey) ?? null;
  const albumIsCurrent = Boolean(
    selectedAlbum &&
      currentId !== null &&
      selectedAlbum.tracks.some((track) => track.id === currentId),
  );
  const albumPlaying = albumIsCurrent && isPlaying;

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

  const playAlbum = (albumTracks: Track[], label: string, shuffled = false) => {
    if (albumTracks.length === 0) return;
    setContext(
      albumTracks.map((track) => track.id),
      albumTracks[0].id,
      label,
      true,
      shuffled,
    );
  };

  const clearAlbumPress = () => {
    if (albumPressTimer.current !== null) {
      window.clearTimeout(albumPressTimer.current);
      albumPressTimer.current = null;
    }
    albumPressStart.current = null;
  };

  const openAlbumContext = (
    album: AlbumGroup,
    x: number,
    y: number,
    variant: "popover" | "sheet",
  ) => {
    clearAlbumPress();
    openAlbumMenu({ albumKey: album.key, x, y, variant });
  };

  const handleAlbumPointerDown = (
    album: AlbumGroup,
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    if (event.pointerType === "mouse") return;
    clearAlbumPress();
    albumPressFired.current = false;
    albumPressStart.current = { x: event.clientX, y: event.clientY };
    albumPressTimer.current = window.setTimeout(() => {
      albumPressTimer.current = null;
      albumPressFired.current = true;
      navigator.vibrate?.(18);
      window.setTimeout(() => {
        albumPressFired.current = false;
      }, 900);
      openAlbumMenu({
        albumKey: album.key,
        x: event.clientX,
        y: event.clientY,
        variant: isAndroid ? "sheet" : "popover",
      });
    }, 520);
  };

  const handleAlbumPointerMove = (
    event: ReactPointerEvent<HTMLButtonElement>,
  ) => {
    const start = albumPressStart.current;
    if (!start) return;
    if (
      Math.abs(event.clientX - start.x) > 10 ||
      Math.abs(event.clientY - start.y) > 10
    ) {
      clearAlbumPress();
    }
  };

  const handleAlbumClick = (album: AlbumGroup) => {
    if (albumPressFired.current) {
      albumPressFired.current = false;
      return;
    }
    setAlbumKey(album.key);
  };

  const handleAlbumContextMenu = (
    album: AlbumGroup,
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    openAlbumContext(
      album,
      event.clientX,
      event.clientY,
      isAndroid ? "sheet" : "popover",
    );
  };

  if (selectedAlbum) {
    return (
      <div className="page">
        <button className="back-button" onClick={() => setAlbumKey(null)}>
          <ChevronLeft size={16} />
          Все альбомы
        </button>

        <header className="album-detail-head">
          <Cover track={selectedAlbum.tracks[0]} className="album-detail-cover" />
          <div className="album-detail-text">
            <span className="eyebrow">
              {selectedAlbum.isCollaboration
                ? "Совместный проект"
                : "Альбом исполнителя"}
            </span>
            <h1 className="serif">{selectedAlbum.name}</h1>
            {selectedAlbum.albums.length > 0 ? (
              <p className="album-detail-albums">
                {selectedAlbum.albums.join(" · ")}
              </p>
            ) : null}
            <p className="page-sub">
              {trackCountLabel(selectedAlbum.tracks.length)} ·{" "}
              {formatMinutes(selectedAlbum.durationMs)}
              {selectedAlbum.year ? ` · ${selectedAlbum.year}` : ""}
            </p>
            <div className="hero-actions">
              <button
                className="primary-button"
                onClick={() => {
                  if (albumIsCurrent) {
                    togglePlay();
                    return;
                  }
                  playAlbum(
                    selectedAlbum.tracks,
                    `Альбом «${selectedAlbum.name}»`,
                  );
                }}
              >
                {albumPlaying ? (
                  <Pause size={15} fill="currentColor" />
                ) : (
                  <Play size={15} fill="currentColor" />
                )}
                {albumPlaying ? "Пауза" : "Играть"}
              </button>
              <button
                className="secondary-button"
                onClick={() =>
                  playAlbum(
                    selectedAlbum.tracks,
                    `Альбом «${selectedAlbum.name}»`,
                    true,
                  )
                }
              >
                <Shuffle size={15} />
                Перемешать
              </button>
              <button
                className="icon-button"
                onClick={(event) => {
                  const rect = event.currentTarget.getBoundingClientRect();
                  openAlbumMenu({
                    albumKey: selectedAlbum.key,
                    x: rect.left,
                    y: rect.bottom + 6,
                    variant: isAndroid ? "sheet" : "popover",
                  });
                }}
                aria-label="Действия с альбомом"
                title="Действия с альбомом"
              >
                <MoreHorizontal size={17} />
              </button>
            </div>
          </div>
        </header>

        <TrackTable
          tracks={selectedAlbum.tracks}
          label={`Альбом «${selectedAlbum.name}»`}
          showAlbum
          showFolder={false}
          emptyTitle="В альбоме нет треков"
        />

        {albumMenu && menuAlbum ? (
          <AlbumActions
            album={menuAlbum}
            x={albumMenu.x}
            y={albumMenu.y}
            variant={albumMenu.variant}
            onClose={() => openAlbumMenu(null)}
          />
        ) : null}
      </div>
    );
  }

  const tabTitle =
    titleOverride ??
    (tab === "albums"
      ? "Альбомы"
      : tab === "folders"
        ? "Папки"
        : tab === "playlists"
          ? "Плейлисты"
          : "Библиотека");

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-date date-line">{formatWeekdayDate()}</p>
          <div className="page-title-row">
            <h1 className="serif">{tabTitle}</h1>
            <MobileMenuButton className="page-menu" />
          </div>
          <p className="page-sub">
            Локальные файлы, плейлисты и избранное в одном месте
          </p>
        </div>
        <div className="head-actions">
          <button
            className="secondary-button library-share-button"
            onClick={() =>
              openShareTracks({
                title: "Вся музыка",
                trackIds: visible.map((track) => track.id),
                allowFiles: false,
                allowZip: true,
              })
            }
            title="Поделиться всей музыкой"
            aria-label="Поделиться всей музыкой"
            disabled={visible.length === 0}
          >
            <Share2 size={15} />
            Поделиться
          </button>
          <ScanButton className="library-scan-button" />
          <button className="primary-button" onClick={() => void handleAddFolder()}>
            <FolderPlus size={15} />
            Добавить папку
          </button>
        </div>
      </header>

      <div className="library-tabs">
        {(
          (titleOverride
            ? [
                ["albums", "Альбомы", albums.length],
                ["playlists", "Плейлисты", playlists.length],
              ]
            : [
                ["tracks", "Треки", visible.length],
                ["albums", "Альбомы", albums.length],
                ["folders", "Папки", folders.length],
                ["playlists", "Плейлисты", playlists.length],
              ]) as Array<[Tab, string, number]>
        ).map(([value, label, count]) => (
          <button
            key={value}
            className={`library-tab${tab === value ? " active" : ""}`}
            onClick={() => setTab(value)}
          >
            {label}
            <span>{count}</span>
          </button>
        ))}
      </div>

      {tab === "tracks" ? (
        <>
          <div className="library-toolbar">
            <div className="search-field">
              <Search size={15} />
              <input
                placeholder="Найти трек, исполнителя или альбом"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            <div className="sort-control">
              <ArrowUpDown size={16} className="sort-icon" />
              <select
                className="select-input"
                aria-label="Сортировка"
                value={sort}
                onChange={(event) => setSort(event.target.value as SortMode)}
              >
                {SORT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="empty-block">
              <h3 className="serif">Ничего не найдено</h3>
              <p>Попробуйте другой запрос или просканируйте папки.</p>
            </div>
          ) : (
            <TrackTable
              tracks={filtered}
              label="Библиотека"
              emptyTitle="Библиотека пуста"
              emptyText="Добавьте папку с музыкой."
            />
          )}
        </>
      ) : null}

      {tab === "albums" ? (
        <div className="album-grid library-album-grid">
          {albums.map((album) => (
            <button
              className="album-card"
              key={album.key}
              onClick={() => handleAlbumClick(album)}
              onPointerDown={(event) => handleAlbumPointerDown(album, event)}
              onPointerMove={handleAlbumPointerMove}
              onPointerUp={clearAlbumPress}
              onPointerCancel={clearAlbumPress}
              onPointerLeave={clearAlbumPress}
              onContextMenu={(event) =>
                handleAlbumContextMenu(album, event)
              }
            >
              <span className="album-card-art">
                <Cover
                  track={album.tracks[0]}
                  className="album-card-cover"
                  label={album.name}
                />
                <span className="album-play">
                  <Play size={14} fill="currentColor" />
                </span>
              </span>
              <strong>{album.name}</strong>
              <span>
                {trackCountLabel(album.tracks.length)}
                {album.albums.length > 1
                  ? ` · ${album.albums.length} ${pluralRu(album.albums.length, ["альбом", "альбома", "альбомов"])}`
                  : album.albums.length === 1
                    ? ` · ${album.albums[0]}`
                    : ""}
              </span>
            </button>
          ))}
          {albums.length === 0 ? (
            <div className="empty-block">
              <h3 className="serif">Альбомов пока нет</h3>
              <p>Они появятся, когда в библиотеке будут треки.</p>
            </div>
          ) : null}
        </div>
      ) : null}

      {tab === "folders" ? (
        <div className="folder-list">
          {folders.map((folder) => {
            const folderTracks = visible.filter(
              (track) => track.folderId === folder.id,
            );
            return (
              <div className="folder-row" key={folder.id}>
                <div className="folder-icon">
                  <Disc3 size={18} />
                </div>
                <div className="folder-text">
                  <strong>{folder.path.split(/[\\/]/).pop()}</strong>
                  <span>{folder.path}</span>
                </div>
                <div className="folder-meta">
                  {trackCountLabel(folderTracks.length)}
                  <span>
                    {folder.lastScanAt
                      ? `Скан ${formatDate(folder.lastScanAt)}`
                      : "Ещё не сканировалась"}
                  </span>
                </div>
                <div className="folder-actions">
                  <button
                    className="icon-button"
                    onClick={() => {
                      void confirm({
                        title: "Убрать папку?",
                        message:
                          "Убрать папку из библиотеки Nova? Файлы на диске останутся.",
                        confirmLabel: "Убрать папку",
                      }).then((confirmed) => {
                        if (confirmed) void removeFolder(folder.id);
                      });
                    }}
                    aria-label="Убрать папку"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
          <button className="folder-add-row" onClick={() => void handleAddFolder()}>
            <FolderPlus size={17} />
            Добавить ещё папку
          </button>
        </div>
      ) : null}

      {tab === "playlists" ? (
        <div className="playlist-grid library-playlist-grid">
          {playlists.map((playlist) => {
            const playlistTracks = playlist.trackIds
              .map((id) => tracks.find((track) => track.id === id))
              .filter((track): track is Track => Boolean(track));
            return (
              <div className="playlist-card-wrap" key={playlist.id}>
                <button
                  className="playlist-card"
                  onClick={() => navigate(`/playlists/${playlist.id}`)}
                >
                  <PlaylistMosaic tracks={playlistTracks} />
                  <div className="playlist-card-text">
                    <strong>{playlist.name}</strong>
                    <span>
                      {trackCountLabel(playlistTracks.length)} ·{" "}
                      {formatMinutes(
                        playlistTracks.reduce(
                          (sum, track) => sum + track.durationMs,
                          0,
                        ),
                      )}
                    </span>
                  </div>
                </button>
                <button
                  className="icon-button playlist-share-button"
                  onClick={() =>
                    openShareTracks({
                      title: `Плейлист «${playlist.name}»`,
                      trackIds: playlistTracks.map((track) => track.id),
                      allowFiles: true,
                      allowZip: false,
                    })
                  }
                  disabled={playlistTracks.length === 0}
                  aria-label="Поделиться плейлистом"
                  title="Поделиться плейлистом"
                >
                  <Share2 size={14} />
                </button>
              </div>
            );
          })}
          <button
            className="playlist-card add"
            onClick={() => openCreatePlaylist(true)}
          >
            <span className="playlist-add-icon">
              <Plus size={18} />
            </span>
            <div className="playlist-card-text">
              <strong>Новый плейлист</strong>
              <span>Собрать из разных папок</span>
            </div>
          </button>
        </div>
      ) : null}

      {albumMenu && menuAlbum ? (
        <AlbumActions
          album={menuAlbum}
          x={albumMenu.x}
          y={albumMenu.y}
          variant={albumMenu.variant}
          onClose={() => openAlbumMenu(null)}
        />
      ) : null}
    </div>
  );
}
