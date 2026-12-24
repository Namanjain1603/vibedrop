import crypto from 'crypto';
import type {
  PlaybackState,
  PublicRoom,
  QueueItem,
  QueueStatus,
  RealtimeMode,
  Room,
  RoomSnapshot,
  SongCache,
} from '@/types';
import { isSupabaseConfigured } from './supabase/config';
import { getSupabaseServerClient } from './supabase/server';
import { emitPlaybackUpdate, emitRoomUpdate } from './events';
import { generateHostPin, generateRoomCode } from './utils';

const DEFAULT_PLAYBACK_STATE: PlaybackState = {
  is_playing: false,
  current_time_sec: 0,
  play_full: false,
  updated_at: 0,
};

interface LocalStoreState {
  roomsByCode: Map<string, Room>;
  roomsById: Map<string, Room>;
  queueByRoomId: Map<string, QueueItem[]>;
  songCache: Map<string, SongCache>;
  heatmapPreviews: Map<string, number[]>;
  playingStartedAt: Map<string, number>;
  playbackByCode: Map<string, PlaybackState>;
}

declare global {
  var __vibedropLocalStore: LocalStoreState | undefined;
}

function getLocalStore(): LocalStoreState {
  if (!globalThis.__vibedropLocalStore) {
    globalThis.__vibedropLocalStore = {
      roomsByCode: new Map(),
      roomsById: new Map(),
      queueByRoomId: new Map(),
      songCache: new Map(),
      heatmapPreviews: new Map(),
      playingStartedAt: new Map(),
      playbackByCode: new Map(),
    };
  }
  if (!globalThis.__vibedropLocalStore.playingStartedAt) {
    globalThis.__vibedropLocalStore.playingStartedAt = new Map();
  }
  if (!globalThis.__vibedropLocalStore.playbackByCode) {
    globalThis.__vibedropLocalStore.playbackByCode = new Map();
  }
  return globalThis.__vibedropLocalStore;
}

function normalizePlaybackState(raw?: Partial<PlaybackState> | null): PlaybackState {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_PLAYBACK_STATE };
  }
  return {
    is_playing: Boolean(raw.is_playing),
    current_time_sec: Number.isFinite(Number(raw.current_time_sec))
      ? Math.max(0, Number(raw.current_time_sec))
      : 0,
    play_full: Boolean(raw.play_full),
    updated_at: Number.isFinite(Number(raw.updated_at)) ? Number(raw.updated_at) : 0,
  };
}

export function getStorageMode(): RealtimeMode {
  return isSupabaseConfigured() ? 'supabase' : 'local';
}

export function toPublicRoom(room: Room): PublicRoom {
  const localPb = getLocalStore().playbackByCode.get(room.room_code);
  return {
    id: room.id,
    room_code: room.room_code,
    is_paused: room.is_paused,
    best_part_only: room.best_part_only,
    playback_state: normalizePlaybackState(room.playback_state ?? localPb),
    created_at: room.created_at,
  };
}

export function saveHeatmapPreview(videoId: string, preview?: number[]): void {
  if (!preview || preview.length === 0) return;
  getLocalStore().heatmapPreviews.set(videoId, preview);
}

export function getHeatmapPreview(videoId: string): number[] | undefined {
  return getLocalStore().heatmapPreviews.get(videoId);
}

function sortQueueItems(items: QueueItem[]): QueueItem[] {
  const statusWeight: Record<QueueStatus, number> = {
    playing: 0,
    queued: 1,
    played: 2,
    skipped: 3,
  };
  return [...items].sort((a, b) => {
    const sw = statusWeight[a.status] - statusWeight[b.status];
    if (sw !== 0) return sw;
    if (a.status === 'queued') {
      if (a.position !== b.position) return a.position - b.position;
      return a.created_at.localeCompare(b.created_at);
    }
    return b.created_at.localeCompare(a.created_at);
  });
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// ============================================================================
// ROOMS
// ============================================================================

export async function createRoom(): Promise<Room> {
  const host_pin = generateHostPin();
  const mode = getStorageMode();

  if (mode === 'supabase') {
    const sb = getSupabaseServerClient()!;
    for (let attempt = 0; attempt < 8; attempt++) {
      const room_code = generateRoomCode();
      const { data, error } = await sb
        .from('rooms')
        .insert({
          room_code,
          host_pin,
          is_paused: false,
          best_part_only: true,
        })
        .select('*')
        .single();
      if (!error && data) {
        return data as Room;
      }
      if (error && !error.message.toLowerCase().includes('duplicate')) {
        throw new Error(`Failed to create room: ${error.message}`);
      }
    }
    throw new Error('Could not generate a unique room code. Please try again.');
  }

  const store = getLocalStore();
  let room_code = generateRoomCode();
  while (store.roomsByCode.has(room_code)) {
    room_code = generateRoomCode();
  }
  const room: Room = {
    id: crypto.randomUUID(),
    room_code,
    host_pin,
    is_paused: false,
    best_part_only: true,
    playback_state: { ...DEFAULT_PLAYBACK_STATE },
    created_at: new Date().toISOString(),
  };
  store.roomsByCode.set(room_code, room);
  store.roomsById.set(room.id, room);
  store.queueByRoomId.set(room.id, []);
  store.playbackByCode.set(room_code, { ...DEFAULT_PLAYBACK_STATE });
  return room;
}

export async function getRoomByCode(roomCode: string): Promise<Room | null> {
  const mode = getStorageMode();
  if (mode === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { data, error } = await sb
      .from('rooms')
      .select('*')
      .eq('room_code', roomCode)
      .maybeSingle();
    if (error || !data) return null;
    return data as Room;
  }
  return getLocalStore().roomsByCode.get(roomCode) ?? null;
}

export async function verifyHostPin(roomCode: string, pin: string | null | undefined): Promise<boolean> {
  if (!pin) return false;
  const room = await getRoomByCode(roomCode);
  if (!room) return false;
  return safeEqual(room.host_pin.trim(), pin.trim());
}

export async function getRoomSnapshot(roomCode: string): Promise<RoomSnapshot | null> {
  const room = await getRoomByCode(roomCode);
  if (!room) return null;

  const mode = getStorageMode();
  let items: QueueItem[] = [];

  if (mode === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { data, error } = await sb
      .from('queue_items')
      .select('*')
      .eq('room_id', room.id)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) {
      throw new Error(`Failed to fetch queue: ${error.message}`);
    }
    items = sortQueueItems((data || []) as QueueItem[]);
  } else {
    items = sortQueueItems(getLocalStore().queueByRoomId.get(room.id) || []);
  }

  const heatmapPreviews: Record<string, number[]> = {};
  const previewStore = getLocalStore().heatmapPreviews;
  for (const item of items) {
    const prev = previewStore.get(item.video_id);
    if (prev && prev.length > 0) {
      heatmapPreviews[item.video_id] = prev;
    }
  }

  return {
    room: toPublicRoom(room),
    items,
    mode,
    heatmapPreviews,
    playingStartedAt: getLocalStore().playingStartedAt.get(room.room_code) ?? null,
  };
}

export async function updateRoomPlaybackState(
  roomCode: string,
  state: { is_playing: boolean; current_time_sec: number; play_full?: boolean }
): Promise<PlaybackState> {
  const next: PlaybackState = {
    is_playing: Boolean(state.is_playing),
    current_time_sec: Math.max(0, Number(state.current_time_sec) || 0),
    play_full: Boolean(state.play_full),
    updated_at: Date.now(),
  };

  const store = getLocalStore();
  store.playbackByCode.set(roomCode, next);

  const localRoom = store.roomsByCode.get(roomCode);
  if (localRoom) {
    const updated: Room = { ...localRoom, playback_state: next };
    store.roomsByCode.set(roomCode, updated);
    store.roomsById.set(updated.id, updated);
  }

  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { error } = await sb
      .from('rooms')
      .update({ playback_state: next })
      .eq('room_code', roomCode);
    if (error) {
      // Column may not exist yet on an un-migrated Supabase project; still emit locally
      console.warn('[playback_state update warning]', error.message);
    }
  }

  emitPlaybackUpdate(roomCode, next);
  return next;
}

export async function updateRoomSettings(
  roomCode: string,
  patch: Partial<Pick<Room, 'is_paused' | 'best_part_only'>>
): Promise<PublicRoom | null> {
  const room = await getRoomByCode(roomCode);
  if (!room) return null;

  const updates: Partial<Pick<Room, 'is_paused' | 'best_part_only'>> = {};
  if (typeof patch.is_paused === 'boolean') updates.is_paused = patch.is_paused;
  if (typeof patch.best_part_only === 'boolean') updates.best_part_only = patch.best_part_only;

  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { data, error } = await sb
      .from('rooms')
      .update(updates)
      .eq('id', room.id)
      .select('id, room_code, is_paused, best_part_only, playback_state, created_at')
      .single();
    if (error) throw new Error(`Failed to update room: ${error.message}`);
    emitRoomUpdate(roomCode, 'room_settings');
    return toPublicRoom(data as Room);
  }

  const updated: Room = { ...room, ...updates };
  const store = getLocalStore();
  store.roomsByCode.set(roomCode, updated);
  store.roomsById.set(updated.id, updated);
  emitRoomUpdate(roomCode, 'room_settings');
  return toPublicRoom(updated);
}

// ============================================================================
// SONG CACHE
// ============================================================================

export async function getSongCache(videoId: string): Promise<SongCache | null> {
  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { data, error } = await sb
      .from('song_cache')
      .select('*')
      .eq('video_id', videoId)
      .maybeSingle();
    if (error || !data) return null;
    return data as SongCache;
  }
  return getLocalStore().songCache.get(videoId) ?? null;
}

export async function setSongCache(entry: Omit<SongCache, 'updated_at'>): Promise<SongCache> {
  const full: SongCache = {
    ...entry,
    updated_at: new Date().toISOString(),
  };

  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { error } = await sb.from('song_cache').upsert(full, { onConflict: 'video_id' });
    if (error) {
      // Non-fatal: cache write failure shouldn't break song queuing
      console.warn('[song_cache upsert warning]', error.message);
    }
    return full;
  }

  getLocalStore().songCache.set(entry.video_id, full);
  return full;
}

// ============================================================================
// QUEUE ITEMS
// ============================================================================

export async function hasActiveDuplicate(roomId: string, videoId: string): Promise<boolean> {
  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { data, error } = await sb
      .from('queue_items')
      .select('id')
      .eq('room_id', roomId)
      .eq('video_id', videoId)
      .in('status', ['queued', 'playing'])
      .limit(1);
    if (error) return false;
    return Boolean(data && data.length > 0);
  }
  const items = getLocalStore().queueByRoomId.get(roomId) || [];
  return items.some(
    (item) => item.video_id === videoId && (item.status === 'queued' || item.status === 'playing')
  );
}

export async function getLastDeviceAddTime(
  roomId: string,
  deviceId: string
): Promise<number | null> {
  if (!deviceId) return null;

  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { data, error } = await sb
      .from('queue_items')
      .select('created_at')
      .eq('room_id', roomId)
      .eq('device_id', deviceId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    const ms = new Date(data.created_at).getTime();
    return Number.isFinite(ms) ? ms : null;
  }

  const items = getLocalStore().queueByRoomId.get(roomId) || [];
  let latest = 0;
  for (const item of items) {
    if (item.device_id === deviceId) {
      const ms = new Date(item.created_at).getTime();
      if (ms > latest) latest = ms;
    }
  }
  return latest > 0 ? latest : null;
}

export interface AddQueueItemInput {
  room_id: string;
  room_code: string;
  video_id: string;
  title: string;
  author: string | null;
  thumbnail: string | null;
  duration_sec: number;
  start_sec: number;
  end_sec: number;
  has_heatmap: boolean;
  added_by: string;
  device_id: string | null;
  autoStartIfIdle?: boolean;
}

export async function addQueueItem(input: AddQueueItemInput): Promise<QueueItem> {
  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { data: existing } = await sb
      .from('queue_items')
      .select('id, status, position')
      .eq('room_id', input.room_id)
      .in('status', ['queued', 'playing']);

    const hasPlaying = Boolean(existing?.some((e) => e.status === 'playing'));
    const maxPos = (existing || []).reduce((max, e) => Math.max(max, e.position ?? 0), 0);
    const shouldPlayNow = Boolean(input.autoStartIfIdle && !hasPlaying);

    const { data, error } = await sb
      .from('queue_items')
      .insert({
        room_id: input.room_id,
        video_id: input.video_id,
        title: input.title,
        author: input.author,
        thumbnail: input.thumbnail,
        duration_sec: input.duration_sec,
        start_sec: input.start_sec,
        end_sec: input.end_sec,
        has_heatmap: input.has_heatmap,
        upvotes: 0,
        added_by: input.added_by,
        device_id: input.device_id,
        status: shouldPlayNow ? 'playing' : 'queued',
        position: shouldPlayNow ? 0 : maxPos + 1,
      })
      .select('*')
      .single();
    if (error || !data) {
      throw new Error(`Failed to add song to queue: ${error?.message || 'unknown error'}`);
    }
    emitRoomUpdate(input.room_code, 'item_added');
    return data as QueueItem;
  }

  const store = getLocalStore();
  const list = store.queueByRoomId.get(input.room_id) || [];
  const hasPlaying = list.some((e) => e.status === 'playing');
  const maxPos = list
    .filter((e) => e.status === 'queued')
    .reduce((max, e) => Math.max(max, e.position), 0);
  const shouldPlayNow = Boolean(input.autoStartIfIdle && !hasPlaying);

  const item: QueueItem = {
    id: crypto.randomUUID(),
    room_id: input.room_id,
    video_id: input.video_id,
    title: input.title,
    author: input.author,
    thumbnail: input.thumbnail,
    duration_sec: input.duration_sec,
    start_sec: input.start_sec,
    end_sec: input.end_sec,
    has_heatmap: input.has_heatmap,
    upvotes: 0,
    added_by: input.added_by,
    device_id: input.device_id,
    status: shouldPlayNow ? 'playing' : 'queued',
    position: shouldPlayNow ? 0 : maxPos + 1,
    created_at: new Date().toISOString(),
  };

  list.push(item);
  store.queueByRoomId.set(input.room_id, list);
  if (shouldPlayNow) {
    store.playingStartedAt.set(input.room_code, Date.now());
  }
  emitRoomUpdate(input.room_code, 'item_added');
  return item;
}

export async function updateQueueItem(
  roomCode: string,
  itemId: string,
  patch: Partial<Pick<QueueItem, 'start_sec' | 'end_sec' | 'status' | 'position' | 'video_id' | 'title' | 'author' | 'thumbnail' | 'duration_sec'>>
): Promise<QueueItem | null> {
  const room = await getRoomByCode(roomCode);
  if (!room) return null;

  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { data, error } = await sb
      .from('queue_items')
      .update(patch)
      .eq('id', itemId)
      .eq('room_id', room.id)
      .select('*')
      .maybeSingle();
    if (error || !data) return null;
    emitRoomUpdate(roomCode, 'item_updated');
    return data as QueueItem;
  }

  const list = getLocalStore().queueByRoomId.get(room.id) || [];
  const idx = list.findIndex((i) => i.id === itemId);
  if (idx === -1) return null;
  list[idx] = { ...list[idx], ...patch };
  emitRoomUpdate(roomCode, 'item_updated');
  return list[idx];
}

export async function adjustQueueItemUpvote(
  roomCode: string,
  itemId: string,
  delta: 1 | -1
): Promise<QueueItem | null> {
  const room = await getRoomByCode(roomCode);
  if (!room) return null;

  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { data: current } = await sb
      .from('queue_items')
      .select('upvotes')
      .eq('id', itemId)
      .eq('room_id', room.id)
      .maybeSingle();
    if (!current) return null;
    const nextUpvotes = Math.max(0, (current.upvotes || 0) + delta);
    const { data, error } = await sb
      .from('queue_items')
      .update({ upvotes: nextUpvotes })
      .eq('id', itemId)
      .eq('room_id', room.id)
      .select('*')
      .single();
    if (error || !data) return null;
    emitRoomUpdate(roomCode, 'item_upvoted');
    return data as QueueItem;
  }

  const list = getLocalStore().queueByRoomId.get(room.id) || [];
  const idx = list.findIndex((i) => i.id === itemId);
  if (idx === -1) return null;
  list[idx] = { ...list[idx], upvotes: Math.max(0, list[idx].upvotes + delta) };
  emitRoomUpdate(roomCode, 'item_upvoted');
  return list[idx];
}

export async function deleteQueueItem(roomCode: string, itemId: string): Promise<boolean> {
  const room = await getRoomByCode(roomCode);
  if (!room) return false;

  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { error } = await sb
      .from('queue_items')
      .delete()
      .eq('id', itemId)
      .eq('room_id', room.id);
    if (error) return false;
    emitRoomUpdate(roomCode, 'item_deleted');
    return true;
  }

  const store = getLocalStore();
  const list = store.queueByRoomId.get(room.id) || [];
  const next = list.filter((i) => i.id !== itemId);
  if (next.length === list.length) return false;
  store.queueByRoomId.set(room.id, next);
  emitRoomUpdate(roomCode, 'item_deleted');
  return true;
}

export async function reorderQueueItems(roomCode: string, orderedIds: string[]): Promise<boolean> {
  const room = await getRoomByCode(roomCode);
  if (!room) return false;

  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    await Promise.all(
      orderedIds.map((id, index) =>
        sb
          .from('queue_items')
          .update({ position: index + 1 })
          .eq('id', id)
          .eq('room_id', room.id)
          .eq('status', 'queued')
      )
    );
    emitRoomUpdate(roomCode, 'queue_reordered');
    return true;
  }

  const list = getLocalStore().queueByRoomId.get(room.id) || [];
  const posMap = new Map<string, number>();
  orderedIds.forEach((id, index) => posMap.set(id, index + 1));

  for (const item of list) {
    if (item.status === 'queued' && posMap.has(item.id)) {
      item.position = posMap.get(item.id)!;
    }
  }
  emitRoomUpdate(roomCode, 'queue_reordered');
  return true;
}

export async function clearQueue(roomCode: string, includePlaying = false): Promise<boolean> {
  const room = await getRoomByCode(roomCode);
  if (!room) return false;

  const statuses: QueueStatus[] = includePlaying ? ['queued', 'playing'] : ['queued'];

  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { error } = await sb
      .from('queue_items')
      .delete()
      .eq('room_id', room.id)
      .in('status', statuses);
    if (error) return false;
    emitRoomUpdate(roomCode, 'queue_cleared');
    return true;
  }

  const store = getLocalStore();
  const list = store.queueByRoomId.get(room.id) || [];
  store.queueByRoomId.set(
    room.id,
    list.filter((i) => !statuses.includes(i.status))
  );
  if (includePlaying) {
    await updateRoomPlaybackState(roomCode, { is_playing: false, current_time_sec: 0 });
  }
  emitRoomUpdate(roomCode, 'queue_cleared');
  return true;
}

export async function playNow(roomCode: string, itemId: string): Promise<QueueItem | null> {
  const room = await getRoomByCode(roomCode);
  if (!room) return null;

  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    await sb
      .from('queue_items')
      .update({ status: 'played' })
      .eq('room_id', room.id)
      .eq('status', 'playing');

    const { data, error } = await sb
      .from('queue_items')
      .update({ status: 'playing', position: 0 })
      .eq('id', itemId)
      .eq('room_id', room.id)
      .select('*')
      .maybeSingle();
    if (error || !data) return null;
    emitRoomUpdate(roomCode, 'play_now');
    return data as QueueItem;
  }

  const list = getLocalStore().queueByRoomId.get(room.id) || [];
  const target = list.find((i) => i.id === itemId);
  if (!target) return null;

  for (const item of list) {
    if (item.status === 'playing' && item.id !== itemId) {
      item.status = 'played';
    }
  }
  target.status = 'playing';
  target.position = 0;
  getLocalStore().playingStartedAt.set(roomCode, Date.now());
  emitRoomUpdate(roomCode, 'play_now');
  return target;
}

export async function getRoomVideoIds(roomId: string): Promise<Set<string>> {
  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { data, error } = await sb
      .from('queue_items')
      .select('video_id')
      .eq('room_id', roomId);
    if (error || !data) return new Set();
    return new Set(data.map((r) => String(r.video_id)));
  }

  const list = getLocalStore().queueByRoomId.get(roomId) || [];
  return new Set(list.map((item) => item.video_id));
}

export async function getLastPlayedTrack(roomId: string): Promise<QueueItem | null> {
  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    const { data, error } = await sb
      .from('queue_items')
      .select('*')
      .eq('room_id', roomId)
      .in('status', ['playing', 'played', 'skipped'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error || !data) return null;
    return data as QueueItem;
  }

  const list = getLocalStore().queueByRoomId.get(roomId) || [];
  const playing = list.find((i) => i.status === 'playing');
  if (playing) return playing;
  const past = list
    .filter((i) => i.status === 'played' || i.status === 'skipped')
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  return past[0] || null;
}

export async function commitAutoplayTrack(params: {
  room_id: string;
  room_code: string;
  currentItemId?: string | null;
  finishStatus?: 'played' | 'skipped';
  track: {
    video_id: string;
    title: string;
    author: string | null;
    thumbnail: string | null;
    duration_sec: number;
    start_sec: number;
    end_sec: number;
    has_heatmap: boolean;
  };
}): Promise<{ previous: QueueItem | null; next: QueueItem }> {
  const finishStatus = params.finishStatus === 'skipped' ? 'skipped' : 'played';

  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    let previous: QueueItem | null = null;

    if (params.currentItemId) {
      const { data } = await sb
        .from('queue_items')
        .update({ status: finishStatus })
        .eq('id', params.currentItemId)
        .eq('room_id', params.room_id)
        .select('*')
        .maybeSingle();
      previous = (data as QueueItem) || null;
    } else {
      const { data } = await sb
        .from('queue_items')
        .update({ status: finishStatus })
        .eq('room_id', params.room_id)
        .eq('status', 'playing')
        .select('*')
        .limit(1)
        .maybeSingle();
      previous = (data as QueueItem) || null;
    }

    const { data: inserted, error } = await sb
      .from('queue_items')
      .insert({
        room_id: params.room_id,
        video_id: params.track.video_id,
        title: params.track.title,
        author: params.track.author,
        thumbnail: params.track.thumbnail,
        duration_sec: Math.max(1, params.track.duration_sec),
        start_sec: Math.max(0, params.track.start_sec),
        end_sec: Math.max(5, params.track.end_sec),
        has_heatmap: params.track.has_heatmap,
        upvotes: 0,
        added_by: 'Auto-DJ',
        device_id: null,
        status: 'playing',
        position: 0,
      })
      .select('*')
      .single();

    if (error || !inserted) {
      throw new Error(`Failed to commit Auto-DJ track: ${error?.message || 'unknown error'}`);
    }

    emitRoomUpdate(params.room_code, 'autoplay_committed');
    return { previous, next: inserted as QueueItem };
  }

  const store = getLocalStore();
  const list = store.queueByRoomId.get(params.room_id) || [];
  let previous: QueueItem | null = null;

  for (const item of list) {
    if (
      (params.currentItemId && item.id === params.currentItemId) ||
      (!params.currentItemId && item.status === 'playing')
    ) {
      if (item.status === 'playing' || item.id === params.currentItemId) {
        item.status = finishStatus;
        previous = item;
      }
    }
  }

  const next: QueueItem = {
    id: crypto.randomUUID(),
    room_id: params.room_id,
    video_id: params.track.video_id,
    title: params.track.title,
    author: params.track.author,
    thumbnail: params.track.thumbnail,
    duration_sec: Math.max(1, params.track.duration_sec),
    start_sec: Math.max(0, params.track.start_sec),
    end_sec: Math.max(5, params.track.end_sec),
    has_heatmap: params.track.has_heatmap,
    upvotes: 0,
    added_by: 'Auto-DJ',
    device_id: null,
    status: 'playing',
    position: 0,
    created_at: new Date().toISOString(),
  };

  list.push(next);
  store.queueByRoomId.set(params.room_id, list);
  store.playingStartedAt.set(params.room_code, Date.now());
  emitRoomUpdate(params.room_code, 'autoplay_committed');
  return { previous, next };
}

export async function advanceToNextTrack(
  roomCode: string,
  currentItemId?: string | null,
  finishStatus: 'played' | 'skipped' = 'played'
): Promise<{ previous: QueueItem | null; next: QueueItem | null }> {
  const room = await getRoomByCode(roomCode);
  if (!room) return { previous: null, next: null };

  if (getStorageMode() === 'supabase') {
    const sb = getSupabaseServerClient()!;
    let previous: QueueItem | null = null;

    if (currentItemId) {
      const { data } = await sb
        .from('queue_items')
        .update({ status: finishStatus })
        .eq('id', currentItemId)
        .eq('room_id', room.id)
        .select('*')
        .maybeSingle();
      previous = (data as QueueItem) || null;
    } else {
      const { data } = await sb
        .from('queue_items')
        .update({ status: finishStatus })
        .eq('room_id', room.id)
        .eq('status', 'playing')
        .select('*')
        .limit(1)
        .maybeSingle();
      previous = (data as QueueItem) || null;
    }

    const { data: queuedRows } = await sb
      .from('queue_items')
      .select('*')
      .eq('room_id', room.id)
      .eq('status', 'queued')
      .order('position', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(1);

    let next: QueueItem | null = null;
    if (queuedRows && queuedRows.length > 0) {
      const { data: promoted } = await sb
        .from('queue_items')
        .update({ status: 'playing', position: 0 })
        .eq('id', queuedRows[0].id)
        .eq('room_id', room.id)
        .select('*')
        .maybeSingle();
      next = (promoted as QueueItem) || null;
    }

    emitRoomUpdate(roomCode, 'track_advanced');
    return { previous, next };
  }

  const list = getLocalStore().queueByRoomId.get(room.id) || [];
  let previous: QueueItem | null = null;

  for (const item of list) {
    if (
      (currentItemId && item.id === currentItemId) ||
      (!currentItemId && item.status === 'playing')
    ) {
      if (item.status === 'playing' || item.id === currentItemId) {
        item.status = finishStatus;
        previous = item;
      }
    }
  }

  const queued = sortQueueItems(list.filter((i) => i.status === 'queued'));
  let next: QueueItem | null = null;
  if (queued.length > 0) {
    queued[0].status = 'playing';
    queued[0].position = 0;
    next = queued[0];
    getLocalStore().playingStartedAt.set(roomCode, Date.now());
    await updateRoomPlaybackState(roomCode, {
      is_playing: getLocalStore().playbackByCode.get(roomCode)?.is_playing ?? true,
      current_time_sec: room.best_part_only ? next.start_sec : 0,
    });
  } else {
    getLocalStore().playingStartedAt.delete(roomCode);
    await updateRoomPlaybackState(roomCode, { is_playing: false, current_time_sec: 0 });
  }

  emitRoomUpdate(roomCode, 'track_advanced');
  return { previous, next };
}
