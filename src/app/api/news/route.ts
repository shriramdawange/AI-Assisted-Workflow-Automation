import { NextResponse } from 'next/server';
import { filterArticles, getDailyNews } from '@/lib/news/scraper';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/news
 * Optional filters: ?category=Agentic%20AI&q=agents&sourceId=openai&refresh=1
 * The dashboard fetches the full payload once and filters client-side;
 * these params exist for cron jobs, scripts and other consumers.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const force = searchParams.get('refresh') === '1' || searchParams.get('refresh') === 'true';
    const payload = await getDailyNews({ force });
    const category = searchParams.get('category') ?? undefined;
    const query = searchParams.get('q') ?? undefined;
    const sourceId = searchParams.get('sourceId') ?? undefined;

    const filtered = category || query || sourceId
      ? filterArticles(payload.articles, { category, query, sourceId })
      : payload.articles;

    return NextResponse.json(
      { ...payload, articles: filtered },
      {
        headers: {
          // Allow CDN caching for a few minutes without serving stale news for long.
          'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=900',
        },
      },
    );
  } catch (error) {
    console.error('News API failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Daily news could not be loaded. Try refreshing in a moment.' }, { status: 500 });
  }
}
