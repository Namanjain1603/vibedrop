import type { HeatmapResult, QueueItem, SearchResult } from '@/types';
import {
  hasPositiveMusicSignal,
  isBlockedMusicVideo,
  isDuplicateSongTitle,
  normalizeSongKey,
  searchYouTubeMusic,
} from './youtube-search';
import { detectBestPartHeatmap, isLegacyFixedHeatmapCache } from './youtube-heatmap';
import { getHeatmapPreview, getSongCache, saveHeatmapPreview, setSongCache } from './store';

export interface AutoDJPrefs {
  mode?: 'language' | 'occasion';
  languages: string[];
  moodsByLanguage: Record<string, string[]>;
  occasions?: string[];
  occasionLanguages?: string[];
}

export const MIN_AUTOPLAY_SEC = 120; // 2 min
export const MAX_AUTOPLAY_SEC = 420; // 7 min

const OCCASION_QUERY_MAP: Record<string, string[]> = {
  Haldi: [
    'bollywood haldi song official',
    'haldi ceremony song hindi',
    'latest haldi dance song',
    'haldi rasam song punjabi hindi',
    'wedding haldi function song',
  ],
  Mehndi: [
    'mehndi song bollywood official',
    'shaadi mehndi song hindi',
    'punjabi mehndi dance song',
    'mehndi ki raat song',
    'wedding mehndi hit song',
  ],
  Sangeet: [
    'sangeet dance song bollywood',
    'wedding sangeet hit song hindi',
    'punjabi wedding sangeet dance song',
    'family sangeet dance song official',
    'shaadi sangeet party song',
  ],
  Baraat: [
    'baraat dance song official',
    'punjabi dhol wedding dance song',
    'dj baraat hit song hindi',
    'indian wedding baraat song',
    'high energy baraat dance song',
  ],
  Reception: [
    'wedding reception dance song bollywood',
    'couple reception romantic song hindi',
    'reception party hit song official',
    'grand reception entry song',
    'wedding reception celebration song',
  ],
  'Birthday Party': [
    'birthday party dance song bollywood',
    'birthday celebration song hindi english',
    'club dance party hit song',
    'happy birthday party anthem song',
    'upbeat birthday dance hit official',
  ],
  'House Party': [
    'house party dance song bollywood',
    'house party anthem hindi punjabi',
    'weekend house party hit song',
    'club house party song official',
    'late night house party dance song',
  ],
  Anniversary: [
    'romantic anniversary song bollywood',
    'love song hindi official',
    'classic romantic hit song',
    'couple love song bollywood',
    'anniversary special romantic song',
  ],
  Farewell: [
    'farewell friendship song bollywood',
    'college farewell emotional song hindi',
    'dosti Yaariyan song official',
    'school farewell memorable song',
    'nostalgic farewell anthem hindi',
  ],
  'Freshers / College Party': [
    'college party dance song bollywood',
    'freshers party anthem hindi punjabi',
    'campus dance hit song official',
    'youth party song bollywood',
    'energetic college fest dance song',
  ],
  'New Year / Festive': [
    'new year party dance song bollywood',
    'festive celebration song hindi',
    'diwali new year party hit song',
    'big night dance anthem official',
    'festive dance hit punjabi hindi',
  ],
  'Long Drive / Road Trip': [
    'road trip song hindi official',
    'long drive Bollywood chill song',
    'highway travel hit song',
    'punjabi long drive song official',
    'feel good road trip anthem',
  ],
  'Gym / Workout': [
    'gym workout motivation song official',
    'high energy workout hit punjabi hindi',
    'pump up gym anthem english',
    'running workout beat song',
    'intense training music official',
  ],
  'Chill / Cafe': [
    'acoustic chill song hindi official',
    'indie cafe vibe song',
    'soft romantic unplugged song',
    'english chill pop song official',
    'mellow acoustic evening song',
  ],
  'Late Night': [
    'late night drive song hindi official',
    'midnight chill vibe song',
    'soulful late night love song',
    'slow pop late night song english',
    'moody night vibe song official',
  ],
};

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

function buildPreferenceQueries(prefs: AutoDJPrefs): string[] {
  const queries: string[] = [];
  const languages = Array.isArray(prefs.languages)
    ? prefs.languages.map((l) => l.trim()).filter(Boolean)
    : [];
  const moodsMap = prefs.moodsByLanguage || {};

  for (const lang of languages) {
    const rawMoods = moodsMap[lang];
    const moods = Array.isArray(rawMoods)
      ? rawMoods.map((m) => m.trim()).filter(Boolean)
      : [];

    if (moods.length > 0) {
      for (const mood of moods) {
        queries.push(`${lang} ${mood} song official`);
        queries.push(`${lang} ${mood} hit song`);
      }
    } else {
      queries.push(`${lang} hit song official`);
      queries.push(`${lang} party dance song`);
      queries.push(`${lang} latest popular song`);
      queries.push(`${lang} superhit song audio`);
    }
  }

  return shuffle(queries);
}

function buildOccasionQueries(prefs: AutoDJPrefs): string[] {
  const occasions = Array.isArray(prefs.occasions)
    ? prefs.occasions.map((o) => o.trim()).filter(Boolean)
    : [];
  if (occasions.length === 0) return [];

  const selectedLanguages = Array.isArray(prefs.occasionLanguages)
    ? prefs.occasionLanguages
        .map((l) => l.trim())
        .filter((l) => l.length > 0 && l.toLowerCase() !== 'all')
    : [];

  const blendedQueries: string[] = [];
  const baseQueries: string[] = [];

  for (const occasion of occasions) {
    const curated = OCCASION_QUERY_MAP[occasion] || [
      `${occasion} song official`,
      `${occasion} hit song`,
      `${occasion} dance party song`,
      `${occasion} popular song audio`,
    ];

    if (selectedLanguages.length > 0) {
      for (const lang of selectedLanguages) {
        const cleanOccasion = occasion.replace(/\s*\/\s*/g, ' ');
        blendedQueries.push(`${lang} ${cleanOccasion} song official`);
        blendedQueries.push(`${lang} ${cleanOccasion} dance hit song`);
        blendedQueries.push(`${lang} ${cleanOccasion} popular song`);
        // Include curated queries that already target this language
        const lowerLang = lang.toLowerCase();
        for (const q of curated) {
          if (q.toLowerCase().includes(lowerLang)) {
            blendedQueries.push(q);
          }
        }
      }
    }

    baseQueries.push(...curated);
  }

  if (selectedLanguages.length > 0 && blendedQueries.length > 0) {
    return shuffle(Array.from(new Set(blendedQueries)));
  }

  return shuffle(Array.from(new Set(baseQueries)));
}

function buildSearchQueries(seedTrack: QueueItem | null, prefs?: AutoDJPrefs | null): string[] {
  if (prefs?.mode === 'occasion' && Array.isArray(prefs.occasions) && prefs.occasions.length > 0) {
    const occasionQueries = buildOccasionQueries(prefs);
    if (occasionQueries.length > 0) {
      return occasionQueries.slice(0, 10);
    }
  }

  if (prefs && Array.isArray(prefs.languages) && prefs.languages.length > 0) {
    const prefQueries = buildPreferenceQueries(prefs);
    if (prefQueries.length > 0) {
      return prefQueries.slice(0, 10);
    }
  }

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
  prefs?: AutoDJPrefs | null;
}): Promise<AutoplayRecommendation | null> {
  const { seedTrack, excludeVideoIds, excludeTitles = [], prefs } = options;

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

  const queries = buildSearchQueries(seedTrack, prefs);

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
      if (isBlockedMusicVideo(r.title, r.author)) return false;
      if (isDuplicateSongTitle(r.title, excludedTitleKeys)) return false;
      return true;
    });

    if (candidates.length > 0) {
      // Strongly prefer videos with official label/channel or explicit music title signals
      const verifiedMusicCandidates = candidates.filter((r) =>
        hasPositiveMusicSignal(r.title, r.author)
      );
      const selectionPool =
        verifiedMusicCandidates.length > 0 ? verifiedMusicCandidates : candidates;

      // Pick randomly across the whole filtered pool for maximum variety
      const topPool = selectionPool.slice(0, Math.min(12, selectionPool.length));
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
