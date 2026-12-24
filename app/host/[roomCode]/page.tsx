'use client';

import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Flame,
  Globe2,
  History,
  KeyRound,
  ListMusic,
  Loader2,
  Menu,
  PauseCircle,
  PlayCircle,
  QrCode,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { BrandLogo } from '@/components/BrandLogo';
import { AutoDJPlayer } from '@/components/AutoDJPlayer';
import {
  AutoDJVibeModal,
  type AutoDJPrefs,
  getAutoDJPrefsKey,
} from '@/components/AutoDJVibeModal';
import { HostQueueList } from '@/components/HostQueueList';
import { QRCodeModal } from '@/components/QRCodeModal';
import { SearchAutocomplete } from '@/components/SearchAutocomplete';
import { TimestampEditorModal } from '@/components/TimestampEditorModal';
import { useRoomRealtime } from '@/components/useRoomRealtime';
import type { QueueItem } from '@/types';
import type { AutoplayRecommendation } from '@/lib/youtube-autoplay';
import { cn, formatTime, getStoredHostPin, storeHostPin } from '@/lib/utils';

function HostDashboardContent({ roomCode }: { roomCode: string }) {
  const searchParams = useSearchParams();

  const { room, items, heatmapPreviews, mode, loading, error, connected, refresh } =
    useRoomRealtime(roomCode);

  const [hostPin, setHostPin] = useState<string | null>(null);
  const [pinVerified, setPinVerified] = useState<boolean>(false);
  const [pinChecking, setPinChecking] = useState<boolean>(true);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const [qrOpen, setQrOpen] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<QueueItem | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const [autoDjEnabled, setAutoDjEnabled] = useState<boolean>(true);
  const [autoDjPrefs, setAutoDjPrefs] = useState<AutoDJPrefs | null>(null);
  const [hasSavedAutoDjPrefs, setHasSavedAutoDjPrefs] = useState<boolean>(false);
  const [vibeModalOpen, setVibeModalOpen] = useState<boolean>(false);
  const [livePlayback, setLivePlayback] = useState<{
    is_playing: boolean;
    current_time_sec: number;
    play_full?: boolean;
  }>({ is_playing: false, current_time_sec: 0, play_full: false });
  const [autoplayRecommendation, setAutoplayRecommendation] =
    useState<AutoplayRecommendation | null>(null);
  const [autoplayLoading, setAutoplayLoading] = useState(false);
  const [autoplaySeedKey, setAutoplaySeedKey] = useState<string | null>(null);
  const [excludedAutoplayIds, setExcludedAutoplayIds] = useState<string[]>([]);
  const prefetchedForTrackIdRef = useRef<string | null>(null);

  // Close mobile header menu automatically when a modal opens
  useEffect(() => {
    if (qrOpen || vibeModalOpen || editingItem) {
      setMobileMenuOpen(false);
    }
  }, [qrOpen, vibeModalOpen, editingItem]);

  // Close mobile header menu when clicking/tapping outside the header
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [mobileMenuOpen]);

  // Restore Auto-DJ preference & Vibe/Language selection per room (default: ON)
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(`vibedrop_autodj_${roomCode}`);
      if (saved === 'false') setAutoDjEnabled(false);
      else setAutoDjEnabled(true);
    } catch {
      setAutoDjEnabled(true);
    }

    try {
      const rawPrefs = window.localStorage.getItem(getAutoDJPrefsKey(roomCode));
      if (rawPrefs) {
        const parsed = JSON.parse(rawPrefs) as Partial<AutoDJPrefs>;
        const hasLanguages = Array.isArray(parsed.languages) && parsed.languages.length > 0;
        const hasOccasions = Array.isArray(parsed.occasions) && parsed.occasions.length > 0;
        if (hasLanguages || hasOccasions) {
          setAutoDjPrefs({
            mode: parsed.mode === 'occasion' ? 'occasion' : 'language',
            languages: Array.isArray(parsed.languages) ? parsed.languages : [],
            moodsByLanguage: parsed.moodsByLanguage || {},
            occasions: Array.isArray(parsed.occasions) ? parsed.occasions : [],
            occasionLanguages: Array.isArray(parsed.occasionLanguages)
              ? parsed.occasionLanguages
              : [],
          });
          setHasSavedAutoDjPrefs(true);
          return;
        }
      }
    } catch {
      // ignore storage errors
    }
    setAutoDjPrefs(null);
    setHasSavedAutoDjPrefs(false);
  }, [roomCode]);

  const handleToggleAutoDj = () => {
    const next = !autoDjEnabled;
    setAutoDjEnabled(next);
    try {
      window.localStorage.setItem(`vibedrop_autodj_${roomCode}`, String(next));
    } catch {
      // ignore storage errors
    }
    toast.info(
      next
        ? 'Auto-DJ Mode ON (auto-plays similar tracks when queue is empty)'
        : 'Auto-DJ Mode OFF (stops when queue finishes)'
    );
    if (!next) {
      setAutoplayRecommendation(null);
      setAutoplaySeedKey(null);
      prefetchedForTrackIdRef.current = null;
    } else {
      prefetchedForTrackIdRef.current = null;
      if (!hasSavedAutoDjPrefs) {
        setVibeModalOpen(true);
      }
    }
  };

  const handleSaveAutoDjPrefs = (prefs: AutoDJPrefs) => {
    setAutoDjPrefs(prefs);
    setHasSavedAutoDjPrefs(true);
    setVibeModalOpen(false);
    setAutoplayRecommendation(null);
    setAutoplaySeedKey(null);
    prefetchedForTrackIdRef.current = null;
    try {
      window.localStorage.setItem(getAutoDJPrefsKey(roomCode), JSON.stringify(prefs));
    } catch {
      // ignore storage errors
    }
    if (prefs.mode === 'occasion' && prefs.occasions && prefs.occasions.length > 0) {
      const langSuffix =
        prefs.occasionLanguages && prefs.occasionLanguages.length > 0
          ? ` • ${prefs.occasionLanguages.join(', ')}`
          : '';
      toast.success(`Auto-DJ occasion saved (${prefs.occasions.join(', ')}${langSuffix})`);
    } else {
      toast.success(`Auto-DJ vibe saved (${prefs.languages.join(', ')})`);
    }
  };

  // Verify PIN from URL query or localStorage/sessionStorage
  useEffect(() => {
    let active = true;
    const verify = async (candidate: string) => {
      try {
        const res = await fetch(`/api/rooms/${roomCode}/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hostPin: candidate }),
        });
        if (!active) return;
        if (res.ok) {
          storeHostPin(roomCode, candidate);
          setHostPin(candidate);
          setPinVerified(true);
          setPinError(null);
        } else {
          setPinVerified(false);
        }
      } catch {
        if (active) setPinVerified(false);
      } finally {
        if (active) setPinChecking(false);
      }
    };

    const urlPin = searchParams.get('pin')?.trim();
    const storedPin = getStoredHostPin(roomCode);
    const candidate = urlPin || storedPin;

    if (candidate) {
      void verify(candidate);
    } else {
      setPinChecking(false);
      setPinVerified(false);
    }

    return () => {
      active = false;
    };
  }, [roomCode, searchParams]);

  const handleManualPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pinInput.trim();
    if (!trimmed) return;
    setPinChecking(true);
    setPinError(null);
    try {
      const res = await fetch(`/api/rooms/${roomCode}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hostPin: trimmed }),
      });
      if (!res.ok) {
        setPinError('Incorrect Host PIN. Please try again.');
        setPinVerified(false);
        return;
      }
      storeHostPin(roomCode, trimmed);
      setHostPin(trimmed);
      setPinVerified(true);
      toast.success('Host DJ booth unlocked!');
    } catch {
      setPinError('Network error while verifying PIN.');
    } finally {
      setPinChecking(false);
    }
  };

  const currentTrack = useMemo(
    () => items.find((i) => i.status === 'playing') || null,
    [items]
  );

  const queuedItems = useMemo(
    () => items.filter((i) => i.status === 'queued'),
    [items]
  );

  const historyItems = useMemo(
    () => items.filter((i) => i.status === 'played' || i.status === 'skipped').slice(0, 20),
    [items]
  );

  const activeVideoIds = useMemo(
    () => new Set(items.filter((i) => i.status === 'queued' || i.status === 'playing').map((i) => i.video_id)),
    [items]
  );

  const hostHeaders = useMemo(
    () => ({
      'Content-Type': 'application/json',
      ...(hostPin ? { 'x-host-pin': hostPin } : {}),
    }),
    [hostPin]
  );

  // Preload Auto-DJ song straight into queue_items as 'queued' whenever current song is the
  // last item in the queue! That guarantees the Dual-Deck standby player buffers it early and
  // executes the EXACT same zero-lag crossfade + deck swap as manual queue transitions.
  const triggerAutoplayPreload = useCallback(
    async (forTrackId: string) => {
      if (!pinVerified || !hostPin || !autoDjEnabled) return;
      if (prefetchedForTrackIdRef.current === forTrackId) return;
      prefetchedForTrackIdRef.current = forTrackId;
      setAutoplayLoading(true);

      try {
        const res = await fetch('/api/queue/autoplay', {
          method: 'POST',
          headers: hostHeaders,
          body: JSON.stringify({
            roomCode,
            preloadOnly: true,
            excludeVideoIds: excludedAutoplayIds,
            prefs: autoDjPrefs,
          }),
        });
        if (res.ok) {
          await refresh();
        }
      } catch {
        // allow retry on next track change or commit fallback
      } finally {
        setAutoplayLoading(false);
      }
    },
    [
      pinVerified,
      hostPin,
      autoDjEnabled,
      hostHeaders,
      roomCode,
      excludedAutoplayIds,
      autoDjPrefs,
      refresh,
    ]
  );

  // Automatically pre-queue the next Auto-DJ banger as soon as the current song is the last track
  useEffect(() => {
    if (!pinVerified || !hostPin || !autoDjEnabled) return;
    if (queuedItems.length > 0) {
      // Guest or Auto-DJ already queued the next track!
      if (autoplayRecommendation) {
        setAutoplayRecommendation(null);
        setAutoplaySeedKey(null);
      }
      return;
    }

    if (!currentTrack) {
      // Nothing playing yet: fetch a recommendation for the empty-deck preview button only
      const seedKey = `empty:${excludedAutoplayIds.length}`;
      if (autoplaySeedKey === seedKey || autoplayLoading) return;
      let cancelled = false;
      setAutoplaySeedKey(seedKey);
      void fetch('/api/queue/autoplay', {
        method: 'POST',
        headers: hostHeaders,
        body: JSON.stringify({
          roomCode,
          action: 'recommend',
          excludeVideoIds: excludedAutoplayIds,
          prefs: autoDjPrefs,
        }),
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!cancelled && d?.recommendation) setAutoplayRecommendation(d.recommendation);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }

    // Active song IS the last song in the queue -> pre-queue Auto-DJ right away!
    void triggerAutoplayPreload(currentTrack.id);
  }, [
    pinVerified,
    hostPin,
    autoDjEnabled,
    queuedItems.length,
    currentTrack,
    excludedAutoplayIds,
    autoDjPrefs,
    autoplaySeedKey,
    autoplayLoading,
    autoplayRecommendation,
    hostHeaders,
    roomCode,
    triggerAutoplayPreload,
  ]);

  const handlePlaybackTick = useCallback(
    (state: { is_playing: boolean; current_time_sec: number; play_full?: boolean }) => {
      setLivePlayback((prev) =>
        prev.is_playing === state.is_playing &&
        Boolean(prev.play_full) === Boolean(state.play_full) &&
        Math.floor(prev.current_time_sec) === Math.floor(state.current_time_sec)
          ? prev
          : state
      );
    },
    []
  );

  // Immediate Host -> Attendee real-time playback sync (play, pause, seek, heartbeat, play_full)
  const handlePlaybackSync = useCallback(
    (state: { is_playing: boolean; current_time_sec: number; play_full?: boolean }) => {
      if (!hostPin) return;
      void fetch(`/api/rooms/${roomCode}/playback`, {
        method: 'POST',
        headers: hostHeaders,
        body: JSON.stringify(state),
        keepalive: !state.is_playing,
      }).catch(() => {});
    },
    [hostPin, hostHeaders, roomCode]
  );

  const handleTogglePaused = async () => {
    if (!room || !hostPin) return;
    setBusyAction('pause');
    try {
      const next = !room.is_paused;
      const res = await fetch(`/api/rooms/${roomCode}`, {
        method: 'PATCH',
        headers: hostHeaders,
        body: JSON.stringify({ is_paused: next }),
      });
      if (!res.ok) {
        toast.error('Failed to toggle request status');
        return;
      }
      toast.info(next ? 'Guest requests paused' : 'Guest requests reopened');
      await refresh();
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleBestPart = async () => {
    if (!room || !hostPin) return;
    setBusyAction('mode');
    try {
      const next = !room.best_part_only;
      const res = await fetch(`/api/rooms/${roomCode}`, {
        method: 'PATCH',
        headers: hostHeaders,
        body: JSON.stringify({ best_part_only: next }),
      });
      if (!res.ok) {
        toast.error('Failed to update playback mode');
        return;
      }
      toast.success(
        next ? 'Best Part Mode ON (Heatmap clips)' : 'Full Song Mode ON (Plays full tracks)'
      );
      await refresh();
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearQueue = async () => {
    if (!hostPin || queuedItems.length === 0) return;
    if (!window.confirm(`Clear all ${queuedItems.length} queued songs? (Current song keeps playing)`)) {
      return;
    }
    setBusyAction('clear');
    try {
      const res = await fetch('/api/queue/clear', {
        method: 'POST',
        headers: hostHeaders,
        body: JSON.stringify({ roomCode, includePlaying: false }),
      });
      if (!res.ok) {
        toast.error('Failed to clear queue');
        return;
      }
      toast.success('Queue cleared');
      await refresh();
    } finally {
      setBusyAction(null);
    }
  };

  const handleAdvanceNext = async (
    currentItemId: string,
    finishStatus: 'played' | 'skipped'
  ) => {
    const res = await fetch('/api/queue/next', {
      method: 'POST',
      headers: hostHeaders,
      body: JSON.stringify({
        roomCode,
        currentItemId,
        finishStatus,
        autoplay: autoDjEnabled,
      }),
    });
    if (!res.ok) {
      toast.error('Could not advance to next track');
      return;
    }
    await refresh();
  };

  const handleCommitAutoplay = async (
    currentItemId: string | null,
    finishStatus: 'played' | 'skipped',
    recommendation: AutoplayRecommendation | null
  ): Promise<QueueItem | null> => {
    const res = await fetch('/api/queue/autoplay', {
      method: 'POST',
      headers: hostHeaders,
      body: JSON.stringify({
        roomCode,
        action: 'commit',
        currentItemId,
        finishStatus,
        recommendation,
        prefs: autoDjPrefs,
      }),
    });
    if (!res.ok) {
      toast.error('Auto-DJ could not pick a recommendation');
      return null;
    }
    const data = await res.json();
    setAutoplayRecommendation(null);
    setAutoplaySeedKey(null);
    await refresh();
    return (data.next as QueueItem) || null;
  };

  const handleInvalidateAutoplay = (failedVideoId: string) => {
    setExcludedAutoplayIds((prev) =>
      prev.includes(failedVideoId) ? prev : [...prev.slice(-15), failedVideoId]
    );
    setAutoplayRecommendation(null);
    setAutoplaySeedKey(null);
  };

  const handleStartFromQueue = async () => {
    const res = await fetch('/api/queue/next', {
      method: 'POST',
      headers: hostHeaders,
      body: JSON.stringify({ roomCode, finishStatus: 'played' }),
    });
    if (res.ok) await refresh();
  };

  const handlePlayNow = async (itemId: string) => {
    const res = await fetch(`/api/queue/${itemId}`, {
      method: 'PATCH',
      headers: hostHeaders,
      body: JSON.stringify({ roomCode, action: 'play_now' }),
    });
    if (!res.ok) {
      toast.error('Could not start track');
      return;
    }
    toast.success('Dropping track now!');
    await refresh();
  };

  const handleDelete = async (itemId: string) => {
    const res = await fetch(`/api/queue/${itemId}?roomCode=${roomCode}`, {
      method: 'DELETE',
      headers: hostHeaders,
    });
    if (!res.ok) {
      toast.error('Could not remove track');
      return;
    }
    toast.info('Song removed from queue');
    await refresh();
  };

  const handleReorder = async (orderedIds: string[]) => {
    const res = await fetch('/api/queue/reorder', {
      method: 'POST',
      headers: hostHeaders,
      body: JSON.stringify({ roomCode, orderedIds }),
    });
    if (!res.ok) {
      toast.error('Failed to reorder queue');
      return;
    }
    await refresh();
  };

  const handleSaveClip = async (itemId: string, startSec: number, endSec: number) => {
    const res = await fetch(`/api/queue/${itemId}`, {
      method: 'PATCH',
      headers: hostHeaders,
      body: JSON.stringify({
        roomCode,
        action: 'update_clip',
        start_sec: startSec,
        end_sec: endSec,
      }),
    });
    if (!res.ok) {
      toast.error('Failed to update clip timestamps');
      return;
    }
    toast.success(`Clip updated to ${formatTime(startSec)} – ${formatTime(endSec)}`);
    await refresh();
  };

  const handleFallbackVideoReplaced = async (
    itemId: string,
    replacement: { video_id: string; duration_sec: number; thumbnail: string }
  ) => {
    const res = await fetch(`/api/queue/${itemId}`, {
      method: 'PATCH',
      headers: hostHeaders,
      body: JSON.stringify({
        roomCode,
        action: 'replace_video',
        ...replacement,
      }),
    });
    if (res.ok) await refresh();
  };

  if (loading || pinChecking) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
        <p className="text-sm text-slate-400">Warming up DJ booth {roomCode}...</p>
      </div>
    );
  }

  if (error || !room) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center p-4 sm:p-6 text-center">
        <div className="glass-panel w-full max-w-md rounded-3xl p-6 sm:p-8">
          <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-rose-400" />
          <h1 className="text-xl font-bold text-white">Party Room Not Found</h1>
          <p className="mt-2 text-sm text-slate-400">
            {error || `Room ${roomCode} does not exist or may have expired after a server restart.`}
          </p>
          <Link
            href="/"
            className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 px-6 py-3 text-sm font-bold text-night-950"
          >
            Back to Home
          </Link>
        </div>
      </div>
    );
  }

  if (!pinVerified || !hostPin) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center p-3 sm:p-4">
        <div className="glass-panel w-full max-w-md rounded-3xl p-5 sm:p-7 text-center shadow-2xl">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-500/20 text-violet-300">
            <KeyRound className="h-6 w-6" />
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-white">Host PIN Required</h1>
          <p className="mt-1.5 text-sm text-slate-400">
            Enter the 4-digit Host PIN for room{' '}
            <span className="font-mono font-bold text-amber-300">{roomCode}</span> to unlock DJ
            controls.
          </p>
          <form onSubmit={handleManualPinSubmit} className="mt-6 space-y-3">
            <input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="••••"
              className="min-h-[48px] w-full rounded-2xl border border-white/15 bg-night-950/80 px-4 py-3 text-center font-mono text-2xl tracking-[0.4em] text-white focus:border-amber-400 focus:outline-none"
            />
            {pinError && <p className="text-xs text-rose-400">{pinError}</p>}
            <button
              type="submit"
              className="min-h-[46px] w-full rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 py-3 text-sm font-bold text-night-950 hover:brightness-110 transition"
            >
              Unlock DJ Booth
            </button>
          </form>
          <Link
            href={`/join/${roomCode}`}
            className="mt-4 inline-block text-xs text-slate-400 hover:text-white underline"
          >
            Just a guest? Join the queue instead
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] flex flex-col overflow-x-clip">
      {/* Top Control Bar */}
      <header
        ref={headerRef}
        className="sticky top-0 z-[60] border-b border-white/[0.08] bg-night-950/90 backdrop-blur-xl pt-[env(safe-area-inset-top)]"
      >
        <div className="mx-auto flex max-w-[1800px] flex-nowrap md:flex-wrap items-center justify-between gap-2 sm:gap-3 px-3 py-2.5 sm:px-5 sm:py-3 lg:px-6">
          <div className="flex flex-nowrap md:flex-wrap items-center gap-2 sm:gap-3 min-w-0">
            <Link href="/" className="hover:opacity-90 transition shrink-0">
              <BrandLogo size="sm" />
            </Link>

            <button
              type="button"
              onClick={() => setQrOpen(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 sm:gap-2 rounded-2xl border border-amber-400/35 bg-amber-500/10 px-2.5 sm:px-3.5 py-1.5 hover:bg-amber-500/20 transition shrink-0"
              title="Click to show QR Code"
            >
              <span className="hidden min-[380px]:inline text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-amber-300/80">
                Room
              </span>
              <span className="font-mono text-sm sm:text-lg font-extrabold tracking-[0.12em] sm:tracking-[0.18em] text-amber-300 tabular-nums">
                {roomCode}
              </span>
              <QrCode className="h-4 w-4 text-amber-300 shrink-0" />
            </button>

            <div className="hidden lg:inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-slate-300">
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  connected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                )}
              />
              {connected ? (mode === 'supabase' ? 'Supabase Live' : 'Local Live Sync') : 'Reconnecting'}
            </div>
          </div>

          {/* Mobile Hamburger Button */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileMenuOpen}
            className={cn(
              'md:hidden inline-flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border transition',
              mobileMenuOpen
                ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
                : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 hover:text-white'
            )}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>

          {/* Desktop Inline Controls (Unchanged) */}
          <div className="hidden md:flex flex-wrap items-center gap-2">
            {/* Best Part Mode Toggle */}
            <button
              type="button"
              disabled={busyAction === 'mode'}
              onClick={handleToggleBestPart}
              className={cn(
                'inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-bold transition whitespace-nowrap',
                room.best_part_only
                  ? 'border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
              )}
            >
              <Flame className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden min-[380px]:inline">
                {room.best_part_only ? 'Best Part Only' : 'Full Song Mode'}
              </span>
              <span className="min-[380px]:hidden">
                {room.best_part_only ? 'Best' : 'Full'}
              </span>
            </button>

            {/* Auto-DJ Fallback Toggle (When Queue Empty) */}
            <button
              type="button"
              onClick={handleToggleAutoDj}
              title="Auto-play recommended songs when queue runs empty"
              className={cn(
                'inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-bold transition whitespace-nowrap',
                autoDjEnabled
                  ? 'border-violet-400/45 bg-violet-500/20 text-violet-200 hover:bg-violet-500/30'
                  : 'border-white/10 bg-white/5 text-slate-400 hover:bg-white/10 hover:text-slate-200'
              )}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Auto-DJ</span>
              <span>{autoDjEnabled ? 'ON' : 'OFF'}</span>
            </button>

            {/* Vibe / Languages Settings Button */}
            <button
              type="button"
              onClick={() => setVibeModalOpen(true)}
              title="Choose Auto-DJ languages and moods"
              className={cn(
                'inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-semibold transition whitespace-nowrap',
                hasSavedAutoDjPrefs
                  ? 'border-amber-400/35 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
              )}
            >
              <Globe2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Vibe / Languages</span>
              <span className="sm:hidden">Vibe</span>
            </button>

            {/* Pause Guest Requests Toggle */}
            <button
              type="button"
              disabled={busyAction === 'pause'}
              onClick={handleTogglePaused}
              className={cn(
                'inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-bold transition whitespace-nowrap',
                room.is_paused
                  ? 'border-rose-400/40 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                  : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
              )}
            >
              {room.is_paused ? (
                <>
                  <PlayCircle className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden min-[440px]:inline">Requests Paused</span>
                  <span className="min-[440px]:hidden">Paused</span>
                </>
              ) : (
                <>
                  <PauseCircle className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden min-[440px]:inline">Pause Requests</span>
                  <span className="min-[440px]:hidden">Pause</span>
                </>
              )}
            </button>

            {/* Show / Hide Host PIN Toggle (Hidden by default) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowPin((prev) => !prev)}
                className={cn(
                  'inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-semibold transition whitespace-nowrap',
                  showPin
                    ? 'border-violet-400/45 bg-violet-500/20 text-violet-100'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                )}
                title={showPin ? 'Hide Host PIN' : 'Show Host PIN'}
                aria-expanded={showPin}
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                {showPin ? (
                  <>
                    <span className="font-mono font-bold tracking-widest text-violet-100 tabular-nums">
                      {hostPin}
                    </span>
                    <EyeOff className="h-3.5 w-3.5 shrink-0 text-violet-300/80" />
                  </>
                ) : (
                  <>
                    <span className="hidden sm:inline">Show PIN</span>
                    <Eye className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  </>
                )}
              </button>
            </div>

            {/* Clear Queue Button */}
            <button
              type="button"
              disabled={busyAction === 'clear' || queuedItems.length === 0}
              onClick={handleClearQueue}
              className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-xl border border-rose-500/25 bg-rose-500/10 px-2.5 sm:px-3 py-2 text-[11px] sm:text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-35 transition whitespace-nowrap"
              title="Clear queued songs"
              aria-label="Clear Queue"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Clear Queue</span>
            </button>
          </div>
        </div>

        {/* Mobile Slide-Down Controls Panel */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-white/[0.08] bg-night-950/95 backdrop-blur-xl px-3 py-3 shadow-2xl">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busyAction === 'mode'}
                onClick={handleToggleBestPart}
                className={cn(
                  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition whitespace-nowrap',
                  room.best_part_only
                    ? 'border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                )}
              >
                <Flame className="h-3.5 w-3.5 shrink-0" />
                <span>{room.best_part_only ? 'Best Part Only' : 'Full Song Mode'}</span>
              </button>

              <button
                type="button"
                onClick={handleToggleAutoDj}
                className={cn(
                  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition whitespace-nowrap',
                  autoDjEnabled
                    ? 'border-violet-400/45 bg-violet-500/20 text-violet-200 hover:bg-violet-500/30'
                    : 'border-white/10 bg-white/5 text-slate-400 hover:bg-white/10 hover:text-slate-200'
                )}
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>Auto-DJ {autoDjEnabled ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setVibeModalOpen(true);
                }}
                className={cn(
                  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition whitespace-nowrap',
                  hasSavedAutoDjPrefs
                    ? 'border-amber-400/35 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                )}
              >
                <Globe2 className="h-3.5 w-3.5 shrink-0" />
                <span>Vibe / Languages</span>
              </button>

              <button
                type="button"
                disabled={busyAction === 'pause'}
                onClick={handleTogglePaused}
                className={cn(
                  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition whitespace-nowrap',
                  room.is_paused
                    ? 'border-rose-400/40 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                    : 'border-white/10 bg-white/5 text-slate-200 hover:bg-white/10'
                )}
              >
                {room.is_paused ? (
                  <>
                    <PlayCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>Resume</span>
                  </>
                ) : (
                  <>
                    <PauseCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>Pause</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => setShowPin((prev) => !prev)}
                className={cn(
                  'inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold transition whitespace-nowrap',
                  showPin
                    ? 'border-violet-400/45 bg-violet-500/20 text-violet-100'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                )}
                aria-expanded={showPin}
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                {showPin ? (
                  <>
                    <span className="font-mono font-bold tracking-widest text-violet-100 tabular-nums">
                      {hostPin}
                    </span>
                    <EyeOff className="h-3.5 w-3.5 shrink-0 text-violet-300/80" />
                  </>
                ) : (
                  <>
                    <span>Show PIN</span>
                    <Eye className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={busyAction === 'clear' || queuedItems.length === 0}
                onClick={handleClearQueue}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-35 transition whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span>Clear Queue</span>
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Main Split-Screen Host Dashboard */}
      <main className="relative z-10 mx-auto flex flex-col lg:grid w-full max-w-[1800px] flex-1 gap-4 sm:gap-5 lg:gap-6 p-3 sm:p-5 lg:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] lg:grid-cols-12 overflow-visible">
        {/* LEFT PANEL: Dual-Deck Auto-DJ Player */}
        <section className="relative z-10 lg:col-span-7 flex flex-col gap-4">
          <AutoDJPlayer
            currentTrack={currentTrack}
            nextQueuedTrack={queuedItems[0] || null}
            autoplayRecommendation={autoplayRecommendation}
            autoplayLoading={autoplayLoading}
            autoDjEnabled={autoDjEnabled}
            bestPartOnly={room.best_part_only}
            heatmapPreview={currentTrack ? heatmapPreviews[currentTrack.video_id] : undefined}
            roomCode={roomCode}
            hostPin={hostPin}
            onAdvanceNext={handleAdvanceNext}
            onCommitAutoplay={handleCommitAutoplay}
            onInvalidateAutoplay={handleInvalidateAutoplay}
            onRequestAutoplayPreload={(id) => void triggerAutoplayPreload(id)}
            onPlaybackSync={handlePlaybackSync}
            onPlaybackTick={handlePlaybackTick}
            onEditTimestamps={(item) => setEditingItem(item)}
            onFallbackVideoReplaced={handleFallbackVideoReplaced}
            hasQueuedTracks={queuedItems.length > 0}
            onStartFromQueue={handleStartFromQueue}
          />
        </section>

        {/* RIGHT PANEL: Inline Search + Live Queue */}
        <section className="relative z-20 lg:col-span-5 flex flex-col gap-4 min-w-0 overflow-visible">
          {/* Quick Inline Host Add — Elevated stacking context so dropdown always sits above Queue */}
          <div className="glass-panel relative z-40 overflow-visible rounded-3xl p-4">
            <p className="mb-2.5 text-xs font-bold uppercase tracking-[0.15em] text-amber-400">
              Quick Add Track (Host Bypasses Cooldown)
            </p>
            <SearchAutocomplete
              roomCode={roomCode}
              isPaused={room.is_paused}
              isHost
              hostPin={hostPin}
              activeVideoIds={activeVideoIds}
              onSongAdded={() => void refresh()}
              placeholder="Search to drop a song right into the queue..."
              compact
            />
          </div>

          {/* Live Up Next Queue — Lower stacking context */}
          <div className="glass-panel relative z-10 flex flex-1 flex-col rounded-3xl p-4 sm:p-5 min-h-[340px]">
            <div className="mb-3.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ListMusic className="h-4 w-4 shrink-0 text-amber-400" />
                {(() => {
                  const hasCountdownTarget = Boolean(
                    currentTrack && (queuedItems.length > 0 || autoDjEnabled)
                  );
                  if (!hasCountdownTarget || !currentTrack) {
                    return <h2 className="text-base font-extrabold text-white shrink-0">Up Next</h2>;
                  }
                  const effectiveStart = room.best_part_only ? currentTrack.start_sec : 0;
                  const effectiveEndSec =
                    livePlayback.play_full || !room.best_part_only
                      ? Math.max(currentTrack.duration_sec, effectiveStart + 5)
                      : Math.max(currentTrack.end_sec, effectiveStart + 5);
                  const baseTime =
                    livePlayback.current_time_sec > 0
                      ? livePlayback.current_time_sec
                      : effectiveStart;
                  const remainingSec = Math.max(0, Math.ceil(effectiveEndSec - baseTime));

                  return livePlayback.is_playing ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-3 py-0.5 font-mono text-xs font-bold tabular-nums whitespace-nowrap text-amber-200">
                      {`Up Next in ${formatTime(remainingSec)}`}
                    </span>
                  ) : (
                    <>
                      <h2 className="text-base font-extrabold text-white shrink-0">Up Next</h2>
                      <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 font-mono text-[11px] font-bold tabular-nums whitespace-nowrap text-slate-400">
                        Paused
                      </span>
                    </>
                  );
                })()}
              </div>
              <span className="text-[11px] text-slate-400 shrink-0">Drag handle to reorder</span>
            </div>

            <div className="flex-1 overflow-y-auto pr-1 lg:max-h-[58vh]">
              <HostQueueList
                items={queuedItems}
                onReorder={handleReorder}
                onPlayNow={handlePlayNow}
                onDelete={handleDelete}
                onEditClip={(item) => setEditingItem(item)}
              />
            </div>

            {/* Recently Played / Skipped Collapsible */}
            {historyItems.length > 0 && (
              <div className="mt-4 border-t border-white/[0.08] pt-3">
                <button
                  type="button"
                  onClick={() => setShowHistory((s) => !s)}
                  className="flex w-full items-center justify-between text-xs font-semibold text-slate-400 hover:text-white transition"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5" />
                    Recently Played ({historyItems.length})
                  </span>
                  {showHistory ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                </button>

                {showHistory && (
                  <div className="mt-2.5 max-h-44 space-y-1.5 overflow-y-auto pr-1">
                    {historyItems.map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center justify-between gap-2 rounded-xl bg-white/[0.025] px-3 py-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-slate-300">{h.title}</p>
                          <p className="text-[10px] text-slate-500">
                            {h.status === 'skipped' ? 'Skipped' : 'Played'} • Added by {h.added_by}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handlePlayNow(h.id)}
                          className="shrink-0 rounded-lg border border-white/10 px-2 py-1 text-[10px] font-semibold text-slate-300 hover:bg-white/10 hover:text-white"
                        >
                          Replay
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Host Pro-Tip Banner — always anchored at the very bottom */}
        <div className="order-last lg:col-span-12 glass-card flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3 text-xs text-slate-400">
          <span>
            <strong className="text-slate-200">Host DJ Tip:</strong> Guests can join directly at{' '}
            <Link
              href={`/join/${roomCode}`}
              target="_blank"
              className="font-mono text-amber-300 underline hover:text-amber-200"
            >
              /join/{roomCode}
            </Link>
            . Drag tracks on the right to reorder on the fly.
          </span>
        </div>
      </main>

      <QRCodeModal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        roomCode={roomCode}
      />

      <TimestampEditorModal
        item={editingItem}
        onClose={() => setEditingItem(null)}
        onSave={handleSaveClip}
      />

      <AutoDJVibeModal
        open={vibeModalOpen}
        initialPrefs={autoDjPrefs}
        onClose={() => setVibeModalOpen(false)}
        onSave={handleSaveAutoDjPrefs}
      />
    </div>
  );
}

export default function HostDashboardPage({
  params,
}: {
  params: Promise<{ roomCode: string }>;
}) {
  const { roomCode } = use(params);
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
          <p className="text-sm text-slate-400">Loading DJ booth...</p>
        </div>
      }
    >
      <HostDashboardContent roomCode={roomCode} />
    </Suspense>
  );
}
