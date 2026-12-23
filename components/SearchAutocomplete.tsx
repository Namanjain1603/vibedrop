'use client';

import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Loader2,
  Music2,
  Plus,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { SearchResult } from '@/types';
import {
  cn,
  formatTime,
  getCooldownEnd,
  getGuestName,
  getOrCreateDeviceId,
  setCooldownEnd,
} from '@/lib/utils';

interface SearchAutocompleteProps {
  roomCode: string;
  isPaused: boolean;
  isHost?: boolean;
  hostPin?: string | null;
  activeVideoIds: Set<string>;
  onSongAdded?: () => void;
  placeholder?: string;
  compact?: boolean;
}

export function SearchAutocomplete({
  roomCode,
  isPaused,
  isHost = false,
  hostPin,
  activeVideoIds,
  onSongAdded,
  placeholder = 'Search song, artist, movie, or lyrics...',
  compact = false,
}: SearchAutocompleteProps) {
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [emptyMessage, setEmptyMessage] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState(0);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const skipNextSuggestRef = useRef(false);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPendingSuggestions = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (suggestAbortRef.current) {
      suggestAbortRef.current.abort();
      suggestAbortRef.current = null;
    }
  };

  const dismissSuggestions = () => {
    cancelPendingSuggestions();
    setShowSuggestions(false);
    setSuggestions([]);
  };

  // Sync cooldown countdown from localStorage
  useEffect(() => {
    if (isHost) {
      setCooldownLeft(0);
      return;
    }
    const tick = () => {
      const end = getCooldownEnd(roomCode);
      const remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setCooldownLeft(remaining);
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [roomCode, isHost]);

  // Close dropdown on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsFocused(false);
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Cleanup pending suggest requests on unmount
  useEffect(() => {
    return () => cancelPendingSuggestions();
  }, []);

  // 300ms debounced YouTube autocomplete
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      dismissSuggestions();
      return;
    }
    if (skipNextSuggestRef.current) {
      skipNextSuggestRef.current = false;
      return;
    }
    if (!isFocused) return;

    cancelPendingSuggestions();
    debounceTimerRef.current = setTimeout(async () => {
      const controller = new AbortController();
      suggestAbortRef.current = controller;
      try {
        const res = await fetch(`/api/autocomplete?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (controller.signal.aborted) return;
        if (Array.isArray(data.suggestions) && data.suggestions.length > 0) {
          setSuggestions(data.suggestions);
          setShowSuggestions(true);
        } else {
          setSuggestions([]);
          setShowSuggestions(false);
        }
      } catch {
        // aborted or non-fatal network error
      }
    }, 300);

    return () => {
      cancelPendingSuggestions();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, isFocused]);

  const executeSearch = async (searchTerm: string) => {
    const trimmed = searchTerm.trim();
    if (!trimmed) return;

    // Immediately close and cancel any pending autocomplete suggestions
    dismissSuggestions();
    setIsFocused(false);
    inputRef.current?.blur();

    setSearching(true);
    setHasSearched(true);
    setEmptyMessage(null);

    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`);
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Search failed. Try again.');
        return;
      }
      const nextResults = Array.isArray(data.results) ? data.results : [];
      setResults(nextResults);
      if (nextResults.length === 0) {
        setEmptyMessage(
          data.message || 'Only music tracks can be added to the party queue.'
        );
      }
    } catch {
      toast.error('Network error while searching songs.');
    } finally {
      setShowSuggestions(false);
      setSuggestions([]);
      setSearching(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeSearch(query);
  };

  const handleSelectSuggestion = (s: string) => {
    skipNextSuggestRef.current = true;
    setQuery(s);
    dismissSuggestions();
    void executeSearch(s);
  };

  const handleClear = () => {
    setQuery('');
    dismissSuggestions();
    setResults([]);
    setEmptyMessage(null);
    setHasSearched(false);
    inputRef.current?.focus();
  };

  const handleAdd = async (track: SearchResult) => {
    if (!isHost && isPaused) {
      toast.error('Host has paused new song requests.');
      return;
    }
    if (!isHost && cooldownLeft > 0) {
      toast.warning(`Cooldown active! Wait ${formatTime(cooldownLeft)}.`);
      return;
    }
    if (activeVideoIds.has(track.videoId)) {
      toast.warning('That song is already in the queue!');
      return;
    }

    setAddingId(track.videoId);
    try {
      const deviceId = getOrCreateDeviceId();
      const guestName = isHost ? 'Host (DJ)' : getGuestName() || 'Guest';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (isHost && hostPin) {
        headers['x-host-pin'] = hostPin;
      }

      const res = await fetch('/api/queue/add', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          roomCode,
          videoId: track.videoId,
          title: track.title,
          author: track.author,
          thumbnail: track.thumbnail,
          durationSec: track.seconds,
          addedBy: guestName,
          deviceId,
          hostPin: isHost ? hostPin : undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data.code === 'COOLDOWN' && typeof data.retryAfterSec === 'number') {
          setCooldownEnd(roomCode, Date.now() + data.retryAfterSec * 1000);
          setCooldownLeft(data.retryAfterSec);
        }
        toast.error(data.error || 'Could not add song');
        return;
      }

      if (!isHost && data.cooldownSec > 0) {
        setCooldownEnd(roomCode, Date.now() + data.cooldownSec * 1000);
        setCooldownLeft(data.cooldownSec);
      }

      const hm = data.heatmap;
      if (hm?.has_heatmap) {
        toast.success(`Added! Best part starts at ${formatTime(hm.start_sec)}`, {
          description: `${track.title} • Clip ${formatTime(hm.start_sec)}–${formatTime(hm.end_sec)} (${hm.end_sec - hm.start_sec}s)`,
          icon: <Sparkles className="h-4 w-4 text-amber-400" />,
        });
      } else {
        toast.success(data.message || 'Added to queue!', {
          description: track.title,
        });
      }

      if (compact) {
        setResults([]);
        setHasSearched(false);
        setQuery('');
        dismissSuggestions();
      }
      onSongAdded?.();
    } catch {
      toast.error('Failed to add song. Check your connection.');
    } finally {
      setAddingId(null);
    }
  };

  const blocked = !isHost && isPaused;
  const shouldShowDropdown =
    isFocused && showSuggestions && suggestions.length > 0 && !searching;

  return (
    <div ref={wrapperRef} className="relative z-50 w-full max-w-full overflow-visible">
      <form onSubmit={handleSubmit} className="relative z-50 flex w-full items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIsFocused(true);
            }}
            onFocus={() => {
              setIsFocused(true);
              if (suggestions.length > 0 && !searching) {
                setShowSuggestions(true);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setShowSuggestions(false);
                setIsFocused(false);
              }
            }}
            placeholder={placeholder}
            aria-label="Search YouTube songs"
            autoComplete="off"
            className={cn(
              'w-full rounded-2xl border border-white/10 bg-night-900/90 pl-9 pr-10 text-white placeholder:text-slate-500 transition focus:border-amber-400/70 focus:outline-none focus:ring-2 focus:ring-amber-400/20',
              compact ? 'min-h-[42px] py-2.5 text-sm' : 'min-h-[46px] py-3 text-base sm:text-sm'
            )}
          />
          {query && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 flex min-h-[34px] min-w-[34px] -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={searching || !query.trim()}
          className={cn(
            'shrink-0 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 font-bold text-night-950 transition hover:brightness-110 disabled:opacity-40',
            compact ? 'min-h-[42px] px-3 sm:px-3.5 py-2.5 text-xs' : 'min-h-[46px] px-4 sm:px-5 py-3 text-sm'
          )}
        >
          {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Search'}
        </button>

        {/* Floating autocomplete dropdown — constrained to input width with mobile keyboard scroll */}
        {shouldShowDropdown && (
          <ul className="absolute left-0 right-0 top-[calc(100%+6px)] z-[120] w-full max-w-full max-h-[60dvh] overflow-y-auto overscroll-contain rounded-2xl border border-white/20 bg-zinc-900/95 shadow-2xl backdrop-blur-xl divide-y divide-white/[0.05]">
            {suggestions.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectSuggestion(s);
                  }}
                  onClick={() => handleSelectSuggestion(s)}
                  className="flex min-h-[44px] w-full items-center gap-3 px-3.5 sm:px-4 py-2.5 text-left text-sm text-slate-100 transition hover:bg-white/10 hover:text-white first:rounded-t-2xl last:rounded-b-2xl"
                >
                  <Search className="h-3.5 w-3.5 shrink-0 text-amber-400/80" />
                  <span className="truncate">{s}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </form>

      {/* Search results */}
      {(searching || hasSearched) && (
        <div className={cn('relative z-20 mt-3', compact ? 'max-h-[45dvh] lg:max-h-72 overflow-y-auto pr-1' : '')}>
          {searching && (
            <div className="flex items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] py-6 text-sm text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
              Searching music tracks...
            </div>
          )}

          {!searching && results.length === 0 && (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-white/10 bg-white/[0.02] py-6 px-4 text-center text-sm text-slate-400">
              <Music2 className="mb-1.5 h-5 w-5 text-amber-400/80" />
              <p className="font-medium text-slate-200">
                {emptyMessage || 'Only music tracks can be added to the party queue.'}
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Try searching by song name, singer, movie, or lyrics.
              </p>
            </div>
          )}

          {!searching && results.length > 0 && (
            <div className="space-y-2">
              {!isHost && cooldownLeft > 0 && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Next song unlock in <strong className="font-mono">{formatTime(cooldownLeft)}</strong>
                  </span>
                </div>
              )}

              {results.map((track) => {
                const isAdded = activeVideoIds.has(track.videoId);
                const isAdding = addingId === track.videoId;
                const disabled = isAdded || isAdding || blocked || (!isHost && cooldownLeft > 0);

                return (
                  <div
                    key={track.videoId}
                    className="flex items-center gap-2 sm:gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.035] p-2 sm:p-2.5 transition hover:border-white/15 hover:bg-white/[0.06] min-w-0"
                  >
                    <div className="relative h-11 w-14 sm:h-12 sm:w-16 shrink-0 overflow-hidden rounded-xl bg-night-950">
                      <img
                        src={track.thumbnail}
                        alt={track.title}
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                      <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[10px] font-medium text-white tabular-nums">
                        {track.duration || formatTime(track.seconds)}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs sm:text-sm font-semibold text-white">{track.title}</p>
                      <p className="truncate text-[11px] sm:text-xs text-slate-400">{track.author}</p>
                    </div>

                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleAdd(track)}
                      className={cn(
                        'shrink-0 inline-flex min-h-[40px] min-w-[68px] sm:min-w-[78px] items-center justify-center gap-1 rounded-xl px-2.5 sm:px-3 py-2 text-xs font-bold transition',
                        isAdded
                          ? 'border border-emerald-500/30 bg-emerald-500/15 text-emerald-300 cursor-default'
                          : isAdding
                          ? 'border border-amber-400/40 bg-amber-500/20 text-amber-200 cursor-wait'
                          : disabled
                          ? 'border border-white/10 bg-white/5 text-slate-500 cursor-not-allowed'
                          : 'bg-gradient-to-r from-amber-500 to-orange-500 text-night-950 hover:brightness-110 active:scale-95'
                      )}
                    >
                      {isAdded ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Queued
                        </>
                      ) : isAdding ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Drop...
                        </>
                      ) : !isHost && cooldownLeft > 0 ? (
                        <span className="font-mono">{formatTime(cooldownLeft)}</span>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" />
                          Add
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
