import type { NextApiRequest, NextApiResponse } from 'next';

// Server-side drama source resolver. Calls upstream stream APIs to get direct
// mp4/m3u8 URLs for a given TMDB show, then returns them so the frontend can
// play them in our native HlsPlayer instead of relying on third-party iframes.

const MAIN_API = 'https://moon2377-001-site1.itempurl.com/api/stream';
const BACKUP_API = 'https://vidzy-0aej.onrender.com/api/stream';

interface UpstreamSource {
  url: string;
  quality?: string;
}

interface MainApiResponse {
  available?: boolean;
  sources?: UpstreamSource[];
  m3u8_path?: string; // eslint-disable-line no-underscore-dangle -- upstream API field
  base?: string;
}

interface BackupApiResponse {
  available?: boolean;
  m3u8?: string;
  sources?: UpstreamSource[];
  error?: string;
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

  // Try main API first (moonflix).
  try {
    const params = new URLSearchParams({ tmdb: id, s, e });
    const ac1 = new AbortController();
    const t1 = setTimeout(() => ac1.abort(), 12000);
    const resp = await fetch(`${MAIN_API}?${params}`, {
      headers: { 'User-Agent': 'kessoku-moe/1.0' },
      signal: ac1.signal,
    });
    clearTimeout(t1);
    if (resp.ok) {
      const data: MainApiResponse = await resp.json();
      // eslint-disable-next-line no-underscore-dangle -- upstream API field
      const baseUrl = (data as Record<string, unknown>)._base as
        | string
        | undefined;
      const url =
        data?.sources?.find((src) => src?.url)?.url ||
        (data?.m3u8_path && baseUrl
          ? new URL(data.m3u8_path, `${baseUrl}/`).href
          : null);
      if (data?.available !== false && url) {
        const quality = data.sources?.find((src) => src?.url)?.quality;
        return res.json({
          mode: 'direct',
          provider: 'moonflix',
          sources: [
            { url, quality: quality || 'auto', isM3U8: url.includes('.m3u8') },
          ],
        });
      }
    }
  } catch {
    // Fall through to backup.
  }

  // Backup API (vidzy).
  try {
    const params = new URLSearchParams({ type: 'tv', tmdb: id, s, e });
    const ac2 = new AbortController();
    const t2 = setTimeout(() => ac2.abort(), 12000);
    const resp = await fetch(`${BACKUP_API}?${params}`, {
      headers: { 'User-Agent': 'kessoku-moe/1.0' },
      signal: ac2.signal,
    });
    clearTimeout(t2);
    if (resp.ok) {
      const data: BackupApiResponse = await resp.json();
      const url = data?.m3u8 || data?.sources?.find((src) => src?.url)?.url;
      if (data?.available !== false && url) {
        return res.json({
          mode: 'direct',
          provider: 'vidzy',
          sources: [{ url, quality: 'auto', isM3U8: url.includes('.m3u8') }],
        });
      }
    }
  } catch {
    // Both failed.
  }

  return res.json({ mode: 'embed' });
}
