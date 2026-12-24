import { NextRequest, NextResponse } from 'next/server';
import { getRoomByCode, updateRoomPlaybackState, verifyHostPin } from '@/lib/store';
import { isValidRoomCode } from '@/lib/utils';

export const dynamic = 'force-dynamic';

/**
 * POST /api/rooms/[roomCode]/playback
 * Broadcasts exact live Host playback state (play/pause/seek/heartbeat) to all
 * connected Attendees immediately via SSE / Supabase Realtime.
 */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ roomCode: string }> }
) {
  try {
    const { roomCode } = await context.params;
    if (!isValidRoomCode(roomCode)) {
      return NextResponse.json({ error: 'Invalid 6-digit room code' }, { status: 400 });
    }

    let body: Record<string, unknown> = {};
    try {
      const rawText = await req.text();
      if (rawText) {
        body = JSON.parse(rawText) as Record<string, unknown>;
      }
    } catch {
      body = {};
    }
    const headerPin = req.headers.get('x-host-pin');
    const bodyPin = typeof body.hostPin === 'string' ? body.hostPin : null;
    const hostPin = headerPin || bodyPin;
    const isHost = await verifyHostPin(roomCode, hostPin);
    if (!isHost) {
      return NextResponse.json({ error: 'Invalid host PIN' }, { status: 403 });
    }

    const room = await getRoomByCode(roomCode);
    if (!room) {
      return NextResponse.json({ error: 'Room not found' }, { status: 404 });
    }

    const is_playing = Boolean(body.is_playing);
    const play_full = Boolean(body.play_full);
    const rawTime = Number(body.current_time_sec ?? 0);
    const current_time_sec = Number.isFinite(rawTime) ? Math.max(0, Number(rawTime.toFixed(2))) : 0;

    const playback_state = await updateRoomPlaybackState(roomCode, {
      is_playing,
      current_time_sec,
      play_full,
    });

    return NextResponse.json({ playback_state });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to sync playback state';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
