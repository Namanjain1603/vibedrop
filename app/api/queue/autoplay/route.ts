import { NextRequest, NextResponse } from 'next/server';
import {
  addQueueItem,
  advanceToNextTrack,
  commitAutoplayTrack,
  getLastPlayedTrack,
  getRoomByCode,
  getRoomSnapshot,
  getRoomVideoIds,
  saveHeatmapPreview,
  verifyHostPin,
} from '@/lib/store';
import {
  type AutoDJPrefs,
  MAX_AUTOPLAY_SEC,
  MIN_AUTOPLAY_SEC,
  pickAutoplayRecommendation,
} from '@/lib/youtube-autoplay';
import { isBlockedMusicVideo } from '@/lib/youtube-search';
import { isValidRoomCode } from '@/lib/utils';

function parseAutoDJPrefs(raw: unknown): AutoDJPrefs | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as {
    mode?: unknown;
    languages?: unknown;
    moodsByLanguage?: unknown;
    occasions?: unknown;
    occasionLanguages?: unknown;
  };
  const mode: 'language' | 'occasion' = obj.mode === 'occasion' ? 'occasion' : 'language';

  const sanitizeList = (arr: unknown): string[] =>
    Array.isArray(arr)
      ? arr
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.trim().slice(0, 60))
          .filter(Boolean)
      : [];

  const languages = sanitizeList(obj.languages);
  const occasions = sanitizeList(obj.occasions);
  const occasionLanguages = sanitizeList(obj.occasionLanguages);

  const moodsByLanguage: Record<string, string[]> = {};
  if (obj.moodsByLanguage && typeof obj.moodsByLanguage === 'object') {
    for (const [lang, rawMoods] of Object.entries(obj.moodsByLanguage as Record<string, unknown>)) {
      if (!languages.includes(lang)) continue;
      const moods = sanitizeList(rawMoods);
      if (moods.length > 0) moodsByLanguage[lang] = moods;
    }
  }

  if (mode === 'occasion' && occasions.length > 0) {
    return {
      mode,
      languages,
      moodsByLanguage,
      occasions,
      occasionLanguages,
    };
  }

  if (languages.length > 0) {
    return {
      mode: 'language',
      languages,
      moodsByLanguage,
      occasions,
      occasionLanguages,
    };
  }

  return null;
}

export const dynamic = 'force-dynamic';

declare global {
  var __vibedropAutoplayLocks: Set<string> | undefined;
}

function getAutoplayLocks(): Set<string> {
  if (!globalThis.__vibedropAutoplayLocks) {
    globalThis.__vibedropAutoplayLocks = new Set();
  }
  return globalThis.__vibedropAutoplayLocks;
}

/**
 * POST /api/queue/autoplay
 *
 * Supports:
 * - preloadOnly: true (or action: 'preload') —
 *     If queue currently has NO 'queued' items, picks a fitting next song + heatmap
 *     and IMMEDIATELY inserts it into queue_items as status: 'queued', added_by: 'Auto-DJ'.
 *     This ensures the Dual-Deck player automatically cues & pre-buffers it into the
 *     standby Deck well before end_sec for a zero-lag crossfade + deck swap!
 * - action: 'commit' —
 *     Commits a recommendation (or picks fresh) as 'playing' if queue is still empty.
 * - (default / 'play') —
 *     Immediately recommends and starts playing an Auto-DJ track.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const roomCode = typeof body.roomCode === 'string' ? body.roomCode.trim() : '';
    const preloadOnly = Boolean(body.preloadOnly) || body.action === 'preload';
    const action = preloadOnly
      ? 'preload'
      : body.action === 'commit'
      ? 'commit'
      : body.action === 'recommend'
      ? 'recommend'
      : 'play';
    const currentItemId =
      typeof body.currentItemId === 'string' ? body.currentItemId.trim() : null;
    const finishStatus = body.finishStatus === 'skipped' ? 'skipped' : 'played';
    const prefs = parseAutoDJPrefs(body.prefs);

    if (!isValidRoomCode(roomCode)) {
      return NextResponse.json({ error: 'Invalid 6-digit room code' }, { status: 400 });
    }

    const hostPin = req.headers.get('x-host-pin') || body.hostPin;
    const isHost = await verifyHostPin(roomCode, hostPin);
    if (!isHost) {
      return NextResponse.json({ error: 'Invalid host PIN' }, { status: 403 });
    }

    const room = await getRoomByCode(roomCode);
    if (!room) {
      return NextResponse.json({ error: 'Party room not found' }, { status: 404 });
    }

    // 1. PRELOAD INTO QUEUE (Best for Dual-Deck zero-lag crossfade!)
    if (action === 'preload') {
      const locks = getAutoplayLocks();
      if (locks.has(roomCode)) {
        return NextResponse.json({ skipped: true, reason: 'in_progress' });
      }
      locks.add(roomCode);

      try {
        // Double-check queue is still empty before picking & inserting
        const snap = await getRoomSnapshot(roomCode);
        const existingQueued = snap?.items.find((i) => i.status === 'queued');
        if (existingQueued) {
          return NextResponse.json({
            queuedItem: existingQueued,
            alreadyQueued: true,
            source: existingQueued.added_by === 'Auto-DJ' ? 'autoplay' : 'queue',
          });
        }

        const [seedTrack, excludeIds] = await Promise.all([
          getLastPlayedTrack(room.id),
          getRoomVideoIds(room.id),
        ]);
        const excludeTitles = (snap?.items || []).map((i) => i.title);

        const extraExcludes = Array.isArray(body.excludeVideoIds) ? body.excludeVideoIds : [];
        for (const vid of extraExcludes) {
          if (typeof vid === 'string' && vid.trim()) excludeIds.add(vid.trim());
        }

        const recommendation = await pickAutoplayRecommendation({
          seedTrack,
          excludeVideoIds: excludeIds,
          excludeTitles,
          prefs,
        });

        if (!recommendation) {
          return NextResponse.json(
            { error: 'No fresh recommendations found right now.' },
            { status: 404 }
          );
        }

        // Re-check queue once more after async YouTube search/heatmap fetch
        const afterSnap = await getRoomSnapshot(roomCode);
        const racedQueued = afterSnap?.items.find((i) => i.status === 'queued');
        if (racedQueued) {
          return NextResponse.json({
            queuedItem: racedQueued,
            alreadyQueued: true,
            source: racedQueued.added_by === 'Auto-DJ' ? 'autoplay' : 'queue',
          });
        }

        if (recommendation.markers_preview) {
          saveHeatmapPreview(recommendation.video_id, recommendation.markers_preview);
        }

        const queuedItem = await addQueueItem({
          room_id: room.id,
          room_code: room.room_code,
          video_id: recommendation.video_id,
          title: recommendation.title,
          author: recommendation.author,
          thumbnail: recommendation.thumbnail,
          duration_sec: recommendation.duration_sec,
          start_sec: recommendation.start_sec,
          end_sec: recommendation.end_sec,
          has_heatmap: recommendation.has_heatmap,
          added_by: 'Auto-DJ',
          device_id: null,
          autoStartIfIdle: false,
        });

        return NextResponse.json(
          {
            queuedItem,
            alreadyQueued: false,
            source: 'autoplay',
            recommendation,
          },
          { status: 201 }
        );
      } finally {
        locks.delete(roomCode);
      }
    }

    // 2. RECOMMEND ONLY (legacy read-only support)
    if (action === 'recommend') {
      const [seedTrack, excludeIds, snap] = await Promise.all([
        getLastPlayedTrack(room.id),
        getRoomVideoIds(room.id),
        getRoomSnapshot(roomCode),
      ]);
      const excludeTitles = (snap?.items || []).map((i) => i.title);
      const recommendation = await pickAutoplayRecommendation({
        seedTrack,
        excludeVideoIds: excludeIds,
        excludeTitles,
        prefs,
      });
      if (!recommendation) {
        return NextResponse.json({ error: 'No fresh recommendations found.' }, { status: 404 });
      }
      return NextResponse.json({ recommendation });
    }

    // 3. COMMIT / IMMEDIATE PLAY
    const snapshot = await getRoomSnapshot(roomCode);
    const hasQueued = Boolean(snapshot?.items.some((i) => i.status === 'queued'));
    if (hasQueued) {
      const advanced = await advanceToNextTrack(roomCode, currentItemId, finishStatus);
      return NextResponse.json({
        ...advanced,
        source: 'queue',
      });
    }

    const pre = body.recommendation;
    let chosenTrack: {
      video_id: string;
      title: string;
      author: string | null;
      thumbnail: string | null;
      duration_sec: number;
      start_sec: number;
      end_sec: number;
      has_heatmap: boolean;
      markers_preview?: number[];
    } | null = null;

    const preTitle = typeof pre?.title === 'string' ? pre.title.trim().slice(0, 160) : '';
    const preAuthor =
      typeof pre?.author === 'string' ? pre.author.trim().slice(0, 100) : 'Unknown Artist';
    const preDuration = Math.floor(Number(pre?.duration_sec || 0));

    if (
      pre &&
      typeof pre.video_id === 'string' &&
      /^[a-zA-Z0-9_-]{6,15}$/.test(pre.video_id) &&
      preTitle.length > 0 &&
      preDuration >= MIN_AUTOPLAY_SEC &&
      preDuration <= MAX_AUTOPLAY_SEC &&
      !isBlockedMusicVideo(preTitle, preAuthor)
    ) {
      chosenTrack = {
        video_id: pre.video_id.trim(),
        title: preTitle,
        author: preAuthor,
        thumbnail: typeof pre.thumbnail === 'string' ? pre.thumbnail.trim() : null,
        duration_sec: preDuration,
        start_sec: Math.max(0, Math.floor(Number(pre.start_sec || 0))),
        end_sec: Math.max(5, Math.floor(Number(pre.end_sec || 60))),
        has_heatmap: Boolean(pre.has_heatmap),
        markers_preview: Array.isArray(pre.markers_preview) ? pre.markers_preview : undefined,
      };
      if (chosenTrack.markers_preview) {
        saveHeatmapPreview(chosenTrack.video_id, chosenTrack.markers_preview);
      }
    }

    if (!chosenTrack) {
      const [seedTrack, excludeIds] = await Promise.all([
        getLastPlayedTrack(room.id),
        getRoomVideoIds(room.id),
      ]);
      const excludeTitles = (snapshot?.items || []).map((i) => i.title);
      const rec = await pickAutoplayRecommendation({
        seedTrack,
        excludeVideoIds: excludeIds,
        excludeTitles,
        prefs,
      });
      if (!rec) {
        const advanced = await advanceToNextTrack(roomCode, currentItemId, finishStatus);
        return NextResponse.json({
          ...advanced,
          source: 'none',
          error: 'Could not find a recommended track.',
        });
      }
      chosenTrack = rec;
    }

    const committed = await commitAutoplayTrack({
      room_id: room.id,
      room_code: room.room_code,
      currentItemId,
      finishStatus,
      track: chosenTrack,
    });

    return NextResponse.json({
      previous: committed.previous,
      next: committed.next,
      source: 'autoplay',
      markers_preview: chosenTrack.markers_preview,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Auto-DJ recommendation failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
