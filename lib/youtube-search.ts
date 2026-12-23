import yts from 'yt-search';
import type { SearchResult } from '@/types';
import { getCachedSearch, setCachedSearch } from './search-cache';
import { getYoutubeThumbnail } from './utils';

const MIN_MUSIC_SEC = 90; // 1.5 min
const MAX_MUSIC_SEC = 480; // 8 min
const MAX_RESULTS = 8;

const NON_MUSIC_TITLE_PATTERN =
  /\b(podcast|interview|trailer|teaser|vlog|reaction|review|explained|tutorial|news|comedy|standup|stand-up|episode|full movie|scene|gameplay|shorts|unboxing|debate|documentary|lecture|audiobook|webinar|prank|skit|challenge|compilation|1 hour|2 hour|nonstop|non-stop|jukebox)\b/i;

const MUSIC_AUTHOR_PATTERN =
  /(-\s*topic\b|\bvevo\b|t-series|sony music|zee music|\byrf\b|\btips\b|saregama|speed records|universal music|warner music|atlantic records|columbia records|republic records|def jam|interscope|spinnin|monstercat|desi melodi|white hill|geet mp3|jatt life|official|music|records|audio|beats|label|productions)/i;

const MUSIC_SIGNAL_PATTERN =
  /\b(song|songs|audio|lyrical|lyric|lyrics|official video|music video|official audio|remix|cover|mashup|acoustic|unplugged|visualizer|ft\.?|feat\.?|prod\.?|single|track|ost|soundtrack|anthem|theme song)\b/i;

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
  if (NON_MUSIC_TITLE_PATTERN.test(title)) return false;

  const author = String(video.author?.name || '');
  const description = String(video.description || '');

  const hasMusicAuthor = MUSIC_AUTHOR_PATTERN.test(author);
  const hasMusicTitle = MUSIC_SIGNAL_PATTERN.test(title);
  const hasMusicDesc = MUSIC_SIGNAL_PATTERN.test(description);

  return hasMusicAuthor || hasMusicTitle || hasMusicDesc;
}

export async function searchYouTubeMusic(rawQuery: string): Promise<{
  results: SearchResult[];
  cached: boolean;
}> {
  const query = rawQuery.trim();
  if (!query) {
    return { results: [], cached: false };
  }

  const cached = getCachedSearch(query);
  if (cached) {
    return { results: cached, cached: true };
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

      if (filtered.length >= MAX_RESULTS) break;
    }
  };

  // Run primary search first
  await collectFromSearch(query);

  // If the query itself was brief (e.g. song name only) and yielded few verified
  // music tracks, augment with a music-intent search — unless the query explicitly
  // asks for a non-music category (e.g. "podcast", "vlog", "tutorial").
  if (filtered.length < 3 && !NON_MUSIC_TITLE_PATTERN.test(query)) {
    await collectFromSearch(`${query} song audio`);
  }

  setCachedSearch(query, filtered);
  return { results: filtered, cached: false };
}
