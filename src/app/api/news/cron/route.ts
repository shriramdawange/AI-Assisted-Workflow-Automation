import { NextResponse } from 'next/server';
import { getDailyNews } from '@/lib/news/scraper';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * GET /api/news/cron — daily scrape triggered by Vercel Cron
 * (see vercel.json: "30 1 * * *" ≈ 07:00 IST) or any external scheduler.
 *
 * Set CRON_SECRET in the environment: Vercel automatically sends
 * `Authorization: Bearer <CRON_SECRET>` to cron routes. Without the
 * secret configured the route stays open — set it before production.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const authorization = request.headers.get('authorization');
    if (authorization !== `Bearer ${secret}`) {
      return NextResponse.json({ error: 'Unauthorized cron request.' }, { status: 401 });
    }
  }
  try {
    const payload = await getDailyNews({ force: true });
    return NextResponse.json({
      ok: true,
      runAt: payload.generatedAt,
      live: payload.live,
      articles: payload.counts.total,
      storiesToday: payload.counts.today,
      liveSources: payload.counts.liveSources,
      totalSources: payload.counts.totalSources,
      byCategory: payload.counts.byCategory,
      headline: payload.digest.headline,
    });
  } catch (error) {
    console.error('Daily news cron failed:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Daily scrape failed.' }, { status: 502 });
  }
}
