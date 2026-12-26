#!/usr/bin/env node
/**
 * Daily Tech News — command-line scraper.
 *
 * Triggers a real re-scrape on a running instance and saves the resulting
 * snapshot to data/daily-news.json (the file the dashboard/API serve from
 * memory). Use it from cron, CI, or a local machine:
 *
 *   NEWS_BASE_URL=https://your-app.vercel.app npm run scrape:news
 *
 * Defaults to http://127.0.0.1:3000 (a locally running `npm run dev`).
 * Set CRON_SECRET if your deployment protects /api/news/cron; the script
 * prefers the refresh endpoint and falls back to the cron endpoint.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const base = (process.env.NEWS_BASE_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');
const secret = process.env.CRON_SECRET ?? '';
const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data');
const outFile = path.join(outDir, 'daily-news.json');

async function getJson(url, headers = {}) {
  const response = await fetch(url, { headers: { accept: 'application/json', ...headers } });
  const body = await response.text();
  if (!response.ok) throw new Error(`${url} → HTTP ${response.status}: ${body.slice(0, 200)}`);
  return JSON.parse(body);
}

async function main() {
  console.log(`Fetching today's tech news from ${base} …`);
  let payload;
  try {
    payload = await getJson(`${base}/api/news?refresh=1`);
  } catch (error) {
    console.warn(`Refresh endpoint failed (${error.message}); trying the cron endpoint…`);
    payload = await getJson(`${base}/api/news/cron`, secret ? { authorization: `Bearer ${secret}` } : {});
    if (!payload.articles) payload = await getJson(`${base}/api/news`);
  }

  await mkdir(outDir, { recursive: true });
  await writeFile(outFile, JSON.stringify({ scrapedAt: new Date().toISOString(), ...payload }, null, 2));
  console.log(
    `Saved ${payload.counts?.total ?? payload.articles?.length ?? 0} stories ` +
    `(${payload.counts?.liveSources ?? '?'}/${payload.counts?.totalSources ?? '?'} sources live, live=${payload.live}) → ${path.relative(process.cwd(), outFile)}`,
  );
}

main().catch((error) => {
  console.error(`Scrape failed: ${error.message}`);
  console.error('Is the app running? Start it with `npm run dev` or set NEWS_BASE_URL to your deployment.');
  process.exit(1);
});
