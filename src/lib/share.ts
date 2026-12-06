import { save } from "@tauri-apps/plugin-dialog";
import { useLibraryStore } from "../store/library";
import { useUiStore } from "../store/ui";
import type { Track } from "../types";
import { formatBytes } from "./format";
import { isAndroid } from "./platform";
import { api, isTauri, revealInFolder } from "./tauri";

function resolveTracks(trackIds: number[]): Track[] {
  const all = useLibraryStore.getState().tracks;
  return trackIds
    .map((id) => all.find((track) => track.id === id))
    .filter(
      (track): track is Track => Boolean(track && !track.missing && track.path),
    );
}

export function safeShareName(value: string): string {
  const cleaned = value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "");
  return cleaned.slice(0, 80) || "Nova";
}

export function estimateShareSize(trackIds: number[]): number {
  return resolveTracks(trackIds).reduce((sum, track) => sum + track.size, 0);
}

export function shareSizeLabel(trackIds: number[]): string {
  return formatBytes(estimateShareSize(trackIds));
}

function buildM3U8(tracks: Track[]): string {
  const lines = ["#EXTM3U"];
  for (const track of tracks) {
    const title = `${track.artist} - ${track.title}`
      .replace(/\r/g, " ")
      .replace(/\n/g, " ");
    lines.push(`#EXTINF:${Math.max(0, Math.floor(track.durationMs / 1000))},${title}`);
    lines.push(track.path);
  }
  return `${lines.join("\n")}\n`;
}

function downloadText(fileName: string, text: string): void {
  const blob = new Blob([text], { type: "audio/x-mpegurl;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Share the actual audio files. Desktop opens the containing folder. */
export async function shareTrackFiles(trackIds: number[]): Promise<boolean> {
  const tracks = resolveTracks(trackIds);
  if (tracks.length === 0) {
    throw new Error("Нет файлов для отправки");
  }
  if (!isTauri) {
    useUiStore
      .getState()
      .notify("Поделиться файлами можно в приложении Nova", "info");
    return false;
  }
  if (isAndroid) {
    await api.androidShareFiles(tracks.map((track) => track.path));
    return true;
  }
  await revealInFolder(tracks[0].path);
  useUiStore
    .getState()
    .notify(
      `Открыл папку с файлами (${tracks.length})`,
      "info",
    );
  return true;
}

/** Share an .m3u8 playlist. Android uses the system share sheet. */
export async function shareTrackList(
  trackIds: number[],
  title: string,
): Promise<boolean> {
  const tracks = resolveTracks(trackIds);
  if (tracks.length === 0) {
    throw new Error("В списке нет треков");
  }
  const fileName = `${safeShareName(title)}.m3u8`;

  if (!isTauri) {
    downloadText(fileName, buildM3U8(tracks));
    useUiStore.getState().notify("Плейлист скачан", "success");
    return true;
  }
  if (isAndroid) {
    const path = await api.exportM3u8(trackIds, title);
    await api.androidShareFile(path);
    return true;
  }

  const destination = await save({
    title: "Сохранить плейлист",
    defaultPath: fileName,
    filters: [{ name: "Плейлист M3U8", extensions: ["m3u8"] }],
  });
  if (!destination) return false;
  await api.exportM3u8(trackIds, title, destination);
  useUiStore.getState().notify("Плейлист сохранён", "success");
  return true;
}

/** Create a ZIP with the original files. Intended for the whole library. */
export async function shareTracksZip(
  trackIds: number[],
  title: string,
): Promise<boolean> {
  const tracks = resolveTracks(trackIds);
  if (tracks.length === 0) {
    throw new Error("В библиотеке нет файлов для архива");
  }
  if (!isTauri) {
    useUiStore
      .getState()
      .notify("ZIP доступен в приложении Nova", "info");
    return false;
  }

  const fileName = `${safeShareName(title)}.zip`;
  if (isAndroid) {
    useUiStore.getState().notify("Создаю архив…", "info");
    const path = await api.exportTracksZip(trackIds, title);
    await api.androidShareFile(path);
    return true;
  }

  const destination = await save({
    title: "Сохранить архив",
    defaultPath: fileName,
    filters: [{ name: "ZIP-архив", extensions: ["zip"] }],
  });
  if (!destination) return false;
  useUiStore.getState().notify("Создаю архив…", "info");
  await api.exportTracksZip(trackIds, title, destination);
  useUiStore.getState().notify("Архив сохранён", "success");
  return true;
}
