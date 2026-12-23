import { NextRequest, NextResponse } from 'next/server';
import { clearQueue, verifyHostPin } from '@/lib/store';
import { isValidRoomCode } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const roomCode = typeof body.roomCode === 'string' ? body.roomCode.trim() : '';
    const includePlaying = Boolean(body.includePlaying);

    if (!isValidRoomCode(roomCode)) {
      return NextResponse.json({ error: 'Invalid 6-digit room code' }, { status: 400 });
    }

    const hostPin = req.headers.get('x-host-pin') || body.hostPin;
    const isHost = await verifyHostPin(roomCode, hostPin);
    if (!isHost) {
      return NextResponse.json({ error: 'Invalid host PIN' }, { status: 403 });
    }

    await clearQueue(roomCode, includePlaying);
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to clear queue';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
