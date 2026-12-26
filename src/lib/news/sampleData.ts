import type { NewsArticle, NewsCategory, NewsSourceDef } from './types';
import { estimateReadMinutes, trendingScore } from './categorize';

/**
 * Offline snapshot used when live feeds are unreachable (sandbox previews,
 * feed outages) so the dashboard never renders empty. Dates are generated
 * relative to "now" and the API marks the payload `live: false`.
 * Stories mirror the themes real feeds carry each morning.
 */
interface SampleStory {
  sourceId: string;
  title: string;
  summary: string;
  category: NewsCategory;
  tags: string[];
  /** Hours before now. */
  hoursAgo: number;
  signal: number;
}

const SOURCE_NAMES: Record<string, { name: string; weight: number; homepage: string }> = {
  techcrunch: { name: 'TechCrunch', weight: 3, homepage: 'https://techcrunch.com' },
  'the-verge': { name: 'The Verge', weight: 3, homepage: 'https://www.theverge.com' },
  'mit-tech-review': { name: 'MIT Technology Review', weight: 3, homepage: 'https://www.technologyreview.com' },
  openai: { name: 'OpenAI Blog', weight: 3, homepage: 'https://openai.com/news' },
  anthropic: { name: 'Anthropic', weight: 3, homepage: 'https://www.anthropic.com/news' },
  wired: { name: 'Wired', weight: 2, homepage: 'https://www.wired.com' },
  venturebeat: { name: 'VentureBeat', weight: 2, homepage: 'https://venturebeat.com' },
  'google-agentic-ai': { name: 'Google News · Agentic AI', weight: 3, homepage: 'https://news.google.com' },
  'google-chips': { name: 'Google News · Chips & Semiconductors', weight: 2, homepage: 'https://news.google.com' },
  'ars-technica': { name: 'Ars Technica', weight: 3, homepage: 'https://arstechnica.com' },
  devto: { name: 'DEV Community', weight: 2, homepage: 'https://dev.to' },
};

const STORIES: SampleStory[] = [
  {
    sourceId: 'google-agentic-ai',
    title: 'Inside the agent-first lab: multi-agent systems now run entire research pipelines overnight',
    summary: 'AI agents are moving from demos to production: planner agents split goals, specialist agents write and test code, and reviewer agents sign off before a human ever sees the output. Teams report overnight research runs that once took a week of analyst time — with full audit trails for every tool call.',
    category: 'Agentic AI', tags: ['multi-agent', 'agent orchestration'], hoursAgo: 2, signal: 30,
  },
  {
    sourceId: 'anthropic',
    title: 'Computer-use agents graduate: models can now operate real desktops reliably enough for front-office work',
    summary: 'The latest computer-use models click, type and navigate production software with far fewer derailments. Early enterprise deployments cover data entry, QA testing and legacy-system migration — tasks that were too brittle for RPA a year ago.',
    category: 'Agentic AI', tags: ['computer use', 'autonomous ai'], hoursAgo: 4, signal: 26,
  },
  {
    sourceId: 'openai',
    title: 'A new reasoning model sets coding benchmarks — and quietly powers the next wave of coding agents',
    summary: 'The release tops SWE-bench style evaluations and, more importantly, holds long tool-calling sessions together without losing the thread. Autogen and LangGraph builders say the gains show up most in multi-file refactors and flaky-test debugging.',
    category: 'AI', tags: ['reasoning model', 'coding agent'], hoursAgo: 3, signal: 24,
  },
  {
    sourceId: 'mit-tech-review',
    title: 'The year agents grew up: what 2026 taught us about letting software act on its own',
    summary: 'Connecting models to tools with the Model Context Protocol turned a zoo of one-off integrations into an ecosystem. The hard problems moved: permissions, spend limits, and proving an agent did what you think it did.',
    category: 'Agentic AI', tags: ['model context protocol', 'mcp server'], hoursAgo: 7, signal: 22,
  },
  {
    sourceId: 'the-verge',
    title: 'Meta\'s next AI glasses can see what you see — and remember where you left your keys',
    summary: 'Always-on cameras feed a multimodal model that narrates meetings, translates signs and answers follow-ups about earlier conversations. Privacy switches and a visible recording light are front and center after last year\'s backlash.',
    category: 'Gadgets', tags: ['meta glasses', 'wearable'], hoursAgo: 5, signal: 18,
  },
  {
    sourceId: 'techcrunch',
    title: 'Agentic AI infrastructure startup raises $120M as enterprises race to govern autonomous fleets',
    summary: 'The round values agent observability at unicorn-adjacent levels. Buyers want the boring essentials: who approved this action, what did it spend, and a kill switch that actually stops the swarm.',
    category: 'Startups', tags: ['funding', 'agent orchestration'], hoursAgo: 6, signal: 20,
  },
  {
    sourceId: 'google-chips',
    title: 'Custom AI accelerators pile up: every hyperscaler now ships silicon designed for inference, not training',
    summary: 'Inference is where the money is going. Tailored accelerators promise 3-5x better tokens-per-watt for agent workloads, which matters when a single background agent can burn thousands of calls overnight.',
    category: 'Tech', tags: ['semiconductor', 'gpu'], hoursAgo: 8, signal: 19,
  },
  {
    sourceId: 'wired',
    title: 'Humanoid robots clock in at warehouses — and union contracts are being rewritten around them',
    summary: 'Factories are deploying humanoids for night shifts and dull lifting. The fight is no longer whether robots arrive, but who trains them, who maintains them, and what happens to the humans on the floor.',
    category: 'Innovation', tags: ['humanoid', 'robotics'], hoursAgo: 9, signal: 21,
  },
  {
    sourceId: 'ars-technica',
    title: 'Quantum error correction crosses a threshold: logical qubits now outlast physical ones by 10x',
    summary: 'A peer-reviewed result pushes fault-tolerant quantum computing from roadmap slide to engineering plan. Chemists, not cryptographers, may be the first to feel the difference.',
    category: 'Innovation', tags: ['quantum', 'breakthrough'], hoursAgo: 12, signal: 20,
  },
  {
    sourceId: 'venturebeat',
    title: 'Enterprises quietly standardize on tool-calling agents for customer support — resolution times halve',
    summary: 'The winning pattern is unglamorous: retrieval over help centers, tools for refunds and rescheduling, and a hard escalation rule. Vendors report support deflection above 60% without anyone calling it AGI.',
    category: 'AI', tags: ['tool calling', 'ai agent'], hoursAgo: 4, signal: 18,
  },
  {
    sourceId: 'techcrunch',
    title: 'Solid-state EV batteries exit the lab: first production line targets 500-mile range by 2028',
    summary: 'Two startups announced pilot lines pairing lithium-metal anodes with ceramic electrolytes. If yields hold, charging a car becomes closer to refueling than to overnight patience.',
    category: 'Innovation', tags: ['breakthrough', 'ev battery'], hoursAgo: 15, signal: 16,
  },
  {
    sourceId: 'the-verge',
    title: 'The foldable phone finally folds flat — and the crease war is officially over',
    summary: 'New hinge geometry and ultra-thin glass make the display disappear flush. Battery life, not the fold, is now the spec that separates contenders.',
    category: 'Gadgets', tags: ['smartphone'], hoursAgo: 11, signal: 12,
  },
  {
    sourceId: 'devto',
    title: 'I replaced my CI queue with a small fleet of coding agents. Here is the honest month-two review.',
    summary: 'A practical field report: agent-written tests caught two real regressions, blew the API budget once, and taught the team to pin model versions like dependencies. Includes the guardrails checklist they now run.',
    category: 'Web & Dev', tags: ['coding agent', 'open source'], hoursAgo: 3, signal: 17,
  },
  {
    sourceId: 'openai',
    title: 'Deep research, productized: a research agent that reads 1,000 sources and shows its receipts',
    summary: 'The tool browses, cross-checks and cites before it summarizes — a direct answer to hallucinated bibliographies. Newsrooms and analysts are the first power users.',
    category: 'Agentic AI', tags: ['deep research agent', 'autonomous ai'], hoursAgo: 20, signal: 19,
  },
  {
    sourceId: 'ars-technica',
    title: 'AI-driven cyberattacks tripled call volume for incident responders this quarter',
    summary: 'Attackers use language models to write malware variants and scout targets at machine speed. Defenders answer with the same technology — an arms race measured in minutes, not quarters.',
    category: 'Tech', tags: ['cybersecurity', 'hack'], hoursAgo: 14, signal: 15,
  },
  {
    sourceId: 'wired',
    title: 'Fusion startups hit net-gain milestones twice in one month — investors notice',
    summary: 'Private fusion firms are now beating public lab records on a startup cadence. The grid questions remain, but the physics argument is increasingly settled.',
    category: 'Innovation', tags: ['fusion', 'climate tech'], hoursAgo: 26, signal: 15,
  },
  {
    sourceId: 'techcrunch',
    title: 'Indian SaaS unicorn bets the next decade on agent platforms for banks',
    summary: 'Mumbai\'s fintechinfra scene is swinging from payments plumbing to agent tooling for regulated lenders — where every autonomous action needs a paper trail.',
    category: 'Startups', tags: ['startup', 'funding'], hoursAgo: 18, signal: 14,
  },
  {
    sourceId: 'devto',
    title: 'React Server Components meet edge AI: shipping personalized pages without melting the bill',
    summary: 'A step-by-step build: stream model output into server components, cache embeddings at the edge, and keep the client bundle boring. Terminal included.',
    category: 'Web & Dev', tags: ['react', 'framework'], hoursAgo: 22, signal: 13,
  },
  {
    sourceId: 'venturebeat',
    title: 'Multimodal models that watch video and write the runbook: operations copilots get serious',
    summary: 'Factory cameras plus a vision-language model now draft maintenance procedures straight from incident footage — with a human approving every publish step.',
    category: 'AI', tags: ['multimodal', 'foundation model'], hoursAgo: 28, signal: 14,
  },
  {
    sourceId: 'the-verge',
    title: 'Your next laptop\'s battery story is silicon-carbon — and it is not close',
    summary: 'Silicon-carbon anodes pack meaningfully more energy into the same chassis. Thin-and-light machines are about to stop apologizing for 6-hour batteries.',
    category: 'Gadgets', tags: ['laptop', 'battery breakthrough'], hoursAgo: 30, signal: 12,
  },
];

let cached: { at: number; articles: NewsArticle[] } | null = null;

export function sampleArticles(now = Date.now()): NewsArticle[] {
  if (cached && Math.abs(cached.at - now) < 60_000) return cached.articles;
  const fetchedAt = new Date(now).toISOString();
  const articles = STORIES.map((story, index) => {
    const source = SOURCE_NAMES[story.sourceId] ?? { name: story.sourceId, weight: 2, homepage: 'https://news.google.com' };
    const publishedAt = new Date(now - story.hoursAgo * 3_600_000).toISOString();
    return {
      id: `sample-${index}-${story.sourceId}`,
      title: story.title,
      link: source.homepage,
      summary: story.summary,
      sourceId: story.sourceId,
      sourceName: source.name,
      category: story.category,
      tags: story.tags,
      publishedAt,
      fetchedAt,
      readMinutes: estimateReadMinutes(story.summary),
      score: trendingScore(publishedAt, source.weight, story.signal, now),
    } satisfies NewsArticle;
  }).sort((a, b) => b.score - a.score || +new Date(b.publishedAt) - +new Date(a.publishedAt));
  cached = { at: now, articles };
  return articles;
}

export function sampleSourceStatus(now = Date.now()): NewsSourceDef[] {
  return Object.entries(SOURCE_NAMES).map(([id, source]) => ({
    id,
    name: source.name,
    url: source.homepage,
    homepage: source.homepage,
    weight: source.weight,
  }));
}
