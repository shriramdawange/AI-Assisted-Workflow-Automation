import type { NewsArticle, SourceStatus } from './types';

/**
 * Best-effort Supabase/Postgres persistence for scraped stories.
 *
 * The dashboard works with zero configuration (in-memory cache + live
 * fetch). When DATABASE_URL is present, each scrape upserts the top
 * stories into `news_articles` and records a row in `news_runs`, so the
 * daily cron leaves a durable archive. Failures here never break the API.
 */
export async function persistNewsRun(articles: NewsArticle[], sources: SourceStatus[], live: boolean): Promise<void> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return;
  try {
    const { Pool } = await import('pg');
    const pool = new Pool({
      connectionString,
      ssl: process.env.DATABASE_SSL === 'false' ? undefined : { rejectUnauthorized: false },
      max: 1,
    });
    try {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS news_articles (
          id text PRIMARY KEY,
          title text NOT NULL,
          link text NOT NULL,
          summary text NOT NULL DEFAULT '',
          image_url text,
          author text,
          source_id text NOT NULL,
          source_name text NOT NULL,
          category text NOT NULL,
          tags jsonb NOT NULL DEFAULT '[]'::jsonb,
          published_at timestamptz NOT NULL,
          fetched_at timestamptz NOT NULL,
          read_minutes integer NOT NULL DEFAULT 3,
          score integer NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS news_runs (
          id text PRIMARY KEY,
          started_at timestamptz NOT NULL,
          live boolean NOT NULL,
          article_count integer NOT NULL,
          live_sources integer NOT NULL,
          total_sources integer NOT NULL
        );
      `);
      const now = new Date().toISOString();
      for (const article of articles.slice(0, 150)) {
        await pool.query(
          `INSERT INTO news_articles
             (id, title, link, summary, image_url, author, source_id, source_name, category, tags, published_at, fetched_at, read_minutes, score)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
           ON CONFLICT (id) DO NOTHING`,
          [
            article.id, article.title, article.link, article.summary, article.imageUrl ?? null,
            article.author ?? null, article.sourceId, article.sourceName, article.category,
            JSON.stringify(article.tags), article.publishedAt, article.fetchedAt,
            article.readMinutes, article.score,
          ],
        );
      }
      await pool.query(
        'INSERT INTO news_runs (id, started_at, live, article_count, live_sources, total_sources) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING',
        [
          `run-${now}`,
          now,
          live,
          articles.length,
          sources.filter((source) => source.ok).length,
          sources.length,
        ],
      );
    } finally {
      await pool.end().catch(() => undefined);
    }
  } catch (error) {
    console.warn('News persistence skipped:', error instanceof Error ? error.message : 'unknown error');
  }
}
