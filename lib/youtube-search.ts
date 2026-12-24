import yts from 'yt-search';
import type { SearchResult } from '@/types';
import { getCachedSearch, setCachedSearch } from './search-cache';
import { getYoutubeThumbnail } from './utils';

const MIN_MUSIC_SEC = 90; // 1.5 min
const MAX_MUSIC_SEC = 480; // 8 min
const DEFAULT_MAX_RESULTS = 8;

export const NON_MUSIC_TITLE_PATTERN =
  /\b(every singer|famous song|podcast|interview|trailer|teaser|vlog|reaction|review|explained|tutorial|news|comedy|standup|stand-up|episode|full movie|scene|gameplay|shorts|unboxing|debate|documentary|lecture|audiobook|webinar|prank|skit|challenge|compilation|1 hour|2 hour|nonstop|non-stop|non stop|jukebox|vs|versus|comparison|compare|c-ompare|ranking|ranked|top 5|top 10|top 20|top 50|most viewed|most streamed|billion views|evolution of|history of|timeline|data comparison|bar chart|best of|mashup|megamix|playlist|slowed|reverb|8d|lofi|lo-fi|status|whatsapp|edits?|behind the scenes|making of)\b/i;

export const NON_MUSIC_AUTHOR_PATTERN =
  /\b(compare|c-ompare|ranking|stats|data|watchmojo|facts|top 10|chart|info|compilation|edits)\b/i;

export const POSITIVE_MUSIC_AUTHOR_PATTERN =
  /(-\s*topic\b|\bvevo\b|t-series|sony music|zee music|\byrf\b|\btips\b|saregama|speed records|universal|warner|atlantic records|columbia records|republic records|def jam|interscope|spinnin|monstercat|desi melodi|white hill|geet mp3|jatt life)/i;

export const POSITIVE_MUSIC_TITLE_PATTERN =
  /\b(official|audio|lyrics?|lyric|music video|full song|full video)\b/i;

const MUSIC_AUTHOR_PATTERN =
  /(-\s*topic\b|\bvevo\b|t-series|sony music|zee music|\byrf\b|\btips\b|saregama|speed records|universal music|warner music|atlantic records|columbia records|republic records|def jam|interscope|spinnin|monstercat|desi melodi|white hill|geet mp3|jatt life|official|music|records|audio|beats|label|productions)/i;

const MUSIC_SIGNAL_PATTERN =
  /\b(song|songs|audio|lyrical|lyric|lyrics|official video|music video|official audio|remix|cover|acoustic|unplugged|visualizer|ft\.?|feat\.?|prod\.?|single|track|ost|soundtrack|anthem|theme song)\b/i;

/**
 * Returns true if the video title or channel/author name matches any blocked
 * comparison, ranking, compilation, stats, or non-music keyword (case-insensitive).
 */
export function isBlockedMusicVideo(
  title: string | null | undefined,
  author: string | null | undefined
): boolean {
  const safeTitle = String(title || '');
  const safeAuthor = String(author || '');
  return (
    NON_MUSIC_TITLE_PATTERN.test(safeTitle) ||
    NON_MUSIC_TITLE_PATTERN.test(safeAuthor) ||
    NON_MUSIC_AUTHOR_PATTERN.test(safeAuthor) ||
    NON_MUSIC_AUTHOR_PATTERN.test(safeTitle)
  );
}

/**
 * Returns true if the video looks like a genuine song/music upload based on
 * official music label/channel patterns or music keywords in the title.
 */
export function hasPositiveMusicSignal(
  title: string | null | undefined,
  author: string | null | undefined
): boolean {
  const safeTitle = String(title || '');
  const safeAuthor = String(author || '');
  return (
    POSITIVE_MUSIC_AUTHOR_PATTERN.test(safeAuthor) ||
    POSITIVE_MUSIC_TITLE_PATTERN.test(safeTitle)
  );
}

const TITLE_NOISE_WORDS_PATTERN =
  /\b(official|video|full|song|audio|lyrical|lyric|hd|4k|music|version|extended|remix|ft|feat|presents)\b/g;

/**
 * Normalizes a YouTube song title into a canonical dedup key so different uploads
 * of the same track (Official Video, Full Video, Lyrical Video, etc.) match cleanly.
 */
export function normalizeSongKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\|.*$/g, ' ')
    .replace(TITLE_NOISE_WORDS_PATTERN, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Returns true if `candidateTitle` matches any key in `existingKeys` by exact
 * normalized key OR high token overlap (>= 80%).
 */
export function isDuplicateSongTitle(
  candidateTitle: string,
  existingKeys: Set<string>
): boolean {
  const key = normalizeSongKey(candidateTitle);
  if (!key) return false;
  if (existingKeys.has(key)) return true;

  const candidateTokens = new Set(key.split(' ').filter((t) => t.length >= 2));
  if (candidateTokens.size === 0) return false;

  for (const existing of existingKeys) {
    if (!existing) continue;
    if (existing.includes(key) || key.includes(existing)) {
      if (Math.min(existing.length, key.length) >= 6) return true;
    }

    const existingTokens = new Set(existing.split(' ').filter((t) => t.length >= 2));
    if (existingTokens.size === 0) continue;

    let overlap = 0;
    for (const token of candidateTokens) {
      if (existingTokens.has(token)) overlap++;
    }
    const minSize = Math.min(candidateTokens.size, existingTokens.size);
    if (minSize > 0 && overlap / minSize >= 0.8) {
      return true;
    }
  }

  return false;
}

function isMusicCandidate(video: {
  title?: string;
  author?: { name?: string };
  description?: string;
  seconds?: number;
}): boolean {
  const seconds = Number(video.seconds || 0);
  if (seconds < MIN_MUSIC_SEC || seconds > MAX_MUSIC_SEC) return false;

  const title = String(video.title || '');
  if (!title.trim()) return false;

  const author = String(video.author?.name || '');
  if (isBlockedMusicVideo(title, author)) return false;

  const description = String(video.description || '');

  const hasMusicAuthor = MUSIC_AUTHOR_PATTERN.test(author);
  const hasMusicTitle = MUSIC_SIGNAL_PATTERN.test(title);
  const hasMusicDesc = MUSIC_SIGNAL_PATTERN.test(description);

  return hasMusicAuthor || hasMusicTitle || hasMusicDesc;
}

export async function searchYouTubeMusic(
  rawQuery: string,
  options?: { limit?: number; bypassCache?: boolean }
): Promise<{
  results: SearchResult[];
  cached: boolean;
}> {
  const query = rawQuery.trim();
  const limit = Math.max(1, Math.min(25, options?.limit ?? DEFAULT_MAX_RESULTS));
  if (!query) {
    return { results: [], cached: false };
  }

  const useCache = !options?.bypassCache && limit === DEFAULT_MAX_RESULTS;
  if (useCache) {
    const cached = getCachedSearch(query);
    if (cached) {
      return { results: cached, cached: true };
    }
  }

  const filtered: SearchResult[] = [];
  const seenIds = new Set<string>();

  const collectFromSearch = async (searchQuery: string) => {
    const searchRes = await yts(searchQuery);
    const videos = Array.isArray(searchRes?.videos) ? searchRes.videos : [];

    for (const v of videos) {
      const videoId = String(v.videoId || '').trim();
      if (!videoId || seenIds.has(videoId)) continue;
      if (!isMusicCandidate(v)) continue;

      seenIds.add(videoId);
      filtered.push({
        videoId,
        title: String(v.title || 'Untitled Track').trim(),
        author: String(v.author?.name || 'Unknown Artist').trim(),
        duration: String(v.timestamp || ''),
        seconds: Math.floor(Number(v.seconds || 0)),
        thumbnail: v.thumbnail || getYoutubeThumbnail(videoId),
      });

      if (filtered.length >= limit) break;
    }
  };

  // Run primary search first
  await collectFromSearch(query);

  // If the query itself was brief (e.g. song name only) and yielded few verified
  // music tracks, augment with a music-intent search — unless the query explicitly
  // asks for a non-music category (e.g. "podcast", "vlog", "tutorial").
  if (filtered.length < Math.min(3, limit) && !NON_MUSIC_TITLE_PATTERN.test(query)) {
    await collectFromSearch(`${query} song audio`);
  }

  if (useCache) {
    setCachedSearch(query, filtered);
  }
  return { results: filtered, cached: false };
}
