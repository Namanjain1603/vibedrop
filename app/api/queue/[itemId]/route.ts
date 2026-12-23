import { NextRequest, NextResponse } from 'next/server';
import {
  adjustQueueItemUpvote,
  deleteQueueItem,
  playNow,
  updateQueueItem,
  verifyHostPin,
} from '@/lib/store';
import { isValidRoomCode } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ itemId: string }> }
) {
  try {
    const { itemId } = await context.params;
    const body = await req.json().catch(() => ({}));
    const roomCode = typeof body.roomCode === 'string' ? body.roomCode.trim() : '';

    if (!isValidRoomCode(roomCode)) {
      return NextResponse.json({ error: 'Invalid 6-digit room code' }, { status: 400 });
    }

    const action = typeof body.action === 'string' ? body.action : '';

    // Guest-allowed action: upvote / unupvote
    if (action === 'upvote' || action === 'unupvote') {
      const delta = action === 'upvote' ? 1 : -1;
      const updated = await adjustQueueItemUpvote(roomCode, itemId, delta);
      if (!updated) {
        return NextResponse.json({ error: 'Queue item not found' }, { status: 404 });
      }
      return NextResponse.json({ item: updated });
    }

    // All other mutations require valid Host PIN
    const hostPin = req.headers.get('x-host-pin') || body.hostPin;
    const isHost = await verifyHostPin(roomCode, hostPin);
    if (!isHost) {
      return NextResponse.json({ error: 'Invalid host PIN' }, { status: 403 });
    }

    if (action === 'play_now') {
      const updated = await playNow(roomCode, itemId);
      if (!updated) {
        return NextResponse.json({ error: 'Queue item not found' }, { status: 404 });
      }
      return NextResponse.json({ item: updated });
    }

    if (action === 'update_clip') {
      const startSec = Math.max(0, Math.floor(Number(body.start_sec)));
      const endSec = Math.max(startSec + 5, Math.floor(Number(body.end_sec)));
      if (!Number.isFinite(startSec) || !Number.isFinite(endSec)) {
        return NextResponse.json({ error: 'Invalid timestamp values' }, { status: 400 });
      }
      const updated = await updateQueueItem(roomCode, itemId, {
        start_sec: startSec,
        end_sec: endSec,
      });
      if (!updated) {
        return NextResponse.json({ error: 'Queue item not found' }, { status: 404 });
      }
      return NextResponse.json({ item: updated });
    }

    if (action === 'set_status') {
      const allowed = ['queued', 'playing', 'played', 'skipped'];
      if (!allowed.includes(body.status)) {
        return NextResponse.json({ error: 'Invalid status' }, { status: 400 });
      }
      const updated = await updateQueueItem(roomCode, itemId, { status: body.status });
      if (!updated) {
        return NextResponse.json({ error: 'Queue item not found' }, { status: 404 });
      }
      return NextResponse.json({ item: updated });
    }

    if (action === 'replace_video') {
      const videoId = typeof body.video_id === 'string' ? body.video_id.trim() : '';
      if (!videoId || !/^[a-zA-Z0-9_-]{6,15}$/.test(videoId)) {
        return NextResponse.json({ error: 'Invalid fallback video_id' }, { status: 400 });
      }
      const patch: {
        video_id: string;
        duration_sec?: number;
        thumbnail?: string;
        start_sec?: number;
        end_sec?: number;
      } = { video_id: videoId };
      if (typeof body.duration_sec === 'number' && body.duration_sec > 0) {
        patch.duration_sec = Math.floor(body.duration_sec);
      }
      if (typeof body.thumbnail === 'string') patch.thumbnail = body.thumbnail;
      if (typeof body.start_sec === 'number' && body.start_sec >= 0) {
        patch.start_sec = Math.floor(body.start_sec);
      }
      if (typeof body.end_sec === 'number' && body.end_sec > 0) {
        patch.end_sec = Math.floor(body.end_sec);
      }
      const updated = await updateQueueItem(roomCode, itemId, patch);
      if (!updated) {
        return NextResponse.json({ error: 'Queue item not found' }, { status: 404 });
      }
      return NextResponse.json({ item: updated });
    }

    return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update item';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ itemId: string }> }
) {
  try {
    const { itemId } = await context.params;
    const roomCode = req.nextUrl.searchParams.get('roomCode')?.trim() || '';
    if (!isValidRoomCode(roomCode)) {
      return NextResponse.json({ error: 'Invalid 6-digit room code' }, { status: 400 });
    }

    const hostPin = req.headers.get('x-host-pin') || req.nextUrl.searchParams.get('hostPin');
    const isHost = await verifyHostPin(roomCode, hostPin);
    if (!isHost) {
      return NextResponse.json({ error: 'Invalid host PIN' }, { status: 403 });
    }

    const deleted = await deleteQueueItem(roomCode, itemId);
    if (!deleted) {
      return NextResponse.json({ error: 'Queue item not found' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete item';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
