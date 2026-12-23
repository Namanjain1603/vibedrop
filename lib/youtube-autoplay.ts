import type { HeatmapResult, QueueItem, SearchResult } from '@/types';
import { searchYouTubeMusic } from './youtube-search';
import { detectBestPartHeatmap, isLegacyFixedHeatmapCache } from './youtube-heatmap';
import { getHeatmapPreview, getSongCache, saveHeatmapPreview, setSongCache } from './store';

const FALLBACK_PARTY_QUERIES = [
  'Bollywood party dance hit song',
  'Diljit Dosanjh hit party song',
  'Punjabi dance banger song',
  'AP Dhillon hit song',
  'Badshah upbeat party song',
  'The Weeknd Dua Lipa dance hit',
  'Global pop club banger song',
  'Arijit Singh upbeat hit song',
  'Calvin Harris Avicii party anthem',
  'Karan Aujla hit song',
];

const COMPILATION_NOISE =
  /\b(jukebox|nonstop|non-stop|mashup|megamix|1 hour|2 hour|full album|playlist|lo-fi|lofi|slowed|reverb|karaoke|instrumental|reaction|tutorial|interview|podcast|status|shorts)\b/i;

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
  const queries: string[] = [];

  if (seedTrack) {
    const author = cleanSeedText(seedTrack.author);
    const title = cleanSeedText(seedTrack.title);

    if (author && author.toLowerCase() !== 'unknown artist') {
      queries.push(`${author} hit party song`);
      queries.push(`${author} popular song`);
    }
    if (title) {
      queries.push(`${title} similar songs`);
    }
    if (author && title) {
      queries.push(`${author} ${title.split(' ').slice(0, 2).join(' ')} vibe song`);
    }
  }

  // Append shuffled party fallbacks so Auto-DJ never runs out of songs
  queries.push(...shuffle(FALLBACK_PARTY_QUERIES).slice(0, 4));
  return queries;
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
}): Promise<AutoplayRecommendation | null> {
  const { seedTrack, excludeVideoIds } = options;
  const queries = buildSearchQueries(seedTrack);

  let chosen: SearchResult | null = null;
  let chosenQuery = '';

  for (const query of queries) {
    let results: SearchResult[] = [];
    try {
      const searchRes = await searchYouTubeMusic(query);
      results = searchRes.results;
    } catch {
      continue;
    }

    const candidates = results.filter((r) => {
      if (!r.videoId || excludeVideoIds.has(r.videoId)) return false;
      if (r.seconds < 90 || r.seconds > 420) return false;
      if (COMPILATION_NOISE.test(r.title)) return false;
      return true;
    });

    // Fallback to looser duration filter if strict pool was empty
    const pool =
      candidates.length > 0
        ? candidates
        : results.filter((r) => r.videoId && !excludeVideoIds.has(r.videoId));

    if (pool.length > 0) {
      // Pick randomly from top 4 matches to keep the party feeling fresh & varied
      const topSlice = pool.slice(0, Math.min(4, pool.length));
      chosen = topSlice[Math.floor(Math.random() * topSlice.length)];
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
