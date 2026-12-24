'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Flame,
  Loader2,
  Music,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  SkipForward,
  Sparkles,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import type { QueueItem } from '@/types';
import type { AutoplayRecommendation } from '@/lib/youtube-autoplay';
import { cn, formatTime } from '@/lib/utils';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        config: {
          height?: string | number;
          width?: string | number;
          videoId?: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
            onError?: (event: { data: number; target: YTPlayerInstance }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  loadVideoById: (opts: { videoId: string; startSeconds?: number }) => void;
  cueVideoById: (opts: { videoId: string; startSeconds?: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  getVolume: () => number;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  getIframe?: () => HTMLIFrameElement;
  destroy: () => void;
}

type SlotId = 'A' | 'B';

interface StandbyTarget {
  key: string; // `${id}:${video_id}` for queued items, or `autoplay:${video_id}` for recommendations
  kind: 'queue' | 'autoplay';
  video_id: string;
  title: string;
  author: string | null;
  thumbnail: string | null;
  duration_sec: number;
  start_sec: number;
  end_sec: number;
  has_heatmap: boolean;
  queueItem?: QueueItem;
  recommendation?: AutoplayRecommendation;
}

interface SlotState {
  ready: boolean;
  player: YTPlayerInstance | null;
  loadedKey: string | null;
  videoId: string | null;
  startSec: number;
  targetKind: 'queue' | 'autoplay' | null;
  queueItem: QueueItem | null;
  recommendation: AutoplayRecommendation | null;
  prebufferStarted: boolean;
  isPreloading: boolean;
  bufferedReady: boolean;
}

function createEmptySlot(): SlotState {
  return {
    ready: false,
    player: null,
    loadedKey: null,
    videoId: null,
    startSec: 0,
    targetKind: null,
    queueItem: null,
    recommendation: null,
    prebufferStarted: false,
    isPreloading: false,
    bufferedReady: false,
  };
}

function otherSlot(slot: SlotId): SlotId {
  return slot === 'A' ? 'B' : 'A';
}

function buildFallbackHeatmap(
  startSec: number,
  endSec: number,
  durationSec: number,
  barCount = 48
): number[] {
  const safeDuration = Math.max(1, durationSec || 1);
  const startRatio = Math.max(0, Math.min(1, startSec / safeDuration));
  const endRatio = Math.max(startRatio + 0.05, Math.min(1, endSec / safeDuration));
  const centerRatio = (startRatio + endRatio) / 2;
  const spread = Math.max(0.14, (endRatio - startRatio) * 0.9);

  return Array.from({ length: barCount }, (_, idx) => {
    const ratio = idx / Math.max(1, barCount - 1);
    const dist = (ratio - centerRatio) / spread;
    const peak = Math.exp(-(dist * dist) * 1.6);
    const ripple = 0.08 * Math.sin(idx * 1.7) + 0.05 * Math.cos(idx * 0.9);
    return Math.max(0.16, Math.min(1, 0.24 + peak * 0.68 + ripple));
  });
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeAPI(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const existing = document.getElementById('yt-iframe-api');
    if (existing) {
      const check = setInterval(() => {
        if (window.YT?.Player) {
          clearInterval(check);
          resolve();
        }
      }, 100);
      return;
    }

    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      resolve();
    };

    const script = document.createElement('script');
    script.id = 'yt-iframe-api';
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    document.head.appendChild(script);
  });

  return ytApiPromise;
}

interface AutoDJPlayerProps {
  currentTrack: QueueItem | null;
  nextQueuedTrack: QueueItem | null;
  autoplayRecommendation: AutoplayRecommendation | null;
  autoplayLoading: boolean;
  autoDjEnabled: boolean;
  bestPartOnly: boolean;
  heatmapPreview?: number[];
  roomCode: string;
  hostPin: string;
  onAdvanceNext: (currentItemId: string, finishStatus: 'played' | 'skipped') => Promise<void>;
  onCommitAutoplay: (
    currentItemId: string | null,
    finishStatus: 'played' | 'skipped',
    recommendation: AutoplayRecommendation | null
  ) => Promise<QueueItem | null>;
  onInvalidateAutoplay: (failedVideoId: string) => void;
  onRequestAutoplayPreload?: (currentTrackId: string) => void;
  onPlaybackSync?: (state: {
    is_playing: boolean;
    current_time_sec: number;
    play_full?: boolean;
  }) => void;
  onPlaybackTick?: (state: {
    is_playing: boolean;
    current_time_sec: number;
    play_full?: boolean;
  }) => void;
  onEditTimestamps: (item: QueueItem) => void;
  onFallbackVideoReplaced?: (
    itemId: string,
    replacement: { video_id: string; duration_sec: number; thumbnail: string }
  ) => Promise<void>;
  hasQueuedTracks: boolean;
  onStartFromQueue: () => Promise<void>;
}

export function AutoDJPlayer({
  currentTrack,
  nextQueuedTrack,
  autoplayRecommendation,
  autoplayLoading,
  autoDjEnabled,
  bestPartOnly,
  heatmapPreview,
  roomCode,
  hostPin,
  onAdvanceNext,
  onCommitAutoplay,
  onInvalidateAutoplay,
  onRequestAutoplayPreload,
  onPlaybackSync,
  onPlaybackTick,
  onEditTimestamps,
  onFallbackVideoReplaced,
  hasQueuedTracks,
  onStartFromQueue,
}: AutoDJPlayerProps) {
  const containerARef = useRef<HTMLDivElement>(null);
  const containerBRef = useRef<HTMLDivElement>(null);

  const slotsRef = useRef<Record<SlotId, SlotState>>({
    A: createEmptySlot(),
    B: createEmptySlot(),
  });
  const activeSlotRef = useRef<SlotId>('A');
  const fadeTimersRef = useRef<Record<SlotId, ReturnType<typeof setInterval> | null>>({
    A: null,
    B: null,
  });
  const cleanupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const crossfadingUntilRef = useRef<number>(0);
  const fadingOutTrackRef = useRef<string | null>(null);
  const fallbackAttemptedRef = useRef<Set<string>>(new Set());
  const pendingCommittedKeyRef = useRef<string | null>(null);
  const preloadedItemIdRef = useRef<string | null>(null);
  const preloadedVideoIdRef = useRef<string | null>(null);

  const [unlocked, setUnlocked] = useState(false);
  const [bothReady, setBothReady] = useState(false);
  const [visualSlot, setVisualSlot] = useState<SlotId>('A');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [trackDuration, setTrackDuration] = useState(0);
  const [playFullCurrent, setPlayFullCurrent] = useState(false);
  const [masterVolume, setMasterVolume] = useState(100);
  const [muted, setMuted] = useState(false);
  const [fadingState, setFadingState] = useState<'none' | 'in' | 'crossfade'>('none');
  const [preloadState, setPreloadState] = useState<'idle' | 'cued' | 'buffering' | 'ready'>('idle');
  const [preloadLabel, setPreloadLabel] = useState<string | null>(null);
  const [fetchedHeatmaps, setFetchedHeatmaps] = useState<Record<string, number[]>>({});
  const heatmapFetchAttemptedRef = useRef<Set<string>>(new Set());

  // Latest prop refs for callbacks & 250ms poll loop
  const trackRef = useRef<QueueItem | null>(currentTrack);
  const nextQueuedRef = useRef<QueueItem | null>(nextQueuedTrack);
  const autoplayRecRef = useRef<AutoplayRecommendation | null>(autoplayRecommendation);
  const autoDjRef = useRef(autoDjEnabled);
  const bestPartRef = useRef(bestPartOnly);
  const playFullRef = useRef(playFullCurrent);
  const unlockedRef = useRef(unlocked);
  const currentTimeRef = useRef(currentTime);
  const roomCodeRef = useRef(roomCode);
  const hostPinRef = useRef(hostPin);
  const pendingOutgoingSlotRef = useRef<SlotId | null>(null);
  const didInitialPauseSyncRef = useRef(false);
  const masterVolRef = useRef(masterVolume);
  const mutedRef = useRef(muted);
  const onAdvanceRef = useRef(onAdvanceNext);
  const onCommitAutoplayRef = useRef(onCommitAutoplay);
  const onInvalidateAutoplayRef = useRef(onInvalidateAutoplay);
  const onRequestAutoplayPreloadRef = useRef(onRequestAutoplayPreload);
  const onPlaybackSyncRef = useRef(onPlaybackSync);
  const onPlaybackTickRef = useRef(onPlaybackTick);
  const lastTickKeyRef = useRef<string>('');
  const onReplaceRef = useRef(onFallbackVideoReplaced);
  const isPlayingRef = useRef(isPlaying);
  const prefetchedForTrackIdRef = useRef<string | null>(null);
  const clearSlotFadeRef = useRef<(slot: SlotId) => void>(() => {});
  const emitPlaybackRef = useRef<
    (playing: boolean, timeSec: number, playFullOverride?: boolean) => void
  >(() => {});
  const handleSlotErrorRef = useRef<(slotId: SlotId, code: number) => Promise<void>>(
    async () => {}
  );

  trackRef.current = currentTrack;
  nextQueuedRef.current = nextQueuedTrack;
  autoplayRecRef.current = autoplayRecommendation;
  autoDjRef.current = autoDjEnabled;
  bestPartRef.current = bestPartOnly;
  playFullRef.current = playFullCurrent;
  unlockedRef.current = unlocked;
  currentTimeRef.current = currentTime;
  roomCodeRef.current = roomCode;
  hostPinRef.current = hostPin;
  masterVolRef.current = masterVolume;
  mutedRef.current = muted;
  onAdvanceRef.current = onAdvanceNext;
  onCommitAutoplayRef.current = onCommitAutoplay;
  onInvalidateAutoplayRef.current = onInvalidateAutoplay;
  onRequestAutoplayPreloadRef.current = onRequestAutoplayPreload;
  onPlaybackSyncRef.current = onPlaybackSync;
  onPlaybackTickRef.current = onPlaybackTick;
  onReplaceRef.current = onFallbackVideoReplaced;
  isPlayingRef.current = isPlaying;

  const emitPlayback = useCallback(
    (playing: boolean, timeSec: number, playFullOverride?: boolean) => {
      const safeTime = Math.max(0, Number(timeSec) || 0);
      const effectivePlayFull =
        typeof playFullOverride === 'boolean' ? playFullOverride : playFullRef.current;
      onPlaybackSyncRef.current?.({
        is_playing: playing,
        current_time_sec: safeTime,
        play_full: effectivePlayFull,
      });
      lastTickKeyRef.current = `${playing ? 1 : 0}:${effectivePlayFull ? 1 : 0}:${Math.floor(safeTime)}`;
      onPlaybackTickRef.current?.({
        is_playing: playing,
        current_time_sec: safeTime,
        play_full: effectivePlayFull,
      });
    },
    []
  );

  const clearSlotFade = useCallback((slot: SlotId) => {
    const t = fadeTimersRef.current[slot];
    if (t) {
      clearInterval(t);
      fadeTimersRef.current[slot] = null;
    }
  }, []);
  clearSlotFadeRef.current = clearSlotFade;
  emitPlaybackRef.current = emitPlayback;

  const finalizePendingOutgoing = useCallback(
    (incomingSlotId: SlotId) => {
      setVisualSlot(incomingSlotId);
      const outId = pendingOutgoingSlotRef.current;
      if (!outId || outId === incomingSlotId) {
        pendingOutgoingSlotRef.current = null;
        return;
      }
      pendingOutgoingSlotRef.current = null;
      clearSlotFade(outId);
      const outSlot = slotsRef.current[outId];
      try {
        outSlot.player?.pauseVideo();
        outSlot.player?.setVolume(0);
      } catch {
        // ignore
      }
      outSlot.loadedKey = null;
      outSlot.videoId = null;
      outSlot.queueItem = null;
      outSlot.recommendation = null;
      outSlot.bufferedReady = false;
      outSlot.prebufferStarted = false;
      outSlot.isPreloading = false;
      if (preloadedItemIdRef.current === null && preloadedVideoIdRef.current === null) {
        setPreloadState('idle');
        setPreloadLabel(null);
      }
    },
    [clearSlotFade]
  );
  const finalizePendingOutgoingRef = useRef(finalizePendingOutgoing);
  finalizePendingOutgoingRef.current = finalizePendingOutgoing;

  const fadeSlotVolume = useCallback(
    (slot: SlotId, from: number, to: number, durationMs: number, onDone?: () => void) => {
      clearSlotFade(slot);
      const player = slotsRef.current[slot].player;
      if (!player) {
        onDone?.();
        return;
      }

      if (mutedRef.current) {
        if (to === 0) onDone?.();
        return;
      }

      const steps = Math.max(8, Math.round(durationMs / 100));
      const stepMs = durationMs / steps;
      let step = 0;
      const isIn = to > from;

      try {
        player.unMute();
        player.setVolume(Math.max(0, Math.min(100, Math.round(from))));
      } catch {
        onDone?.();
        return;
      }

      fadeTimersRef.current[slot] = setInterval(() => {
        step++;
        const ratio = Math.min(1, step / steps);
        // Equal-power-inspired curve keeps crossfade volume smooth and punchy
        const eased = isIn ? Math.sin((ratio * Math.PI) / 2) : Math.cos((ratio * Math.PI) / 2);
        const targetVol = isIn ? from + (to - from) * eased : to + (from - to) * eased;

        try {
          if (!mutedRef.current) {
            player.setVolume(Math.max(0, Math.min(100, Math.round(targetVol))));
          }
        } catch {
          clearSlotFade(slot);
          onDone?.();
          return;
        }

        if (step >= steps) {
          clearSlotFade(slot);
          onDone?.();
        }
      }, stepMs);
    },
    [clearSlotFade]
  );

  const getDesiredStandbyTarget = useCallback((): StandbyTarget | null => {
    const nq = nextQueuedRef.current;
    if (nq) {
      return {
        key: `${nq.id}:${nq.video_id}`,
        kind: 'queue',
        video_id: nq.video_id,
        title: nq.title,
        author: nq.author,
        thumbnail: nq.thumbnail,
        duration_sec: nq.duration_sec,
        start_sec: nq.start_sec,
        end_sec: nq.end_sec,
        has_heatmap: nq.has_heatmap,
        queueItem: nq,
      };
    }

    const rec = autoplayRecRef.current;
    if (autoDjRef.current && rec) {
      return {
        key: `autoplay:${rec.video_id}`,
        kind: 'autoplay',
        video_id: rec.video_id,
        title: rec.title,
        author: rec.author,
        thumbnail: rec.thumbnail,
        duration_sec: rec.duration_sec,
        start_sec: rec.start_sec,
        end_sec: rec.end_sec,
        has_heatmap: rec.has_heatmap,
        recommendation: rec,
      };
    }

    return null;
  }, []);

  const clearStandbyDeck = useCallback(() => {
    const standbyId = otherSlot(activeSlotRef.current);
    // Strict guard: never touch the currently active playing deck
    if (standbyId === activeSlotRef.current) return;
    const standby = slotsRef.current[standbyId];
    clearSlotFade(standbyId);
    try {
      standby.player?.stopVideo();
      standby.player?.setVolume(0);
    } catch {
      // player may not be ready yet
    }
    standby.loadedKey = null;
    standby.videoId = null;
    standby.startSec = 0;
    standby.targetKind = null;
    standby.queueItem = null;
    standby.recommendation = null;
    standby.prebufferStarted = false;
    standby.isPreloading = false;
    standby.bufferedReady = false;
    preloadedItemIdRef.current = null;
    preloadedVideoIdRef.current = null;
    setPreloadState('idle');
    setPreloadLabel(null);
  }, [clearSlotFade]);

  const cueStandbyTarget = useCallback(
    (target: StandbyTarget) => {
      const standbyId = otherSlot(activeSlotRef.current);
      const standby = slotsRef.current[standbyId];
      if (!standby.ready || !standby.player) return;

      const targetItemId = target.queueItem?.id ?? null;
      if (
        standby.loadedKey === target.key &&
        preloadedItemIdRef.current === targetItemId &&
        preloadedVideoIdRef.current === target.video_id
      ) {
        return;
      }

      // Stop any stale track previously buffered in standby before cueing the new target
      try {
        standby.player.stopVideo();
        standby.player.setVolume(0);
      } catch {
        // ignore
      }

      const startAt = bestPartRef.current ? target.start_sec : 0;
      standby.loadedKey = target.key;
      standby.videoId = target.video_id;
      standby.startSec = startAt;
      standby.targetKind = target.kind;
      standby.queueItem = target.queueItem || null;
      standby.recommendation = target.recommendation || null;
      standby.prebufferStarted = false;
      standby.isPreloading = false;
      standby.bufferedReady = false;

      preloadedItemIdRef.current = targetItemId;
      preloadedVideoIdRef.current = target.video_id;

      try {
        standby.player.setVolume(0);
        standby.player.cueVideoById({
          videoId: target.video_id,
          startSeconds: startAt,
        });
        setPreloadState('cued');
        setPreloadLabel(target.kind === 'autoplay' ? 'Auto-DJ Ready' : target.title);
      } catch {
        clearStandbyDeck();
      }
    },
    [clearStandbyDeck]
  );

  const triggerPrebuffer = useCallback(() => {
    const standbyId = otherSlot(activeSlotRef.current);
    const standby = slotsRef.current[standbyId];
    if (
      !standby.ready ||
      !standby.player ||
      !standby.loadedKey ||
      standby.prebufferStarted ||
      standby.bufferedReady
    ) {
      return;
    }

    // Keep the standby deck cleanly cued via cueVideoById() parked right at start_sec.
    // Do not call playVideo() on a hidden iframe during playback of Deck A (it can steal
    // media focus in Brave/mobile). Mark prebufferStarted so performDualCrossfade() knows
    // to immediately loadVideoById() + playVideo() on swap while fading outgoing audio out.
    standby.prebufferStarted = true;
    standby.isPreloading = false;
    standby.bufferedReady = false;
    setPreloadState('cued');
  }, []);

  const performDualCrossfade = useCallback(
    async (
      outgoingItem: QueueItem,
      finishStatus: 'played' | 'skipped',
      fadeDurationMs = 2800
    ) => {
      if (Date.now() < crossfadingUntilRef.current) return;
      crossfadingUntilRef.current = Date.now() + fadeDurationMs + 400;

      const outgoingId = activeSlotRef.current;
      const incomingId = otherSlot(outgoingId);
      const outgoing = slotsRef.current[outgoingId];
      const incoming = slotsRef.current[incomingId];

      const desired = getDesiredStandbyTarget();
      const currentQueueFirstItem = nextQueuedRef.current;
      const standbyMatchesLiveTarget =
        Boolean(desired) &&
        incoming.ready &&
        incoming.player &&
        incoming.loadedKey === desired!.key &&
        (desired!.kind === 'queue'
          ? Boolean(currentQueueFirstItem) &&
            preloadedItemIdRef.current === currentQueueFirstItem!.id &&
            preloadedVideoIdRef.current === currentQueueFirstItem!.video_id
          : !currentQueueFirstItem &&
            preloadedItemIdRef.current === null &&
            preloadedVideoIdRef.current === desired!.video_id);

      // Case A: Standby matches the exact live #1 target -> ZERO-GAP DUAL CROSSFADE!
      // Keep outgoing audio fading over ~2s and NEVER pause outgoing until incoming emits PLAYING.
      if (standbyMatchesLiveTarget && desired && incoming.player) {
        const incomingStart = bestPartRef.current ? desired.start_sec : 0;

        // Swap active role; visualSlot flips inside onStateChange(PLAYING) to prevent black flash
        activeSlotRef.current = incomingId;
        pendingOutgoingSlotRef.current = outgoingId;
        fadingOutTrackRef.current = null;
        setFadingState('crossfade');
        setCurrentTime(incomingStart);

        // Reset preloaded refs since incoming is now the active deck
        preloadedItemIdRef.current = null;
        preloadedVideoIdRef.current = null;

        // Cancel any lingering pre-buffer flags on incoming slot
        const wasBuffered = incoming.bufferedReady;
        incoming.isPreloading = false;
        incoming.bufferedReady = false;
        incoming.prebufferStarted = false;

        // Start incoming playback at 0 -> masterVolume. If cued-only (not buffered),
        // immediately loadVideoById() + playVideo() so it never stalls on a black screen/spinner.
        try {
          if (!mutedRef.current) {
            incoming.player.unMute();
            incoming.player.setVolume(0);
          } else {
            incoming.player.mute();
          }
          const incomingState = incoming.player.getPlayerState?.();
          const playingState = window.YT?.PlayerState.PLAYING ?? 1;
          if (!wasBuffered || incomingState !== playingState) {
            incoming.player.loadVideoById({
              videoId: desired.video_id,
              startSeconds: incomingStart,
            });
          }
          incoming.player.playVideo();
        } catch {
          // fallback handled by player error event
        }
        emitPlayback(true, incomingStart, false);

        // Fade outgoing audio down smoothly over ~2s while incoming starts;
        // actual pauseVideo() on outgoing runs ONLY when incoming emits YT.PlayerState.PLAYING.
        if (outgoing.player) {
          fadeSlotVolume(
            outgoingId,
            masterVolRef.current,
            0,
            Math.max(650, Math.min(2000, fadeDurationMs))
          );
        }
        fadeSlotVolume(incomingId, 0, masterVolRef.current, fadeDurationMs, () => {
          setFadingState('none');
        });

        // Cancel any prior cleanup timer so outgoing is never paused before incoming plays
        if (cleanupTimerRef.current) {
          clearTimeout(cleanupTimerRef.current);
          cleanupTimerRef.current = null;
        }

        // Remember incoming key so React re-render doesn't cold-reload the playing slot
        pendingCommittedKeyRef.current = `${incoming.videoId}`;

        // Commit database state in parallel with the crossfade
        if (desired.kind === 'queue') {
          incoming.loadedKey = desired.key;
          incoming.queueItem = desired.queueItem || null;
          await onAdvanceRef.current(outgoingItem.id, finishStatus);
        } else if (desired.kind === 'autoplay' && desired.recommendation) {
          const committed = await onCommitAutoplayRef.current(
            outgoingItem.id,
            finishStatus,
            desired.recommendation
          );
          if (committed) {
            incoming.loadedKey = `${committed.id}:${committed.video_id}`;
            incoming.targetKind = 'queue';
            incoming.queueItem = committed;
            incoming.recommendation = null;
            toast.info(`Auto-DJ: ${committed.title}`, {
              description: committed.has_heatmap
                ? `Best part ${formatTime(committed.start_sec)}–${formatTime(committed.end_sec)}`
                : 'Up next to keep the vibe going!',
              icon: <Sparkles className="h-4 w-4 text-violet-400" />,
            });
          }
        }
        return;
      }

      // Case B: Standby was stale (removed/reordered) or not ready -> clear standby, load actual live #1 track!
      if (incoming.loadedKey) {
        clearStandbyDeck();
      }
      setFadingState('none');
      if (outgoing.player) {
        fadeSlotVolume(
          outgoingId,
          masterVolRef.current,
          0,
          Math.max(650, Math.min(2000, fadeDurationMs))
        );
      }

      if (!nextQueuedRef.current && autoDjRef.current) {
        const committed = await onCommitAutoplayRef.current(
          outgoingItem.id,
          finishStatus,
          autoplayRecRef.current
        );
        if (committed) {
          toast.info(`Auto-DJ: ${committed.title}`, {
            description: 'Keeping the party going automatically!',
            icon: <Sparkles className="h-4 w-4 text-violet-400" />,
          });
        }
      } else {
        await onAdvanceRef.current(outgoingItem.id, finishStatus);
      }

      if (outgoingId === activeSlotRef.current && !trackRef.current) {
        try {
          outgoing.player?.pauseVideo();
        } catch {
          // ignore
        }
      }
    },
    [clearStandbyDeck, emitPlayback, fadeSlotVolume, getDesiredStandbyTarget]
  );

  // Keep latest performDualCrossfade in a ref for player event handlers
  const crossfadeRef = useRef(performDualCrossfade);
  crossfadeRef.current = performDualCrossfade;

  // Handle YouTube embed errors for BOTH active and standby slots
  const handleSlotError = useCallback(async (slotId: SlotId, code: number) => {
    if (![100, 101, 150].includes(code)) return;

    const slot = slotsRef.current[slotId];
    const isActive = slotId === activeSlotRef.current;

    if (!isActive) {
      // Standby error during preload — silently heal or rotate Auto-DJ pick!
      if (slot.targetKind === 'autoplay' && slot.videoId) {
        onInvalidateAutoplayRef.current(slot.videoId);
        slot.loadedKey = null;
        slot.bufferedReady = false;
        slot.isPreloading = false;
        setPreloadState('idle');
        setPreloadLabel(null);
        return;
      }

      if (slot.queueItem && !fallbackAttemptedRef.current.has(slot.queueItem.id) && onReplaceRef.current) {
        const qi = slot.queueItem;
        fallbackAttemptedRef.current.add(qi.id);
        try {
          const res = await fetch(`/api/search?q=${encodeURIComponent(`${qi.title} lyrics audio`)}`);
          const data = await res.json();
          const alt = Array.isArray(data.results)
            ? data.results.find((r: { videoId: string }) => r.videoId !== qi.video_id)
            : null;
          if (alt) {
            await onReplaceRef.current(qi.id, {
              video_id: alt.videoId,
              duration_sec: alt.seconds,
              thumbnail: alt.thumbnail,
            });
          }
        } catch {
          // ignore silent preload fallback error
        }
      }
      return;
    }

    // Active slot error
    const t = trackRef.current;
    if (!t) return;

    if (!fallbackAttemptedRef.current.has(t.id) && onReplaceRef.current) {
      fallbackAttemptedRef.current.add(t.id);
      toast.info('Embed blocked — searching audio/lyrics version...', {
        description: t.title,
      });

      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(`${t.title} lyrics audio`)}`);
        const data = await res.json();
        const alt = Array.isArray(data.results)
          ? data.results.find((r: { videoId: string }) => r.videoId !== t.video_id)
          : null;

        if (alt) {
          toast.success('Found playable fallback track!');
          await onReplaceRef.current(t.id, {
            video_id: alt.videoId,
            duration_sec: alt.seconds,
            thumbnail: alt.thumbnail,
          });
          return;
        }
      } catch {
        // fall through to skip
      }
    }

    toast.warning('Skipping unplayable track (YouTube embed restricted)', {
      description: t.title,
    });
    void crossfadeRef.current(t, 'skipped', 450);
  }, []);
  handleSlotErrorRef.current = handleSlotError;

  // Initialize Dual YouTube IFrame Players (A and B) strictly ONCE on mount
  useEffect(() => {
    let cancelled = false;
    const readyFlags: Record<SlotId, boolean> = { A: false, B: false };
    const slots = slotsRef.current;
    const observers: MutationObserver[] = [];
    const resizeTimers: ReturnType<typeof setTimeout>[] = [];

    const forceIframeFullSize = (iframe: HTMLIFrameElement | null | undefined) => {
      if (!iframe) return;
      if (iframe.hasAttribute('width')) iframe.removeAttribute('width');
      if (iframe.hasAttribute('height')) iframe.removeAttribute('height');
      const requiredStyles: Array<[string, string]> = [
        ['position', 'absolute'],
        ['inset', '0'],
        ['top', '0'],
        ['left', '0'],
        ['right', '0'],
        ['bottom', '0'],
        ['width', '100%'],
        ['height', '100%'],
        ['min-width', '100%'],
        ['min-height', '100%'],
        ['max-width', 'none'],
        ['max-height', 'none'],
        ['border', '0'],
        ['display', 'block'],
      ];
      for (const [prop, val] of requiredStyles) {
        if (
          iframe.style.getPropertyValue(prop) !== val ||
          iframe.style.getPropertyPriority(prop) !== 'important'
        ) {
          iframe.style.setProperty(prop, val, 'important');
        }
      }
    };

    const mountPlayer = (slotId: SlotId, container: HTMLDivElement) => {
      container.style.cssText =
        'position:absolute;inset:0;width:100%;height:100%;overflow:hidden;';
      const mountDiv = document.createElement('div');
      mountDiv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';
      container.innerHTML = '';
      container.appendChild(mountDiv);

      let applyingStyle = false;
      const applySafely = (iframe: HTMLIFrameElement | null | undefined) => {
        if (!iframe || applyingStyle) return;
        applyingStyle = true;
        try {
          forceIframeFullSize(iframe);
        } finally {
          applyingStyle = false;
        }
      };

      const observer = new MutationObserver(() => {
        if (cancelled) return;
        applySafely(container.querySelector('iframe'));
      });
      observer.observe(container, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['width', 'height', 'style'],
      });
      observers.push(observer);

      const player = new window.YT!.Player(mountDiv, {
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 0,
          controls: 1,
          modestbranding: 1,
          rel: 0,
          playsinline: 1,
          iv_load_policy: 3,
          origin: typeof window !== 'undefined' ? window.location.origin : '',
        },
        events: {
          onReady: (event) => {
            if (cancelled) return;
            const iframe = event.target.getIframe?.() ?? container.querySelector('iframe');
            applySafely(iframe);
            [100, 500, 1500].forEach((delay) => {
              const t = setTimeout(() => {
                if (!cancelled) applySafely(container.querySelector('iframe'));
              }, delay);
              resizeTimers.push(t);
            });
            slots[slotId].ready = true;
            readyFlags[slotId] = true;
            if (readyFlags.A && readyFlags.B) {
              setBothReady(true);
            }
          },
          onStateChange: (event) => {
            if (cancelled) return;
            applySafely(event.target.getIframe?.() ?? container.querySelector('iframe'));
            const YTState = window.YT?.PlayerState;
            if (!YTState) return;

            const isActive = slotId === activeSlotRef.current;

            // Completely ignore standby deck state changes so it never interferes with the active deck
            if (!isActive) return;

            if (event.data === YTState.PLAYING) {
              finalizePendingOutgoingRef.current(slotId);
              setIsPlaying(true);
              setIsBuffering(false);
              try {
                emitPlaybackRef.current(true, event.target.getCurrentTime() || 0);
              } catch {
                emitPlaybackRef.current(true, 0);
              }
            } else if (event.data === YTState.PAUSED) {
              setIsPlaying(false);
              setIsBuffering(false);
              if (Date.now() >= crossfadingUntilRef.current) {
                try {
                  emitPlaybackRef.current(false, event.target.getCurrentTime() || 0);
                } catch {
                  emitPlaybackRef.current(false, 0);
                }
              }
            } else if (event.data === YTState.BUFFERING) {
              setIsBuffering(true);
            } else if (event.data === YTState.ENDED) {
              const t = trackRef.current;
              if (t && unlockedRef.current) {
                void crossfadeRef.current(t, 'played', 800);
              } else {
                emitPlaybackRef.current(false, 0);
              }
            }
          },
          onError: (event) => {
            void handleSlotErrorRef.current(slotId, event.data);
          },
        },
      });

      slots[slotId].player = player;
      applySafely(player.getIframe?.() ?? container.querySelector('iframe'));
    };

    void loadYouTubeIframeAPI().then(() => {
      if (cancelled || !window.YT) return;
      if (containerARef.current && !slots.A.player) {
        mountPlayer('A', containerARef.current);
      }
      if (containerBRef.current && !slots.B.player) {
        mountPlayer('B', containerBRef.current);
      }
    });

    return () => {
      cancelled = true;
      observers.forEach((obs) => obs.disconnect());
      resizeTimers.forEach((t) => clearTimeout(t));
      clearSlotFadeRef.current('A');
      clearSlotFadeRef.current('B');
      if (cleanupTimerRef.current) clearTimeout(cleanupTimerRef.current);
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
      (['A', 'B'] as SlotId[]).forEach((id) => {
        try {
          slots[id].player?.destroy();
        } catch {
          // ignore
        }
        slots[id] = createEmptySlot();
      });
    };
  }, []);

  // Load currentTrack into active slot only when track ID / video ID actually changes
  // (OR skip reload seamlessly if dual-crossfade already loaded it!)
  const currentTrackId = currentTrack?.id ?? null;
  const currentTrackVideoId = currentTrack?.video_id ?? null;

  // Reset per-track Play Full toggle and cached duration whenever the track changes
  useEffect(() => {
    playFullRef.current = false;
    setPlayFullCurrent(false);
    setTrackDuration(0);
  }, [currentTrackId]);

  // Background-fetch real heatmap points whenever currentTrack lacks them
  useEffect(() => {
    if (!currentTrackVideoId) return;
    if (heatmapPreview && heatmapPreview.length > 0) return;
    if (fetchedHeatmaps[currentTrackVideoId]?.length) return;
    if (heatmapFetchAttemptedRef.current.has(currentTrackVideoId)) return;

    heatmapFetchAttemptedRef.current.add(currentTrackVideoId);
    let cancelled = false;
    const durationSec = trackRef.current?.duration_sec || 0;

    void fetch('/api/heatmap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ videoId: currentTrackVideoId, durationSec }),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        if (Array.isArray(data.markers_preview) && data.markers_preview.length > 0) {
          setFetchedHeatmaps((prev) => ({
            ...prev,
            [currentTrackVideoId]: data.markers_preview as number[],
          }));
        }
      })
      .catch(() => {
        // Keep synthetic fallback heatmap bar on failure
      });

    return () => {
      cancelled = true;
    };
  }, [currentTrackVideoId, heatmapPreview, fetchedHeatmaps]);

  useEffect(() => {
    const activeTrack = trackRef.current;
    if (!bothReady || !unlocked || !activeTrack) return;

    const loadKey = `${activeTrack.id}:${activeTrack.video_id}`;
    const activeId = activeSlotRef.current;
    const standbyId = otherSlot(activeId);
    const active = slotsRef.current[activeId];
    const standby = slotsRef.current[standbyId];

    // Already playing seamlessly from dual crossfade!
    if (
      active.loadedKey === loadKey ||
      (pendingCommittedKeyRef.current === activeTrack.video_id &&
        active.videoId === activeTrack.video_id)
    ) {
      active.loadedKey = loadKey;
      active.queueItem = activeTrack;
      active.targetKind = 'queue';
      pendingCommittedKeyRef.current = null;
      return;
    }

    // Host clicked "Play Now" on the track that was ALREADY cued/preloaded in standby!
    if (standby.ready && standby.player && standby.loadedKey === loadKey) {
      const startAt = bestPartRef.current ? activeTrack.start_sec : 0;
      activeSlotRef.current = standbyId;
      pendingOutgoingSlotRef.current = activeId;
      setCurrentTime(startAt);
      fadingOutTrackRef.current = null;

      standby.isPreloading = false;
      standby.bufferedReady = false;
      standby.queueItem = activeTrack;
      standby.targetKind = 'queue';
      preloadedItemIdRef.current = null;
      preloadedVideoIdRef.current = null;

      // Fade outgoing smoothly without pausing until incoming emits PLAYING
      if (active.player) {
        fadeSlotVolume(activeId, masterVolRef.current, 0, 1200);
      }

      try {
        if (!mutedRef.current) {
          standby.player.unMute();
          standby.player.setVolume(0);
        } else {
          standby.player.mute();
        }
        standby.player.loadVideoById({
          videoId: activeTrack.video_id,
          startSeconds: startAt,
        });
        standby.player.playVideo();
        fadeSlotVolume(standbyId, 0, masterVolRef.current, 700);
      } catch {
        // ignore
      }
      return;
    }

    // Standard cold load into active slot
    if (!active.player) return;
    const startAt = bestPartRef.current ? activeTrack.start_sec : 0;
    active.loadedKey = loadKey;
    active.videoId = activeTrack.video_id;
    active.startSec = startAt;
    active.targetKind = 'queue';
    active.queueItem = activeTrack;
    active.recommendation = null;
    fadingOutTrackRef.current = null;
    setCurrentTime(startAt);
    setFadingState('in');

    try {
      if (!mutedRef.current) {
        active.player.unMute();
        active.player.setVolume(0);
      } else {
        active.player.mute();
      }
      active.player.loadVideoById({
        videoId: activeTrack.video_id,
        startSeconds: startAt,
      });
      active.player.playVideo();
      fadeSlotVolume(activeId, 0, masterVolRef.current, 1500, () => {
        setFadingState('none');
      });
    } catch {
      setFadingState('none');
    }
  }, [bothReady, unlocked, currentTrackId, currentTrackVideoId, fadeSlotVolume]);

  // Watch live #1 queued item & Auto-DJ target closely:
  // Only ever touches the INACTIVE standby deck — never stops/pauses/loads the active deck.
  useEffect(() => {
    const activeTrack = trackRef.current;
    if (!bothReady || !unlocked || !activeTrack) return;
    if (Date.now() < crossfadingUntilRef.current) return;

    const target = getDesiredStandbyTarget();
    const expectedItemId = target?.queueItem?.id ?? null;
    const expectedVideoId = target?.video_id ?? null;

    if (!target || (target.video_id === activeTrack.video_id && target.kind === 'autoplay')) {
      if (preloadedItemIdRef.current !== null || preloadedVideoIdRef.current !== null) {
        clearStandbyDeck();
      } else {
        setPreloadState('idle');
        setPreloadLabel(null);
      }
      return;
    }

    if (
      preloadedItemIdRef.current !== expectedItemId ||
      preloadedVideoIdRef.current !== expectedVideoId
    ) {
      clearStandbyDeck();
      cueStandbyTarget(target);
    }
  }, [
    bothReady,
    unlocked,
    currentTrackId,
    nextQueuedTrack?.id,
    nextQueuedTrack?.video_id,
    autoplayRecommendation?.video_id,
    autoDjEnabled,
    bestPartOnly,
    getDesiredStandbyTarget,
    clearStandbyDeck,
    cueStandbyTarget,
  ]);

  // 250ms Polling loop: progress bar + 15s standby pre-buffer + 3s dual crossfade trigger
  useEffect(() => {
    if (!bothReady) return;
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);

    pollIntervalRef.current = setInterval(() => {
      if (!unlockedRef.current) return;
      const t = trackRef.current;
      const active = slotsRef.current[activeSlotRef.current];
      const player = active.player;
      if (!player || !t) return;

      let ct = 0;
      let pState = -1;
      let dur = t.duration_sec;
      try {
        ct = player.getCurrentTime() || 0;
        pState = player.getPlayerState();
        const ytDur = player.getDuration();
        if (ytDur && ytDur > 0) dur = ytDur;
      } catch {
        return;
      }

      setCurrentTime(ct);
      if (dur > 0) setTrackDuration((prev) => (Math.abs(prev - dur) >= 1 ? dur : prev));

      const playingNow = pState === (window.YT?.PlayerState.PLAYING ?? 1);
      const playFullNow = playFullRef.current;
      const tickKey = `${playingNow ? 1 : 0}:${playFullNow ? 1 : 0}:${Math.floor(ct)}`;
      if (tickKey !== lastTickKeyRef.current) {
        lastTickKeyRef.current = tickKey;
        onPlaybackTickRef.current?.({
          is_playing: playingNow,
          current_time_sec: ct,
          play_full: playFullNow,
        });
      }
      if (!playingNow) return;

      const effectiveStartSec = bestPartRef.current ? t.start_sec : 0;
      const enforceClipEnd = bestPartRef.current && !playFullNow;
      const effectiveEndSec = enforceClipEnd
        ? Math.max(t.end_sec, effectiveStartSec + 5)
        : Math.max(t.duration_sec, effectiveStartSec + 5);
      const remaining = effectiveEndSec - ct;

      // Guard against transient 0s/initial buffer readings right after seek/load
      if (effectiveEndSec <= 5 || ct < effectiveStartSec - 1) return;

      // Early Auto-DJ fallback preload: if this is the LAST track in queue, queue next Auto-DJ track once!
      if (
        autoDjRef.current &&
        !nextQueuedRef.current &&
        remaining <= 18 &&
        prefetchedForTrackIdRef.current !== t.id
      ) {
        prefetchedForTrackIdRef.current = t.id;
        onRequestAutoplayPreloadRef.current?.(t.id);
      }

      // Pre-buffer standby silently in the last 15 seconds (or immediately for short clips)
      if (remaining <= 15 && remaining > 3) {
        triggerPrebuffer();
      }

      // Smooth simultaneous dual crossfade 3s before end_sec (Best Part Mode unless Play Full is active),
      // or immediate advance at effectiveEndSec - 0.5 if fade hasn't fired yet
      if (
        enforceClipEnd &&
        ct >= effectiveStartSec + 2 &&
        (ct >= effectiveEndSec - 3 || ct >= effectiveEndSec - 0.5) &&
        fadingOutTrackRef.current !== t.id &&
        Date.now() >= crossfadingUntilRef.current
      ) {
        fadingOutTrackRef.current = t.id;
        void crossfadeRef.current(t, 'played', ct >= effectiveEndSec - 0.5 ? 500 : 2800);
      }
    }, 250);

    return () => {
      if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    };
  }, [bothReady, triggerPrebuffer]);

  // Lightweight 3.5s playback heartbeat while playing so Attendees stay synced within <1s
  // Never seeks or touches playback state on the active player.
  useEffect(() => {
    if (!bothReady || !unlocked || !currentTrackId) return;
    if (!isPlaying) return;

    const hb = setInterval(() => {
      const player = slotsRef.current[activeSlotRef.current].player;
      if (!player) return;
      try {
        emitPlaybackRef.current(true, player.getCurrentTime() || 0);
      } catch {
        // ignore
      }
    }, 3500);

    return () => clearInterval(hb);
  }, [bothReady, unlocked, currentTrackId, isPlaying]);

  // Immediately sync Paused on fresh Host load (before Start Party Player is clicked)
  useEffect(() => {
    if (didInitialPauseSyncRef.current || unlocked || !roomCode || !hostPin) return;
    didInitialPauseSyncRef.current = true;
    void fetch(`/api/rooms/${roomCode}/playback`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-host-pin': hostPin,
      },
      body: JSON.stringify({
        is_playing: false,
        current_time_sec: 0,
        play_full: false,
        hostPin,
      }),
      keepalive: true,
    }).catch(() => {});
  }, [roomCode, hostPin, unlocked]);

  // Sync Paused immediately when Host reloads or closes the tab
  useEffect(() => {
    const sendUnloadPause = () => {
      const rc = roomCodeRef.current;
      const pin = hostPinRef.current;
      if (!rc || !pin) return;
      const payload = JSON.stringify({
        is_playing: false,
        current_time_sec: Math.max(0, Number(currentTimeRef.current) || 0),
        play_full: playFullRef.current,
        hostPin: pin,
      });
      const url = `/api/rooms/${rc}/playback`;
      let sent = false;
      try {
        if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
          sent = navigator.sendBeacon(
            url,
            new Blob([payload], { type: 'application/json' })
          );
        }
      } catch {
        sent = false;
      }
      if (!sent) {
        void fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-host-pin': pin,
          },
          body: payload,
          keepalive: true,
        }).catch(() => {});
      }
    };

    window.addEventListener('beforeunload', sendUnloadPause);
    window.addEventListener('pagehide', sendUnloadPause);
    return () => {
      window.removeEventListener('beforeunload', sendUnloadPause);
      window.removeEventListener('pagehide', sendUnloadPause);
      if (unlockedRef.current) {
        onPlaybackSyncRef.current?.({ is_playing: false, current_time_sec: 0 });
      }
    };
  }, []);

  const handleStartParty = async () => {
    setUnlocked(true);
    if (!currentTrack && hasQueuedTracks) {
      await onStartFromQueue();
    } else if (!currentTrack && !hasQueuedTracks && autoDjEnabled) {
      const committed = await onCommitAutoplay(null, 'played', autoplayRecommendation);
      if (committed) {
        toast.success(`Auto-DJ started: ${committed.title}`, {
          icon: <Sparkles className="h-4 w-4 text-violet-400" />,
        });
      }
    } else if (currentTrack && bothReady) {
      const activeId = activeSlotRef.current;
      const active = slotsRef.current[activeId];
      if (!active.player) return;
      const startAt = bestPartOnly ? currentTrack.start_sec : 0;
      active.loadedKey = `${currentTrack.id}:${currentTrack.video_id}`;
      active.videoId = currentTrack.video_id;
      active.startSec = startAt;
      active.queueItem = currentTrack;
      active.targetKind = 'queue';
      try {
        active.player.unMute();
        active.player.setVolume(0);
        active.player.loadVideoById({ videoId: currentTrack.video_id, startSeconds: startAt });
        active.player.playVideo();
        emitPlayback(true, startAt);
        setFadingState('in');
        fadeSlotVolume(activeId, 0, masterVolume, 1500, () => setFadingState('none'));
      } catch {
        // ignore
      }
    }
  };

  const togglePlayPause = () => {
    const player = slotsRef.current[activeSlotRef.current].player;
    if (!player || !currentTrack) return;
    if (!unlocked) {
      void handleStartParty();
      return;
    }
    let ct = currentTime;
    try {
      ct = player.getCurrentTime() || currentTime;
    } catch {
      // use state fallback
    }
    if (isPlaying) {
      player.pauseVideo();
      setIsPlaying(false);
      emitPlayback(false, ct);
    } else {
      player.playVideo();
      setIsPlaying(true);
      emitPlayback(true, ct);
    }
  };

  const handleReplay = () => {
    const activeId = activeSlotRef.current;
    const player = slotsRef.current[activeId].player;
    if (!player || !currentTrack) return;
    fadingOutTrackRef.current = null;
    const startAt = bestPartOnly ? currentTrack.start_sec : 0;
    player.seekTo(startAt, true);
    player.playVideo();
    emitPlayback(true, startAt);
    if (!muted) {
      fadeSlotVolume(activeId, 0, masterVolume, 850);
    }
  };

  const handleToggleMute = () => {
    const active = slotsRef.current[activeSlotRef.current].player;
    clearSlotFade('A');
    clearSlotFade('B');
    if (muted) {
      active?.unMute();
      active?.setVolume(masterVolume);
      setMuted(false);
    } else {
      active?.mute();
      slotsRef.current[otherSlot(activeSlotRef.current)].player?.mute();
      setMuted(true);
    }
  };

  const handleVolumeChange = (val: number) => {
    clearSlotFade('A');
    clearSlotFade('B');
    setMasterVolume(val);
    setMuted(val === 0);
    const active = slotsRef.current[activeSlotRef.current].player;
    if (active) {
      if (val === 0) active.mute();
      else {
        active.unMute();
        active.setVolume(val);
      }
    }
  };

  const effectiveDuration =
    currentTrack?.duration_sec && currentTrack.duration_sec > 0
      ? currentTrack.duration_sec
      : trackDuration > 0
      ? trackDuration
      : 1;
  const clipStart = bestPartOnly && currentTrack ? currentTrack.start_sec : 0;
  const clipEnd =
    playFullCurrent || !bestPartOnly
      ? Math.max(effectiveDuration, clipStart + 5)
      : Math.max(currentTrack?.end_sec || 0, clipStart + 5);
  const clipLength = Math.max(1, clipEnd - clipStart);
  const clipElapsed = Math.max(0, Math.min(clipLength, currentTime - clipStart));
  const progressPct = Math.min(100, (clipElapsed / clipLength) * 100);
  const activeHeatmap =
    heatmapPreview && heatmapPreview.length > 0
      ? heatmapPreview
      : currentTrack && fetchedHeatmaps[currentTrack.video_id]?.length
      ? fetchedHeatmaps[currentTrack.video_id]
      : currentTrack
      ? buildFallbackHeatmap(
          currentTrack.start_sec,
          currentTrack.end_sec,
          currentTrack.duration_sec
        )
      : [];

  return (
    <div className="glass-panel flex flex-col overflow-hidden rounded-3xl shadow-glass">
      {/* Dual Video Stage (Both players stay mounted; crossfade via opacity) */}
      <div className="relative w-full aspect-video overflow-hidden rounded-xl bg-black">
        <div
          className={cn(
            'vibedrop-deck absolute inset-0 w-full h-full transition-opacity duration-[900ms] ease-in-out',
            visualSlot === 'A' ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none z-0'
          )}
        >
          <div ref={containerARef} className="absolute inset-0 w-full h-full" />
        </div>
        <div
          className={cn(
            'vibedrop-deck absolute inset-0 w-full h-full transition-opacity duration-[900ms] ease-in-out',
            visualSlot === 'B' ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none z-0'
          )}
        >
          <div ref={containerBRef} className="absolute inset-0 w-full h-full" />
        </div>

        {/* Empty State Overlay */}
        {!currentTrack && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-gradient-to-br from-night-950 via-night-900 to-violet-950/60 p-4 sm:p-6 text-center">
            <div className="mb-2.5 sm:mb-4 flex h-11 w-11 sm:h-16 sm:w-16 items-center justify-center rounded-2xl border border-white/10 bg-white/5 shadow-glow-violet">
              <Music className="h-5 w-5 sm:h-8 sm:w-8 text-amber-400" />
            </div>
            <h3 className="text-base sm:text-xl font-bold text-white">Deck is Ready</h3>
            <p className="mt-1 sm:mt-1.5 max-w-sm text-xs sm:text-sm text-slate-400">
              {hasQueuedTracks
                ? 'Tracks are waiting in the queue. Hit Start to drop the first chorus!'
                : autoDjEnabled
                ? 'Share the QR code or hit Start to let Auto-DJ drop an instant party banger!'
                : 'Share the QR code or search on the right to add the first party banger.'}
            </p>
            {(hasQueuedTracks || autoDjEnabled) && (
              <button
                type="button"
                onClick={handleStartParty}
                disabled={!bothReady || (autoplayLoading && !hasQueuedTracks)}
                className="mt-3 sm:mt-5 inline-flex min-h-[42px] items-center gap-2 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 px-5 sm:px-6 py-2.5 sm:py-3 text-xs sm:text-sm font-extrabold text-night-950 shadow-glow hover:brightness-110 transition active:scale-95 disabled:opacity-60"
              >
                {!bothReady || (autoplayLoading && !hasQueuedTracks) ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Warming Decks...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" />
                    {hasQueuedTracks ? 'Start Party Player' : 'Start Auto-DJ'}
                  </>
                )}
              </button>
            )}
          </div>
        )}

        {/* Browser Autoplay Unlock Overlay */}
        {currentTrack && !unlocked && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/80 backdrop-blur-md p-3.5 sm:p-6 text-center">
            {currentTrack.thumbnail && (
              <img
                src={currentTrack.thumbnail}
                alt={currentTrack.title}
                className="absolute inset-0 h-full w-full object-cover opacity-25 blur-sm"
              />
            )}
            <div className="relative z-10 flex flex-col items-center max-w-full">
              <div className="mb-2 sm:mb-3 inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 sm:px-3 py-0.5 sm:py-1 text-[10px] sm:text-xs font-bold uppercase tracking-wider text-amber-300">
                <Sparkles className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
                Up First on Deck
              </div>
              <h3 className="max-w-md text-sm sm:text-lg lg:text-xl font-bold text-white line-clamp-2 px-2">
                {currentTrack.title}
              </h3>
              <button
                type="button"
                onClick={handleStartParty}
                disabled={!bothReady}
                className="mt-3 sm:mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-orange-500 px-5 sm:px-7 py-2.5 sm:py-3.5 text-sm sm:text-base font-extrabold text-night-950 shadow-glow transition hover:scale-105 hover:brightness-110 active:scale-95 disabled:opacity-60"
              >
                {bothReady ? (
                  <>
                    <Play className="h-4 w-4 sm:h-5 sm:w-5 fill-current" />
                    Start Party Player
                  </>
                ) : (
                  <>
                    <Loader2 className="h-4 w-4 sm:h-5 sm:w-5 animate-spin" />
                    Loading Dual Decks...
                  </>
                )}
              </button>
              <p className="mt-2 sm:mt-3 hidden min-[380px]:block text-[11px] sm:text-xs text-slate-300/80">
                Tap once to enable zero-lag dual-deck preloading &amp; smooth crossfades.
              </p>
            </div>
          </div>
        )}

        {/* Active Fade Status Pill */}
        {unlocked && fadingState !== 'none' && (
          <div className="pointer-events-none absolute left-3 top-3 z-10 rounded-full border border-amber-400/30 bg-black/75 px-3 py-1 font-mono text-[11px] font-semibold text-amber-300 backdrop-blur-md">
            {fadingState === 'in' ? 'Fade In ▲' : 'Dual Crossfade ⇄'}
          </div>
        )}

        {/* Preload Deck Pill */}
        {unlocked && preloadState !== 'idle' && fadingState === 'none' && (
          <div className="pointer-events-none absolute right-3 top-3 z-10 inline-flex max-w-[200px] items-center gap-1.5 rounded-full border border-white/15 bg-black/75 px-2.5 py-1 text-[10px] font-semibold text-slate-200 backdrop-blur-md">
            <Zap
              className={cn(
                'h-3 w-3 shrink-0',
                preloadState === 'ready'
                  ? 'text-emerald-400'
                  : preloadState === 'buffering'
                  ? 'text-amber-400 animate-pulse'
                  : 'text-violet-400'
              )}
            />
            <span className="truncate">
              {preloadState === 'ready'
                ? 'Next Preloaded'
                : preloadState === 'buffering'
                ? 'Pre-buffering...'
                : preloadLabel || 'Standby Cued'}
            </span>
          </div>
        )}
      </div>

      {/* Now Playing Info + Heatmap Progress */}
      <div className="p-3.5 sm:p-5 space-y-3.5 sm:space-y-4">
        {currentTrack ? (
          <>
            <div className="flex flex-wrap items-start justify-between gap-2.5 sm:gap-3">
              <div className="min-w-0 flex-1">
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-emerald-300 border border-emerald-500/30">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Deck {visualSlot} Live
                  </span>

                  {currentTrack.added_by === 'Auto-DJ' && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/40 bg-violet-500/20 px-2.5 py-0.5 text-[11px] font-bold text-violet-200">
                      <Sparkles className="h-3 w-3" />
                      Auto-DJ Pick
                    </span>
                  )}

                  {bestPartOnly ? (
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold border',
                        currentTrack.has_heatmap
                          ? 'border-amber-400/35 bg-amber-500/15 text-amber-300'
                          : 'border-violet-400/35 bg-violet-500/15 text-violet-300'
                      )}
                    >
                      <Flame className="h-3 w-3" />
                      {currentTrack.has_heatmap ? 'Most Replayed:' : 'Smart Clip:'}{' '}
                      <span className="font-mono">
                        {formatTime(currentTrack.start_sec)} – {formatTime(currentTrack.end_sec)}
                      </span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/30 bg-cyan-500/15 px-2.5 py-0.5 text-[11px] font-bold text-cyan-200">
                      Full Song Mode
                    </span>
                  )}
                </div>
                <h2 className="truncate text-lg sm:text-xl font-extrabold text-white">
                  {currentTrack.title}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {currentTrack.author || 'Unknown Artist'} • Added by{' '}
                  <span className="text-slate-200 font-medium">{currentTrack.added_by}</span>
                  {!nextQueuedTrack && autoDjEnabled && autoplayRecommendation && (
                    <span className="text-violet-300/90">
                      {' '}
                      • Next Auto-DJ: <strong className="font-medium">{autoplayRecommendation.title}</strong>
                    </span>
                  )}
                </p>
              </div>

              <button
                type="button"
                onClick={() => onEditTimestamps(currentTrack)}
                className="shrink-0 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-white/10 hover:text-white transition"
              >
                <Scissors className="h-3.5 w-3.5 text-amber-400" />
                Edit Clip
              </button>
            </div>

            {/* Heatmap Waveform Mini Visualization (always rendered for Deck A & Deck B consistency) */}
            <div className="space-y-1">
              <div className="flex h-9 items-end gap-[2px] rounded-xl bg-night-950/70 px-2 py-1.5 border border-white/[0.06]">
                {activeHeatmap.map((val, idx) => {
                  const barRatio = idx / activeHeatmap.length;
                  const startRatio = currentTrack.start_sec / Math.max(1, currentTrack.duration_sec);
                  const endRatio = currentTrack.end_sec / Math.max(1, currentTrack.duration_sec);
                  const inClip = barRatio >= startRatio && barRatio <= endRatio;
                  return (
                    <div
                      key={idx}
                      style={{ height: `${Math.max(14, val * 100)}%` }}
                      className={cn(
                        'flex-1 rounded-full transition-colors',
                        inClip ? 'bg-gradient-to-t from-orange-500 to-amber-300' : 'bg-white/15'
                      )}
                    />
                  );
                })}
              </div>
              <div className="flex justify-between font-mono text-[10px] text-slate-500 px-1">
                <span>0:00</span>
                <span className="text-amber-300/90">YouTube Most Replayed Heatmap</span>
                <span>{formatTime(currentTrack.duration_sec)}</span>
              </div>
            </div>

            {/* Clip Progress Bar */}
            <div className="space-y-1.5">
              <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 via-orange-500 to-amber-400 transition-all duration-200 ease-linear"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex items-center justify-between font-mono text-xs text-slate-400">
                <span>
                  {formatTime(currentTime)}{' '}
                  <span className="text-slate-600">/ clip {formatTime(clipElapsed)}</span>
                </span>
                <span>
                  {bestPartOnly || playFullCurrent
                    ? `Ends at ${formatTime(clipEnd)}`
                    : formatTime(effectiveDuration)}
                </span>
              </div>
            </div>

            {/* Playback Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={togglePlayPause}
                  className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 text-night-950 shadow-glow hover:brightness-110 active:scale-95 transition"
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                >
                  {isBuffering ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : isPlaying ? (
                    <Pause className="h-5 w-5 fill-current" />
                  ) : (
                    <Play className="h-5 w-5 fill-current ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleReplay}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl border border-white/10 bg-white/5 px-3.5 text-xs font-semibold text-slate-200 hover:bg-white/10 hover:text-white transition"
                  title="Replay from clip start"
                >
                  <RotateCcw className="h-4 w-4" />
                  Replay
                </button>

                <button
                  type="button"
                  onClick={() => void crossfadeRef.current(currentTrack, 'skipped', 650)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl border border-white/10 bg-white/5 px-4 text-xs font-bold text-white hover:bg-white/15 active:scale-95 transition"
                >
                  <SkipForward className="h-4 w-4 text-amber-400" />
                  Skip
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const next = !playFullRef.current;
                    playFullRef.current = next;
                    setPlayFullCurrent(next);
                    if (next) fadingOutTrackRef.current = null;
                    let liveCt = currentTimeRef.current;
                    try {
                      const player = slotsRef.current[activeSlotRef.current].player;
                      if (player) liveCt = player.getCurrentTime() || liveCt;
                    } catch {
                      // use currentTimeRef fallback
                    }
                    emitPlayback(isPlayingRef.current, liveCt, next);
                  }}
                  aria-pressed={playFullCurrent}
                  title="Play current track until its full YouTube ending"
                  className={cn(
                    'inline-flex min-h-[44px] items-center gap-1.5 rounded-2xl border px-3.5 text-xs font-bold transition active:scale-95',
                    playFullCurrent
                      ? 'border-amber-400/50 bg-gradient-to-r from-amber-500/25 to-violet-500/25 text-amber-200 shadow-glow'
                      : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 hover:text-white'
                  )}
                >
                  <Music className={cn('h-4 w-4', playFullCurrent ? 'text-amber-300' : 'text-violet-300')} />
                  Play Full
                </button>
              </div>

              <div className="flex w-full sm:w-auto items-center gap-2.5 rounded-2xl border border-white/[0.08] bg-night-950/60 px-3 py-1.5 sm:py-2 min-h-[44px]">
                <button
                  type="button"
                  onClick={handleToggleMute}
                  className="flex min-h-[32px] min-w-[32px] items-center justify-center text-slate-300 hover:text-white transition"
                  aria-label={muted ? 'Unmute' : 'Mute'}
                >
                  {muted || masterVolume === 0 ? (
                    <VolumeX className="h-4 w-4 text-rose-400" />
                  ) : (
                    <Volume2 className="h-4 w-4 text-amber-400" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={muted ? 0 : masterVolume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  aria-label="Master Volume"
                  className="h-1.5 flex-1 sm:w-24 cursor-pointer accent-amber-400"
                />
              </div>
            </div>
          </>
        ) : (
          <div className="flex items-center justify-between text-sm text-slate-400">
            <span>
              {autoDjEnabled
                ? 'Auto-DJ standby ready — never stops in silence.'
                : 'Nothing playing yet — Auto-DJ standing by.'}
            </span>
            <span className="font-mono text-xs text-slate-500">
              {bestPartOnly ? 'Best Part Mode ON' : 'Full Song Mode'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
