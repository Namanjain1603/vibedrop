import { NextRequest, NextResponse } from 'next/server';
import { getRoomByCode, verifyHostPin } from '@/lib/store';
import { isValidRoomCode } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ roomCode: string }> }
) {
  const { roomCode } = await context.params;
  if (!isValidRoomCode(roomCode)) {
    return NextResponse.json({ error: 'Invalid 6-digit room code' }, { status: 400 });
  }

  const room = await getRoomByCode(roomCode);
  if (!room) {
    return NextResponse.json({ error: 'Party room not found' }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const pin = typeof body.hostPin === 'string' ? body.hostPin : '';
  const valid = await verifyHostPin(roomCode, pin);
  if (!valid) {
    return NextResponse.json({ valid: false, error: 'Incorrect Host PIN' }, { status: 403 });
  }

  return NextResponse.json({ valid: true });
}
