import {
  ChevronRight,
  ListPlus,
  Merge,
  Pencil,
  Play,
  Share2,
  Trash2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { errorText } from "../lib/errors";
import { formatMinutes, trackCountLabel } from "../lib/format";
import { isAndroid } from "../lib/platform";
import { shareTrackFiles, shareTrackList } from "../lib/share";
import type { AlbumGroup } from "../store/library";
import { useLibraryStore } from "../store/library";
import { useConfirmStore } from "../store/confirm";
import { usePlayerStore } from "../store/player";
import { useUiStore } from "../store/ui";
import { Cover } from "./Cover";

export type AlbumMenuVariant = "popover" | "sheet";

interface AlbumActionsProps {
  album: AlbumGroup;
  x: number;
  y: number;
  variant: AlbumMenuVariant;
  onClose: () => void;
}

const MENU_WIDTH = 300;

export function AlbumActions({
  album,
  x,
  y,
  variant,
  onClose,
}: AlbumActionsProps) {
  const enqueue = usePlayerStore((state) => state.enqueue);
  const setContext = usePlayerStore((state) => state.setContext);
  const deleteTracks = useLibraryStore((state) => state.deleteTracks);
  const openMergeAlbums = useUiStore((state) => state.openMergeAlbums);
  const openEditAlbum = useUiStore((state) => state.openEditAlbum);
  const notify = useUiStore((state) => state.notify);
  const confirm = useConfirmStore((state) => state.confirm);
  const [shareOpen, setShareOpen] = useState(false);
  const [position, setPosition] = useState({ left: x, top: y, openLeft: false });

  useEffect(() => {
    const height = variant === "sheet" ? 0 : 390;
    const width = MENU_WIDTH;
    const left = Math.max(
      8,
      Math.min(x, window.innerWidth - width - 8),
    );
    const top =
      variant === "sheet"
        ? 0
        : Math.max(8, Math.min(y, window.innerHeight - height - 8));
    setPosition({
      left,
      top,
      openLeft: left + width + 244 > window.innerWidth,
    });
  }, [x, y, variant]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    const onScroll = () => onClose();
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", onClose);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onClose);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [onClose]);

  const ids = album.tracks.map((track) => track.id);
  const label = `Альбом «${album.name}»`;

  const play = () => {
    if (ids.length === 0) return;
    setContext(ids, ids[0], label, true);
    onClose();
  };

  const addToQueue = () => {
    const added = enqueue(ids);
    notify(
      added > 0 ? `Добавлено в очередь: ${added}` : "Треки уже в очереди",
      added > 0 ? "success" : "info",
    );
    onClose();
  };

  const merge = () => {
    openMergeAlbums({ trackIds: ids, name: album.name });
    onClose();
  };

  const edit = () => {
    openEditAlbum({
      key: album.key,
      name: album.name,
      trackIds: ids,
      trackId: ids[0] ?? 0,
    });
    onClose();
  };

  const shareFiles = () => {
    onClose();
    void shareTrackFiles(ids).catch((error) =>
      notify(errorText(error), "error"),
    );
  };

  const shareList = () => {
    onClose();
    void shareTrackList(ids, album.name).catch((error) =>
      notify(errorText(error), "error"),
    );
  };

  const remove = () => {
    onClose();
    void confirm({
      title: "Удалить альбом?",
      message: `«${album.name}» — ${trackCountLabel(album.tracks.length)} и все файлы будут удалены с устройства. Это действие необратимо.`,
      confirmLabel: "Удалить альбом",
      tone: "danger",
    }).then((confirmed) => {
      if (confirmed) void deleteTracks(ids, true);
    });
  };

  const shareOptions = (
    <>
      <button className="menu-row" onClick={shareFiles}>
        <Share2 size={16} />
        {isAndroid ? "Файлами" : "Показать файлы"} · {album.tracks.length}
      </button>
      <button className="menu-row" onClick={shareList}>
        <ListPlus size={16} />
        Плейлистом .m3u8
      </button>
      <div className="submenu-note">
        Вся музыка: .m3u8 или ZIP с предупреждением о размере.
      </div>
    </>
  );

  if (variant === "sheet") {
    return createPortal(
      <div className="album-sheet-backdrop" onMouseDown={onClose}>
        <div
          className="album-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={`Действия: ${album.name}`}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="album-sheet-grabber" aria-hidden="true" />
          <div className="album-sheet-head">
            <Cover
              track={album.tracks[0]}
              className="album-sheet-cover"
              label={album.name}
            />
            <div>
              <strong>{album.name}</strong>
              <span>
                {trackCountLabel(album.tracks.length)} ·{" "}
                {formatMinutes(album.durationMs)}
              </span>
            </div>
          </div>
          <div className="album-sheet-actions">
            <button className="sheet-row" onClick={addToQueue}>
              <ListPlus size={18} />
              Добавить в очередь
            </button>
            <button className="sheet-row" onClick={play}>
              <Play size={18} />
              Играть
            </button>
            <button className="sheet-row" onClick={merge}>
              <Merge size={18} />
              Объединить
            </button>
            <button className="sheet-row" onClick={edit}>
              <Pencil size={18} />
              Изменить
            </button>
            <button
              className="sheet-row"
              onClick={() => setShareOpen((open) => !open)}
              aria-expanded={shareOpen}
            >
              <Share2 size={18} />
              Поделиться
              <span className="sheet-row-tail">Файлами / .m3u8</span>
            </button>
            {shareOpen ? (
              <div className="sheet-share-options">
                <button className="sheet-row" onClick={shareFiles}>
                  <Share2 size={16} />
                  {isAndroid ? "Файлами" : "Показать файлы"} ·{" "}
                  {album.tracks.length}
                </button>
                <button className="sheet-row" onClick={shareList}>
                  <ListPlus size={16} />
                  Плейлистом .m3u8
                </button>
              </div>
            ) : null}
            <button className="sheet-row danger" onClick={remove}>
              <Trash2 size={18} />
              Удалить
            </button>
          </div>
          <div className="album-sheet-note">
            Удаление всегда удаляет файлы с устройства
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  return createPortal(
    <div className="album-menu-layer" onMouseDown={onClose}>
      <div
        className={`album-menu${position.openLeft ? " open-left" : ""}`}
        style={{ left: position.left, top: position.top }}
        role="menu"
        aria-label={`Действия: ${album.name}`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="menu-head">
          <Cover
            track={album.tracks[0]}
            className="menu-head-cover"
            label={album.name}
          />
          <div>
            <strong>{album.name}</strong>
            <span>
              {trackCountLabel(album.tracks.length)} ·{" "}
              {formatMinutes(album.durationMs)}
            </span>
          </div>
        </div>
        <button className="menu-row" role="menuitem" onClick={addToQueue}>
          <ListPlus size={16} />
          Добавить в очередь
        </button>
        <button className="menu-row" role="menuitem" onClick={play}>
          <Play size={16} />
          Играть
        </button>
        <div className="menu-sep" />
        <button className="menu-row" role="menuitem" onClick={merge}>
          <Merge size={16} />
          Объединить
        </button>
        <button className="menu-row" role="menuitem" onClick={edit}>
          <Pencil size={16} />
          Изменить
        </button>
        <button
          className="menu-row"
          role="menuitem"
          onMouseEnter={() => setShareOpen(true)}
          onClick={() => setShareOpen(true)}
          aria-expanded={shareOpen}
        >
          <Share2 size={16} />
          Поделиться
          <ChevronRight size={14} className="menu-tail" />
        </button>
        {shareOpen ? (
          <div className="album-submenu">
            <div className="submenu-label">Поделиться</div>
            {shareOptions}
          </div>
        ) : null}
        <div className="menu-sep" />
        <button
          className="menu-row danger"
          role="menuitem"
          onClick={remove}
        >
          <Trash2 size={16} />
          Удалить
        </button>
      </div>
    </div>,
    document.body,
  );
}
