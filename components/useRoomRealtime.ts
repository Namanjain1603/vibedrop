'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import type { PlaybackState, PublicRoom, QueueItem, RealtimeMode, RoomSnapshot } from '@/types';

interface UseRoomRealtimeResult {
  room: PublicRoom | null;
  items: QueueItem[];
  heatmapPreviews: Record<string, number[]>;
  playingStartedAt: number | null;
  mode: RealtimeMode | null;
  loading: boolean;
  error: string | null;
  connected: boolean;
  refresh: () => Promise<void>;
}

export function useRoomRealtime(roomCode: string): UseRoomRealtimeResult {
  const [room, setRoom] = useState<PublicRoom | null>(null);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [heatmapPreviews, setHeatmapPreviews] = useState<Record<string, number[]>>({});
  const [playingStartedAt, setPlayingStartedAt] = useState<number | null>(null);
  const [mode, setMode] = useState<RealtimeMode | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);

  const roomIdRef = useRef<string | null>(null);

  const applySnapshot = useCallback((snapshot: RoomSnapshot) => {
    roomIdRef.current = snapshot.room.id;
    setRoom(snapshot.room);
    setItems(snapshot.items);
    setMode(snapshot.mode);
    setPlayingStartedAt(snapshot.playingStartedAt ?? null);
    if (snapshot.heatmapPreviews) {
      setHeatmapPreviews((prev) => ({ ...prev, ...snapshot.heatmapPreviews }));
    }
    setError(null);
    setLoading(false);
  }, []);

  const refresh = useCallback(async () => {
    if (!roomCode) return;
    try {
      const res = await fetch(`/api/rooms/${roomCode}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Party room not found');
        setLoading(false);
        return;
      }
      applySnapshot(data as RoomSnapshot);
    } catch {
      setError('Unable to reach server. Retrying...');
      setLoading(false);
    }
  }, [roomCode, applySnapshot]);

  useEffect(() => {
    if (!roomCode) return;
    let active = true;
    let eventSource: EventSource | null = null;
    let pollInterval: ReturnType<typeof setInterval> | null = null;
    let supabaseCleanup: (() => void) | null = null;

    const init = async () => {
      await refresh();
      if (!active) return;

      const supabase = getSupabaseBrowserClient();

      if (supabase) {
        const channel = supabase
          .channel(`vibedrop-room-${roomCode}`)
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'rooms',
              filter: `room_code=eq.${roomCode}`,
            },
            (payload) => {
              // Fast-path: immediately apply updated playback_state from WS payload
              const nextRow = payload.new as Partial<PublicRoom> | undefined;
              if (nextRow && nextRow.playback_state) {
                setRoom((prev) =>
                  prev
                    ? {
                        ...prev,
                        is_paused:
                          typeof nextRow.is_paused === 'boolean'
                            ? nextRow.is_paused
                            : prev.is_paused,
                        best_part_only:
                          typeof nextRow.best_part_only === 'boolean'
                            ? nextRow.best_part_only
                            : prev.best_part_only,
                        playback_state: nextRow.playback_state as PlaybackState,
                      }
                    : prev
                );
              } else {
                void refresh();
              }
            }
          )
          .on(
            'postgres_changes',
            {
              event: '*',
              schema: 'public',
              table: 'queue_items',
              ...(roomIdRef.current ? { filter: `room_id=eq.${roomIdRef.current}` } : {}),
            },
            () => {
              void refresh();
            }
          )
          .subscribe((status) => {
            if (active) {
              setConnected(status === 'SUBSCRIBED');
            }
          });

        supabaseCleanup = () => {
          void supabase.removeChannel(channel);
        };

        // Light safety poll in case a mobile device sleeps through a WS event
        pollInterval = setInterval(() => {
          void refresh();
        }, 15000);
      } else {
        // Zero-config local real-time mode via Server-Sent Events (SSE)
        eventSource = new EventSource(`/api/rooms/${roomCode}/events`);

        eventSource.addEventListener('snapshot', (event) => {
          if (!active) return;
          try {
            const parsed = JSON.parse((event as MessageEvent).data) as RoomSnapshot;
            applySnapshot(parsed);
            setConnected(true);
          } catch {
            // ignore malformed frame
          }
        });

        eventSource.addEventListener('playback', (event) => {
          if (!active) return;
          try {
            const parsed = JSON.parse((event as MessageEvent).data) as {
              playback_state: PlaybackState;
            };
            if (parsed.playback_state) {
              setRoom((prev) =>
                prev ? { ...prev, playback_state: parsed.playback_state } : prev
              );
              setConnected(true);
            }
          } catch {
            // ignore malformed frame
          }
        });

        eventSource.addEventListener('notfound', () => {
          if (!active) return;
          setError('Party room not found');
          setLoading(false);
          setConnected(false);
        });

        eventSource.onopen = () => {
          if (active) setConnected(true);
        };

        eventSource.onerror = () => {
          if (active) setConnected(false);
        };

        // Gentle safety poll
        pollInterval = setInterval(() => {
          void refresh();
        }, 12000);
      }
    };

    void init();

    return () => {
      active = false;
      if (eventSource) eventSource.close();
      if (pollInterval) clearInterval(pollInterval);
      if (supabaseCleanup) supabaseCleanup();
    };
  }, [roomCode, refresh, applySnapshot]);

  return {
    room,
    items,
    heatmapPreviews,
    playingStartedAt,
    mode,
    loading,
    error,
    connected,
    refresh,
  };
}
