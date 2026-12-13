import type { NextApiRequest, NextApiResponse } from 'next';

// Server-side drama source resolver. Tries upstream stream APIs for direct
// mp4/m3u8 URLs. On hit the frontend plays them in our native HlsPlayer;
// on miss it falls back to embed iframes instantly. Timeouts are aggressive
// (4s per API) so the user never waits long.

const MAIN_API = 'https://moon2377-001-site1.itempurl.com/api/stream';
const BACKUP_API = 'https://vidzy-0aej.onrender.com/api/stream';
const TIMEOUT_MS = 4000;

// In-memory negative cache: "this tmdbId has no sources" avoids re-hitting
// upstream on every episode navigation. TTL = 30 min.
const negativeCache = new Map<string, number>();
const NEG_TTL = 30 * 60 * 1000;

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

async function tryMain(
  id: string,
  s: string,
  e: string
): Promise<{ url: string; quality: string; isM3U8: boolean } | null> {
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
    const url =
      data?.sources?.find((src) => src?.url)?.url ||
      (data?.m3u8_path && data?.base
        ? new URL(data.m3u8_path, `${data.base}/`).href
        : null);
    if (!url) return null;
    return {
      url,
      quality: data.sources?.find((src) => src?.url)?.quality || 'auto',
      isM3U8: url.includes('.m3u8'),
    };
  } catch {
    clearTimeout(t);
    return null;
  }
}

async function tryBackup(
  id: string,
  s: string,
  e: string
): Promise<{ url: string; quality: string; isM3U8: boolean } | null> {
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
    const url = data?.m3u8 || data?.sources?.find((src) => src?.url)?.url;
    if (!url) return null;
    return { url, quality: 'auto', isM3U8: url.includes('.m3u8') };
  } catch {
    clearTimeout(t);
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

  if (isNegCached(cacheKey)) {
    res.setHeader('Cache-Control', 'private, max-age=120');
    return res.json({ mode: 'embed' });
  }

  // Race both APIs in parallel — first hit wins.
  const [main, backup] = await Promise.all([
    tryMain(id, s, e),
    tryBackup(id, s, e),
  ]);

  const winner = main || backup;
  if (winner) {
    res.setHeader('Cache-Control', 'public, max-age=600, s-maxage=600');
    return res.json({
      mode: 'direct',
      provider: main ? 'moonflix' : 'vidzy',
      sources: [winner],
    });
  }

  negativeCache.set(cacheKey, Date.now() + NEG_TTL);
  res.setHeader('Cache-Control', 'private, max-age=120');
  return res.json({ mode: 'embed' });
}
