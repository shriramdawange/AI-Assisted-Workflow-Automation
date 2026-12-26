import { describe, expect, it } from 'vitest';
import { canonicalUrl, normalizeTitle, parseFeed, stripTags } from '../src/lib/news/rss';
import { categorizeItem, trendingScore } from '../src/lib/news/categorize';
import { buildDigest, filterArticles } from '../src/lib/news/scraper';
import { sampleArticles } from '../src/lib/news/sampleData';
import { NEWS_SOURCES } from '../src/lib/news/sources';
import type { NewsArticle, ParsedFeedItem } from '../src/lib/news/types';

const FALLBACK = '2026-12-26T00:00:00.000Z';

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel><title>Example Tech</title>
  <item>
    <title><![CDATA[Multi-agent AI systems now run entire research pipelines overnight]]></title>
    <link>https://example.com/agentic?utm_source=rss&amp;id=7</link>
    <pubDate>Fri, 26 Dec 2026 08:00:00 GMT</pubDate>
    <dc:creator>Jane Reporter</dc:creator>
    <description>&lt;p&gt;Planner agents split goals while &lt;strong&gt;reviewer agents&lt;/strong&gt; sign off. CrewAI and LangGraph power the fleet.&lt;/p&gt;</description>
    <media:thumbnail url="https://cdn.example.com/a.jpg" width="600"/>
    <category>Artificial Intelligence</category>
  </item>
  <item>
    <title>Quantum error correction crosses a threshold</title>
    <link>https://example.com/quantum-chip-breakthrough</link>
    <pubDate>bad-date</pubDate>
    <description>Logical qubits now outlast physical ones &mdash; a genuine breakthrough.</description>
    <enclosure url="https://cdn.example.com/q.png" type="image/png"/>
  </item>
  <item>
    <title></title><link>https://example.com/no-title</link><description>skip me</description>
  </item>
  </channel>
</rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <title>Latest open-source React toolkit ships edge AI helpers</title>
    <link rel="alternate" href="https://example.com/react-toolkit"/>
    <published>2026-12-26T06:30:00Z</published>
    <summary>A TypeScript framework update for Next.js developers, released as open source.</summary>
    <author><name>Dev Doe</name></author>
    <category term="Web Dev"/>
  </entry>
</feed>`;

describe('RSS/Atom parser', () => {
  it('parses RSS items with CDATA, entities, media thumbnails and dc:creator', () => {
    const items = parseFeed(RSS, FALLBACK);
    expect(items).toHaveLength(2); // empty-title item is skipped
    expect(items[0].title).toBe('Multi-agent AI systems now run entire research pipelines overnight');
    expect(items[0].link).toBe('https://example.com/agentic?utm_source=rss&id=7');
    expect(items[0].summary).toContain('reviewer agents');
    expect(items[0].summary).not.toContain('<strong>');
    expect(items[0].imageUrl).toBe('https://cdn.example.com/a.jpg');
    expect(items[0].author).toBe('Jane Reporter');
    expect(items[0].publishedAt).toBe('2026-12-26T08:00:00.000Z');
    expect(items[1].imageUrl).toBe('https://cdn.example.com/q.png');
    expect(items[1].summary).toContain('—');
    expect(items[1].publishedAt).toBe(FALLBACK); // invalid date falls back
  });

  it('parses Atom entries with alternate links and author names', () => {
    const items = parseFeed(ATOM, FALLBACK);
    expect(items).toHaveLength(1);
    expect(items[0].link).toBe('https://example.com/react-toolkit');
    expect(items[0].author).toBe('Dev Doe');
    expect(items[0].categories).toContain('Web Dev');
  });

  it('canonicalizes tracking parameters and normalizes titles', () => {
    expect(canonicalUrl('https://www.Example.com/path/?utm_source=x&fbclid=1&keep=2#frag'))
      .toBe('https://example.com/path?keep=2');
    expect(normalizeTitle('Hello, World! 2026')).toBe('hello world 2026');
    expect(stripTags('<p>A &amp; B</p>')).toBe('A & B');
  });
});

function item(partial: Partial<ParsedFeedItem>): ParsedFeedItem {
  return {
    title: '', link: 'https://example.com/x', summary: '', categories: [], publishedAt: FALLBACK, ...partial,
  };
}

describe('categorization', () => {
  it('routes agent stories to Agentic AI, not generic AI', () => {
    const result = categorizeItem(item({
      title: 'New multi-agent framework lets AI agents orchestrate tool calling at scale',
      summary: 'Built on the Model Context Protocol, the autonomous AI fleet uses LangGraph.',
    }));
    expect(result.category).toBe('Agentic AI');
    expect(result.tags).toContain('multi-agent');
  });

  it('routes quantum/robotics stories to Innovation', () => {
    const result = categorizeItem(item({
      title: 'Quantum breakthrough: humanoid robotics breakthrough arrives',
      summary: 'A fusion experiment and a self-driving robotaxi demo headline the week.',
    }));
    expect(result.category).toBe('Innovation');
  });

  it('routes funding stories to Startups and tailors gadget stories', () => {
    expect(categorizeItem(item({
      title: 'AI startup raises $120M Series B funding at a unicorn valuation',
      summary: 'The venture capital round was led by a founding investor.',
    })).category).toBe('Startups');

    expect(categorizeItem(item({
      title: 'This smartphone ships with an AI pendant and smartwatch bundle',
      summary: 'The wearable gadget adds earbuds and a laptop sleeve.',
    })).category).toBe('Gadgets');
  });

  it('scores fresher high-weight stories higher for trending', () => {
    const now = Date.parse(FALLBACK);
    const fresh = trendingScore(FALLBACK, 3, 20, now);
    const old = trendingScore(new Date(now - 30 * 86_400_000).toISOString(), 3, 20, now);
    expect(fresh).toBeGreaterThan(old);
    expect(fresh).toBeLessThanOrEqual(100);
  });
});

describe('digest and sample snapshot', () => {
  it('builds a digest with one bullet per covered category, best first', () => {
    const now = Date.now();
    const articles = sampleArticles(now);
    const digest = buildDigest(articles, new Date(now).toISOString());
    expect(digest.bullets.length).toBeGreaterThanOrEqual(5);
    expect(digest.headline).toContain('stories in today');
    expect(digest.topTopics.length).toBeGreaterThan(0);
    expect(digest.bullets[0].category).toBe('Agentic AI');
  });

  it('sample snapshot covers every requested category with sane dates', () => {
    const now = Date.now();
    const articles = sampleArticles(now + 120_000);
    const categories = new Set(articles.map((a) => a.category));
    for (const required of ['Tech', 'Innovation', 'AI', 'Agentic AI'] as const) {
      expect(categories.has(required), required).toBe(true);
    }
    for (const article of articles) {
      expect(Number.isNaN(Date.parse(article.publishedAt))).toBe(false);
      expect(article.score).toBeGreaterThanOrEqual(0);
      expect(article.score).toBeLessThanOrEqual(100);
    }
  });

  it('filterArticles honors category, source, and query filters', () => {
    const articles = sampleArticles(Date.now() + 240_000);
    const agents = filterArticles(articles, { category: 'Agentic AI' });
    expect(agents.length).toBeGreaterThan(0);
    expect(agents.every((a: NewsArticle) => a.category === 'Agentic AI')).toBe(true);
    expect(filterArticles(articles, { query: 'quantum' }).length).toBeGreaterThan(0);
    expect(filterArticles(articles, { sourceId: 'devto' }).every((a) => a.sourceId === 'devto')).toBe(true);
  });

  it('declares at least 15 feeds including Agentic AI topic coverage', () => {
    expect(NEWS_SOURCES.length).toBeGreaterThanOrEqual(15);
    expect(NEWS_SOURCES.some((s) => s.categoryHint === 'Agentic AI')).toBe(true);
    expect(NEWS_SOURCES.some((s) => s.categoryHint === 'AI')).toBe(true);
    expect(NEWS_SOURCES.some((s) => s.categoryHint === 'Innovation')).toBe(true);
  });
});
