import type { NewsSourceDef } from './types';

/**
 * Curated feed list. Every source is a public RSS/Atom feed — no API key
 * required. Google News topic searches give us targeted coverage for
 * Agentic AI / Generative AI / Chips that publisher feeds miss.
 */
function googleNewsQuery(query: string): string {
  const q = encodeURIComponent(query);
  return `https://news.google.com/rss/search?q=${q}&hl=en-IN&gl=IN&ceid=IN:en`;
}

export const NEWS_SOURCES: NewsSourceDef[] = [
  { id: 'techcrunch', name: 'TechCrunch', url: 'https://techcrunch.com/feed/', homepage: 'https://techcrunch.com', categoryHint: 'Startups', weight: 3 },
  { id: 'the-verge', name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml', homepage: 'https://www.theverge.com', categoryHint: 'Tech', weight: 3 },
  { id: 'ars-technica', name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index', homepage: 'https://arstechnica.com', categoryHint: 'Tech', weight: 3 },
  { id: 'wired', name: 'Wired', url: 'https://www.wired.com/feed/rss', homepage: 'https://www.wired.com', categoryHint: 'Innovation', weight: 2 },
  { id: 'mit-tech-review', name: 'MIT Technology Review', url: 'https://www.technologyreview.com/feed/', homepage: 'https://www.technologyreview.com', categoryHint: 'Innovation', weight: 3 },
  { id: 'venturebeat', name: 'VentureBeat', url: 'https://venturebeat.com/feed/', homepage: 'https://venturebeat.com', categoryHint: 'AI', weight: 2 },
  { id: 'openai', name: 'OpenAI Blog', url: 'https://openai.com/news/rss.xml', homepage: 'https://openai.com/news', categoryHint: 'AI', weight: 3 },
  { id: 'anthropic', name: 'Anthropic', url: 'https://www.anthropic.com/news/rss.xml', homepage: 'https://www.anthropic.com/news', categoryHint: 'AI', weight: 3 },
  { id: 'deepmind', name: 'Google DeepMind', url: 'https://deepmind.google/blog/rss.xml', homepage: 'https://deepmind.google/blog', categoryHint: 'AI', weight: 3 },
  { id: 'ai-news', name: 'AI News', url: 'https://artificialintelligence-news.com/feed/', homepage: 'https://artificialintelligence-news.com', categoryHint: 'AI', weight: 2 },
  { id: 'the-register', name: 'The Register', url: 'https://www.theregister.com/headlines.atom', homepage: 'https://www.theregister.com', categoryHint: 'Tech', weight: 2 },
  { id: 'devto', name: 'DEV Community', url: 'https://dev.to/feed', homepage: 'https://dev.to', categoryHint: 'Web & Dev', weight: 2 },
  { id: 'product-hunt', name: 'Product Hunt', url: 'https://www.producthunt.com/feed', homepage: 'https://www.producthunt.com', categoryHint: 'Startups', weight: 2 },
  {
    id: 'google-agentic-ai',
    name: 'Google News · Agentic AI',
    url: googleNewsQuery('"agentic AI" OR "AI agents" OR "multi-agent" OR "AI agent"'),
    homepage: 'https://news.google.com',
    categoryHint: 'Agentic AI',
    weight: 3,
  },
  {
    id: 'google-gen-ai',
    name: 'Google News · Generative AI',
    url: googleNewsQuery('"generative AI" OR "large language model" OR LLM'),
    homepage: 'https://news.google.com',
    categoryHint: 'AI',
    weight: 2,
  },
  {
    id: 'google-chips',
    name: 'Google News · Chips & Semiconductors',
    url: googleNewsQuery('semiconductor OR chip OR GPU OR "AI accelerator"'),
    homepage: 'https://news.google.com',
    categoryHint: 'Tech',
    weight: 2,
  },
  {
    id: 'google-innovation',
    name: 'Google News · Innovation',
    url: googleNewsQuery('quantum OR robotics OR "fusion energy" OR biotech breakthrough'),
    homepage: 'https://news.google.com',
    categoryHint: 'Innovation',
    weight: 2,
  },
];
