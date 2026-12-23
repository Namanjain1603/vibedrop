import { EventEmitter } from 'events';
import type { PlaybackState } from '@/types';

export type RoomEventPayload =
  | { type: 'snapshot'; reason: string; ts: number }
  | { type: 'playback'; playback_state: PlaybackState; ts: number };

declare global {
  var __vibedropEmitter: EventEmitter | undefined;
}

function getEmitter(): EventEmitter {
  if (!globalThis.__vibedropEmitter) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(200);
    globalThis.__vibedropEmitter = emitter;
  }
  return globalThis.__vibedropEmitter;
}

export function emitRoomUpdate(roomCode: string, reason = 'update'): void {
  const payload: RoomEventPayload = { type: 'snapshot', reason, ts: Date.now() };
  getEmitter().emit(`room:${roomCode}`, payload);
}

export function emitPlaybackUpdate(roomCode: string, playback_state: PlaybackState): void {
  const payload: RoomEventPayload = { type: 'playback', playback_state, ts: Date.now() };
  getEmitter().emit(`room:${roomCode}`, payload);
}

export function subscribeRoomUpdate(
  roomCode: string,
  listener: (payload: RoomEventPayload) => void
): () => void {
  const emitter = getEmitter();
  const channel = `room:${roomCode}`;
  emitter.on(channel, listener);
  return () => {
    emitter.off(channel, listener);
  };
}
