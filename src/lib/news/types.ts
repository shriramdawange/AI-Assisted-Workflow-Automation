export const NEWS_CATEGORIES = [
  'Tech',
  'Innovation',
  'AI',
  'Agentic AI',
  'Startups',
  'Gadgets',
  'Web & Dev',
] as const;

export type NewsCategory = (typeof NEWS_CATEGORIES)[number];

export interface NewsSourceDef {
  id: string;
  name: string;
  url: string;
  homepage: string;
  /** Hint used as a weak signal when categorizing this source's stories. */
  categoryHint?: NewsCategory;
  /** Editorial weight (1-3) used for trending scores. */
  weight: number;
}

export interface NewsArticle {
  id: string;
  title: string;
  link: string;
  summary: string;
  imageUrl?: string;
  author?: string;
  sourceId: string;
  sourceName: string;
  category: NewsCategory;
  tags: string[];
  publishedAt: string;
  fetchedAt: string;
  readMinutes: number;
  /** 0-100 editorial score: recency + source weight + category signal. */
  score: number;
}

export interface SourceStatus {
  id: string;
  name: string;
  homepage: string;
  ok: boolean;
  storyCount: number;
  error?: string;
  fetchedAt: string;
}

export interface NewsDigest {
  headline: string;
  bullets: Array<{ category: NewsCategory; title: string; sourceName: string; link: string }>;
  topTopics: string[];
  generatedAt: string;
}

export interface NewsPayload {
  generatedAt: string;
  /** False when every live feed was unreachable and the sample snapshot is shown. */
  live: boolean;
  fromCache: boolean;
  articles: NewsArticle[];
  sources: SourceStatus[];
  counts: {
    total: number;
    today: number;
    liveSources: number;
    totalSources: number;
    byCategory: Record<NewsCategory, number>;
  };
  digest: NewsDigest;
}

/** Shape returned by the RSS parser before categorization/scoring. */
export interface ParsedFeedItem {
  title: string;
  link: string;
  summary: string;
  imageUrl?: string;
  author?: string;
  categories: string[];
  publishedAt: string;
}
