// ViewAsian stream extraction — searches viewasian.lol by title, finds the
// matching J-drama, grabs episode page → zumivids embed → vidmoly embed →
// extracts direct HLS m3u8 URLs from the JWPlayer config.
//
// Server-side only (uses cheerio). Called from /api/drama/sources.

import * as cheerio from 'cheerio';

const BASE_URL = 'https://viewasian.lol';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

interface ViewAsianResult {
  url: string;
  quality: string;
  isM3U8: boolean;
}

async function vaFetch(url: string, referer?: string): Promise<string> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 8000);
  try {
    const headers: Record<string, string> = { 'User-Agent': UA };
    if (referer) headers.Referer = referer;
    const res = await fetch(url, { headers, signal: ac.signal });
    clearTimeout(t);
    if (!res.ok) return '';
    return await res.text();
  } catch {
    clearTimeout(t);
    return '';
  }
}

// Step 1: search ViewAsian for the title
async function searchViewAsian(
  query: string
): Promise<{ slug: string; title: string }[]> {
  const sanitized = query.replace(/[\W_]+/g, '+');
  const html = await vaFetch(`${BASE_URL}/?s=${sanitized}`);
  if (!html) return [];

  const $ = cheerio.load(html);
  const results: { slug: string; title: string }[] = [];

  $('div.result-item article').each((_, el) => {
    const href = $(el).find('div.title a').attr('href') || '';
    const title = $(el).find('div.title a').text().trim();
    if (href && title) {
      results.push({ slug: href, title });
    }
  });

  if (results.length === 0) {
    $('a[href*="/drama/"]').each((_, el) => {
      const href = $(el).attr('href') || '';
      const title = $(el).text().trim() || $(el).attr('title') || '';
      if (href.includes('/drama/') && title && title.length > 2) {
        const slug = href;
        if (!results.find((r) => r.slug === slug)) {
          results.push({ slug, title });
        }
      }
    });
  }

  return results;
}

// Step 2: get episode list from drama page
async function getEpisodeUrl(
  dramaUrl: string,
  episode: number
): Promise<string | null> {
  const html = await vaFetch(dramaUrl);
  if (!html) return null;

  const $ = cheerio.load(html);
  const episodes: { url: string; num: number }[] = [];

  $('a[href*="episode"]').each((_, el) => {
    const href = $(el).attr('href') || '';
    const epMatch = href.match(/episode-(\d+)/);
    if (epMatch) {
      episodes.push({ url: href, num: parseInt(epMatch[1], 10) });
    }
  });

  const target = episodes.find((ep) => ep.num === episode);
  return target?.url || null;
}

// Step 3: get embed URL from episode page (zumivids)
async function getEmbedUrl(episodeUrl: string): Promise<string | null> {
  const html = await vaFetch(episodeUrl);
  if (!html) return null;

  const $ = cheerio.load(html);
  const iframe =
    $('iframe[data-src*="zumivids"]').attr('data-src') ||
    $('iframe[src*="zumivids"]').attr('src') ||
    $('iframe[data-src]').attr('data-src') ||
    $('iframe#b').attr('data-src') ||
    $('iframe#b').attr('src');
  return iframe || null;
}

// Step 4: from zumivids embed, get vidmoly/streamtape/mixdrop URLs
async function getVideoHosts(
  embedUrl: string
): Promise<{ name: string; url: string }[]> {
  const html = await vaFetch(embedUrl, BASE_URL);
  if (!html) return [];

  const $ = cheerio.load(html);
  const hosts: { name: string; url: string }[] = [];

  $('[data-video]').each((_, el) => {
    const url = $(el).attr('data-video') || '';
    if (url) {
      let name = 'unknown';
      if (url.includes('vidmoly')) name = 'vidmoly';
      else if (url.includes('streamtape')) name = 'streamtape';
      else if (url.includes('mixdrop')) name = 'mixdrop';
      else if (url.includes('mp4upload')) name = 'mp4upload';
      hosts.push({ name, url });
    }
  });

  // Also check for direct iframe src
  const iframeSrc =
    $('iframe#embedvideo').attr('src') || $('iframe').attr('src');
  if (
    iframeSrc &&
    !hosts.find((h) => h.url === iframeSrc) &&
    !iframeSrc.includes('google')
  ) {
    hosts.push({ name: 'default', url: iframeSrc });
  }

  return hosts;
}

function unpackPACKER(packed: string): string {
  const match = packed.match(/}\('(.*)',\s*(\d+),\s*(\d+),\s*'([^']*)'/s);
  if (!match) return '';

  const [, payload, radixStr, , wordListStr] = match;
  const radix = parseInt(radixStr, 10);
  const words = wordListStr.split('|');

  return payload.replace(/\b\w+\b/g, (w) => {
    const n = parseInt(w, radix);
    return Number.isNaN(n) ? w : words[n] || w;
  });
}

// Step 5: extract m3u8 from vidmoly embed page (JWPlayer `file:` field)
async function extractVidmoly(embedUrl: string): Promise<ViewAsianResult[]> {
  const html = await vaFetch(embedUrl, 'https://zumivids.com/');
  if (!html) return [];

  const m3u8Match = html.match(/file:\s*['"]([^'"]*\.m3u8[^'"]*)['"]/);
  if (m3u8Match) {
    return [{ url: m3u8Match[1], quality: 'auto', isM3U8: true }];
  }

  const evalMatch = html.match(
    /eval\(function\(p,a,c,k,e,d\)\{.*?\}(\(.*?\))\)/s
  );
  if (evalMatch) {
    try {
      const unpacked = unpackPACKER(evalMatch[0]);
      const m3u8InPacked = unpacked.match(/https?:\/\/[^\s"']*\.m3u8[^\s"']*/);
      if (m3u8InPacked) {
        return [{ url: m3u8InPacked[0], quality: 'auto', isM3U8: true }];
      }
    } catch {
      // unpacker failed
    }
  }

  const mp4Match = html.match(/file:\s*['"]([^'"]*\.mp4[^'"]*)['"]/);
  if (mp4Match) {
    const url = mp4Match[0].replace(/file:\s*['"]/, '').replace(/['"]$/, '');
    return [{ url, quality: 'auto', isM3U8: false }];
  }

  return [];
}

async function trySearchResult(
  result: { slug: string; title: string },
  episode: number
): Promise<ViewAsianResult[] | null> {
  const episodeUrl = await getEpisodeUrl(result.slug, episode);
  if (!episodeUrl) return null;

  const embedUrl = await getEmbedUrl(episodeUrl);
  if (!embedUrl) return null;

  const videoHosts = await getVideoHosts(embedUrl);
  if (videoHosts.length === 0) return null;

  const vidmoly = videoHosts.find((h) => h.name === 'vidmoly');
  if (vidmoly) {
    const sources = await extractVidmoly(vidmoly.url);
    if (sources.length > 0) return sources;
  }

  const fallbackHosts = videoHosts.filter(
    (h) => h.name === 'streamtape' || h.name === 'mixdrop'
  );
  const fallbackResults = await Promise.all(
    fallbackHosts.map(async (host) => {
      const html = await vaFetch(host.url, 'https://zumivids.com/');
      if (!html) return null;
      const m3u8 = html.match(/https?:\/\/[^\s"']*\.m3u8[^\s"']*/);
      const mp4 = html.match(/https?:\/\/[^\s"']*\.mp4[^\s"']*/);
      const url = m3u8?.[0] || mp4?.[0];
      if (!url) return null;
      return [{ url, quality: 'auto', isM3U8: !!m3u8 }] as ViewAsianResult[];
    })
  );
  return fallbackResults.find(Boolean) ?? null;
}

export async function tryViewAsian(
  title: string,
  _season: number,
  episode: number
): Promise<ViewAsianResult[] | null> {
  const searchResults = await searchViewAsian(title);
  if (searchResults.length === 0) return null;

  // Try top 3 results sequentially — stop on first hit.
  const candidates = searchResults.slice(0, 3);
  const first = await trySearchResult(candidates[0], episode);
  if (first) return first;
  if (candidates[1]) {
    const second = await trySearchResult(candidates[1], episode);
    if (second) return second;
  }
  if (candidates[2]) {
    const third = await trySearchResult(candidates[2], episode);
    if (third) return third;
  }
  return null;
}
