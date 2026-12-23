import type { HeatmapResult } from '@/types';

interface RawHeatMarker {
  timeRangeStartMillis?: string | number;
  markerDurationMillis?: string | number;
  heatMarkerIntensityScoreNormalized?: number;
}

const DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const BEST_PART_LEAD_IN_SEC = 3;
const MIN_CLIP_SEC = 35;
const MAX_CLIP_SEC = 120;

/**
 * Detects legacy hardcoded ~55s / 45–105s cache entries from the old fixed-window
 * algorithm so they get automatically refreshed with dynamic clip durations.
 */
export function isLegacyFixedHeatmapCache(cached: {
  start_sec: number;
  end_sec: number;
  has_heatmap: boolean;
}): boolean {
  const len = cached.end_sec - cached.start_sec;
  if (cached.has_heatmap && len === 55) return true;
  if (!cached.has_heatmap && cached.start_sec === 45 && cached.end_sec === 105) return true;
  return false;
}

function computeFallback(videoId: string, durationSec: number): HeatmapResult {
  const safeDuration = Math.max(1, Math.floor(durationSec || 180));
  if (safeDuration > 60) {
    const start_sec = Math.floor(safeDuration * 0.25);
    const clipLength = Math.min(90, Math.max(45, Math.floor(safeDuration * 0.35)));
    const end_sec = Math.min(safeDuration, start_sec + clipLength);
    return {
      video_id: videoId,
      start_sec,
      end_sec,
      duration_sec: safeDuration,
      has_heatmap: false,
    };
  }
  return {
    video_id: videoId,
    start_sec: 0,
    end_sec: safeDuration,
    duration_sec: safeDuration,
    has_heatmap: false,
  };
}

/**
 * Extracts a balanced JSON object starting right at the first `{` after `marker`.
 */
function extractJsonObjectAfter(html: string, marker: string): unknown | null {
  const markerIdx = html.indexOf(marker);
  if (markerIdx === -1) return null;

  const startBrace = html.indexOf('{', markerIdx + marker.length);
  if (startBrace === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startBrace; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        const jsonStr = html.slice(startBrace, i + 1);
        try {
          return JSON.parse(jsonStr);
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function extractYtInitialData(html: string): unknown | null {
  const markers = [
    'var ytInitialData =',
    'window["ytInitialData"] =',
    "window['ytInitialData'] =",
    'ytInitialData =',
  ];
  for (const marker of markers) {
    const parsed = extractJsonObjectAfter(html, marker);
    if (parsed) return parsed;
  }
  return null;
}

/**
 * Recursively collects heatMarkerRenderer objects or normalized heatMarkers arrays
 * from YouTube's ytInitialData payload.
 */
function collectHeatMarkers(node: unknown, out: RawHeatMarker[], depth = 0): void {
  if (!node || typeof node !== 'object' || depth > 28) return;

  if (Array.isArray(node)) {
    for (const item of node) {
      collectHeatMarkers(item, out, depth + 1);
    }
    return;
  }

  const record = node as Record<string, unknown>;

  if (record.heatMarkerRenderer && typeof record.heatMarkerRenderer === 'object') {
    const r = record.heatMarkerRenderer as RawHeatMarker;
    if (
      r.timeRangeStartMillis !== undefined &&
      r.heatMarkerIntensityScoreNormalized !== undefined
    ) {
      out.push(r);
    }
    return;
  }

  if (Array.isArray(record.heatMarkers)) {
    for (const item of record.heatMarkers) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      if (obj.heatMarkerRenderer && typeof obj.heatMarkerRenderer === 'object') {
        out.push(obj.heatMarkerRenderer as RawHeatMarker);
      } else if (
        obj.timeRangeStartMillis !== undefined &&
        obj.heatMarkerIntensityScoreNormalized !== undefined
      ) {
        out.push(obj as RawHeatMarker);
      }
    }
    if (out.length > 0) return;
  }

  // Some YouTube experiments store heatmap points directly under `markers` with startMillis/intensityScoreNormalized
  if (Array.isArray(record.markers) && record.markers.length > 10) {
    const sample = record.markers[0] as Record<string, unknown> | undefined;
    if (
      sample &&
      typeof sample === 'object' &&
      ('intensityScoreNormalized' in sample || 'heatMarkerIntensityScoreNormalized' in sample)
    ) {
      for (const m of record.markers) {
        if (!m || typeof m !== 'object') continue;
        const mm = m as Record<string, unknown>;
        const startMs = mm.timeRangeStartMillis ?? mm.startMillis;
        const durMs = mm.markerDurationMillis ?? mm.durationMillis;
        const intensity =
          mm.heatMarkerIntensityScoreNormalized ?? mm.intensityScoreNormalized;
        if (startMs !== undefined && typeof intensity === 'number') {
          out.push({
            timeRangeStartMillis: startMs as string | number,
            markerDurationMillis: durMs as string | number | undefined,
            heatMarkerIntensityScoreNormalized: intensity,
          });
        }
      }
      if (out.length > 0) return;
    }
  }

  for (const key of Object.keys(record)) {
    collectHeatMarkers(record[key], out, depth + 1);
  }
}

/**
 * Regex fallback for extracting heat markers directly from raw HTML if ytInitialData
 * fails full JSON parsing.
 */
function regexExtractHeatMarkers(html: string): RawHeatMarker[] {
  const results: RawHeatMarker[] = [];
  const pattern =
    /"timeRangeStartMillis"\s*:\s*"?(\d+)"?[\s\S]{0,160}?"heatMarkerIntensityScoreNormalized"\s*:\s*([0-9.eE+-]+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    const startMs = Number(match[1]);
    const intensity = Number(match[2]);
    if (Number.isFinite(startMs) && Number.isFinite(intensity)) {
      results.push({
        timeRangeStartMillis: startMs,
        heatMarkerIntensityScoreNormalized: intensity,
      });
    }
  }
  return results;
}

function downsamplePreview(markers: RawHeatMarker[], buckets = 48): number[] {
  if (markers.length === 0) return [];
  const rawValues = markers.map((m) => {
    const startMs = Number(m.timeRangeStartMillis || 0);
    const val = Math.max(0, Math.min(1, Number(m.heatMarkerIntensityScoreNormalized) || 0));
    // Suppress YouTube's artificial t=0 replay spike so the waveform highlights real drops
    if (startMs < 3000 && val > 0.85 && markers.length > 10) {
      const neighbor = Number(markers[2]?.heatMarkerIntensityScoreNormalized || 0.25);
      return Math.min(val, neighbor);
    }
    return val;
  });
  const maxPeak = Math.max(0.01, ...rawValues);
  const values = rawValues.map((v) => v / maxPeak);
  if (values.length <= buckets) return values.map((v) => Number(v.toFixed(3)));

  const preview: number[] = [];
  const step = values.length / buckets;
  for (let i = 0; i < buckets; i++) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.floor((i + 1) * step));
    let maxVal = 0;
    for (let j = start; j < Math.min(values.length, end); j++) {
      if (values[j] > maxVal) maxVal = values[j];
    }
    preview.push(Number(maxVal.toFixed(3)));
  }
  return preview;
}

function extractDurationFromHtml(html: string): number | null {
  const match = html.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
  if (match) {
    const sec = parseInt(match[1], 10);
    if (Number.isFinite(sec) && sec > 0) return sec;
  }
  return null;
}

/**
 * Fetches YouTube watch page HTML and extracts the "Most Replayed" heatmap peak
 * to identify the song's best hook / chorus / beat drop window.
 */
export async function detectBestPartHeatmap(
  videoId: string,
  knownDurationSec?: number
): Promise<HeatmapResult> {
  const cleanId = videoId.trim();
  const initialDuration =
    knownDurationSec && Number.isFinite(knownDurationSec) && knownDurationSec > 0
      ? Math.floor(knownDurationSec)
      : 0;

  if (!/^[a-zA-Z0-9_-]{6,15}$/.test(cleanId)) {
    return computeFallback(cleanId, initialDuration || 180);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8500);

  try {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(cleanId)}&hl=en`;
    const res = await fetch(watchUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': DESKTOP_USER_AGENT,
        Accept:
          'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Cache-Control': 'no-cache',
        Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+417',
      },
      cache: 'no-store',
    });

    if (!res.ok) {
      return computeFallback(cleanId, initialDuration || 180);
    }

    const html = await res.text();
    const detectedDuration = extractDurationFromHtml(html);
    const durationSec = initialDuration || detectedDuration || 180;

    let markers: RawHeatMarker[] = [];
    const ytData = extractYtInitialData(html);
    if (ytData) {
      collectHeatMarkers(ytData, markers);
    }
    if (markers.length === 0) {
      markers = regexExtractHeatMarkers(html);
    }

    if (markers.length === 0) {
      return computeFallback(cleanId, durationSec);
    }

    // Sort by time to ensure clean preview waveform
    markers.sort(
      (a, b) => Number(a.timeRangeStartMillis || 0) - Number(b.timeRangeStartMillis || 0)
    );

    // Find peak marker index while ignoring YouTube's artificial opening spike (0–8s)
    // caused by initial page loads / replays on music videos.
    const introSkipMs = durationSec > 45 ? 8000 : 2000;
    let peakIdx = -1;
    let peakScore = -1;
    let scoreSum = 0;
    let scoreCount = 0;

    for (let i = 0; i < markers.length; i++) {
      const marker = markers[i];
      const score = Number(marker.heatMarkerIntensityScoreNormalized);
      const startMs = Number(marker.timeRangeStartMillis);
      if (!Number.isFinite(score) || !Number.isFinite(startMs)) continue;
      if (startMs < introSkipMs) continue;

      scoreSum += score;
      scoreCount++;
      if (score > peakScore) {
        peakScore = score;
        peakIdx = i;
      }
    }

    // Fallback to absolute highest only if no non-intro marker exists
    if (peakIdx === -1) {
      for (let i = 0; i < markers.length; i++) {
        const score = Number(markers[i].heatMarkerIntensityScoreNormalized);
        if (Number.isFinite(score) && score > peakScore) {
          peakScore = score;
          peakIdx = i;
        }
      }
    }

    if (peakIdx === -1 || peakScore <= 0) {
      return computeFallback(cleanId, durationSec);
    }

    const avgIntensity = scoreCount > 0 ? scoreSum / scoreCount : peakScore * 0.5;
    // Dynamic threshold relative to both the track's peak and average replay energy
    const rawThreshold = Math.max(peakScore * 0.60, avgIntensity * 1.15);
    const threshold = Math.min(peakScore * 0.92, rawThreshold);

    // Expand outward from the peak index while consecutive markers remain high-energy
    let leftIdx = peakIdx;
    while (leftIdx > 0) {
      const prev = markers[leftIdx - 1];
      const prevStartMs = Number(prev.timeRangeStartMillis);
      const prevScore = Number(prev.heatMarkerIntensityScoreNormalized);
      if (!Number.isFinite(prevScore) || prevStartMs < introSkipMs) break;
      if (prevScore >= threshold) leftIdx--;
      else break;
    }

    let rightIdx = peakIdx;
    while (rightIdx < markers.length - 1) {
      const next = markers[rightIdx + 1];
      const nextScore = Number(next.heatMarkerIntensityScoreNormalized);
      if (!Number.isFinite(nextScore)) break;
      if (nextScore >= threshold) rightIdx++;
      else break;
    }

    const avgBucketSec = Math.max(1, durationSec / Math.max(1, markers.length));
    const rightMarker = markers[rightIdx];
    const rightDurSec =
      Number.isFinite(Number(rightMarker.markerDurationMillis)) &&
      Number(rightMarker.markerDurationMillis) > 0
        ? Number(rightMarker.markerDurationMillis) / 1000
        : avgBucketSec;

    const rawStartSec = Math.floor(Number(markers[leftIdx].timeRangeStartMillis) / 1000);
    const rawEndSec = Math.ceil(
      Number(rightMarker.timeRangeStartMillis) / 1000 + rightDurSec
    );
    const peakStartSec = Math.floor(Number(markers[peakIdx].timeRangeStartMillis) / 1000);

    // Apply 3s lead-in so the hook / drop enters naturally
    let start_sec = Math.max(0, rawStartSec - BEST_PART_LEAD_IN_SEC);
    let end_sec = Math.min(durationSec, rawEndSec);

    const minBound = Math.min(MIN_CLIP_SEC, durationSec);
    const maxBound = Math.min(MAX_CLIP_SEC, durationSec);

    // Enforce minDuration = 35s (favoring slightly more forward playback around the peak)
    if (end_sec - start_sec < minBound) {
      const deficit = minBound - (end_sec - start_sec);
      const addBefore = Math.floor(deficit * 0.35);
      const addAfter = deficit - addBefore;
      start_sec = Math.max(0, start_sec - addBefore);
      end_sec = Math.min(durationSec, end_sec + addAfter);
      // If clamped at end, reclaim from start
      if (end_sec - start_sec < minBound) {
        start_sec = Math.max(0, end_sec - minBound);
      }
      // If clamped at start, reclaim from end
      if (end_sec - start_sec < minBound) {
        end_sec = Math.min(durationSec, start_sec + minBound);
      }
    }

    // Enforce maxDuration = 120s while keeping the peak solidly inside the clip
    if (end_sec - start_sec > maxBound) {
      let trimmedStart = start_sec;
      let trimmedEnd = end_sec;
      while (trimmedEnd - trimmedStart > maxBound) {
        const leftGap = peakStartSec - trimmedStart;
        const rightGap = trimmedEnd - peakStartSec;
        if (leftGap >= rightGap && trimmedStart < peakStartSec - BEST_PART_LEAD_IN_SEC) {
          trimmedStart++;
        } else if (trimmedEnd > peakStartSec + 5) {
          trimmedEnd--;
        } else {
          trimmedStart++;
        }
      }
      start_sec = Math.max(0, trimmedStart);
      end_sec = Math.min(durationSec, trimmedEnd);
    }

    // Safety guard: end_sec > start_sec
    if (end_sec <= start_sec) {
      return computeFallback(cleanId, durationSec);
    }

    return {
      video_id: cleanId,
      start_sec,
      end_sec,
      duration_sec: durationSec,
      has_heatmap: true,
      peak_sec: peakStartSec,
      peak_intensity: Number(peakScore.toFixed(3)),
      markers_preview: downsamplePreview(markers, 48),
    };
  } catch {
    return computeFallback(cleanId, initialDuration || 180);
  } finally {
    clearTimeout(timeout);
  }
}
