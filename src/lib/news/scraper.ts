import { createHash } from 'node:crypto';
import { NEWS_SOURCES } from './sources';
import { canonicalUrl, normalizeTitle, parseFeed } from './rss';
import { categorizeItem, estimateReadMinutes, trendingScore } from './categorize';
import { sampleArticles } from './sampleData';
import { persistNewsRun } from './persist';
import type {
  NewsArticle,
  NewsCategory,
  NewsDigest,
  NewsPayload,
  NewsSourceDef,
  SourceStatus,
} from './types';

const FETCH_TIMEOUT_MS = Number(process.env.NEWS_FETCH_TIMEOUT_MS ?? 8_000);
const CACHE_TTL_MS = Number(process.env.NEWS_CACHE_TTL_MS ?? 15 * 60 * 1000);
const MAX_ARTICLES = 400;

interface CacheEntry {
  at: number;
  payload: NewsPayload;
}

const globalForNews = globalThis as typeof globalThis & {
  __techPulseCache?: CacheEntry;
  __techPulseInflight?: Promise<NewsPayload> | null;
};

function articleId(canonicalLink: string): string {
  return createHash('sha256').update(canonicalLink).digest('hex').slice(0, 20);
}

async function fetchSource(source: NewsSourceDef, now: number): Promise<{ items: NewsArticle[]; status: SourceStatus }> {
  const fetchedAt = new Date(now).toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(source.url, {
      signal: controller.signal,
      headers: {
        'user-agent': 'TechPulseDaily/1.0 (+https://github.com/shriramdawange/AI-Assisted-Workflow-Automation; RSS reader)',
        accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*',
      },
      // Always revalidate on a forced scrape; Next fetch cache is bypassed
      // because we manage our own TTL cache below.
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const xml = await response.text();
    const parsed = parseFeed(xml, fetchedAt);
    const items = parsed.map((item) => {
      const link = canonicalUrl(item.link);
      const { category, tags, signal } = categorizeItem(item, source.categoryHint);
      return {
        id: articleId(link),
        title: item.title,
        link,
        summary: item.summary || item.title,
        imageUrl: item.imageUrl,
        author: item.author,
        sourceId: source.id,
        sourceName: source.name,
        category,
        tags,
        publishedAt: item.publishedAt,
        fetchedAt,
        readMinutes: estimateReadMinutes(item.summary),
        score: trendingScore(item.publishedAt, source.weight, signal, now),
      } satisfies NewsArticle;
    });
    return {
      items,
      status: { id: source.id, name: source.name, homepage: source.homepage, ok: items.length > 0, storyCount: items.length, fetchedAt },
    };
  } catch (error) {
    const message = error instanceof Error && error.name === 'AbortError'
      ? `Timed out after ${FETCH_TIMEOUT_MS}ms`
      : error instanceof Error ? error.message : 'Fetch failed';
    return {
      items: [],
      status: { id: source.id, name: source.name, homepage: source.homepage, ok: false, storyCount: 0, error: message, fetchedAt },
    };
  } finally {
    clearTimeout(timer);
  }
}

function dedupe(articles: NewsArticle[]): NewsArticle[] {
  const byLink = new Map<string, NewsArticle>();
  const byTitle = new Map<string, NewsArticle>();
  for (const article of articles) {
    const titleKey = normalizeTitle(article.title);
    const existing = byLink.get(article.link) ?? byTitle.get(titleKey);
    if (!existing) {
      byLink.set(article.link, article);
      byTitle.set(titleKey, article);
      continue;
    }
    // Keep the higher-weight source's copy, but borrow its image if we lack one.
    if (article.score > existing.score) {
      byLink.set(article.link, article);
      byTitle.set(titleKey, article);
      byLink.delete(existing.link);
    } else if (!existing.imageUrl && article.imageUrl) {
      existing.imageUrl = article.imageUrl;
    }
  }
  return [...byLink.values()];
}

export function buildDigest(articles: NewsArticle[], generatedAt: string): NewsDigest {
  const priorities: NewsCategory[] = ['Agentic AI', 'AI', 'Tech', 'Innovation', 'Startups', 'Gadgets', 'Web & Dev'];
  const bullets: NewsDigest['bullets'] = [];
  for (const category of priorities) {
    const top = articles.filter((a) => a.category === category).sort((a, b) => b.score - a.score)[0];
    if (top) bullets.push({ category, title: top.title, sourceName: top.sourceName, link: top.link });
  }
  const topicCounts = new Map<string, number>();
  for (const article of articles.slice(0, 80)) {
    for (const tag of article.tags) topicCounts.set(tag, (topicCounts.get(tag) ?? 0) + 1);
  }
  const topTopics = [...topicCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([tag]) => tag);
  const lead = bullets[0];
  return {
    headline: lead
      ? `${articles.length} stories in today's briefing — led by ${lead.category.toLowerCase()} coverage from ${lead.sourceName}.`
      : 'Your daily tech briefing is ready.',
    bullets: bullets.slice(0, 6),
    topTopics,
    generatedAt,
  };
}

function buildPayload(articles: NewsArticle[], sources: SourceStatus[], live: boolean, now: number, fromCache: boolean): NewsPayload {
  const generatedAt = new Date(now).toISOString();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const byCategory = {} as Record<NewsCategory, number>;
  for (const article of articles) byCategory[article.category] = (byCategory[article.category] ?? 0) + 1;
  return {
    generatedAt,
    live,
    fromCache,
    articles,
    sources,
    counts: {
      total: articles.length,
      today: articles.filter((a) => +new Date(a.publishedAt) >= +startOfToday).length,
      liveSources: sources.filter((s) => s.ok).length,
      totalSources: sources.length,
      byCategory,
    },
    digest: buildDigest(articles, generatedAt),
  };
}

async function scrapeAll(now: number): Promise<NewsPayload> {
  const results = await Promise.all(NEWS_SOURCES.map((source) => fetchSource(source, now)));
  const sources = results.map((r) => r.status);
  const liveArticles = dedupe(results.flatMap((r) => r.items))
    .sort((a, b) => +new Date(b.publishedAt) - +new Date(a.publishedAt))
    .slice(0, MAX_ARTICLES);

  const live = liveArticles.length >= 10;
  const articles = live ? liveArticles : sampleArticles(now);
  const payload = buildPayload(articles, sources, live, now, false);

  if (live) {
    void persistNewsRun(articles, sources, live);
  }
  return payload;
}

export interface ScrapeOptions {
  force?: boolean;
  persistToday?: boolean;
}

/**
 * Returns today's news payload. Results are cached for CACHE_TTL_MS;
 * concurrent callers share a single in-flight scrape.
 */
export async function getDailyNews(options: ScrapeOptions = {}): Promise<NewsPayload> {
  const now = Date.now();
  const cached = globalForNews.__techPulseCache;
  if (!options.force && cached && now - cached.at < CACHE_TTL_MS) {
    return { ...cached.payload, fromCache: true };
  }
  if (!options.force && globalForNews.__techPulseInflight) {
    return globalForNews.__techPulseInflight;
  }
  const inflight = scrapeAll(now)
    .then((payload) => {
      globalForNews.__techPulseCache = { at: now, payload };
      return payload;
    })
    .finally(() => {
      globalForNews.__techPulseInflight = null;
    });
  globalForNews.__techPulseInflight = inflight;
  return inflight;
}

export function filterArticles(
  articles: NewsArticle[],
  filters: { category?: string; query?: string; sourceId?: string },
): NewsArticle[] {
  const query = filters.query?.trim().toLowerCase();
  return articles.filter((article) => {
    if (filters.category && filters.category !== 'All' && article.category !== filters.category) return false;
    if (filters.sourceId && filters.sourceId !== 'All' && article.sourceId !== filters.sourceId) return false;
    if (query) {
      const haystack = `${article.title} ${article.summary} ${article.sourceName} ${article.tags.join(' ')}`.toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}
