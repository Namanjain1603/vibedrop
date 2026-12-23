import { NextRequest, NextResponse } from 'next/server';
import { searchYouTubeMusic } from '@/lib/youtube-search';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get('q')?.trim() || '';
  if (!q) {
    return NextResponse.json({ results: [], cached: false });
  }

  try {
    const { results, cached } = await searchYouTubeMusic(q);
    return NextResponse.json({
      results,
      cached,
      query: q,
      ...(results.length === 0
        ? { message: 'Only music tracks can be added to the party queue.' }
        : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Search failed';
    return NextResponse.json({ error: message, results: [] }, { status: 500 });
  }
}
