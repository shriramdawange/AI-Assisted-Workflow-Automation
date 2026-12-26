import type { NewsCategory, ParsedFeedItem } from './types';

/**
 * Keyword-weighted categorization.
 *
 * Titles count triple, summaries and feed categories double. Agentic AI is
 * checked with the strongest phrases first — an "AI agent" story is usually
 * also about AI, but readers filtering for Agentic AI should find it there.
 */
const KEYWORDS: Record<NewsCategory, Array<[string, number]>> = {
  'Agentic AI': [
    ['agentic', 6], ['ai agent', 6], ['ai agents', 6], ['autonomous agent', 6],
    ['multi-agent', 6], ['multi agent', 6], ['agent swarm', 6], ['agent orchestration', 6],
    ['autonomous ai', 5], ['computer use', 5], ['tool calling', 5], ['tool use', 4],
    ['model context protocol', 6], ['crewai', 6], ['autogen', 6], ['langgraph', 6],
    ['langchain', 4], ['mcp server', 5], ['swarm', 3], ['operator agent', 5],
    ['agent-', 3], ['agents run', 4], ['agent workflow', 5], ['background agent', 5],
    ['coding agent', 5], ['deep research agent', 5],
  ],
  AI: [
    ['artificial intelligence', 5], ['generative ai', 5], ['genai', 5], ['large language model', 5],
    ['llm', 4], ['chatgpt', 4], ['openai', 4], ['anthropic', 4], ['claude', 3], ['gemini', 3],
    ['gpt-', 4], ['gpt ', 3], ['deepmind', 4], ['neural network', 4], ['machine learning', 4],
    ['transformer model', 4], ['foundation model', 5], ['ai model', 4], ['ai safety', 4],
    ['ai regulation', 3], ['inference', 2], ['fine-tuning', 3], ['fine tuning', 3],
    ['diffusion model', 4], ['multimodal', 3], ['reasoning model', 4], ['ai chip', 3],
  ],
  Innovation: [
    ['breakthrough', 4], ['quantum', 5], ['fusion', 4], ['robotics', 4], ['humanoid', 4],
    ['spacex', 3], ['starship', 4], ['satellite', 3], ['biotech', 4], ['gene editing', 3],
    ['crispr', 4], ['battery breakthrough', 4], ['solid-state', 3], ['climate tech', 4],
    ['clean tech', 3], ['renewable', 2], ['brain-computer', 4], ['neurotechnology', 4],
    ['self-driving', 3], ['autonomous vehicle', 4], ['robotaxi', 4], ['ev battery', 2],
    ['scientific discovery', 3], ['lab-grown', 3],
  ],
  Startups: [
    ['startup', 5], ['raises', 4], ['funding', 4], ['series a', 5], ['series b', 5],
    ['seed round', 5], ['venture capital', 4], ['vc ', 3], ['unicorn', 5], ['ipo', 4],
    ['acquires', 3], ['acquisition', 3], ['valuation', 3], ['founder', 3], ['bootstrapped', 4],
    ['accelerator', 3], ['y combinator', 4], ['pitch deck', 2],
  ],
  Gadgets: [
    ['smartphone', 4], ['iphone', 4], ['android phone', 4], ['laptop', 3], ['wearable', 4],
    ['smartwatch', 4], ['headphones', 3], ['earbuds', 4], ['tablet', 3], ['gadget', 5],
    ['handheld', 3], ['console', 2], ['camera', 2], ['drone', 3], ['ai pendant', 4],
    ['smart ring', 4], ['vision pro', 4], ['meta glasses', 4],
  ],
  'Web & Dev': [
    ['open source', 4], ['framework', 4], ['react', 4], ['next.js', 4], ['typescript', 4],
    ['developer', 3], ['api ', 2], ['sdk', 4], ['library', 2], ['github', 3], ['npm', 3],
    ['kubernetes', 3], ['database', 2], ['css', 3], ['javascript', 3], ['rust ', 2],
    ['python ', 2], ['devtools', 4], ['coding', 2],
  ],
  Tech: [
    ['semiconductor', 4], ['chip', 3], ['gpu', 4], ['nvidia', 3], ['apple', 2], ['google', 2],
    ['microsoft', 2], ['meta ', 2], ['cybersecurity', 4], ['hack', 2], ['data breach', 4],
    ['software', 2], ['cloud', 2], ['broadband', 3], ['5g', 3], ['6g', 4], ['operating system', 3],
    ['browser', 2], ['search engine', 2], ['social media', 2], ['platform', 1],
  ],
};

const CATEGORY_ORDER: NewsCategory[] = ['Agentic AI', 'AI', 'Innovation', 'Startups', 'Gadgets', 'Web & Dev', 'Tech'];

function scoreCategory(
  category: NewsCategory,
  title: string,
  summary: string,
  feedCategories: string,
  hintBoost: number,
): { score: number; hits: string[] } {
  let score = hintBoost;
  const hits: string[] = [];
  for (const [keyword, weight] of KEYWORDS[category]) {
    let fieldScore = 0;
    if (title.includes(keyword)) fieldScore += weight * 3;
    if (summary.includes(keyword)) fieldScore += weight * 2;
    if (feedCategories.includes(keyword)) fieldScore += weight * 2;
    if (fieldScore > 0) {
      score += fieldScore;
      hits.push(keyword.trim());
    }
  }
  return { score, hits };
}

export function categorizeItem(
  item: ParsedFeedItem,
  hint?: NewsCategory,
): { category: NewsCategory; tags: string[]; signal: number } {
  const title = item.title.toLowerCase();
  const summary = item.summary.toLowerCase();
  const feedCategories = item.categories.join(' ').toLowerCase();
  const haystack = `${title} ${summary} ${feedCategories}`;

  // A dedicated topic feed (e.g. "Google News · Agentic AI") is a strong prior.
  const hintName = hint?.toLowerCase() ?? '';
  const strongHint = hint === 'Agentic AI' && haystack.includes('agent') ? 12 : 0;

  const scored = CATEGORY_ORDER.map((category) => {
    const { score, hits } = scoreCategory(
      category, title, summary, feedCategories,
      category === hint ? 6 + strongHint : 0,
    );
    return { category, score, hits };
  }).sort((a, b) => b.score - a.score);

  const winner = scored[0];
  const category = winner.score > 0 ? winner.category : (hint ?? 'Tech');

  const tags = [...new Set([
    ...winner.hits.slice(0, 3),
    ...(winner.category !== 'Tech' ? scored.find((entry) => entry.category === 'Tech')?.hits.slice(0, 1) ?? [] : []),
    ...item.categories
      .map((label) => label.trim())
      .filter((label) => label.length >= 3 && label.length <= 32)
      .slice(0, 2),
  ])].slice(0, 5);

  return { category, tags, signal: winner.score };
}

/**
 * Trending score (0-100): fresh stories from high-weight sources with a
 * strong category signal float to the top of "Trending today".
 */
export function trendingScore(publishedAt: string, sourceWeight: number, signal: number, now: number): number {
  const ageHours = Math.max(0, (now - new Date(publishedAt).getTime()) / 3_600_000);
  const recency = 55 * Math.exp(-ageHours / 30); // ~3 days of useful signal
  const source = sourceWeight * 9;
  const relevance = Math.min(24, signal * 0.8);
  return Math.round(Math.min(100, recency + source + relevance));
}

export function estimateReadMinutes(summary: string): number {
  const words = summary.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2, Math.min(12, Math.ceil(words / 180) + 2));
}
