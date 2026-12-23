import { NextRequest, NextResponse } from 'next/server';
import { getRoomSnapshot, updateRoomSettings, verifyHostPin } from '@/lib/store';
import { isValidRoomCode } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ roomCode: string }> }
) {
  try {
    const { roomCode } = await context.params;
    if (!isValidRoomCode(roomCode)) {
      return NextResponse.json({ error: 'Invalid 6-digit room code' }, { status: 400 });
    }

    const snapshot = await getRoomSnapshot(roomCode);
    if (!snapshot) {
      return NextResponse.json({ error: 'Party room not found' }, { status: 404 });
    }

    return NextResponse.json(snapshot, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load room';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ roomCode: string }> }
) {
  try {
    const { roomCode } = await context.params;
    if (!isValidRoomCode(roomCode)) {
      return NextResponse.json({ error: 'Invalid 6-digit room code' }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const hostPin = req.headers.get('x-host-pin') || body.hostPin;
    const isHost = await verifyHostPin(roomCode, hostPin);
    if (!isHost) {
      return NextResponse.json({ error: 'Invalid host PIN' }, { status: 403 });
    }

    const updated = await updateRoomSettings(roomCode, {
      is_paused: typeof body.is_paused === 'boolean' ? body.is_paused : undefined,
      best_part_only:
        typeof body.best_part_only === 'boolean' ? body.best_part_only : undefined,
    });

    if (!updated) {
      return NextResponse.json({ error: 'Room not found' }, { status: 404 });
    }

    return NextResponse.json({ room: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update room settings';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
