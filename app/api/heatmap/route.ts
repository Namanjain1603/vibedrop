import { NextRequest, NextResponse } from 'next/server';
import { getHeatmapPreview, getSongCache, saveHeatmapPreview, setSongCache } from '@/lib/store';
import { detectBestPartHeatmap, isLegacyFixedHeatmapCache } from '@/lib/youtube-heatmap';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const videoId = typeof body.videoId === 'string' ? body.videoId.trim() : '';
    const durationSec = Number(body.durationSec || 0);

    if (!videoId || !/^[a-zA-Z0-9_-]{6,15}$/.test(videoId)) {
      return NextResponse.json({ error: 'Valid videoId is required' }, { status: 400 });
    }

    const cached = await getSongCache(videoId);
    if (cached && !body.forceRefresh && !isLegacyFixedHeatmapCache(cached)) {
      return NextResponse.json({
        video_id: cached.video_id,
        start_sec: cached.start_sec,
        end_sec: cached.end_sec,
        duration_sec: cached.duration_sec,
        has_heatmap: cached.has_heatmap,
        markers_preview: getHeatmapPreview(videoId),
        cached: true,
      });
    }

    const detected = await detectBestPartHeatmap(videoId, durationSec || undefined);
    await setSongCache({
      video_id: detected.video_id,
      start_sec: detected.start_sec,
      end_sec: detected.end_sec,
      duration_sec: detected.duration_sec,
      has_heatmap: detected.has_heatmap,
    });
    if (detected.markers_preview) {
      saveHeatmapPreview(detected.video_id, detected.markers_preview);
    }

    return NextResponse.json({ ...detected, cached: false });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Heatmap detection failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
