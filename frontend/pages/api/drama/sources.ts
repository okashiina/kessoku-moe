import type { NextApiRequest, NextApiResponse } from 'next';

import { tryDramaCool } from '@utility/dramaCoolProvider';
import { rankSources, type Candidate } from '@utility/dramaQuality';
import { getShow } from '@utility/tmdb';
import { tryViewAsian } from '@utility/viewAsianProvider';

// Server-side drama source resolver. Tries upstream stream APIs first, then
// DramaCool (cheerio + AES decrypt) for Asian dramas. On hit the frontend
// plays them in our native HlsPlayer; on miss it falls back to embed iframes.

const MAIN_API = 'https://moon2377-001-site1.itempurl.com/api/stream';
const BACKUP_API = 'https://vidzy-0aej.onrender.com/api/stream';
const TIMEOUT_MS = 4000;

// In-memory negative cache: "this tmdbId has no sources" avoids re-hitting
// upstream on every episode navigation. TTL = 30 min.
const negativeCache = new Map<string, number>();
const NEG_TTL = 30 * 60 * 1000;

// TMDB title cache so we don't re-fetch show details per episode.
const TITLE_TTL = 60 * 60 * 1000;

function isNegCached(key: string): boolean {
  const exp = negativeCache.get(key);
  if (!exp) return false;
  if (Date.now() > exp) {
    negativeCache.delete(key);
    return false;
  }
  return true;
}

interface UpstreamSource {
  url: string;
  quality?: string;
}

interface MainApiResponse {
  available?: boolean;
  sources?: UpstreamSource[];
  m3u8_path?: string;
  base?: string;
}

interface BackupApiResponse {
  available?: boolean;
  m3u8?: string;
  sources?: UpstreamSource[];
}

function candidates(
  provider: string,
  sources: UpstreamSource[] = [],
  extra?: string
): Candidate[] {
  const rows = extra ? [...sources, { url: extra, quality: 'auto' }] : sources;
  return rows
    .filter((src) => typeof src?.url === 'string' && src.url)
    .map(({ url, quality }) => ({
      provider,
      url,
      quality: quality || 'auto',
      isM3U8: /[.]m3u8(?:[?#]|$)/i.test(url),
    }));
}

async function tryMain(
  id: string,
  s: string,
  e: string
): Promise<Candidate[] | null> {
  const params = new URLSearchParams({ tmdb: id, s, e });
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const resp = await fetch(`${MAIN_API}?${params}`, {
      headers: { 'User-Agent': 'kessoku-moe/1.0' },
      signal: ac.signal,
    });
    clearTimeout(t);
    if (!resp.ok) return null;
    const raw = await resp.json();
    const data: MainApiResponse = {
      ...raw,
      // eslint-disable-next-line no-underscore-dangle -- upstream API field
      base: raw._base ?? raw.base,
    };
    if (data?.available === false) return null;
    let extra: string | undefined;
    if (data.m3u8_path && data.base) {
      try {
        extra = new URL(data.m3u8_path, `${data.base}/`).href;
      } catch {
        // A malformed alternate must not discard the explicit sources.
      }
    }
    return candidates('moonflix', data.sources || [], extra);
  } catch {
    clearTimeout(t);
    return null;
  }
}

async function tryBackup(
  id: string,
  s: string,
  e: string
): Promise<Candidate[] | null> {
  const params = new URLSearchParams({ type: 'tv', tmdb: id, s, e });
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const resp = await fetch(`${BACKUP_API}?${params}`, {
      headers: { 'User-Agent': 'kessoku-moe/1.0' },
      signal: ac.signal,
    });
    clearTimeout(t);
    if (!resp.ok) return null;
    const data: BackupApiResponse = await resp.json();
    if (data?.available === false) return null;
    return candidates('vidzy', [
      ...(data.m3u8 ? [{ url: data.m3u8 }] : []),
      ...(data.sources || []),
    ]);
  } catch {
    clearTimeout(t);
    return null;
  }
}

interface CachedTitle {
  name: string;
  altNames: string[];
  ts: number;
}
const titleCacheV2 = new Map<string, CachedTitle>();

async function getTmdbTitles(tmdbId: string): Promise<CachedTitle | null> {
  const cached = titleCacheV2.get(tmdbId);
  if (cached && Date.now() - cached.ts < TITLE_TTL) return cached;
  try {
    const show = await getShow(Number(tmdbId));
    const name = show.name || show.original_name;
    if (!name) return null;
    // Keep both English/romanised and native names so title-based scrapers
    // can try either form against their catalog (viewasian.lol's slug for
    // Meoto Biyori S2 only matches the English title, never the Japanese).
    const altNames = [show.original_name, show.name]
      .filter((n): n is string => !!n && n !== name)
      .filter((n, i, arr) => arr.indexOf(n) === i);
    const entry: CachedTitle = { name, altNames, ts: Date.now() };
    titleCacheV2.set(tmdbId, entry);
    return entry;
  } catch {
    return null;
  }
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  const { tmdbId, season, episode } = req.query;
  if (!tmdbId) return res.status(400).json({ error: 'missing tmdbId' });

  const id = String(tmdbId);
  const s = String(season || '1');
  const e = String(episode || '1');
  const cacheKey = `${id}:${s}:${e}`;

  // Manual retries can recover after a transient upstream outage.
  if (req.query.retry !== '1' && isNegCached(cacheKey)) {
    res.setHeader('Cache-Control', 'private, max-age=120');
    return res.json({ mode: 'embed' });
  }

  // Phase 1: race moonflix + vidzy (fast, 4s timeout each).
  const [main, backup] = await Promise.all([
    tryMain(id, s, e),
    tryBackup(id, s, e),
  ]);

  const [winner] = await rankSources([...(main || []), ...(backup || [])]);
  if (winner) {
    negativeCache.delete(cacheKey);
    // Signed CDN URLs rotate; a cached copy 403s. Never cache direct hits.
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({
      mode: 'direct',
      provider: winner.provider,
      sources: [winner],
    });
  }

  // Phase 2: scrape-based providers — search by TMDB title, extract streams.
  // Slower (multiple hops) but covers J/K/C-dramas that moonflix/vidzy miss.
  const titles = await getTmdbTitles(id);
  if (titles) {
    // Keep the preferred provider, without waiting for a slower backup on hit.
    const backupSources = tryDramaCool(titles.name, Number(s), Number(e)).catch(
      () => null
    );
    const vaSources = await tryViewAsian(
      titles.name,
      Number(s),
      Number(e),
      titles.altNames
    ).catch(() => null);
    const scrapeWinner = vaSources?.length ? vaSources : await backupSources;
    const scrapeProvider = vaSources?.length ? 'viewasian' : 'dramacool';

    if (scrapeWinner?.length) {
      negativeCache.delete(cacheKey);
      // Signed CDN URLs rotate; a cached copy 403s. Never cache direct hits.
      res.setHeader('Cache-Control', 'private, no-store');
      return res.json({
        mode: 'direct',
        provider: scrapeProvider,
        sources: await rankSources(
          scrapeWinner.map((src) => ({ ...src, provider: scrapeProvider }))
        ),
      });
    }
  }

  negativeCache.set(cacheKey, Date.now() + NEG_TTL);
  res.setHeader('Cache-Control', 'private, max-age=120');
  return res.json({ mode: 'embed' });
}
