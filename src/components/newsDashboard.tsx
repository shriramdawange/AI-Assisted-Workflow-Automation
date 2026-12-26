'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon, type IconName } from './icons';
import { NEWS_CATEGORIES, type NewsArticle, type NewsCategory, type NewsPayload } from '@/lib/news/types';

type SortMode = 'trending' | 'latest';
type Timeframe = 'all' | 'today' | '24h' | 'week';
type CategoryFilter = 'All' | NewsCategory;

const PAGE_SIZE = 12;
const SAVED_KEY = 'techpulse:saved-articles';
const READ_KEY = 'techpulse:read-articles';

const CATEGORY_STYLE: Record<NewsCategory, { badge: string; soft: string; gradient: string; icon: IconName }> = {
  Tech: { badge: 'bg-blue-600 text-white', soft: 'bg-blue-50 text-blue-700 ring-blue-600/10', gradient: 'from-blue-600 via-indigo-600 to-slate-800', icon: 'grid' },
  Innovation: { badge: 'bg-amber-500 text-white', soft: 'bg-amber-50 text-amber-700 ring-amber-600/10', gradient: 'from-amber-500 via-orange-600 to-rose-700', icon: 'sparkles' },
  AI: { badge: 'bg-indigo-600 text-white', soft: 'bg-indigo-50 text-indigo-700 ring-indigo-600/10', gradient: 'from-indigo-600 via-violet-600 to-fuchsia-700', icon: 'bot' },
  'Agentic AI': { badge: 'bg-cyan-600 text-white', soft: 'bg-cyan-50 text-cyan-700 ring-cyan-600/10', gradient: 'from-cyan-500 via-teal-600 to-emerald-700', icon: 'workflow' },
  Startups: { badge: 'bg-emerald-600 text-white', soft: 'bg-emerald-50 text-emerald-700 ring-emerald-600/10', gradient: 'from-emerald-500 via-teal-600 to-green-800', icon: 'flame' },
  Gadgets: { badge: 'bg-rose-600 text-white', soft: 'bg-rose-50 text-rose-700 ring-rose-600/10', gradient: 'from-rose-500 via-pink-600 to-purple-800', icon: 'eye' },
  'Web & Dev': { badge: 'bg-slate-700 text-white', soft: 'bg-slate-100 text-slate-700 ring-slate-600/10', gradient: 'from-slate-700 via-slate-800 to-zinc-900', icon: 'code' },
};

function timeAgo(iso: string, now: number): string {
  const diffMs = now - new Date(iso).getTime();
  if (Number.isNaN(diffMs)) return '';
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function readIds(key: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(key);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function writeIds(key: string, ids: Set<string>) {
  try {
    window.localStorage.setItem(key, JSON.stringify([...ids]));
  } catch {
    /* private mode — bookmarks simply won't persist */
  }
}

async function fetchNews(refresh: boolean): Promise<NewsPayload> {
  const url = refresh ? '/api/news?refresh=1' : '/api/news';
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  const data = (await response.json().catch(() => ({}))) as NewsPayload & { error?: string };
  if (!response.ok) throw new Error(data.error || `News request failed (${response.status}).`);
  return data;
}

function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return <span className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} aria-label="Loading" />;
}

function ArticleImage({ article, large = false }: { article: NewsArticle; large?: boolean }) {
  const [failed, setFailed] = useState(false);
  const style = CATEGORY_STYLE[article.category];
  if (article.imageUrl && !failed) {
    return (
      // Feed images are hot-linked publisher assets; referrerPolicy keeps some CDNs happy.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={article.imageUrl}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={`h-full w-full object-cover ${large ? '' : 'transition duration-500 group-hover:scale-[1.04]'}`}
      />
    );
  }
  return (
    <div className={`relative flex h-full w-full items-center justify-center overflow-hidden bg-gradient-to-br ${style.gradient}`}>
      <div className="absolute -right-8 -top-10 h-36 w-36 rounded-full bg-white/10 blur-2xl" />
      <div className="absolute -bottom-12 -left-6 h-32 w-32 rounded-full bg-black/20 blur-2xl" />
      <span className="relative flex flex-col items-center gap-2 text-white/90">
        <Icon name={style.icon} className={large ? 'h-16 w-16' : 'h-10 w-10'} />
        <span className={`font-bold uppercase tracking-[0.2em] ${large ? 'text-xs' : 'text-[9px]'}`}>{article.sourceName}</span>
      </span>
    </div>
  );
}

interface CardProps {
  article: NewsArticle;
  now: number;
  saved: boolean;
  read: boolean;
  onOpen: (article: NewsArticle) => void;
  onToggleSave: (article: NewsArticle) => void;
}

function ArticleCard({ article, now, saved, read, onOpen, onToggleSave }: CardProps) {
  const style = CATEGORY_STYLE[article.category];
  return (
    <article className={`group flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-card transition hover:-translate-y-0.5 hover:shadow-soft ${read ? 'opacity-75' : ''}`}>
      <div className="relative h-44 cursor-pointer overflow-hidden" onClick={() => onOpen(article)}>
        <ArticleImage article={article} />
        <span className={`absolute left-3 top-3 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide shadow ${style.badge}`}>{article.category}</span>
        {article.score >= 70 && (
          <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-slate-950/70 px-2.5 py-1 text-[10px] font-bold text-amber-300 backdrop-blur">
            <Icon name="flame" className="h-3 w-3" /> Trending {article.score}
          </span>
        )}
        <button
          type="button"
          aria-label={saved ? 'Remove bookmark' : 'Bookmark story'}
          onClick={(event) => { event.stopPropagation(); onToggleSave(article); }}
          className={`absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full shadow transition ${saved ? 'bg-indigo-600 text-white' : 'bg-white/90 text-slate-600 hover:text-indigo-600'}`}
        >
          <Icon name="bookmark" className="h-4 w-4" />
        </button>
      </div>
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          <span className="font-semibold text-slate-500">{article.sourceName}</span>
          <span aria-hidden>·</span>
          <span>{timeAgo(article.publishedAt, now)}</span>
          <span aria-hidden>·</span>
          <span>{article.readMinutes} min read</span>
          {read && <span className="ml-auto inline-flex items-center gap-1 font-semibold text-emerald-600"><Icon name="check" className="h-3 w-3" /> Read</span>}
        </div>
        <h3 onClick={() => onOpen(article)} className="mt-2.5 cursor-pointer text-[15px] font-bold leading-snug text-ink transition hover:text-indigo-700">{article.title}</h3>
        <p className="mt-2 line-clamp-3 text-[13px] leading-relaxed text-slate-500">{article.summary}</p>
        <div className="mb-4 mt-4 flex flex-wrap gap-1.5">
          {article.tags.slice(0, 3).map((tag) => (
            <span key={tag} className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-500">#{tag}</span>
          ))}
        </div>
        <div className="mt-auto flex items-center justify-between border-t border-slate-100 pt-3.5">
          <button type="button" onClick={() => onOpen(article)} className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800">
            Read briefing <Icon name="arrow" className="h-3.5 w-3.5" />
          </button>
          <a href={article.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-slate-600">
            Original <Icon name="external" className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </article>
  );
}

export default function NewsDashboard() {
  const [payload, setPayload] = useState<NewsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('All');
  const [query, setQuery] = useState('');
  const [sourceId, setSourceId] = useState('All');
  const [sort, setSort] = useState<SortMode>('trending');
  const [timeframe, setTimeframe] = useState<Timeframe>('all');
  const [savedOnly, setSavedOnly] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [readIdSet, setReadIdSet] = useState<Set<string>>(new Set());
  const [reader, setReader] = useState<NewsArticle | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const hydrated = useRef(false);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 3500);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    setSavedIds(readIds(SAVED_KEY));
    setReadIdSet(readIds(READ_KEY));
  }, []);

  const load = useCallback(async (refresh: boolean) => {
    if (refresh) setRefreshing(true); else setLoading(true);
    setError('');
    try {
      const data = await fetchNews(refresh);
      setPayload(data);
      if (refresh) notify(data.live ? `Scraped ${data.counts.total} fresh stories from ${data.counts.liveSources} sources.` : 'Feeds unreachable right now — showing the latest snapshot.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Unable to load daily news.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [notify]);

  useEffect(() => { void load(false); }, [load]);

  useEffect(() => { setVisibleCount(PAGE_SIZE); }, [category, query, sourceId, sort, timeframe, savedOnly]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setReader(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    document.body.style.overflow = reader ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [reader]);

  const toggleSave = useCallback((article: NewsArticle) => {
    setSavedIds((prev) => {
      const next = new Set(prev);
      if (next.has(article.id)) { next.delete(article.id); notify('Bookmark removed.'); }
      else { next.add(article.id); notify('Saved to your reading list.'); }
      writeIds(SAVED_KEY, next);
      return next;
    });
  }, [notify]);

  const openArticle = useCallback((article: NewsArticle) => {
    setReader(article);
    setReadIdSet((prev) => {
      if (prev.has(article.id)) return prev;
      const next = new Set(prev); next.add(article.id); writeIds(READ_KEY, next); return next;
    });
  }, []);

  const copyText = useCallback(async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(message);
    } catch {
      notify('Copy failed — select the text manually.');
    }
  }, [notify]);

  const articles = payload?.articles ?? [];

  const filtered = useMemo(() => {
    const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
    const cutoff = timeframe === 'today' ? +startOfToday
      : timeframe === '24h' ? now - 24 * 3_600_000
      : timeframe === 'week' ? now - 7 * 24 * 3_600_000
      : 0;
    const q = query.trim().toLowerCase();
    const list = articles.filter((article) => {
      if (category !== 'All' && article.category !== category) return false;
      if (sourceId !== 'All' && article.sourceId !== sourceId) return false;
      if (savedOnly && !savedIds.has(article.id)) return false;
      if (cutoff && +new Date(article.publishedAt) < cutoff) return false;
      if (q && !`${article.title} ${article.summary} ${article.sourceName} ${article.tags.join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => sort === 'latest'
      ? +new Date(b.publishedAt) - +new Date(a.publishedAt) || b.score - a.score
      : b.score - a.score || +new Date(b.publishedAt) - +new Date(a.publishedAt));
  }, [articles, category, sourceId, savedOnly, timeframe, query, sort, savedIds, now]);

  const featured = useMemo(() => {
    const pool = articles.filter((a) => +new Date(a.publishedAt) >= now - 48 * 3_600_000);
    return [...(pool.length ? pool : articles)].sort((a, b) => b.score - a.score)[0] ?? null;
  }, [articles, now]);

  const trending = useMemo(() => [...articles].sort((a, b) => b.score - a.score).slice(0, 5), [articles]);
  const visible = filtered.slice(0, visibleCount);

  const istNow = useMemo(
    () => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(now)),
    [now],
  );
  const istTime = useMemo(
    () => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(now)),
    [now],
  );

  const digestText = useMemo(() => {
    if (!payload) return '';
    const lines = payload.digest.bullets.map((b, i) => `${i + 1}. [${b.category}] ${b.title} — ${b.sourceName}`);
    return `TechPulse Daily — ${istNow}\n${payload.digest.headline}\n\n${lines.join('\n')}\n\nTopics: ${payload.digest.topTopics.map((t) => `#${t}`).join(' ')}`;
  }, [payload, istNow]);

  const related = useMemo(() => {
    if (!reader) return [];
    return articles
      .filter((a) => a.id !== reader.id && (a.category === reader.category || a.tags.some((t) => reader.tags.includes(t))))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
  }, [reader, articles]);

  const clearFilters = () => { setCategory('All'); setQuery(''); setSourceId('All'); setTimeframe('all'); setSavedOnly(false); };

  return (
    <div className="min-h-screen bg-[#f6f7fb]">
      {/* ── Top bar ─────────────────────────────────────────────── */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-4 sm:px-6 lg:px-8">
          <a href="/" className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-ink text-amber-300 shadow-lg shadow-slate-900/20">
              <Icon name="news" className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-[17px] font-bold leading-tight tracking-tight text-ink">TechPulse <span className="text-indigo-600">Daily</span></span>
              <span className="hidden text-[10px] font-medium uppercase tracking-[0.16em] text-slate-400 sm:block">Tech · Innovation · AI · Agentic AI</span>
            </span>
          </a>
          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <span className="hidden items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-[11px] font-medium text-slate-500 md:inline-flex">
              <Icon name="calendar" className="h-3.5 w-3.5" /> {istNow} · {istTime} IST
            </span>
            <a href="/workflows" className="hidden items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 transition hover:border-indigo-300 hover:text-indigo-600 sm:inline-flex">
              <Icon name="workflow" className="h-4 w-4" /> Automation workspace
            </a>
            <button
              type="button"
              onClick={() => void load(true)}
              disabled={refreshing || loading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
            >
              {refreshing ? <Spinner /> : <Icon name="refresh" className="h-4 w-4" />}
              <span className="hidden sm:inline">{refreshing ? 'Scraping…' : 'Re-scrape now'}</span><span className="sm:hidden">Refresh</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
        {error && (
          <div className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700" role="alert">
            <span>{error}</span>
            <button type="button" onClick={() => void load(false)} className="font-bold underline">Retry</button>
          </div>
        )}

        {payload && !payload.live && (
          <div className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-800">
            <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
            <p className="text-xs leading-5">
              <strong>Sample snapshot:</strong> live feeds could not be reached from this deployment, so you are seeing the built-in demo snapshot.
              On Vercel the scraper fetches {payload.counts.totalSources} real RSS feeds every 15 minutes and daily at 07:00 IST via cron.
            </p>
          </div>
        )}

        {/* ── Hero: featured + digest ─────────────────────────────── */}
        <div className="grid gap-5 xl:grid-cols-[1.6fr_1fr]">
          {loading && !payload ? (
            <div className="h-[340px] animate-pulse rounded-3xl bg-slate-200/70" />
          ) : featured ? (
            <article className="group relative overflow-hidden rounded-3xl bg-ink text-white shadow-soft">
              <div className="absolute inset-0 opacity-40"><ArticleImage article={featured} large /></div>
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/70 to-slate-950/10" />
              <div className="relative flex min-h-[340px] flex-col justify-end p-6 sm:p-8">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${CATEGORY_STYLE[featured.category].badge}`}>{featured.category}</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-bold text-amber-300 ring-1 ring-white/15"><Icon name="flame" className="h-3 w-3" /> Top story · {featured.score}</span>
                  <span className="text-[11px] text-slate-300">{featured.sourceName} · {timeAgo(featured.publishedAt, now)}</span>
                </div>
                <h1 onClick={() => openArticle(featured)} className="max-w-3xl cursor-pointer text-2xl font-bold leading-tight tracking-tight transition hover:text-indigo-200 sm:text-[34px] sm:leading-[1.15]">{featured.title}</h1>
                <p className="mt-3 line-clamp-2 max-w-2xl text-sm leading-6 text-slate-300">{featured.summary}</p>
                <div className="mt-5 flex flex-wrap gap-2">
                  <button type="button" onClick={() => openArticle(featured)} className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-400">
                    Read briefing <Icon name="arrow" className="h-3.5 w-3.5" />
                  </button>
                  <a href={featured.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2.5 text-xs font-semibold text-white ring-1 ring-white/20 backdrop-blur hover:bg-white/20">
                    Original story <Icon name="external" className="h-3.5 w-3.5" />
                  </a>
                  <button type="button" onClick={() => toggleSave(featured)} className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-4 py-2.5 text-xs font-semibold text-white ring-1 ring-white/20 backdrop-blur hover:bg-white/20">
                    <Icon name="bookmark" className="h-3.5 w-3.5" /> {savedIds.has(featured.id) ? 'Saved' : 'Save'}
                  </button>
                </div>
              </div>
            </article>
          ) : null}

          {/* Daily digest */}
          <section className="flex flex-col rounded-3xl bg-ink p-6 text-white shadow-soft sm:p-7">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-amber-300">Today in 60 seconds</p>
                <h2 className="mt-1.5 text-lg font-bold">The Daily Brief</h2>
              </div>
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-amber-300"><Icon name="sparkles" className="h-5 w-5" /></span>
            </div>
            {loading && !payload ? (
              <div className="mt-5 space-y-3">{[1, 2, 3, 4].map((i) => <div key={i} className="h-4 animate-pulse rounded bg-white/10" />)}</div>
            ) : payload ? (
              <>
                <p className="mt-3 text-[13px] leading-relaxed text-slate-300">{payload.digest.headline}</p>
                <ol className="mb-5 mt-4 space-y-3">
                  {payload.digest.bullets.map((bullet, index) => (
                    <li key={`${bullet.title}-${index}`} className="flex gap-3">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-indigo-500/25 text-[10px] font-bold text-indigo-200">{index + 1}</span>
                      <a href={bullet.link} target="_blank" rel="noopener noreferrer" className="text-[13px] leading-snug text-slate-200 hover:text-white">
                        <span className={`mr-1.5 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${CATEGORY_STYLE[bullet.category].badge}`}>{bullet.category}</span>
                        {bullet.title} <span className="whitespace-nowrap text-slate-400">· {bullet.sourceName}</span>
                      </a>
                    </li>
                  ))}
                </ol>
                <div className="mt-auto flex items-center justify-between gap-3 border-t border-white/10 pt-4 [margin-top:1.25rem]">
                  <span className="text-[10px] text-slate-400">Auto-built from {payload.counts.total} scraped stories</span>
                  <button type="button" onClick={() => void copyText(digestText, 'Daily brief copied to clipboard.')} className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-[11px] font-semibold text-white ring-1 ring-white/15 hover:bg-white/20">
                    <Icon name="copy" className="h-3.5 w-3.5" /> Copy brief
                  </button>
                </div>
              </>
            ) : null}
          </section>
        </div>

        {/* ── Stats ───────────────────────────────────────────────── */}
        {payload && (
          <div className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              { label: 'Stories today', value: payload.counts.today, icon: 'news' as IconName, color: 'text-indigo-600 bg-indigo-50' },
              { label: 'Total stories loaded', value: payload.counts.total, icon: 'file' as IconName, color: 'text-blue-600 bg-blue-50' },
              { label: 'Sources live', value: `${payload.counts.liveSources}/${payload.counts.totalSources}`, icon: 'rss' as IconName, color: 'text-emerald-600 bg-emerald-50' },
              { label: 'Last scrape', value: timeAgo(payload.generatedAt, now), icon: 'clock' as IconName, color: 'text-amber-600 bg-amber-50' },
            ].map((stat) => (
              <div key={stat.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-card sm:p-5">
                <div className={`mb-3 flex h-9 w-9 items-center justify-center rounded-xl ${stat.color}`}><Icon name={stat.icon} className="h-4 w-4" /></div>
                <div className="text-xl font-bold tracking-tight text-ink sm:text-2xl">{stat.value}</div>
                <div className="mt-0.5 text-[11px] text-slate-500">{stat.label}</div>
              </div>
            ))}
          </div>
        )}

        {/* ── Controls ────────────────────────────────────────────── */}
        <section className="sticky top-16 z-20 mt-6 rounded-2xl border border-slate-200 bg-white/95 p-3 shadow-card backdrop-blur-md sm:p-4">
          <div className="flex flex-wrap items-center gap-2">
            {(['All', ...NEWS_CATEGORIES] as CategoryFilter[]).map((cat) => {
              const count = cat === 'All' ? payload?.counts.total ?? 0 : payload?.counts.byCategory[cat] ?? 0;
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${active ? 'bg-ink text-white shadow' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                >
                  {cat !== 'All' && <Icon name={CATEGORY_STYLE[cat].icon} className="h-3.5 w-3.5" />}
                  {cat}
                  <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${active ? 'bg-white/20 text-white' : 'bg-white text-slate-400'}`}>{count}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setSavedOnly((v) => !v)}
              aria-pressed={savedOnly}
              className={`ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${savedOnly ? 'bg-indigo-600 text-white shadow' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
            >
              <Icon name="bookmark" className="h-3.5 w-3.5" /> Saved ({savedIds.size})
            </button>
          </div>
          <div className="mt-3 flex flex-col gap-2 md:flex-row md:items-center">
            <label className="relative flex-1">
              <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search headlines — try “agents”, “chip”, “quantum”…"
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-8 text-sm outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-100"
              />
              {query && (
                <button type="button" aria-label="Clear search" onClick={() => setQuery('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                  <Icon name="close" className="h-4 w-4" />
                </button>
              )}
            </label>
            <select value={sourceId} onChange={(event) => setSourceId(event.target.value)} aria-label="Filter by source" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-600 outline-none focus:border-indigo-400">
              <option value="All">All sources</option>
              {payload?.sources.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}
            </select>
            <select value={sort} onChange={(event) => setSort(event.target.value as SortMode)} aria-label="Sort stories" className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-600 outline-none focus:border-indigo-400">
              <option value="trending">Sort: Trending</option>
              <option value="latest">Sort: Latest first</option>
            </select>
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Timeframe">
              {([['all', 'All time'], ['today', 'Today'], ['24h', '24h'], ['week', 'Week']] as Array<[Timeframe, string]>).map(([value, label]) => (
                <button key={value} type="button" onClick={() => setTimeframe(value)} className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${timeframe === value ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>{label}</button>
              ))}
            </div>
          </div>
        </section>

        {/* ── Feed + rail ─────────────────────────────────────────── */}
        <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
          <section>
            <div className="mb-4 flex items-end justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-ink">{savedOnly ? 'Your reading list' : category === 'All' ? 'Latest stories' : `${category} stories`}</h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  {loading && !payload ? 'Scraping 17 feeds…' : `${filtered.length} ${filtered.length === 1 ? 'story' : 'stories'}${query ? ` matching “${query.trim()}”` : ''}`}
                </p>
              </div>
              {payload?.live && <span className="hidden items-center gap-1.5 text-[11px] font-medium text-emerald-600 sm:inline-flex"><span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" /> Live scrape</span>}
            </div>

            {loading && !payload ? (
              <div className="grid gap-5 md:grid-cols-2">
                {[1, 2, 3, 4].map((i) => <div key={i} className="h-80 animate-pulse rounded-2xl bg-slate-200/70" />)}
              </div>
            ) : visible.length ? (
              <>
                <div className="grid gap-5 md:grid-cols-2">
                  {visible.map((article) => (
                    <ArticleCard key={article.id} article={article} now={now} saved={savedIds.has(article.id)} read={readIdSet.has(article.id)} onOpen={openArticle} onToggleSave={toggleSave} />
                  ))}
                </div>
                {visibleCount < filtered.length && (
                  <button type="button" onClick={() => setVisibleCount((c) => c + PAGE_SIZE)} className="mt-6 w-full rounded-xl border border-slate-200 bg-white py-3 text-xs font-semibold text-slate-600 shadow-card transition hover:border-indigo-300 hover:text-indigo-700">
                    Load more stories ({filtered.length - visibleCount} remaining)
                  </button>
                )}
              </>
            ) : (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-16 text-center">
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600"><Icon name="search" className="h-6 w-6" /></div>
                <h3 className="text-sm font-semibold text-ink">No stories match those filters</h3>
                <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500">Try a wider timeframe, another source, or clear the search.</p>
                <div className="mt-5 flex gap-2">
                  <button type="button" onClick={clearFilters} className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700">Clear filters</button>
                  <button type="button" onClick={() => void load(true)} className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:border-indigo-300 hover:text-indigo-600">Re-scrape feeds</button>
                </div>
              </div>
            )}
          </section>

          {/* Rail */}
          <aside className="space-y-5 xl:sticky xl:top-[180px]">
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600"><Icon name="flame" className="h-4 w-4" /></span>
                <h3 className="text-sm font-bold text-ink">Trending today</h3>
              </div>
              <ol className="mt-4 space-y-3.5">
                {trending.map((article, index) => (
                  <li key={article.id}>
                    <button type="button" onClick={() => openArticle(article)} className="group flex w-full gap-3 text-left">
                      <span className="text-lg font-bold leading-none text-slate-300 group-hover:text-amber-500">{String(index + 1).padStart(2, '0')}</span>
                      <span className="min-w-0">
                        <span className="block text-[10px] font-bold uppercase tracking-wide" style={{ color: undefined }}>{article.category} · {timeAgo(article.publishedAt, now)}</span>
                        <span className="mt-0.5 line-clamp-2 block text-[13px] font-semibold leading-snug text-ink group-hover:text-indigo-700">{article.title}</span>
                        <span className="text-[11px] text-slate-400">{article.sourceName}</span>
                      </span>
                    </button>
                  </li>
                ))}
                {!trending.length && <li className="text-xs text-slate-400">Stories will appear after the first scrape.</li>}
              </ol>
            </section>

            {payload && payload.digest.topTopics.length > 0 && (
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card">
                <h3 className="text-sm font-bold text-ink">Hot topics</h3>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {payload.digest.topTopics.map((topic) => (
                    <button key={topic} type="button" onClick={() => setQuery(topic)} className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-indigo-100 hover:text-indigo-700">#{topic}</button>
                  ))}
                </div>
              </section>
            )}

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-card">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink">Feed health</h3>
                <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">{payload ? `${payload.counts.liveSources}/${payload.counts.totalSources} live` : '…'}</span>
              </div>
              <ul className="mt-3.5 space-y-2">
                {(payload?.sources ?? []).map((source) => (
                  <li key={source.id} className="flex items-center gap-2.5 text-xs">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${source.ok ? 'bg-emerald-500' : 'bg-rose-400'}`} />
                    <a href={source.homepage} target="_blank" rel="noopener noreferrer" className="font-medium text-slate-600 hover:text-indigo-600">{source.name}</a>
                    <span className="ml-auto text-[11px] text-slate-400">{source.ok ? `${source.storyCount} stories` : source.error ?? 'unreachable'}</span>
                  </li>
                ))}
                {!payload && <li className="text-xs text-slate-400">Checking feeds…</li>}
              </ul>
              <p className="mt-4 border-t border-slate-100 pt-3 text-[11px] leading-relaxed text-slate-400">
                Scraped every 15 minutes · full daily run at 07:00 IST via Vercel Cron. Stories are archived to Supabase when DATABASE_URL is set.
              </p>
            </section>
          </aside>
        </div>

        <footer className="mt-10 flex flex-col items-center gap-2 border-t border-slate-200 py-8 text-center">
          <p className="text-xs font-semibold text-slate-500">TechPulse Daily — Tech · Innovation · AI · Agentic AI, in one place.</p>
          <p className="max-w-xl text-[11px] leading-relaxed text-slate-400">
            Headlines and summaries are scraped from public RSS/Atom feeds and always link back to the original publisher.
            Built on the FlowGuard stack (Next.js · Vercel Cron · Supabase). <a className="font-semibold text-indigo-600 hover:underline" href="/workflows">Open the automation workspace →</a>
          </p>
        </footer>
      </main>

      {/* ── Reader modal ────────────────────────────────────────── */}
      {reader && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-sm sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-label={reader.title}>
          <div className="fade-in max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
            <div className="relative h-56 sm:h-64">
              <ArticleImage article={reader} large />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-transparent to-slate-950/20" />
              <button type="button" aria-label="Close reader" onClick={() => setReader(null)} className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-slate-950/50 text-white backdrop-blur hover:bg-slate-950/70">
                <Icon name="close" className="h-4 w-4" />
              </button>
              <div className="absolute bottom-4 left-5 right-5 flex flex-wrap items-center gap-2">
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${CATEGORY_STYLE[reader.category].badge}`}>{reader.category}</span>
                <span className="text-[11px] font-medium text-slate-200">{reader.sourceName} · {timeAgo(reader.publishedAt, now)} · {reader.readMinutes} min read</span>
                {reader.score >= 70 && <span className="inline-flex items-center gap-1 rounded-full bg-slate-950/60 px-2.5 py-1 text-[10px] font-bold text-amber-300"><Icon name="flame" className="h-3 w-3" /> Score {reader.score}</span>}
              </div>
            </div>
            <div className="p-6 sm:p-8">
              <h2 className="text-xl font-bold leading-snug tracking-tight text-ink sm:text-2xl">{reader.title}</h2>
              {reader.author && <p className="mt-2 text-xs text-slate-400">By {reader.author}</p>}
              <p className="mt-4 text-[15px] leading-relaxed text-slate-600">{reader.summary}</p>

              <div className="mt-6 rounded-2xl bg-slate-50 p-5">
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500"><Icon name="sparkles" className="h-4 w-4 text-indigo-500" /> Key points</h3>
                <ul className="mt-3 space-y-2.5">
                  {reader.summary.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 24).slice(0, 4).map((sentence, i) => (
                    <li key={i} className="flex gap-2.5 text-[13px] leading-relaxed text-slate-600">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />{sentence.trim()}
                    </li>
                  ))}
                  {reader.tags.length > 0 && (
                    <li className="flex flex-wrap gap-1.5 pt-1">
                      {reader.tags.map((tag) => <span key={tag} className="rounded-md bg-white px-2 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">#{tag}</span>)}
                    </li>
                  )}
                </ul>
              </div>

              <div className="mt-6 flex flex-wrap gap-2">
                <a href={reader.link} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700">
                  Read full story <Icon name="external" className="h-3.5 w-3.5" />
                </a>
                <button type="button" onClick={() => toggleSave(reader)} className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold ring-1 transition ${savedIds.has(reader.id) ? 'bg-indigo-50 text-indigo-700 ring-indigo-200' : 'bg-white text-slate-600 ring-slate-200 hover:ring-indigo-300 hover:text-indigo-700'}`}>
                  <Icon name="bookmark" className="h-3.5 w-3.5" /> {savedIds.has(reader.id) ? 'Saved' : 'Bookmark'}
                </button>
                <button type="button" onClick={() => void copyText(reader.link, 'Article link copied.')} className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 hover:ring-indigo-300 hover:text-indigo-700">
                  <Icon name="share" className="h-3.5 w-3.5" /> Copy link
                </button>
              </div>

              {related.length > 0 && (
                <div className="mt-8 border-t border-slate-100 pt-5">
                  <h3 className="text-sm font-bold text-ink">Keep reading</h3>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    {related.map((article) => (
                      <button key={article.id} type="button" onClick={() => openArticle(article)} className="rounded-xl border border-slate-200 p-3.5 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40">
                        <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ${CATEGORY_STYLE[article.category].badge}`}>{article.category}</span>
                        <span className="mt-2 line-clamp-3 block text-xs font-semibold leading-snug text-ink">{article.title}</span>
                        <span className="mt-1.5 block text-[10px] text-slate-400">{article.sourceName} · {timeAgo(article.publishedAt, now)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
          <button type="button" aria-label="Close" onClick={() => setReader(null)} className="absolute inset-0 -z-10 cursor-default" />
        </div>
      )}

      {toast && (
        <div className="fade-in fixed bottom-5 right-5 z-[60] flex max-w-sm items-center gap-3 rounded-xl bg-ink px-4 py-3 text-xs text-white shadow-2xl">
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-400 text-emerald-950"><Icon name="check" className="h-3 w-3" /></span>
          {toast}
        </div>
      )}
    </div>
  );
}
