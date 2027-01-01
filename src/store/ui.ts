import { create } from "zustand";
import { isAndroid } from "../lib/platform";
import { playNotificationSound } from "../lib/notificationSound";
import { useSettingsStore } from "./settings";

export type ToastTone = "success" | "error" | "info";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface Toast {
  id: string;
  message: string;
  tone: ToastTone;
  action?: ToastAction;
}

export interface EditAlbumSeed {
  key: string;
  name: string;
  trackIds: number[];
  trackId: number;
}

export interface ShareTracksSeed {
  title: string;
  trackIds: number[];
  allowFiles: boolean;
  allowZip: boolean;
}

export interface AlbumMenuTarget {
  albumKey: string;
  x: number;
  y: number;
  variant: "popover" | "sheet";
}

interface UiState {
  toasts: Toast[];
  trackActionsTrackId: number | null;
  addToPlaylistTrackIds: number[] | null;
  editTrackId: number | null;
  editAlbumSeed: EditAlbumSeed | null;
  shareTracks: ShareTracksSeed | null;
  albumMenu: AlbumMenuTarget | null;
  mergeAlbumSeed: { trackIds: number[]; name: string } | null;
  createPlaylistOpen: boolean;
  equalizerOpen: boolean;
  nowPlayingOpen: boolean;
  bookPlayerOpen: boolean;
  lyricsTrackId: number | null;
  queueOpen: boolean;
  mobileNavOpen: boolean;
  notify: (message: string, tone?: ToastTone, action?: ToastAction) => void;
  dismissToast: (id: string) => void;
  openTrackActions: (trackId: number | null) => void;
  openAddToPlaylist: (trackIds: number | number[] | null) => void;
  openEditTrack: (trackId: number | null) => void;
  openEditAlbum: (seed: EditAlbumSeed | null) => void;
  openShareTracks: (seed: ShareTracksSeed | null) => void;
  openAlbumMenu: (target: AlbumMenuTarget | null) => void;
  openMergeAlbums: (
    seed: { trackIds: number[]; name: string } | null,
  ) => void;
  setCreatePlaylistOpen: (open: boolean) => void;
  setEqualizerOpen: (open: boolean) => void;
  setNowPlayingOpen: (open: boolean) => void;
  setBookPlayerOpen: (open: boolean) => void;
  openLyrics: (trackId: number | null) => void;
  setQueueOpen: (open: boolean) => void;
  setMobileNavOpen: (open: boolean) => void;
}

let toastCounter = 0;

export const useUiStore = create<UiState>((set) => ({
  toasts: [],
  trackActionsTrackId: null,
  addToPlaylistTrackIds: null,
  editTrackId: null,
  editAlbumSeed: null,
  shareTracks: null,
  albumMenu: null,
  mergeAlbumSeed: null,
  createPlaylistOpen: false,
  equalizerOpen: false,
  nowPlayingOpen: false,
  bookPlayerOpen: false,
  lyricsTrackId: null,
  queueOpen: !isAndroid,
  mobileNavOpen: false,

  notify: (message, tone = "info", action) => {
    toastCounter += 1;
    const id = `toast-${Date.now()}-${toastCounter}`;
    set((state) => ({
      toasts: [...state.toasts, { id, message, tone, action }],
    }));
    const settings = useSettingsStore.getState();
    playNotificationSound(settings.notificationSound, settings.notificationVolume);
    window.setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((toast) => toast.id !== id),
      }));
    }, action ? 9000 : 4200);
  },

  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((toast) => toast.id !== id),
    })),

  openTrackActions: (trackId) => set({ trackActionsTrackId: trackId }),
  openAddToPlaylist: (trackIds) =>
    set({
      addToPlaylistTrackIds:
        trackIds === null
          ? null
          : Array.isArray(trackIds)
            ? trackIds
            : [trackIds],
    }),
  openEditTrack: (trackId) => set({ editTrackId: trackId }),
  openEditAlbum: (seed) => set({ editAlbumSeed: seed }),
  openShareTracks: (seed) => set({ shareTracks: seed }),
  openAlbumMenu: (target) => set({ albumMenu: target }),
  openMergeAlbums: (seed) => set({ mergeAlbumSeed: seed }),
  setCreatePlaylistOpen: (open) => set({ createPlaylistOpen: open }),
  setEqualizerOpen: (open) => set({ equalizerOpen: open }),
  setNowPlayingOpen: (open) => set({ nowPlayingOpen: open }),
  setBookPlayerOpen: (open) => set({ bookPlayerOpen: open }),
  openLyrics: (trackId) => set({ lyricsTrackId: trackId }),
  setQueueOpen: (open) => set({ queueOpen: open }),
  setMobileNavOpen: (open) => set({ mobileNavOpen: open }),
}));

if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as { __novaUi: typeof useUiStore }).__novaUi =
    useUiStore;
}
