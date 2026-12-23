import type { SearchResult } from '@/types';
import { normalizeQuery } from './utils';

interface CacheEntry {
  results: SearchResult[];
  expiresAt: number;
}

const TTL_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ENTRIES = 200;

declare global {
  var __vibedropSearchCache: Map<string, CacheEntry> | undefined;
}

function getCache(): Map<string, CacheEntry> {
  if (!globalThis.__vibedropSearchCache) {
    globalThis.__vibedropSearchCache = new Map();
  }
  return globalThis.__vibedropSearchCache;
}

export function getCachedSearch(rawQuery: string): SearchResult[] | null {
  const key = `v2:${normalizeQuery(rawQuery)}`;
  if (key === 'v2:') return null;
  const cache = getCache();
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.results;
}

export function setCachedSearch(rawQuery: string, results: SearchResult[]): void {
  const key = `v2:${normalizeQuery(rawQuery)}`;
  if (key === 'v2:') return;
  const cache = getCache();

  // Evict oldest entries if cache grows too large
  if (cache.size >= MAX_ENTRIES) {
    const firstKey = cache.keys().next().value;
    if (firstKey) cache.delete(firstKey);
  }

  cache.set(key, {
    results,
    expiresAt: Date.now() + TTL_MS,
  });
}
