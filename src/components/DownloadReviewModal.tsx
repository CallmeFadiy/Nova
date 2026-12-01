import { useEffect, useRef, useState } from "react";
import { Download, Pause, Volume2 } from "lucide-react";
import { formatDuration, trackCountLabel } from "../lib/format";
import { confidenceLabel, versionLabel } from "../lib/match";
import type { ImportTrack, MediaCandidate, Track } from "../types";
import { Modal } from "./Modal";

export interface ReviewItem {
  key: string;
  index: number;
  track: ImportTrack;
  candidates: MediaCandidate[];
  duplicate?: Track;
  mode: "skip" | "replace" | "keep";
}

interface DownloadReviewModalProps {
  open: boolean;
  items: ReviewItem[];
  onCancel: () => void;
  onConfirm: (
    choices: Array<{ item: ReviewItem; candidate: MediaCandidate | null }>,
  ) => void;
}

export function DownloadReviewModal({
  open,
  items,
  onCancel,
  onConfirm,
}: DownloadReviewModalProps) {
  const [selected, setSelected] = useState<Record<string, string | null>>({});
  const [previewing, setPreviewing] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const next: Record<string, string | null> = {};
    for (const item of items) {
      next[item.key] = item.candidates[0]?.id ?? null;
    }
    setSelected(next);
  }, [open, items]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      audioRef.current = null;
    };
  }, []);

  if (items.length === 0) return null;

  const stopPreview = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPreviewing(null);
  };

  const togglePreview = (key: string, candidate: MediaCandidate) => {
    if (!candidate.previewUrl) return;
    if (previewing === `${key}:${candidate.id}`) {
      stopPreview();
      return;
    }
    stopPreview();
    const audio = new Audio(candidate.previewUrl);
    audio.volume = 0.8;
    audio.onended = () => setPreviewing(null);
    void audio.play().catch(() => undefined);
    audioRef.current = audio;
    setPreviewing(`${key}:${candidate.id}`);
  };

  const choose = (key: string, candidateId: string | null) => {
    setSelected((current) => ({ ...current, [key]: candidateId }));
  };

  const selectedCount = items.filter((item) => selected[item.key]).length;

  const confirm = () => {
    stopPreview();
    onConfirm(
      items.map((item) => ({
        item,
        candidate:
          item.candidates.find(
            (candidate) => candidate.id === selected[item.key],
          ) ?? null,
      })),
    );
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        stopPreview();
        onCancel();
      }}
      title="Проверить источники"
      subtitle={`${trackCountLabel(items.length)} ${
        items.length === 1 ? "требует" : "требуют"
      } подтверждения — Nova не уверена в точном совпадении`}
      size="lg"
    >
      <div className="review-modal">
        {items.map((item) => (
          <section className="review-item" key={item.key}>
            <div className="review-item-head">
              <div>
                <strong>{item.track.title}</strong>
                <span>
                  {item.track.artist} · {formatDuration(item.track.durationMs)}
                  {item.duplicate ? " · уже есть в библиотеке" : ""}
                </span>
              </div>
              <button
                className={`ghost-button${selected[item.key] === null ? " is-active" : ""}`}
                onClick={() => choose(item.key, null)}
              >
                Пропустить
              </button>
            </div>

            <div className="review-candidates">
              {item.candidates.map((candidate) => {
                const isSelected = selected[item.key] === candidate.id;
                const previewKey = `${item.key}:${candidate.id}`;
                return (
                  <label
                    className={`review-candidate${isSelected ? " is-selected" : ""}`}
                    key={candidate.id}
                  >
                    <input
                      type="radio"
                      name={`review-${item.key}`}
                      checked={isSelected}
                      onChange={() => choose(item.key, candidate.id)}
                    />
                    <div className="review-candidate-main">
                      <strong>
                        {candidate.artist} – {candidate.title}
                      </strong>
                      <span>
                        {candidate.channel
                          ? `${candidate.channel} · `
                          : ""}
                        {candidate.source} ·{" "}
                        {formatDuration(candidate.durationMs)}
                        {candidate.durationDeltaMs &&
                        Math.abs(candidate.durationDeltaMs) >= 3000
                          ? ` · отличие ${Math.round(
                              Math.abs(candidate.durationDeltaMs) / 1000,
                            )} с`
                          : ""}
                      </span>
                      <div className="match-badges">
                        {candidate.isOfficial ? (
                          <span className="match-badge is-official">
                            Официально
                          </span>
                        ) : null}
                        {candidate.versionTags.map((tag) => (
                          <span className="match-badge" key={tag}>
                            {versionLabel(tag)}
                          </span>
                        ))}
                        {confidenceLabel(candidate.confidence) ? (
                          <span
                            className={`match-badge is-${candidate.confidence}`}
                          >
                            {confidenceLabel(candidate.confidence)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    {candidate.previewUrl ? (
                      <button
                        className={`icon-button${previewing === previewKey ? " is-active" : ""}`}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          togglePreview(item.key, candidate);
                        }}
                        title="Прослушать превью"
                      >
                        {previewing === previewKey ? (
                          <Pause size={14} />
                        ) : (
                          <Volume2 size={14} />
                        )}
                      </button>
                    ) : (
                      <span className="review-no-preview">без превью</span>
                    )}
                  </label>
                );
              })}
            </div>
          </section>
        ))}

        <div className="modal-actions">
          <button
            className="ghost-button"
            onClick={() => {
              stopPreview();
              onCancel();
            }}
          >
            Отмена
          </button>
          <button
            className="primary-button"
            onClick={confirm}
            disabled={selectedCount === 0}
          >
            <Download size={14} />
            Скачать выбранные ({selectedCount})
          </button>
        </div>
      </div>
    </Modal>
  );
}
