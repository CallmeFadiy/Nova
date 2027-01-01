import { create } from "zustand";
import { persist } from "zustand/middleware";
import { audioEngine } from "../lib/audio";
import { shuffleArray } from "../lib/format";
import { isAndroid } from "../lib/platform";
import { audioUrl } from "../lib/tauri";
import type { NativeAudioItem, RepeatMode, Track } from "../types";
import { useLibraryStore, visibleTracks } from "./library";

const POSITION_KEY = "nova.position";
let lastPositionSave = 0;

function persistPosition(positionMs: number): void {
  try {
    window.localStorage.setItem(POSITION_KEY, String(Math.max(0, Math.floor(positionMs))));
  } catch {
    // ignore storage errors
  }
}

function readPosition(): number {
  try {
    return Number(window.localStorage.getItem(POSITION_KEY) ?? 0) || 0;
  } catch {
    return 0;
  }
}

function findTrack(id: number | null): Track | null {
  if (id === null) return null;
  return useLibraryStore.getState().tracks.find((track) => track.id === id) ?? null;
}

function nativeQueue(
  order: number[],
  startId: number | null,
): { items: NativeAudioItem[]; startIndex: number } {
  const tracks = useLibraryStore.getState().tracks;
  const items = order
    .map((id) => tracks.find((track) => track.id === id))
    .filter((track): track is Track => Boolean(track))
    .map((track) => ({
      id: track.id,
      uri: track.path,
      title: track.title,
      artist: track.artist,
      album: track.album,
      artworkPath: track.customCoverPath ?? track.coverPath,
      durationMs: track.durationMs,
    }));
  const found = items.findIndex((item) => item.id === startId);
  return { items, startIndex: found >= 0 ? found : 0 };
}

function syncNativeQueue(
  state: {
    order: number[];
    currentId: number | null;
    positionMs: number;
    isPlaying: boolean;
    repeat: RepeatMode;
  },
): void {
  if (!isAndroid) return;
  const native = nativeQueue(state.order, state.currentId);
  void audioEngine.setQueue(
    native.items,
    native.startIndex,
    state.positionMs,
    state.isPlaying,
    state.repeat,
  );
}

interface PlayerState {
  queue: number[];
  order: number[];
  currentId: number | null;
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  volume: number;
  muted: boolean;
  repeat: RepeatMode;
  sourceLabel: string;
  activeKind: "music" | "book";
  parkedKind: "music" | "book" | null;
  parkedQueue: number[];
  parkedOrder: number[];
  parkedCurrentId: number | null;
  parkedPositionMs: number;
  parkedDurationMs: number;
  parkedSourceLabel: string;
  hydrate: () => void;
  switchKind: (kind: "music" | "book") => void;
  setContext: (
    trackIds: number[],
    startId: number | null,
    label: string,
    autoplay?: boolean,
    shuffleOrder?: boolean,
    startPositionMs?: number,
  ) => void;
  playTrackById: (trackId: number, autoplay?: boolean, positionMs?: number) => void;
  togglePlay: () => void;
  next: (auto?: boolean) => void;
  prev: () => void;
  previousTrack: () => void;
  seek: (positionMs: number) => void;
  setVolume: (value: number) => void;
  toggleMute: () => void;
  /**
   * One-shot shuffle: builds a new random order, jumps to a different track
   * and starts it. There is no persistent shuffle mode or active button state.
   */
  reshuffle: () => void;
  cycleRepeat: () => void;
  playFromOrder: (index: number) => void;
  /** Append tracks to the queue without interrupting playback. Returns added count. */
  enqueue: (trackIds: number[]) => number;
  removeTracks: (trackIds: number[]) => void;
  clearQueue: () => void;
  handleEnded: () => void;
}

export const usePlayerStore = create<PlayerState>()(
  persist(
    (set, get) => ({
      queue: [],
      order: [],
      currentId: null,
      isPlaying: false,
      positionMs: 0,
      durationMs: 0,
      volume: 0.78,
      muted: false,
      repeat: "off",
      sourceLabel: "Библиотека",
      activeKind: "music",
      parkedKind: null,
      parkedQueue: [],
      parkedOrder: [],
      parkedCurrentId: null,
      parkedPositionMs: 0,
      parkedDurationMs: 0,
      parkedSourceLabel: "Библиотека",

      hydrate: () => {
        const allTracks = useLibraryStore.getState().tracks;
        const state = get();
        const kind = state.activeKind;
        const tracks =
          kind === "book"
            ? allTracks.filter((track) => !track.missing && track.mediaType === "book")
            : visibleTracks(allTracks).filter((track) => track.mediaType !== "book");
        if (tracks.length === 0) {
          set({
            currentId: null,
            queue: [],
            order: [],
            isPlaying: false,
            positionMs: 0,
            durationMs: 0,
          });
          return;
        }
        const allowed = new Set(tracks.map((track) => track.id));
        let currentId =
          state.currentId !== null && allowed.has(state.currentId)
            ? state.currentId
            : null;
        let queue = state.queue.filter((id) => allowed.has(id));
        let order = state.order.filter((id) => queue.includes(id));

        if (kind === "music") {
          const alphabetical = [...tracks].sort((a, b) =>
            a.title.localeCompare(b.title, "ru"),
          );
          if (currentId === null) currentId = alphabetical[0]?.id ?? null;
          if (queue.length === 0) queue = alphabetical.map((track) => track.id);
          if (order.length === 0) order = [...queue];
          if (currentId !== null && !order.includes(currentId)) {
            order = [currentId, ...order];
          }
          const track = findTrack(currentId);
          const saved = Math.min(
            readPosition(),
            Math.max(0, (track?.durationMs ?? 0) - 500),
          );
          set({
            queue,
            order,
            currentId,
            positionMs: saved,
            durationMs: track?.durationMs ?? 0,
            isPlaying: false,
          });
          if (currentId !== null) {
            syncNativeQueue({
              order,
              currentId,
              positionMs: saved,
              isPlaying: false,
              repeat: state.repeat,
            });
            void audioEngine.load(
              track ? audioUrl(track) : "",
              false,
              saved,
              track?.durationMs ?? 0,
            );
            audioEngine.setVolume(state.volume);
            audioEngine.setMuted(state.muted);
          }
          return;
        }

        if (currentId !== null) {
          if (queue.length === 0) {
            queue = order.length > 0 ? [...order] : [currentId];
          }
          if (order.length === 0) {
            order = [currentId, ...queue.filter((id) => id !== currentId)];
          }
          if (!order.includes(currentId)) order = [currentId, ...order];
        } else {
          queue = [];
          order = [];
        }
        const track = findTrack(currentId);
        const saved = track
          ? Math.max(0, Math.min(state.positionMs, track.durationMs))
          : 0;
        set({
          queue,
          order,
          currentId,
          positionMs: saved,
          durationMs: track?.durationMs ?? 0,
          isPlaying: false,
        });
        if (currentId !== null && track) {
          syncNativeQueue({
            order,
            currentId,
            positionMs: saved,
            isPlaying: false,
            repeat: state.repeat,
          });
          audioEngine.setVolume(state.volume);
          audioEngine.setMuted(state.muted);
          void audioEngine.load(audioUrl(track), false, saved, track.durationMs);
        }
      },

      switchKind: (nextKind) => {
        const state = get();
        if (state.activeKind === nextKind) return;
        audioEngine.pause();
        if (state.activeKind === "music") persistPosition(state.positionMs);
        const hasParked =
          state.parkedKind === nextKind && state.parkedCurrentId !== null;
        const target = hasParked
          ? {
              queue: state.parkedQueue,
              order: state.parkedOrder,
              currentId: state.parkedCurrentId,
              positionMs: state.parkedPositionMs,
              durationMs: state.parkedDurationMs,
              sourceLabel: state.parkedSourceLabel,
            }
          : {
              queue: [] as number[],
              order: [] as number[],
              currentId: null as number | null,
              positionMs: 0,
              durationMs: 0,
              sourceLabel: nextKind === "book" ? "Книга" : "Библиотека",
            };
        let targetQueue = target.queue;
        let targetOrder = target.order;
        if (target.currentId !== null) {
          if (targetQueue.length === 0) {
            targetQueue = targetOrder.length > 0 ? [...targetOrder] : [target.currentId];
          }
          if (targetOrder.length === 0) {
            targetOrder = [
              target.currentId,
              ...targetQueue.filter((id) => id !== target.currentId),
            ];
          } else if (!targetOrder.includes(target.currentId)) {
            targetOrder = [target.currentId, ...targetOrder];
          }
        }
        set({
          activeKind: nextKind,
          queue: targetQueue,
          order: targetOrder,
          currentId: target.currentId,
          positionMs: target.positionMs,
          durationMs: target.durationMs,
          sourceLabel: target.sourceLabel,
          isPlaying: false,
          parkedKind: state.activeKind,
          parkedQueue: state.queue,
          parkedOrder: state.order,
          parkedCurrentId: state.currentId,
          parkedPositionMs: state.positionMs,
          parkedDurationMs: state.durationMs,
          parkedSourceLabel: state.sourceLabel,
        });
        const track = findTrack(target.currentId);
        if (target.currentId !== null && track) {
          syncNativeQueue({
            order: targetOrder,
            currentId: target.currentId,
            positionMs: target.positionMs,
            isPlaying: false,
            repeat: state.repeat,
          });
          audioEngine.setVolume(state.volume);
          audioEngine.setMuted(state.muted);
          void audioEngine.load(
            audioUrl(track),
            false,
            target.positionMs,
            track.durationMs,
          );
        } else {
          syncNativeQueue({
            order: [],
            currentId: null,
            positionMs: 0,
            isPlaying: false,
            repeat: state.repeat,
          });
          audioEngine.unload();
        }
      },

      setContext: (
        trackIds,
        startId,
        label,
        autoplay = true,
        shuffleOrder = false,
        startPositionMs = 0,
      ) => {
        const allTracks = useLibraryStore.getState().tracks;
        const unique = [...new Set(trackIds)].filter((id) =>
          allTracks.some((track) => track.id === id && !track.missing),
        );
        if (unique.length === 0) return;

        const start =
          startId !== null && unique.includes(startId) ? startId : unique[0];
        const order = shuffleOrder
          ? [start, ...shuffleArray(unique.filter((id) => id !== start))]
          : [...unique];

        set({
          queue: unique,
          order,
          currentId: start,
          sourceLabel: label,
          positionMs: startPositionMs,
          durationMs: findTrack(start)?.durationMs ?? 0,
          isPlaying: false,
        });
        persistPosition(startPositionMs);
        get().playTrackById(start, autoplay, startPositionMs);
      },

      playTrackById: (trackId, autoplay = true, positionMs = 0) => {
        const track = findTrack(trackId);
        if (!track) return;
        set({
          currentId: trackId,
          positionMs,
          durationMs: track.durationMs,
        });
        const state = get();
        syncNativeQueue({
          order: state.order,
          currentId: trackId,
          positionMs,
          isPlaying: autoplay,
          repeat: state.repeat,
        });
        audioEngine.setVolume(state.volume);
        audioEngine.setMuted(state.muted);
        void audioEngine.load(
          audioUrl(track),
          autoplay,
          positionMs,
          track.durationMs,
        );
      },

      togglePlay: () => {
        const state = get();
        if (state.currentId === null) {
          if (state.activeKind === "book") return;
          const tracks = visibleTracks(useLibraryStore.getState().tracks);
          if (tracks.length === 0) return;
          const sorted = [...tracks].sort((a, b) => b.addedAt - a.addedAt);
          state.setContext(
            sorted.map((track) => track.id),
            sorted[0].id,
            "Библиотека",
            true,
          );
          return;
        }
        if (state.isPlaying) {
          audioEngine.pause();
          persistPosition(state.positionMs);
        } else {
          if (state.durationMs > 0 && state.positionMs >= state.durationMs - 200) {
            audioEngine.seek(0);
            set({ positionMs: 0 });
            persistPosition(0);
          }
          void audioEngine.play();
        }
      },

      next: (auto = false) => {
        const { order, currentId, repeat } = get();
        if (currentId === null || order.length === 0) return;
        if (repeat === "one" && auto) {
          get().seek(0);
          void audioEngine.play();
          return;
        }
        const index = order.indexOf(currentId);
        let nextIndex = index + 1;
        if (nextIndex >= order.length) {
          if (repeat === "all") {
            nextIndex = 0;
          } else if (auto) {
            audioEngine.pause();
            persistPosition(0);
            set({ positionMs: 0, isPlaying: false });
            return;
          } else {
            return;
          }
        }
        const nextId = order[nextIndex];
        if (nextId !== undefined) get().playTrackById(nextId, true, 0);
      },

      prev: () => {
        const { order, currentId, repeat, positionMs } = get();
        if (currentId === null || order.length === 0) return;
        if (positionMs > 3000) {
          get().seek(0);
          return;
        }
        const index = order.indexOf(currentId);
        let prevIndex = index - 1;
        if (prevIndex < 0) {
          if (repeat === "all") {
            prevIndex = order.length - 1;
          } else {
            get().seek(0);
            return;
          }
        }
        const prevId = order[prevIndex];
        if (prevId !== undefined) get().playTrackById(prevId, true, 0);
      },

      /**
       * The main-card previous button always switches the track; it does not
       * restart the current one when the position is past three seconds.
       */
      previousTrack: () => {
        const { order, currentId, repeat } = get();
        if (currentId === null || order.length === 0) return;
        const index = order.indexOf(currentId);
        if (index > 0) {
          get().playTrackById(order[index - 1], true, 0);
          return;
        }
        if (repeat === "all" && order.length > 1) {
          get().playTrackById(order[order.length - 1], true, 0);
          return;
        }
        get().seek(0);
      },

      seek: (positionMs) => {
        const nextPosition = Math.max(0, positionMs);
        audioEngine.seek(nextPosition);
        set({ positionMs: nextPosition });
        persistPosition(nextPosition);
      },

      setVolume: (value) => {
        const volume = Math.max(0, Math.min(1, value));
        audioEngine.setVolume(volume);
        if (volume > 0 && get().muted) {
          audioEngine.setMuted(false);
          set({ volume, muted: false });
          return;
        }
        set({ volume });
      },

      toggleMute: () => {
        const muted = !get().muted;
        audioEngine.setMuted(muted);
        set({ muted });
      },

      reshuffle: () => {
        const { queue, currentId } = get();
        if (queue.length === 0) return;
        const previous = get().order;
        let order = shuffleArray(queue);
        // A random draw can land on the exact old order. Rotate it once so
        // every press visibly produces a new sequence.
        if (
          queue.length > 1 &&
          order.every((id, index) => id === previous[index])
        ) {
          order = [...order.slice(1), order[0]];
        }
        set({ order });
        let nextId = queue[0];
        if (queue.length > 1) {
          const candidates = queue.filter((id) => id !== currentId);
          const pool = candidates.length > 0 ? candidates : queue;
          nextId = pool[Math.floor(Math.random() * pool.length)] ?? queue[0];
        }
        if (nextId !== undefined) {
          get().playTrackById(nextId, true, 0);
        }
      },

      enqueue: (trackIds) => {
        const state = get();
        if (trackIds.length === 0) return 0;
        const library = useLibraryStore.getState().tracks;
        const existing = new Set(state.queue);
        const added = [...new Set(trackIds)].filter(
          (id) =>
            !existing.has(id) &&
            library.some((track) => track.id === id && !track.missing),
        );
        if (added.length === 0) return 0;

        const queue = [...state.queue, ...added];
        const order = [...state.order, ...added];
        if (state.currentId === null) {
          const first = added[0];
          const track = findTrack(first);
          set({
            queue,
            order,
            currentId: first,
            positionMs: 0,
            durationMs: track?.durationMs ?? 0,
            sourceLabel: "Очередь",
          });
          persistPosition(0);
          syncNativeQueue({
            order,
            currentId: first,
            positionMs: 0,
            isPlaying: false,
            repeat: state.repeat,
          });
          if (track) {
            audioEngine.setVolume(state.volume);
            audioEngine.setMuted(state.muted);
            void audioEngine.load(audioUrl(track), false, 0, track.durationMs);
          }
          return added.length;
        }

        set({ queue, order });
        const next = get();
        syncNativeQueue({
          order,
          currentId: next.currentId,
          positionMs: next.positionMs,
          isPlaying: next.isPlaying,
          repeat: next.repeat,
        });
        return added.length;
      },

      cycleRepeat: () => {
        const current = get().repeat;
        const next: RepeatMode =
          current === "off" ? "all" : current === "all" ? "one" : "off";
        set({ repeat: next });
        audioEngine.setNativeRepeat(next);
      },

      playFromOrder: (index) => {
        const id = get().order[index];
        if (id !== undefined) get().playTrackById(id, true, 0);
      },

      removeTracks: (trackIds) => {
        const removed = new Set(trackIds);
        const state = get();
        if (!state.queue.some((id) => removed.has(id))) return;

        const queue = state.queue.filter((id) => !removed.has(id));
        if (queue.length === 0) {
          get().clearQueue();
          return;
        }

        const filteredOrder = state.order.filter((id) => queue.includes(id));
        const order = filteredOrder.length > 0 ? filteredOrder : [...queue];
        const currentRemoved =
          state.currentId !== null && removed.has(state.currentId);

        if (currentRemoved) {
          const currentIndex =
            state.currentId !== null
              ? state.order.indexOf(state.currentId)
              : -1;
          const nextId =
            state.order
              .slice(Math.max(0, currentIndex + 1))
              .find((id) => queue.includes(id)) ??
            order[0] ??
            queue[0] ??
            null;
          const nextTrack = findTrack(nextId);
          if (nextId === null || !nextTrack) {
            get().clearQueue();
            return;
          }

          set({
            queue,
            order,
            currentId: nextId,
            positionMs: 0,
            durationMs: nextTrack.durationMs,
            isPlaying: state.isPlaying,
          });
          persistPosition(0);
          syncNativeQueue({
            order,
            currentId: nextId,
            positionMs: 0,
            isPlaying: state.isPlaying,
            repeat: state.repeat,
          });
          audioEngine.setVolume(state.volume);
          audioEngine.setMuted(state.muted);
          void audioEngine.load(
            audioUrl(nextTrack),
            state.isPlaying,
            0,
            nextTrack.durationMs,
          );
          return;
        }

        set({ queue, order });
        const nextState = get();
        syncNativeQueue({
          order,
          currentId: nextState.currentId,
          positionMs: nextState.positionMs,
          isPlaying: nextState.isPlaying,
          repeat: nextState.repeat,
        });
      },

      clearQueue: () => {
        syncNativeQueue({
          order: [],
          currentId: null,
          positionMs: 0,
          isPlaying: false,
          repeat: get().repeat,
        });
        audioEngine.unload();
        set({
          queue: [],
          order: [],
          currentId: null,
          isPlaying: false,
          positionMs: 0,
          durationMs: 0,
        });
      },

      handleEnded: () => {
        if (get().repeat === "one") {
          get().seek(0);
          void audioEngine.play();
          return;
        }
        get().next(true);
      },
    }),
    {
      name: "nova-player",
      partialize: (state) => ({
        queue: state.queue,
        order: state.order,
        currentId: state.currentId,
        positionMs: state.positionMs,
        volume: state.volume,
        muted: state.muted,
        repeat: state.repeat,
        sourceLabel: state.sourceLabel,
        activeKind: state.activeKind,
        parkedKind: state.parkedKind,
        parkedQueue: state.parkedQueue,
        parkedOrder: state.parkedOrder,
        parkedCurrentId: state.parkedCurrentId,
        parkedPositionMs: state.parkedPositionMs,
        parkedDurationMs: state.parkedDurationMs,
        parkedSourceLabel: state.parkedSourceLabel,
      }),
    },
  ),
);

audioEngine.onTime = (positionMs, durationMs) => {
  const state = usePlayerStore.getState();
  usePlayerStore.setState({
    positionMs,
    durationMs: durationMs > 0 ? durationMs : state.durationMs,
  });
  if (Date.now() - lastPositionSave > 5000) {
    lastPositionSave = Date.now();
    persistPosition(positionMs);
  }
};

audioEngine.onNativeTrackChange = (index) => {
  const state = usePlayerStore.getState();
  const id = state.order[index];
  if (id === undefined) return;
  const track = findTrack(id);
  usePlayerStore.setState({
    currentId: id,
    positionMs: 0,
    durationMs: track?.durationMs ?? 0,
  });
};

audioEngine.onEnded = () => {
  usePlayerStore.getState().handleEnded();
};

audioEngine.onPlayState = (isPlaying) => {
  usePlayerStore.setState({ isPlaying });
  if (!isPlaying) {
    persistPosition(usePlayerStore.getState().positionMs);
  }
};

export function useCurrentTrack(): Track | null {
  const currentId = usePlayerStore((state) => state.currentId);
  const tracks = useLibraryStore((state) => state.tracks);
  return tracks.find((track) => track.id === currentId) ?? null;
}

if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as { __novaPlayer: typeof usePlayerStore }).__novaPlayer =
    usePlayerStore;
}
