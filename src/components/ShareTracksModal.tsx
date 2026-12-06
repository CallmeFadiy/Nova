import { Archive, ListMusic, Share2 } from "lucide-react";
import { useState } from "react";
import { errorText } from "../lib/errors";
import { formatBytes } from "../lib/format";
import { isAndroid } from "../lib/platform";
import {
  estimateShareSize,
  shareTrackFiles,
  shareTrackList,
  shareTracksZip,
} from "../lib/share";
import { useConfirmStore } from "../store/confirm";
import { useLibraryStore } from "../store/library";
import { useUiStore } from "../store/ui";
import { Modal } from "./Modal";

type BusyKind = "files" | "list" | "zip" | null;

export function ShareTracksModal() {
  const target = useUiStore((state) => state.shareTracks);
  const openShareTracks = useUiStore((state) => state.openShareTracks);
  const notify = useUiStore((state) => state.notify);
  const confirm = useConfirmStore((state) => state.confirm);
  const tracks = useLibraryStore((state) => state.tracks);
  const [busy, setBusy] = useState<BusyKind>(null);

  const existing = target
    ? target.trackIds
        .map((id) => tracks.find((track) => track.id === id))
        .filter((track) => Boolean(track && !track.missing))
    : [];
  const totalSize = target ? estimateShareSize(target.trackIds) : 0;

  const close = () => {
    if (busy) return;
    openShareTracks(null);
  };

  const run = async (kind: Exclude<BusyKind, null>, action: () => Promise<boolean>) => {
    if (!target || busy) return;
    setBusy(kind);
    try {
      const done = await action();
      if (done) openShareTracks(null);
    } catch (error) {
      notify(errorText(error), "error");
    } finally {
      setBusy(null);
    }
  };

  const shareZip = async () => {
    if (!target) return;
    const confirmed = await confirm({
      title: "Создать ZIP?",
      message: `Архив «${target.title}» займёт около ${formatBytes(totalSize)}. Создание может занять время.`,
      confirmLabel: "Создать ZIP",
    });
    if (!confirmed) return;
    void run("zip", () => shareTracksZip(target.trackIds, target.title));
  };

  return (
    <Modal
      open={Boolean(target)}
      onClose={close}
      size="sm"
      title="Поделиться"
      subtitle={target?.title}
      className="track-actions-dialog share-tracks-dialog"
    >
      {target ? (
        <div className="track-actions-modal">
          <div className="action-list">
            {target.allowFiles ? (
              <button
                className="action-row group-start"
                disabled={Boolean(busy)}
                onClick={() =>
                  void run("files", () => shareTrackFiles(target.trackIds))
                }
              >
                <Share2 size={16} />
                {busy === "files"
                  ? "Готовлю файлы…"
                  : isAndroid
                    ? "Поделиться файлами"
                    : "Показать файлы в папке"}
                <span className="action-row-tail">{existing.length}</span>
              </button>
            ) : null}
            <button
              className="action-row"
              disabled={Boolean(busy)}
              onClick={() =>
                void run("list", () => shareTrackList(target.trackIds, target.title))
              }
            >
              <ListMusic size={16} />
              {busy === "list" ? "Готовлю плейлист…" : "Плейлистом .m3u8"}
            </button>
            {target.allowZip ? (
              <button
                className="action-row"
                disabled={Boolean(busy)}
                onClick={() => void shareZip()}
              >
                <Archive size={16} />
                {busy === "zip" ? "Создаю архив…" : "ZIP-архив"}
                <span className="action-row-tail">{formatBytes(totalSize)}</span>
              </button>
            ) : null}
          </div>
          <p className="share-note">
            {isAndroid
              ? "Файлы откроются в системном меню «Поделиться»."
              : "Плейлист и архив сохраняются через диалог Windows."}
          </p>
        </div>
      ) : null}
    </Modal>
  );
}
