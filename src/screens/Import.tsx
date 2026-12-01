import { useEffect, useState } from "react";
import {
  ChevronLeft,
  Download,
  ExternalLink,
  Link2,
  Loader2,
  Pause,
  ShieldCheck,
  Volume2,
} from "lucide-react";
import { formatDuration, trackCountLabel } from "../lib/format";
import { errorText } from "../lib/errors";
import { isDirectDownloadUrl } from "../lib/download";
import { api, openExternal } from "../lib/tauri";
import {
  DownloadReviewModal,
  type ReviewItem,
} from "../components/DownloadReviewModal";
import { DuplicateDownloadModal } from "../components/DuplicateDownloadModal";
import { MobileMenuButton } from "../components/MobileMenuButton";
import { useDownloadProgress } from "../hooks/useDownloadProgress";
import { findDuplicateTrack, useLibraryStore } from "../store/library";
import { registerDownloadDone, cancelDownloadDone } from "../store/downloads";
import { useSettingsStore } from "../store/settings";
import { useUiStore } from "../store/ui";
import type {
  DownloadProgress,
  DownloadTask,
  ImportPlaylist,
  ImportTrack,
  MediaCandidate,
  Track,
} from "../types";

type ConflictMode = "skip" | "replace" | "keep";

const SOURCES = [
  "Deezer",
  "YouTube",
  "Яндекс Музыка",
  "Прямые аудио-ссылки",
];

export function Import() {
  const downloadDir = useSettingsStore((state) => state.downloadDir);
  const ytdlpPath = useSettingsStore((state) => state.ytdlpPath);
  const tracks = useLibraryStore((state) => state.tracks);
  const deleteTrack = useLibraryStore((state) => state.deleteTrack);
  const notify = useUiStore((state) => state.notify);
  const {
    items,
    history,
    paused,
    setProgress,
    enqueue,
    resumeQueue,
    recordFailure,
  } = useDownloadProgress();

  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [playlist, setPlaylist] = useState<ImportPlaylist | null>(null);
  const [session, setSession] = useState(() => Date.now().toString(36));
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [downloading, setDownloading] = useState(false);
  const [previewAudio, setPreviewAudio] = useState<HTMLAudioElement | null>(null);
  const [previewing, setPreviewing] = useState<number | null>(null);
  const [conflictCount, setConflictCount] = useState(0);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [conflictAnchor, setConflictAnchor] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);

  useEffect(() => {
    return () => {
      previewAudio?.pause();
    };
  }, [previewAudio]);

  const resolve = async (target?: string) => {
    const value = (target ?? url).trim();
    if (!value) return;
    setLoading(true);
    setPlaylist(null);
    try {
      const result = await api.resolvePlaylist(value, ytdlpPath);
      setPlaylist(result);
      setSession(Date.now().toString(36));
      setSelected(new Set(result.tracks.map((_, index) => index)));
      notify(
        `Найдено ${trackCountLabel(result.tracks.length)} в «${result.title}»`,
        "success",
      );
    } catch (error) {
      notify(errorText(error), "error");
    } finally {
      setLoading(false);
    }
  };

  const toggle = (index: number) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const playPreview = (index: number, track: ImportTrack) => {
    if (!track.previewUrl) return;
    if (previewing === index) {
      previewAudio?.pause();
      setPreviewing(null);
      return;
    }
    previewAudio?.pause();
    const audio = new Audio(track.previewUrl);
    audio.volume = 0.8;
    void audio.play();
    audio.onended = () => setPreviewing(null);
    setPreviewAudio(audio);
    setPreviewing(index);
  };

  /** Shared task fields for every source resolution. */
  const baseTask = (
    id: string,
    track: ImportTrack,
  ): Omit<DownloadTask, "kind" | "url" | "query" | "fileName"> => ({
    id,
    outputDir: downloadDir,
    expectedArtist: track.artist,
    expectedTitle: track.title,
    expectedDurationMs: track.durationMs || null,
    title: `${track.artist} – ${track.title}`,
    ytdlpPath: ytdlpPath.trim() || null,
  });

  const directTask = (
    id: string,
    track: ImportTrack,
    url: string,
    fileName?: string | null,
  ): DownloadTask => ({
    ...baseTask(id, track),
    kind: "direct",
    url,
    query: null,
    fileName:
      fileName === undefined
        ? `${track.artist} - ${track.title}`
        : fileName,
  });

  const ytdlpTask = (
    id: string,
    track: ImportTrack,
    url: string,
    query?: string | null,
  ): DownloadTask => ({
    ...baseTask(id, track),
    kind: "ytdlp",
    url,
    query: query ?? null,
    fileName: null,
  });

  const primaryTask = (id: string, track: ImportTrack): DownloadTask | null => {
    const target = track.downloadUrl || track.sourceUrl;
    if (!target) return null;
    if (isDirectDownloadUrl(target)) {
      const isPreview =
        playlist?.source === "Deezer" &&
        Boolean(track.previewUrl) &&
        track.downloadUrl === target;
      return directTask(
        id,
        track,
        target,
        isPreview ? `${track.artist} - ${track.title} (preview)` : undefined,
      );
    }
    const isYoutube = playlist?.source === "YouTube";
    return ytdlpTask(id, track, target, isYoutube ? null : track.query);
  };

  const findCandidates = async (
    track: ImportTrack,
  ): Promise<MediaCandidate[]> => {
    try {
      return await api.searchMediaScored({
        query: track.query || `${track.artist} ${track.title}`,
        limit: 10,
        expectedArtist: track.artist,
        expectedTitle: track.title,
        expectedDurationMs: track.durationMs || null,
        ytdlpPath: ytdlpPath.trim() || null,
        includeYoutube: true,
      });
    } catch {
      return [];
    }
  };

  const candidateTask = (
    id: string,
    track: ImportTrack,
    candidate: MediaCandidate,
  ): DownloadTask | null => {
    if (candidate.downloadUrl) {
      return directTask(id, track, candidate.downloadUrl);
    }
    if (candidate.webpageUrl) {
      return ytdlpTask(id, track, candidate.webpageUrl, null);
    }
    return null;
  };

  const resolveSingleTrack = async (
    id: string,
    track: ImportTrack,
  ): Promise<{ task: DownloadTask | null; candidates: MediaCandidate[] }> => {
    // YouTube playlists and direct audio links already point at the exact
    // media; searching for them would only introduce a wrong version.
    if (
      (playlist?.source === "YouTube" && track.sourceUrl) ||
      playlist?.source === "Прямая ссылка"
    ) {
      return { task: primaryTask(id, track), candidates: [] };
    }
    const candidates = await findCandidates(track);
    const top = candidates[0];
    if (top && top.confidence === "high") {
      return { task: candidateTask(id, track, top), candidates };
    }
    if (candidates.length > 0) {
      return { task: null, candidates };
    }
    return { task: primaryTask(id, track), candidates: [] };
  };

  /** Adds an optimistic queue row, persists the task and wires replacement. */
  const enqueueImportTask = async (
    index: number,
    id: string,
    track: ImportTrack,
    task: DownloadTask | null,
    existing: Track | undefined,
    mode: ConflictMode,
  ): Promise<boolean> => {
    const title = `${track.artist} – ${track.title}`;
    const retry = () => {
      void retryImportTrack(index, track, existing, mode);
    };

    if (!task) {
      const message = "Не удалось найти источник для скачивания";
      await recordFailure(id, title, message, retry);
      return false;
    }

    setProgress({
      id,
      percent: 0,
      line: `В очереди: ${title}`,
      status: "queued",
      path: null,
      error: null,
      order: Date.now(),
      title,
      kind: task.kind,
      cancellable: true,
      retry,
    });

    if (mode === "replace" && existing) {
      // Register before the invoke: a fast local download can emit `done`
      // before the command promise resolves.
      registerDownloadDone(id, () => {
        void deleteTrack(existing.id, true);
      });
    }

    try {
      await enqueue(task);
      return true;
    } catch (error) {
      if (mode === "replace" && existing) cancelDownloadDone(id);
      const message = errorText(error);
      await recordFailure(id, title, message, retry);
      return false;
    }
  };

  const retryImportTrack = async (
    index: number,
    track: ImportTrack,
    existing: Track | undefined,
    mode: ConflictMode,
  ) => {
    const id = `import-${session}-${index}-${Date.now()}-retry`;
    setProgress({
      id,
      percent: 0,
      line: `Ищу источник: ${track.artist} – ${track.title}`,
      status: "starting",
      path: null,
      error: null,
      order: Date.now(),
      title: `${track.artist} – ${track.title}`,
    });

    const { task, candidates } = await resolveSingleTrack(id, track);
    if (candidates.length > 0) {
      setReviewItems([
        {
          key: `retry-${index}-${Date.now()}`,
          index,
          track,
          candidates: candidates.slice(0, 5),
          duplicate: existing,
          mode,
        },
      ]);
      return;
    }
    // Fall back to a legal preview when no exact source was found.
    const finalTask =
      task ??
      (track.previewUrl
        ? directTask(
            id,
            track,
            track.previewUrl,
            `${track.artist} - ${track.title} (preview)`,
          )
        : null);
    await enqueueImportTask(index, id, track, finalTask, existing, mode);
  };

  const duplicateMap = (): Map<number, Track> => {
    const duplicates = new Map<number, Track>();
    if (!playlist) return duplicates;
    for (const index of selected) {
      const track = playlist.tracks[index];
      if (!track) continue;
      const existing = findDuplicateTrack(tracks, track.artist, track.title);
      if (existing) duplicates.set(index, existing);
    }
    return duplicates;
  };

  const requestDownloadSelected = (
    anchor: { x: number; y: number } | null = null,
  ) => {
    if (!playlist || selected.size === 0) return;
    const duplicates = duplicateMap();
    if (duplicates.size > 0) {
      setConflictCount(duplicates.size);
      setConflictAnchor(anchor);
      setConflictOpen(true);
      return;
    }
    void runDownloadSelected("keep");
  };

  const runDownloadSelected = async (mode: ConflictMode) => {
    if (!playlist || selected.size === 0) return;
    setDownloading(true);
    // A batch started from this screen should not silently sit behind a paused
    // queue (the user explicitly pressed «Скачать выбранные»).
    if (paused) {
      try {
        await resumeQueue();
      } catch {
        // The rows still enqueue; the Downloads toggle can resume them.
      }
    }
    const duplicates = duplicateMap();
    const pendingReview: ReviewItem[] = [];
    let queued = 0;
    let skipped = 0;

    for (const index of [...selected].sort((a, b) => a - b)) {
      const track = playlist.tracks[index];
      if (!track) continue;
      const duplicate = duplicates.get(index);
      if (mode === "skip" && duplicate) {
        skipped += 1;
        continue;
      }

      const id = `import-${session}-${index}-${Date.now()}`;
      const { task, candidates } = await resolveSingleTrack(id, track);
      if (task) {
        if (await enqueueImportTask(index, id, track, task, duplicate, mode)) {
          queued += 1;
        } else {
          skipped += 1;
        }
        continue;
      }
      if (candidates.length > 0) {
        pendingReview.push({
          key: `${session}-${index}`,
          index,
          track,
          candidates: candidates.slice(0, 5),
          duplicate,
          mode,
        });
        continue;
      }

      const preview = track.previewUrl
        ? directTask(
            id,
            track,
            track.previewUrl,
            `${track.artist} - ${track.title} (preview)`,
          )
        : null;
      if (
        preview &&
        (await enqueueImportTask(index, id, track, preview, duplicate, mode))
      ) {
        queued += 1;
      } else {
        skipped += 1;
      }
    }

    setDownloading(false);
    if (pendingReview.length > 0) {
      setReviewItems(pendingReview);
      notify(
        `Добавлено в очередь: ${queued}. Требуют проверки: ${pendingReview.length}`,
        queued > 0 ? "success" : "info",
      );
      return;
    }
    notify(
      queued > 0
        ? `Добавлено в очередь: ${queued} из ${selected.size}${
            skipped > 0 ? `, пропущено ${skipped}` : ""
          }`
        : "Ни один трек не удалось поставить в очередь",
      queued > 0 ? "success" : "error",
    );
  };

  const applyReview = async (
    choices: Array<{ item: ReviewItem; candidate: MediaCandidate | null }>,
  ) => {
    setReviewItems([]);
    let queued = 0;
    let skipped = 0;

    for (const { item, candidate } of choices) {
      if (!candidate || (item.mode === "skip" && item.duplicate)) {
        skipped += 1;
        continue;
      }
      const id = `import-review-${item.key}-${Date.now()}`;
      const task = candidateTask(id, item.track, candidate);
      if (
        task &&
        (await enqueueImportTask(
          item.index,
          id,
          item.track,
          task,
          item.duplicate,
          item.mode,
        ))
      ) {
        queued += 1;
      } else {
        skipped += 1;
      }
    }

    notify(
      queued > 0
        ? `Добавлено в очередь: ${queued}${
            skipped > 0 ? `, пропущено ${skipped}` : ""
          }`
        : "Ничего не добавлено",
      queued > 0 ? "success" : "info",
    );
  };

  if (playlist) {
    const selectedCount = selected.size;
    return (
      <div className="page">
        <button className="back-button" onClick={() => setPlaylist(null)}>
          <ChevronLeft size={16} />
          Импорт
        </button>

        <header className="page-head import-result-head">
          <div>
            <p className="page-date">Источник: {playlist.source}</p>
            <h1 className="serif">{playlist.title}</h1>
            <p className="page-sub">
              {trackCountLabel(playlist.tracks.length)} · выбрано{" "}
              {selectedCount}
            </p>
          </div>
          <div className="head-actions">
            <button
              className="ghost-button"
              onClick={() =>
                setSelected(new Set(playlist.tracks.map((_, index) => index)))
              }
            >
              Выбрать все
            </button>
            <button className="ghost-button" onClick={() => setSelected(new Set())}>
              Снять все
            </button>
            <button
              className="primary-button"
              onClick={(event) =>
                requestDownloadSelected({
                  x: event.clientX,
                  y: event.clientY,
                })
              }
              disabled={downloading || selectedCount === 0}
            >
              {downloading ? (
                <Loader2 size={15} className="spin" />
              ) : (
                <Download size={15} />
              )}
              Скачать выбранные ({selectedCount})
            </button>
          </div>
        </header>

        <div className="import-confirm-note">
          <ShieldCheck size={17} />
          <div>
            <strong>Сначала список – потом загрузка</strong>
            <p>
              Снимите галочки с ненужных песен. Полный трек скачивается через
              yt-dlp; если источник недоступен, Nova сохранит легальное превью
              30 секунд.
            </p>
          </div>
        </div>

        <div className="import-track-list">
          <div className="import-track-head">
            <span />
            <span>Трек</span>
            <span>Альбом</span>
            <span>Время</span>
            <span>Источник</span>
            <span>Статус</span>
          </div>
          {playlist.tracks.map((track, index) => {
            const isSelected = selected.has(index);
            // Active rows live in `items`; finished rows are in the native
            // history. Prefer an active retry over an older terminal record.
            const progress = Object.values(items)
              .filter((item) => item.id.startsWith(`import-${session}-${index}-`))
              .reduce<DownloadProgress | undefined>(
                (newest, item) =>
                  !newest || (item.order ?? 0) >= (newest.order ?? 0)
                    ? item
                    : newest,
                undefined,
              );
            const finished = history
              .filter((entry) =>
                entry.id.startsWith(`import-${session}-${index}-`),
              )
              .sort((a, b) => b.finishedAt - a.finishedAt)[0];
            const shown = progress
              ? { status: progress.status, percent: progress.percent }
              : finished
                ? {
                    status: finished.status,
                    percent: finished.status === "done" ? 100 : 0,
                  }
                : undefined;
            return (
              <div
                className={`import-track${isSelected ? " is-selected" : ""}`}
                key={`${track.title}-${index}`}
                onClick={() => toggle(index)}
              >
                <span className="import-check">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggle(index)}
                    onClick={(event) => event.stopPropagation()}
                  />
                </span>
                <span className="import-track-main">
                  <strong>{track.title}</strong>
                  <small>{track.artist}</small>
                </span>
                <span className="import-track-album">{track.album || "–"}</span>
                <span className="import-track-duration">
                  {formatDuration(track.durationMs)}
                </span>
                <span className="import-source">
                  {track.previewUrl ? (
                    <button
                      className={`icon-button tiny${previewing === index ? " is-active" : ""}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        playPreview(index, track);
                      }}
                      aria-label="Прослушать превью"
                    >
                      {previewing === index ? (
                        <Pause size={13} />
                      ) : (
                        <Volume2 size={13} />
                      )}
                    </button>
                  ) : null}
                  <em>{playlist.source}</em>
                  <button
                    className="icon-button tiny"
                    onClick={(event) => {
                      event.stopPropagation();
                      void openExternal(track.sourceUrl || track.downloadUrl || "");
                    }}
                    aria-label="Открыть источник"
                  >
                    <ExternalLink size={12} />
                  </button>
                </span>
                <span className="import-status">
                  {shown ? (
                    shown.status === "done" ? (
                      <span className="status-done">Готово</span>
                    ) : shown.status === "error" ||
                      shown.status === "cancelled" ? (
                      <span className="status-error">
                        {shown.status === "cancelled" ? "Отменено" : "Ошибка"}
                      </span>
                    ) : shown.status === "queued" ? (
                      <span className="status-queued">В очереди</span>
                    ) : shown.status === "starting" ? (
                      <span className="status-queued">Подготовка</span>
                    ) : (
                      <span className="import-progress-status">
                        <span>
                          <Loader2 size={12} className="spin" />
                          {Math.round(shown.percent ?? 0)}%
                        </span>
                        <span className="import-mini-bar">
                          <i
                            style={{
                              width: `${Math.max(3, shown.percent ?? 0)}%`,
                            }}
                          />
                        </span>
                      </span>
                    )
                  ) : isSelected ? (
                    "Выбран"
                  ) : (
                    "–"
                  )}
                </span>
              </div>
            );
          })}
        </div>

        <div className="import-actions-foot">
          <span>
            {downloadDir
              ? `Папка: ${downloadDir}`
              : "Папка по умолчанию: данные приложения / downloads"}
          </span>
          <button
            className="primary-button"
            onClick={(event) =>
              requestDownloadSelected({
                x: event.clientX,
                y: event.clientY,
              })
            }
            disabled={downloading || selectedCount === 0}
          >
            <Download size={15} />
            Скачать выбранные ({selectedCount})
          </button>
        </div>

        <DuplicateDownloadModal
          open={conflictOpen}
          title={`${conflictCount} ${trackCountLabel(conflictCount)} уже есть в библиотеке`}
          description="Среди выбранных треков есть уже знакомые песни. Можно пропустить их, заменить старые версии или скачать всё равно."
          anchor={conflictAnchor}
          onClose={() => setConflictOpen(false)}
          onSkip={() => {
            setConflictOpen(false);
            void runDownloadSelected("skip");
          }}
          onReplace={() => {
            setConflictOpen(false);
            void runDownloadSelected("replace");
          }}
          onKeepBoth={() => {
            setConflictOpen(false);
            void runDownloadSelected("keep");
          }}
        />

        <DownloadReviewModal
          open={reviewItems.length > 0}
          items={reviewItems}
          onCancel={() => setReviewItems([])}
          onConfirm={(choices) => void applyReview(choices)}
        />
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="page-date">Ссылки из других приложений</p>
          <div className="page-title-row">
            <h1 className="serif">Импорт плейлиста</h1>
            <MobileMenuButton className="page-menu" />
          </div>
          <p className="page-sub">
            Вставьте ссылку – Nova покажет список треков и спросит, что скачать
          </p>
        </div>
      </header>

      <div className="import-hero">
        <div className="import-input-row">
          <Link2 size={17} />
          <input
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="Deezer, YouTube или ссылка на плейлист Яндекс Музыки"
            onKeyDown={(event) => {
              if (event.key === "Enter") void resolve();
            }}
          />
          <button
            className="primary-button"
            onClick={() => void resolve()}
            disabled={loading || !url.trim()}
          >
            {loading ? <Loader2 size={15} className="spin" /> : null}
            Разобрать
          </button>
        </div>
        <div className="import-supported">
          {SOURCES.map((source) => (
            <span key={source}>{source}</span>
          ))}
        </div>
      </div>

    </div>
  );
}
