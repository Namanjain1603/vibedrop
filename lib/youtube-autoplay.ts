import type { HeatmapResult, QueueItem, SearchResult } from '@/types';
import {
  isDuplicateSongTitle,
  NON_MUSIC_TITLE_PATTERN,
  normalizeSongKey,
  searchYouTubeMusic,
} from './youtube-search';
import { detectBestPartHeatmap, isLegacyFixedHeatmapCache } from './youtube-heatmap';
import { getHeatmapPreview, getSongCache, saveHeatmapPreview, setSongCache } from './store';

const MIN_AUTOPLAY_SEC = 120; // 2 min
const MAX_AUTOPLAY_SEC = 420; // 7 min

const FALLBACK_PARTY_QUERIES = [
  'latest Bollywood party hit song',
  'Bollywood dance club hit song',
  '2010s Bollywood club anthem song',
  'Punjabi dance party hit song',
  'Hindi roadtrip hit song',
  'global pop EDM dance hit song',
  'Arijit Singh hit song official',
  'Diljit Dosanjh hit song official',
  'Badshah party hit song official',
  'AP Dhillon hit song official',
  'Karan Aujla hit song official',
  'Shreya Ghoshal hit song official',
  'Pritam Bollywood hit song',
  'The Weeknd hit song official',
  'Dua Lipa dance hit song official',
  'Calvin Harris EDM party song',
  'Neha Kakkar Yo Yo Honey Singh party song',
  'Shubh Punjabi hit song official',
];

function cleanSeedText(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/\([^)]*(official|video|audio|lyrics|hd|4k|visualizer|remastered|feat\.?|ft\.?|from)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\|.*$/g, ' ')
    .replace(/\b(official|music|video|lyrics|lyric|audio|full song|vevo|topic|records|entertainment|series|hd|4k)\b/gi, ' ')
    .replace(/[-_–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50);
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildSearchQueries(seedTrack: QueueItem | null): string[] {
  const seedQueries: string[] = [];

  if (seedTrack) {
    const author = cleanSeedText(seedTrack.author);
    const title = cleanSeedText(seedTrack.title);

    if (author && author.toLowerCase() !== 'unknown artist') {
      seedQueries.push(`${author} hit party song`);
      seedQueries.push(`${author} popular song`);
    }
    if (title) {
      seedQueries.push(`${title} similar songs`);
    }
  }

  // Mix 1 random seed query (when available) with a shuffled diverse party pool
  // so Auto-DJ keeps the vibe fresh without repeating the same 5–6 tracks.
  const shuffledFallbacks = shuffle(FALLBACK_PARTY_QUERIES);
  const shuffledSeeds = shuffle(seedQueries);

  if (shuffledSeeds.length > 0) {
    return [
      shuffledFallbacks[0],
      shuffledSeeds[0],
      ...shuffledFallbacks.slice(1, 6),
      ...shuffledSeeds.slice(1),
    ];
  }

  return shuffledFallbacks.slice(0, 7);
}

export interface AutoplayRecommendation {
  video_id: string;
  title: string;
  author: string;
  thumbnail: string;
  duration_sec: number;
  start_sec: number;
  end_sec: number;
  has_heatmap: boolean;
  markers_preview?: number[];
  seed_query: string;
}

export async function pickAutoplayRecommendation(options: {
  seedTrack: QueueItem | null;
  excludeVideoIds: Set<string>;
  excludeTitles?: string[];
}): Promise<AutoplayRecommendation | null> {
  const { seedTrack, excludeVideoIds, excludeTitles = [] } = options;

  // Build normalized title dedup set from all queued/played/skipped songs in this room
  const excludedTitleKeys = new Set<string>();
  for (const title of excludeTitles) {
    const key = normalizeSongKey(title);
    if (key) excludedTitleKeys.add(key);
  }
  if (seedTrack?.title) {
    const seedKey = normalizeSongKey(seedTrack.title);
    if (seedKey) excludedTitleKeys.add(seedKey);
  }

  const queries = buildSearchQueries(seedTrack);

  let chosen: SearchResult | null = null;
  let chosenQuery = '';

  for (const query of queries) {
    let results: SearchResult[] = [];
    try {
      // Fetch wider result set (top 20) before deduplicating
      const searchRes = await searchYouTubeMusic(query, { limit: 20, bypassCache: true });
      results = searchRes.results;
    } catch {
      continue;
    }

    const candidates = results.filter((r) => {
      if (!r.videoId || excludeVideoIds.has(r.videoId)) return false;
      if (r.seconds < MIN_AUTOPLAY_SEC || r.seconds > MAX_AUTOPLAY_SEC) return false;
      if (NON_MUSIC_TITLE_PATTERN.test(r.title)) return false;
      if (isDuplicateSongTitle(r.title, excludedTitleKeys)) return false;
      return true;
    });

    if (candidates.length > 0) {
      // Pick randomly across the whole filtered pool for maximum variety
      const topPool = candidates.slice(0, Math.min(12, candidates.length));
      chosen = topPool[Math.floor(Math.random() * topPool.length)];
      chosenQuery = query;
      break;
    }
  }

  if (!chosen) return null;

  // Lookup cached heatmap or detect real best part
  const cached = await getSongCache(chosen.videoId);
  let heatmap: HeatmapResult;

  if (cached && !isLegacyFixedHeatmapCache(cached)) {
    heatmap = {
      video_id: cached.video_id,
      start_sec: cached.start_sec,
      end_sec: cached.end_sec,
      duration_sec: cached.duration_sec || chosen.seconds,
      has_heatmap: cached.has_heatmap,
      markers_preview: getHeatmapPreview(chosen.videoId),
      cached: true,
    };
  } else {
    heatmap = await detectBestPartHeatmap(chosen.videoId, chosen.seconds);
    await setSongCache({
      video_id: heatmap.video_id,
      start_sec: heatmap.start_sec,
      end_sec: heatmap.end_sec,
      duration_sec: heatmap.duration_sec,
      has_heatmap: heatmap.has_heatmap,
    });
    if (heatmap.markers_preview) {
      saveHeatmapPreview(heatmap.video_id, heatmap.markers_preview);
    }
  }

  return {
    video_id: chosen.videoId,
    title: chosen.title,
    author: chosen.author || 'Unknown Artist',
    thumbnail: chosen.thumbnail,
    duration_sec: Math.max(1, heatmap.duration_sec || chosen.seconds),
    start_sec: heatmap.start_sec,
    end_sec: heatmap.end_sec,
    has_heatmap: heatmap.has_heatmap,
    markers_preview: heatmap.markers_preview,
    seed_query: chosenQuery,
  };
}
