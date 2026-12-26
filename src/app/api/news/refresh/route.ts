import { NextResponse } from 'next/server';
import { getDailyNews } from '@/lib/news/scraper';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST /api/news/refresh — bypasses the cache and re-scrapes every feed now.
 * Open in demo/local use; protect with your own auth layer in production
 * if you do not want anonymous users triggering scrapes.
 */
export async function POST() {
  try {
    const payload = await getDailyNews({ force: true });
    return NextResponse.json(
      { refreshedAt: payload.generatedAt, live: payload.live, total: payload.counts.total, liveSources: payload.counts.liveSources },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('News refresh failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Refresh failed. The feeds may be temporarily unreachable.' }, { status: 502 });
  }
}
