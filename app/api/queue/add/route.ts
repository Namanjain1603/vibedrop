import { NextRequest, NextResponse } from 'next/server';
import {
  addQueueItem,
  getHeatmapPreview,
  getLastDeviceAddTime,
  getRoomByCode,
  getSongCache,
  hasActiveDuplicate,
  saveHeatmapPreview,
  setSongCache,
  verifyHostPin,
} from '@/lib/store';
import { detectBestPartHeatmap, isLegacyFixedHeatmapCache } from '@/lib/youtube-heatmap';
import { COOLDOWN_SECONDS, formatTime, getYoutubeThumbnail, isValidRoomCode } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const roomCode = typeof body.roomCode === 'string' ? body.roomCode.trim() : '';
    const videoId = typeof body.videoId === 'string' ? body.videoId.trim() : '';
    const title = typeof body.title === 'string' ? body.title.trim().slice(0, 160) : '';
    const author =
      typeof body.author === 'string' ? body.author.trim().slice(0, 100) : 'Unknown Artist';
    const thumbnail =
      typeof body.thumbnail === 'string' && body.thumbnail.trim()
        ? body.thumbnail.trim()
        : getYoutubeThumbnail(videoId);
    const durationSec = Math.max(1, Math.floor(Number(body.durationSec || 0)));
    const addedBy =
      typeof body.addedBy === 'string' && body.addedBy.trim()
        ? body.addedBy.trim().slice(0, 24)
        : 'Guest';
    const deviceId =
      typeof body.deviceId === 'string' && body.deviceId.trim()
        ? body.deviceId.trim().slice(0, 80)
        : null;
    const hostPin = req.headers.get('x-host-pin') || body.hostPin;

    if (!isValidRoomCode(roomCode)) {
      return NextResponse.json({ error: 'Invalid 6-digit room code' }, { status: 400 });
    }
    if (!videoId || !/^[a-zA-Z0-9_-]{6,15}$/.test(videoId)) {
      return NextResponse.json({ error: 'Invalid YouTube video ID' }, { status: 400 });
    }
    if (!title) {
      return NextResponse.json({ error: 'Song title is required' }, { status: 400 });
    }

    const room = await getRoomByCode(roomCode);
    if (!room) {
      return NextResponse.json({ error: 'Party room not found' }, { status: 404 });
    }

    const isHost = await verifyHostPin(roomCode, hostPin);

    // Rule 1: Guest pause check
    if (room.is_paused && !isHost) {
      return NextResponse.json(
        { error: 'Host has paused new song requests right now.', code: 'PAUSED' },
        { status: 403 }
      );
    }

    // Rule 2: Duplicate check (already queued or playing in same room)
    const isDuplicate = await hasActiveDuplicate(room.id, videoId);
    if (isDuplicate) {
      return NextResponse.json(
        { error: 'This song is already playing or in the queue!', code: 'DUPLICATE' },
        { status: 409 }
      );
    }

    // Rule 3: Per-device 2-minute cooldown (hosts bypass)
    if (!isHost && deviceId) {
      const lastAddMs = await getLastDeviceAddTime(room.id, deviceId);
      if (lastAddMs) {
        const elapsedSec = (Date.now() - lastAddMs) / 1000;
        if (elapsedSec < COOLDOWN_SECONDS) {
          const retryAfterSec = Math.ceil(COOLDOWN_SECONDS - elapsedSec);
          return NextResponse.json(
            {
              error: `Cooldown active! You can add another song in ${formatTime(retryAfterSec)}.`,
              code: 'COOLDOWN',
              retryAfterSec,
            },
            { status: 429 }
          );
        }
      }
    }

    // Step 4: Heatmap lookup / detection with song_cache
    const cached = await getSongCache(videoId);
    let start_sec: number;
    let end_sec: number;
    let finalDuration: number;
    let has_heatmap: boolean;
    let markers_preview: number[] | undefined;

    if (cached && !isLegacyFixedHeatmapCache(cached)) {
      start_sec = cached.start_sec;
      end_sec = cached.end_sec;
      finalDuration = cached.duration_sec || durationSec;
      has_heatmap = cached.has_heatmap;
      markers_preview = getHeatmapPreview(videoId);
    } else {
      const detected = await detectBestPartHeatmap(videoId, durationSec || undefined);
      start_sec = detected.start_sec;
      end_sec = detected.end_sec;
      finalDuration = detected.duration_sec || durationSec;
      has_heatmap = detected.has_heatmap;
      markers_preview = detected.markers_preview;

      await setSongCache({
        video_id: videoId,
        start_sec,
        end_sec,
        duration_sec: finalDuration,
        has_heatmap,
      });
      if (markers_preview) {
        saveHeatmapPreview(videoId, markers_preview);
      }
    }

    const item = await addQueueItem({
      room_id: room.id,
      room_code: room.room_code,
      video_id: videoId,
      title,
      author,
      thumbnail,
      duration_sec: Math.max(1, finalDuration),
      start_sec,
      end_sec,
      has_heatmap,
      added_by: isHost && addedBy === 'Guest' ? 'Host (DJ)' : addedBy,
      device_id: isHost ? null : deviceId,
      autoStartIfIdle: true,
    });

    return NextResponse.json(
      {
        item,
        heatmap: {
          video_id: videoId,
          start_sec,
          end_sec,
          duration_sec: finalDuration,
          has_heatmap,
          cached: Boolean(cached),
          markers_preview,
        },
        cooldownSec: isHost ? 0 : COOLDOWN_SECONDS,
        message: has_heatmap
          ? `Added! Best part detected at ${formatTime(start_sec)} – ${formatTime(end_sec)}`
          : `Added! Smart clip set to ${formatTime(start_sec)} – ${formatTime(end_sec)}`,
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to add song';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
