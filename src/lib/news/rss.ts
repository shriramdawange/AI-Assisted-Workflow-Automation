import type { ParsedFeedItem } from './types';

/**
 * Dependency-free RSS 2.0 + Atom parser.
 *
 * A news dashboard must survive any feed the internet throws at it, so this
 * parser is intentionally forgiving: CDATA, namespaced tags (media:,
 * dc:, itunes:), HTML entities, and mixed RSS/Atom entry shapes are all
 * handled with plain string operations — no DOM, no extra dependency.
 */

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  copy: '©',
  reg: '®',
  trade: '™',
  middot: '·',
  bull: '•',
};

export function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => safeCodePoint(parseInt(dec, 10)))
    .replace(/&([a-zA-Z]+);/g, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
}

function safeCodePoint(code: number): string {
  if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return '';
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

export function stripTags(value: string): string {
  // Decode first so entity-encoded markup (&lt;p&gt;) becomes real tags that
  // the stripper can remove, then decode again for any double-encoded text.
  const decoded = decodeEntities(value);
  return decodeEntities(
    decoded
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]*>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function cdata(value: string): string {
  const match = value.match(/<!\[CDATA\[([\s\S]*?)\]\]>/);
  return match ? match[1] : value;
}

/** Inner text of the first `<tag …>…</tag>` (optionally namespaced) in a block. */
function tagText(block: string, tag: string): string | undefined {
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
  const match = block.match(pattern);
  if (!match) return undefined;
  const text = cdata(match[1]).trim();
  return text || undefined;
}

/** Attribute value from the first `<tag … attr="…">` occurrence. */
function tagAttr(block: string, tag: string, attr: string): string | undefined {
  const pattern = new RegExp(`<${tag}\\b[^>]*\\b${attr}\\s*=\\s*["']([^"']+)["']`, 'i');
  return block.match(pattern)?.[1];
}

function firstImgSrc(html: string): string | undefined {
  const match = html.match(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i);
  return match?.[1];
}

function extractImage(block: string): string | undefined {
  const candidates = [
    tagAttr(block, 'media:thumbnail', 'url'),
    tagAttr(block, 'media:content', 'url'),
    tagAttr(block, 'itunes:image', 'href'),
    tagAttr(block, 'enclosure', 'url'),
  ];
  for (const candidate of candidates) {
    if (candidate && /^https?:\/\//i.test(candidate)) return decodeEntities(candidate.trim());
  }
  // Atom enclosure links: <link rel="enclosure" href="…">
  const enclosureHref = block.match(/<link\b[^>]*\brel\s*=\s*["']enclosure["'][^>]*\bhref\s*=\s*["']([^"']+)["']/i)?.[1]
    ?? block.match(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*\brel\s*=\s*["']enclosure["']/i)?.[1];
  if (enclosureHref) return decodeEntities(enclosureHref.trim());
  for (const tag of ['content:encoded', 'description', 'summary', 'content', 'media:description']) {
    const raw = tagText(block, tag);
    const src = raw ? firstImgSrc(raw) : undefined;
    if (src) return decodeEntities(src.trim());
  }
  return undefined;
}

function extractLink(block: string, isAtom: boolean): string | undefined {
  if (isAtom) {
    // Prefer the alternate (article) link, fall back to any link href.
    const alternate = block.match(/<link\b[^>]*\brel\s*=\s*["']alternate["'][^>]*\bhref\s*=\s*["']([^"']+)["']/i)?.[1]
      ?? block.match(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*\brel\s*=\s*["']alternate["']/i)?.[1];
    if (alternate) return decodeEntities(alternate.trim());
    const anyHref = block.match(/<link\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    if (anyHref) return decodeEntities(anyHref.trim());
  }
  const text = tagText(block, 'link');
  return text ? decodeEntities(text.trim()) : undefined;
}

function extractDate(block: string, fallback: string): string {
  for (const tag of ['pubDate', 'published', 'updated', 'dc:date', 'date']) {
    const raw = tagText(block, tag);
    if (raw) {
      const parsed = new Date(raw.trim());
      if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
    }
  }
  return fallback;
}

function extractAuthor(block: string): string | undefined {
  for (const tag of ['dc:creator', 'creator', 'author', 'name']) {
    const raw = tagText(block, tag);
    if (raw) {
      const cleaned = stripTags(raw);
      // Atom <name> lives inside <author>; plain feed-level names also match,
      // the per-item check here only runs inside an item block.
      if (cleaned && cleaned.length <= 80) return cleaned;
    }
  }
  return undefined;
}

function extractCategories(block: string): string[] {
  const categories: string[] = [];
  const push = (raw: string | undefined) => {
    if (!raw) return;
    const label = stripTags(cdata(raw));
    if (label && label.length <= 60 && !categories.includes(label)) categories.push(label);
  };
  const pattern = /<category(?:\s[^>]*)?>([\s\S]*?)<\/category>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(block)) !== null) push(match[1]);
  // Atom carries labels in the term attribute: <category term="Web Dev"/>
  const termPattern = /<category\b[^>]*\bterm\s*=\s*["']([^"']+)["']/gi;
  while ((match = termPattern.exec(block)) !== null) push(match[1]);
  return categories.slice(0, 6);
}

const ITEM_PATTERN = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
const ENTRY_PATTERN = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;

export function parseFeed(xml: string, fallbackDate: string): ParsedFeedItem[] {
  const items: ParsedFeedItem[] = [];
  const isAtom = /<entry\b/i.test(xml);
  const pattern = isAtom ? ENTRY_PATTERN : ITEM_PATTERN;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml)) !== null) {
    const block = match[1];
    const titleRaw = tagText(block, 'title');
    const title = titleRaw ? stripTags(titleRaw) : '';
    const link = extractLink(block, isAtom);
    if (!title || !link || !/^https?:\/\//i.test(link)) continue;

    const summaryRaw = tagText(block, 'content:encoded')
      ?? tagText(block, 'description')
      ?? tagText(block, 'summary')
      ?? tagText(block, 'content')
      ?? '';
    const summary = stripTags(summaryRaw).slice(0, 600);

    items.push({
      title,
      link,
      summary,
      imageUrl: extractImage(block),
      author: extractAuthor(block),
      categories: extractCategories(block),
      publishedAt: extractDate(block, fallbackDate),
    });
  }
  return items;
}

/** Strip tracking parameters so the same story syndicated twice dedupes cleanly. */
export function canonicalUrl(raw: string): string {
  try {
    const url = new URL(raw);
    const drop = ['fbclid', 'gclid', 'msclkid', 'ref', 'ref_src', 'mc_cid', 'mc_eid'];
    for (const key of [...url.searchParams.keys()]) {
      if (key.startsWith('utm_') || drop.includes(key)) url.searchParams.delete(key);
    }
    url.hash = '';
    url.hostname = url.hostname.toLowerCase().replace(/^www\./, '');
    if (url.pathname.length > 1 && url.pathname.endsWith('/')) url.pathname = url.pathname.slice(0, -1);
    return url.toString();
  } catch {
    return raw.trim();
  }
}

export function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 120);
}
