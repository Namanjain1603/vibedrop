import { NextRequest, NextResponse } from 'next/server';
import {
  advanceToNextTrack,
  commitAutoplayTrack,
  getLastPlayedTrack,
  getRoomByCode,
  getRoomVideoIds,
  verifyHostPin,
} from '@/lib/store';
import { pickAutoplayRecommendation } from '@/lib/youtube-autoplay';
import { isValidRoomCode } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const roomCode = typeof body.roomCode === 'string' ? body.roomCode.trim() : '';
    const currentItemId =
      typeof body.currentItemId === 'string' ? body.currentItemId.trim() : null;
    const finishStatus = body.finishStatus === 'skipped' ? 'skipped' : 'played';
    const autoplay = Boolean(body.autoplay);

    if (!isValidRoomCode(roomCode)) {
      return NextResponse.json({ error: 'Invalid 6-digit room code' }, { status: 400 });
    }

    const hostPin = req.headers.get('x-host-pin') || body.hostPin;
    const isHost = await verifyHostPin(roomCode, hostPin);
    if (!isHost) {
      return NextResponse.json({ error: 'Invalid host PIN' }, { status: 403 });
    }

    const result = await advanceToNextTrack(roomCode, currentItemId, finishStatus);

    if (!result.next && autoplay) {
      const room = await getRoomByCode(roomCode);
      if (room) {
        const [seedTrack, excludeIds] = await Promise.all([
          getLastPlayedTrack(room.id),
          getRoomVideoIds(room.id),
        ]);
        const rec = await pickAutoplayRecommendation({
          seedTrack,
          excludeVideoIds: excludeIds,
        });
        if (rec) {
          const committed = await commitAutoplayTrack({
            room_id: room.id,
            room_code: room.room_code,
            currentItemId: null,
            finishStatus,
            track: rec,
          });
          return NextResponse.json({
            previous: result.previous,
            next: committed.next,
            source: 'autoplay',
          });
        }
      }
    }

    return NextResponse.json({ ...result, source: result.next ? 'queue' : 'none' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to advance track';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
