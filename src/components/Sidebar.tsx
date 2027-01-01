import {
  BookOpen,
  Compass,
  Download,
  Folder,
  Heart,
  Home,
  Layers,
  Library,
  Link2,
  ListMusic,
  Mic,
  Music2,
  ScrollText,
  Settings,
  SlidersHorizontal,
} from "lucide-react";
import { NavLink } from "react-router-dom";
import { bookTracks, groupBooks } from "../lib/books";
import { formatBytes, trackCountLabel } from "../lib/format";
import { favoriteTracks, useLibraryStore, visibleTracks } from "../store/library";
import { useModeStore } from "../store/mode";
import { usePlayerStore } from "../store/player";
import { useUiStore } from "../store/ui";

const NAV_MAIN = [
  { to: "/", label: "Главная", icon: Home, end: true },
  { to: "/library", label: "Библиотека", icon: Library },
  { to: "/collections", label: "Коллекции", icon: Layers },
  { to: "/discovery", label: "Discovery", icon: Compass },
  { to: "/folders", label: "Папки", icon: Folder },
];

const NAV_COLLECTIONS = [
  { to: "/favorites", label: "Избранное", icon: Heart, count: "favorites" },
  { to: "/playlists", label: "Плейлисты", icon: ListMusic, count: "playlists" },
];

const NAV_TOOLS = [
  { to: "/downloads", label: "Загрузки", icon: Download },
  { to: "/import", label: "Импорт ссылки", icon: Link2 },
  { to: "/shazam", label: "Распознать трек", icon: Mic },
];

export function Sidebar() {
  const tracks = useLibraryStore((state) => state.tracks);
  const playlists = useLibraryStore((state) => state.playlists);
  const currentId = usePlayerStore((state) => state.currentId);
  const mode = useModeStore((state) => state.mode);
  const setMode = useModeStore((state) => state.setMode);
  const setMobileNavOpen = useUiStore((state) => state.setMobileNavOpen);
  const setEqualizerOpen = useUiStore((state) => state.setEqualizerOpen);
  const openLyrics = useUiStore((state) => state.openLyrics);

  const visible = visibleTracks(tracks);
  const bookFiles = bookTracks(tracks);
  const books = groupBooks(tracks);
  const favorites = favoriteTracks(tracks);
  const activeTracks = mode === "books" ? bookFiles : visible;
  const totalSize = activeTracks.reduce((sum, track) => sum + track.size, 0);
  const counts: Record<string, number> = {
    favorites: favorites.length,
    playlists: playlists.length,
  };

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-text">
          <span className="brand-name serif">Nova</span>
          <span className="brand-sub">
            {mode === "books" ? "аудиокниги" : "локальная фонотека"}
          </span>
        </div>
      </div>

      <div className="sidebar-mode-switch" role="group" aria-label="Режим">
        <button
          type="button"
          className={mode === "music" ? "is-active" : ""}
          onClick={() => {
            setMode("music");
            setMobileNavOpen(false);
          }}
          aria-pressed={mode === "music"}
        >
          <Music2 size={14} />
          Музыка
        </button>
        <button
          type="button"
          className={mode === "books" ? "is-active" : ""}
          onClick={() => {
            setMode("books");
            setMobileNavOpen(false);
          }}
          aria-pressed={mode === "books"}
        >
          <BookOpen size={14} />
          Книги
        </button>
      </div>

      <nav className="nav">
        <div className="nav-group">
          <span className="nav-label">Библиотека</span>
          {NAV_MAIN.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `nav-item${isActive ? " active" : ""}`
              }
              onClick={() => setMobileNavOpen(false)}
            >
              <item.icon size={16} strokeWidth={1.6} />
              <span>{item.label}</span>
              {item.to === "/library" ? (
                <span className="nav-count">{activeTracks.length}</span>
              ) : null}
            </NavLink>
          ))}
        </div>

        {mode === "music" ? (
          <div className="nav-group">
            <span className="nav-label">Коллекции</span>
            {NAV_COLLECTIONS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `nav-item${isActive ? " active" : ""}`
                }
                onClick={() => setMobileNavOpen(false)}
              >
                <item.icon size={16} strokeWidth={1.6} />
                <span>{item.label}</span>
                <span className="nav-count">{counts[item.count] ?? 0}</span>
              </NavLink>
            ))}
          </div>
        ) : null}

        <div className="nav-group">
          <span className="nav-label">Ещё</span>
          {NAV_TOOLS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                `nav-item${isActive ? " active" : ""}`
              }
              onClick={() => setMobileNavOpen(false)}
            >
              <item.icon size={16} strokeWidth={1.6} />
              <span>{item.label}</span>
            </NavLink>
          ))}
          <button
            className="nav-item nav-action"
            onClick={() => {
              setEqualizerOpen(true);
              setMobileNavOpen(false);
            }}
          >
            <SlidersHorizontal size={16} strokeWidth={1.6} />
            <span>Эквалайзер</span>
          </button>
          <button
            className="nav-item nav-action"
            onClick={() => {
              const trackId = currentId ?? visible[0]?.id ?? null;
              if (trackId !== null) openLyrics(trackId);
              setMobileNavOpen(false);
            }}
          >
            <ScrollText size={16} strokeWidth={1.6} />
            <span>Тексты песен</span>
          </button>
        </div>
      </nav>

      <div className="sidebar-foot">
        <NavLink
          to="/settings"
          className={({ isActive }) =>
            `nav-item settings-link${isActive ? " active" : ""}`
          }
          onClick={() => setMobileNavOpen(false)}
        >
          <Settings size={16} strokeWidth={1.6} />
          <span>Настройки</span>
        </NavLink>

        <div className="storage">
          <div className="storage-line">
            <span>
              {mode === "books"
                ? `Книг: ${books.length}`
                : trackCountLabel(visible.length)}
            </span>
            <span>{formatBytes(totalSize)}</span>
          </div>
          <div className="storage-bar">
            <span style={{ width: `${Math.min(100, (totalSize / 120e9) * 100)}%` }} />
          </div>
        </div>
      </div>
    </aside>
  );
}
