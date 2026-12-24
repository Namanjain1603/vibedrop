export type QueueStatus = 'queued' | 'playing' | 'played' | 'skipped';

export type RealtimeMode = 'supabase' | 'local';

export interface PlaybackState {
  is_playing: boolean;
  current_time_sec: number;
  play_full?: boolean;
  updated_at: number;
}

export interface Room {
  id: string;
  room_code: string;
  host_pin: string;
  is_paused: boolean;
  best_part_only: boolean;
  playback_state?: PlaybackState;
  created_at: string;
}

export interface PublicRoom {
  id: string;
  room_code: string;
  is_paused: boolean;
  best_part_only: boolean;
  playback_state: PlaybackState;
  created_at: string;
}

export interface QueueItem {
  id: string;
  room_id: string;
  video_id: string;
  title: string;
  author: string | null;
  thumbnail: string | null;
  duration_sec: number;
  start_sec: number;
  end_sec: number;
  has_heatmap: boolean;
  upvotes: number;
  added_by: string;
  device_id: string | null;
  status: QueueStatus;
  position: number;
  created_at: string;
}

export interface SongCache {
  video_id: string;
  start_sec: number;
  end_sec: number;
  duration_sec: number;
  has_heatmap: boolean;
  updated_at: string;
}

export interface HeatmapResult {
  video_id: string;
  start_sec: number;
  end_sec: number;
  duration_sec: number;
  has_heatmap: boolean;
  peak_sec?: number;
  peak_intensity?: number;
  markers_preview?: number[];
  cached?: boolean;
}

export interface SearchResult {
  videoId: string;
  title: string;
  author: string;
  duration: string;
  seconds: number;
  thumbnail: string;
}

export interface RoomSnapshot {
  room: PublicRoom;
  items: QueueItem[];
  mode: RealtimeMode;
  heatmapPreviews?: Record<string, number[]>;
  playingStartedAt?: number | null;
}
