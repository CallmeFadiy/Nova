import { Image as ImageIcon, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { errorText } from "../lib/errors";
import { trackCountLabel } from "../lib/format";
import { pickImage } from "../lib/tauri";
import { useLibraryStore } from "../store/library";
import { useUiStore } from "../store/ui";
import { Cover } from "./Cover";
import { Modal } from "./Modal";

export function EditAlbumModal() {
  const seed = useUiStore((state) => state.editAlbumSeed);
  const openEditAlbum = useUiStore((state) => state.openEditAlbum);
  const notify = useUiStore((state) => state.notify);
  const tracks = useLibraryStore((state) => state.tracks);
  const updateAlbumGroup = useLibraryStore(
    (state) => state.updateAlbumGroup,
  );

  const [name, setName] = useState("");
  const [coverPath, setCoverPath] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!seed) return;
    setName(seed.name);
    setCoverPath(null);
  }, [seed?.key, seed?.name]);

  const groupTracks = seed
    ? tracks.filter((track) => seed.trackIds.includes(track.id) && !track.missing)
    : [];
  const track =
    groupTracks[0] ??
    tracks.find((item) => item.id === seed?.trackId) ??
    null;
  const previewTrack =
    track && coverPath ? { ...track, customCoverPath: coverPath } : track;

  const pickCover = async () => {
    try {
      const path = await pickImage();
      if (!path) {
        notify("Выбор отменён", "info");
        return;
      }
      setCoverPath(path);
    } catch (error) {
      notify(errorText(error), "error");
    }
  };

  const save = async () => {
    if (!seed || !name.trim() || saving) return;
    setSaving(true);
    const saved = await updateAlbumGroup(
      seed.trackIds,
      seed.key,
      name.trim(),
      coverPath,
    );
    setSaving(false);
    if (saved) openEditAlbum(null);
  };

  return (
    <Modal
      open={Boolean(seed)}
      onClose={() => openEditAlbum(null)}
      title="Изменить альбом"
      subtitle="Название группы и обложка. Теги треков и файлы не переименовываются."
      size="sm"
    >
      {seed ? (
        <div className="form-stack edit-album-form">
          <div className="edit-album-cover-row">
            <Cover
              track={previewTrack}
              className="edit-album-cover"
              label={name || seed.name}
            />
            <div className="edit-album-cover-copy">
              <strong>{trackCountLabel(groupTracks.length)} в группе</strong>
              <span>
                {coverPath
                  ? "Новая обложка будет применена ко всей группе."
                  : "Можно оставить текущую обложку."}
              </span>
              <button
                type="button"
                className="secondary-button"
                onClick={() => void pickCover()}
                disabled={saving}
              >
                <ImageIcon size={14} />
                Выбрать обложку
              </button>
            </div>
          </div>
          <div className="settings-field">
            <label>Название группы</label>
            <input
              className="text-input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus
              maxLength={120}
            />
          </div>
          <div className="modal-actions">
            <button
              className="ghost-button"
              onClick={() => openEditAlbum(null)}
              disabled={saving}
            >
              Отмена
            </button>
            <button
              className="primary-button"
              onClick={() => void save()}
              disabled={saving || !name.trim()}
            >
              <Save size={14} />
              {saving ? "Сохраняем…" : "Сохранить"}
            </button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
