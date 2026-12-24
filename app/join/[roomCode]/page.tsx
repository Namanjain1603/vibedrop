'use client';

import { use, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Flame,
  ListMusic,
  Loader2,
  Pause,
  PauseCircle,
  ShieldAlert,
  Sparkles,
  ThumbsUp,
  UserRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { BrandLogo } from '@/components/BrandLogo';
import { SearchAutocomplete } from '@/components/SearchAutocomplete';
import { useRoomRealtime } from '@/components/useRoomRealtime';
import {
  cn,
  formatTime,
  getGuestName,
  getUpvotedItemIds,
  setGuestName,
  setUpvotedItemId,
} from '@/lib/utils';

export default function GuestJoinPage({
  params,
}: {
  params: Promise<{ roomCode: string }>;
}) {
  const { roomCode } = use(params);
  const { room, items, loading, error, connected, refresh } = useRoomRealtime(roomCode);

  const [upvotedIds, setUpvotedIds] = useState<Set<string>>(new Set());
  const [guestName, setGuestNameState] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [localTimeSec, setLocalTimeSec] = useState(0);

  useEffect(() => {
    setUpvotedIds(getUpvotedItemIds(roomCode));
    setGuestNameState(getGuestName());
  }, [roomCode]);

  const currentTrack = useMemo(
    () => items.find((i) => i.status === 'playing') || null,
    [items]
  );

  const playbackState = room?.playback_state;
  const isActivelyPlaying = Boolean(currentTrack && playbackState?.is_playing);
  const isPlayFull = Boolean(playbackState?.play_full);

  // Shared Host/Join formula for effectiveStart and effectiveEnd
  const effectiveStart =
    room?.best_part_only && currentTrack ? currentTrack.start_sec : 0;
  const effectiveEnd = currentTrack
    ? isPlayFull || !room?.best_part_only
      ? Math.max(currentTrack.duration_sec, effectiveStart + 5)
      : Math.max(currentTrack.end_sec, effectiveStart + 5)
    : 0;

  // Re-sync local ticker immediately whenever Host sends a heartbeat/event or track changes;
  // advance smoothly by 1s ONLY while is_playing === true and freeze immediately when paused.
  useEffect(() => {
    if (!currentTrack) {
      setLocalTimeSec(0);
      return;
    }
    const pb = playbackState || {
      is_playing: false,
      current_time_sec: 0,
      play_full: false,
      updated_at: 0,
    };
    const hasHostStarted = pb.updated_at > 0;
    const syncedTime = hasHostStarted ? pb.current_time_sec : effectiveStart;
    setLocalTimeSec(Math.max(effectiveStart, Math.min(effectiveEnd, syncedTime)));

    if (!pb.is_playing) return;

    const ticker = setInterval(() => {
      setLocalTimeSec((prev) => Math.min(effectiveEnd, prev + 1));
    }, 1000);
    return () => clearInterval(ticker);
  }, [
    currentTrack?.id,
    playbackState?.is_playing,
    playbackState?.current_time_sec,
    playbackState?.updated_at,
    playbackState?.play_full,
    effectiveStart,
    effectiveEnd,
    isActivelyPlaying,
  ]);

  const queuedItems = useMemo(
    () => items.filter((i) => i.status === 'queued'),
    [items]
  );

  const activeVideoIds = useMemo(
    () =>
      new Set(
        items
          .filter((i) => i.status === 'queued' || i.status === 'playing')
          .map((i) => i.video_id)
      ),
    [items]
  );

  const handleToggleUpvote = async (itemId: string) => {
    const alreadyUpvoted = upvotedIds.has(itemId);
    const action = alreadyUpvoted ? 'unupvote' : 'upvote';

    // Optimistic local toggle
    const nextSet = new Set(upvotedIds);
    if (alreadyUpvoted) nextSet.delete(itemId);
    else nextSet.add(itemId);
    setUpvotedIds(nextSet);
    setUpvotedItemId(roomCode, itemId, !alreadyUpvoted);

    try {
      const res = await fetch(`/api/queue/${itemId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomCode, action }),
      });
      if (!res.ok) {
        // revert
        const revert = new Set(nextSet);
        if (alreadyUpvoted) revert.add(itemId);
        else revert.delete(itemId);
        setUpvotedIds(revert);
        setUpvotedItemId(roomCode, itemId, alreadyUpvoted);
        toast.error('Could not update vote');
        return;
      }
      await refresh();
    } catch {
      toast.error('Network error while voting');
    }
  };

  const saveName = (e: React.FormEvent) => {
    e.preventDefault();
    setGuestName(guestName);
    setEditingName(false);
    toast.success(guestName.trim() ? `Signed as "${guestName.trim()}"` : 'Reset to Guest');
  };

  if (loading) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 p-4">
        <Loader2 className="h-8 w-8 animate-spin text-amber-400" />
        <p className="text-sm text-slate-400">Connecting to party {roomCode}...</p>
      </div>
    );
  }

  if (error || !room) {
    return (
      <div className="flex min-h-[100dvh] flex-col items-center justify-center p-4 sm:p-6 text-center">
        <div className="glass-panel w-full max-w-sm rounded-3xl p-6 sm:p-7">
          <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-rose-400" />
          <h1 className="text-xl font-bold text-white">Room Not Found</h1>
          <p className="mt-2 text-sm text-slate-400">
            {error || `We couldn't find party room ${roomCode}. Check the code on the host screen.`}
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 px-6 py-3 text-sm font-bold text-night-950"
          >
            Try Another Code
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] pb-[max(3.5rem,env(safe-area-inset-bottom))] overflow-x-clip">
      {/* Compact Sticky Header + Now Playing Mini-Bar */}
      <div className="sticky top-0 z-[60] border-b border-white/[0.08] bg-night-950/90 backdrop-blur-xl pt-[env(safe-area-inset-top)]">
        <div className="mx-auto max-w-xl px-3 sm:px-4 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href="/" className="shrink-0">
              <BrandLogo size="sm" />
            </Link>
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setEditingName((v) => !v)}
                className="inline-flex min-h-[36px] max-w-[110px] sm:max-w-[140px] items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-white/10"
              >
                <UserRound className="h-3 w-3 shrink-0 text-violet-300" />
                <span className="truncate">{guestName.trim() || 'Guest'}</span>
              </button>
              <span className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 font-mono text-xs font-bold text-amber-300 tabular-nums">
                <span
                  className={cn(
                    'h-1.5 w-1.5 shrink-0 rounded-full',
                    connected ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                  )}
                />
                {roomCode}
              </span>
            </div>
          </div>

          {/* Optional Name Editor */}
          {editingName && (
            <form onSubmit={saveName} className="mt-2.5 flex items-center gap-2">
              <input
                type="text"
                maxLength={24}
                value={guestName}
                onChange={(e) => setGuestNameState(e.target.value)}
                placeholder="Your nickname (optional)"
                className="flex-1 rounded-xl border border-white/15 bg-night-900 px-3 py-1.5 text-xs text-white focus:border-violet-400 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-xl bg-violet-500 px-3 py-1.5 text-xs font-bold text-white"
              >
                Save
              </button>
            </form>
          )}

          {/* Now Playing Mini-Bar with Real-Time Host Playback Sync */}
          {currentTrack ? (
            (() => {
              const clipStart = effectiveStart;
              const clipEnd = effectiveEnd;
              const clipLen = Math.max(1, clipEnd - clipStart);
              const pb = room.playback_state || {
                is_playing: false,
                current_time_sec: 0,
                play_full: false,
                updated_at: 0,
              };
              const hasHostStarted = pb.updated_at > 0;
              const isPlayingNow = Boolean(pb.is_playing);
              const clampedTimeSec = Math.max(clipStart, Math.min(clipEnd, localTimeSec));
              const progressPct = Math.min(100, ((clampedTimeSec - clipStart) / clipLen) * 100);

              const statusLabel = isPlayingNow
                ? currentTrack.added_by === 'Auto-DJ'
                  ? 'Auto-DJ'
                  : 'Now Playing'
                : hasHostStarted
                ? 'Paused by Host'
                : 'Waiting for Host';

              return (
                <div
                  className={cn(
                    'mt-2.5 overflow-hidden rounded-2xl border transition-colors',
                    isPlayingNow
                      ? 'border-white/[0.1] bg-gradient-to-r from-amber-500/10 via-white/[0.04] to-violet-500/10'
                      : 'border-white/[0.08] bg-white/[0.03]'
                  )}
                >
                  <div className="flex items-center gap-3 p-2">
                    <div className="relative h-10 w-14 shrink-0 overflow-hidden rounded-lg bg-black">
                      <img
                        src={
                          currentTrack.thumbnail ||
                          `https://i.ytimg.com/vi/${currentTrack.video_id}/hqdefault.jpg`
                        }
                        alt={currentTrack.title}
                        className={cn('h-full w-full object-cover', !isPlayingNow && 'opacity-55')}
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/35">
                        {isPlayingNow ? (
                          <div className="flex items-end gap-[2px] h-3.5">
                            <span className="w-[2.5px] h-full bg-amber-400 rounded-full origin-bottom animate-eq-1" />
                            <span className="w-[2.5px] h-full bg-amber-400 rounded-full origin-bottom animate-eq-2" />
                            <span className="w-[2.5px] h-full bg-amber-400 rounded-full origin-bottom animate-eq-3" />
                          </div>
                        ) : (
                          <Pause className="h-3.5 w-3.5 text-amber-200/90 fill-current" />
                        )}
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider',
                              isPlayingNow
                                ? currentTrack.added_by === 'Auto-DJ'
                                  ? 'text-violet-300'
                                  : 'text-emerald-400'
                                : 'text-amber-300/80'
                            )}
                          >
                            {isPlayingNow && (
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                            )}
                            {statusLabel}
                          </span>
                          {room.best_part_only && !isPlayFull && (
                            <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-amber-300/85">
                              <Flame className="h-2.5 w-2.5" />
                              {formatTime(clipStart)}–{formatTime(clipEnd)}
                            </span>
                          )}
                          {isPlayFull && (
                            <span className="inline-flex items-center gap-0.5 font-mono text-[10px] text-violet-300/90">
                              Play Full
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[10px] text-slate-400">
                          {formatTime(clampedTimeSec)} / {formatTime(clipEnd)}
                        </span>
                      </div>
                      <p className="truncate text-xs font-bold text-white">{currentTrack.title}</p>
                    </div>
                  </div>
                  <div className="h-1 w-full bg-white/10">
                    <div
                      className={cn(
                        'h-full transition-all duration-200 ease-linear',
                        isPlayingNow
                          ? 'bg-gradient-to-r from-violet-500 via-orange-500 to-amber-400'
                          : 'bg-amber-400/45'
                      )}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="mt-2.5 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-1.5 text-center text-[11px] font-medium text-slate-400">
              Waiting for Host to start...
            </div>
          )}
        </div>
      </div>

      {/* Main Mobile-First Content */}
      <main className="relative z-10 mx-auto max-w-xl px-3 sm:px-4 pt-3.5 sm:pt-4 space-y-4 sm:space-y-5 overflow-visible">
        {/* Paused Banner */}
        {room.is_paused && (
          <div className="relative z-10 flex items-center gap-2.5 rounded-2xl border border-rose-500/35 bg-rose-500/15 px-3.5 sm:px-4 py-3 text-xs sm:text-sm font-semibold text-rose-200">
            <PauseCircle className="h-5 w-5 shrink-0 text-rose-400" />
            <span>Host has paused new song requests right now.</span>
          </div>
        )}

        {/* Search Section — Elevated Stacking Context so dropdown always floats above Up Next */}
        <section className="glass-panel relative z-40 overflow-visible rounded-3xl p-3 sm:p-4 shadow-glass">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-1.5">
            <h1 className="text-sm font-extrabold text-white">Drop a Song</h1>
            <span className="text-[11px] text-amber-300/90 inline-flex items-center gap-1">
              <Flame className="h-3 w-3 shrink-0" />
              Auto-detects best part
            </span>
          </div>

          <SearchAutocomplete
            roomCode={roomCode}
            isPaused={room.is_paused}
            activeVideoIds={activeVideoIds}
            onSongAdded={() => void refresh()}
            placeholder="Song, artist, movie, or lyrics..."
          />
        </section>

        {/* Live Up Next Queue — Lower Stacking Context */}
        <section className="relative z-10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1">
            <div className="flex items-center gap-2 min-w-0">
              <ListMusic className="h-4 w-4 shrink-0 text-amber-400" />
              {(() => {
                const hasCountdownTarget = Boolean(currentTrack && queuedItems.length > 0);
                if (!hasCountdownTarget || !currentTrack) {
                  return <h2 className="text-base font-extrabold text-white shrink-0">Up Next</h2>;
                }
                const pb = room.playback_state || {
                  is_playing: false,
                  current_time_sec: 0,
                  play_full: false,
                  updated_at: 0,
                };
                const clampedTimeSec = Math.max(
                  effectiveStart,
                  Math.min(effectiveEnd, localTimeSec)
                );
                const remainingSec = Math.max(0, Math.ceil(effectiveEnd - clampedTimeSec));

                return pb.is_playing ? (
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
            <span className="text-[11px] text-slate-500 shrink-0">Tap thumbs up to hype a track</span>
          </div>

          {queuedItems.length === 0 ? (
            <div className="glass-card rounded-3xl py-10 px-4 text-center">
              <p className="text-sm font-semibold text-slate-300">Nothing queued yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Search above and tap <strong className="text-amber-300">+ Add</strong> to put your
                track next!
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {queuedItems.map((item, idx) => {
                const isUpvoted = upvotedIds.has(item.id);
                return (
                  <div
                    key={item.id}
                    className="glass-card flex items-center gap-2 sm:gap-3 rounded-2xl p-2 sm:p-2.5 min-w-0"
                  >
                    <div className="relative h-11 w-14 sm:h-12 sm:w-16 shrink-0 overflow-hidden rounded-xl bg-night-950">
                      <img
                        src={
                          item.thumbnail ||
                          `https://i.ytimg.com/vi/${item.video_id}/hqdefault.jpg`
                        }
                        alt={item.title}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                      <span className="absolute left-1 top-1 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                        #{idx + 1}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs sm:text-sm font-semibold text-white">{item.title}</p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400">
                        <span
                          className={cn(
                            'inline-flex items-center gap-0.5 font-mono font-semibold tabular-nums',
                            item.has_heatmap ? 'text-amber-300' : 'text-violet-300'
                          )}
                        >
                          <Flame className="h-3 w-3 shrink-0" />
                          {formatTime(item.start_sec)}–{formatTime(item.end_sec)}
                        </span>
                        <span className="inline-flex items-center gap-1 truncate min-w-0">
                          {item.added_by === 'Auto-DJ' ? (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-violet-500/20 px-1.5 py-0.5 text-[10px] font-bold text-violet-300">
                              <Sparkles className="h-2.5 w-2.5" />
                              Auto-DJ
                            </span>
                          ) : (
                            <span className="truncate">by {item.added_by}</span>
                          )}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleToggleUpvote(item.id)}
                      className={cn(
                        'shrink-0 inline-flex flex-col items-center justify-center rounded-xl border px-2.5 sm:px-3 py-1.5 sm:py-2 min-h-[44px] min-w-[46px] sm:min-w-[50px] transition active:scale-95',
                        isUpvoted
                          ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                      )}
                      aria-label={isUpvoted ? 'Remove upvote' : 'Upvote song'}
                    >
                      <ThumbsUp
                        className={cn('h-4 w-4', isUpvoted && 'fill-current')}
                      />
                      <span className="font-mono text-[11px] font-bold mt-0.5">
                        {item.upvotes}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
