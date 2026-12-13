import { Readable } from 'stream';

import type { NextApiRequest, NextApiResponse } from 'next';

// Lightweight proxy for drama video streams. When the upstream CDN blocks
// direct browser access (CORS / hotlink protection), the frontend routes
// playback through here. Supports Range requests for seeking in mp4 files
// and rewrites m3u8 playlist segment URLs back through this proxy.

const ALLOWED_HOSTS = [
  'macdn.hakunaymatata.com',
  'cdn2.boomchick.org',
  'cdn.boomchick.org',
  'boomchick.org',
  'hakunaymatata.com',
  // DramaCool / AsianLoad CDNs
  'biananset.net',
  'mcloud.bz',
  'megacloud.tv',
  'rapid-cloud.co',
  'dokicloud.one',
  'vizcloud.info',
  'vidstream.pro',
  'asianload.cc',
  'asianload.io',
  'embtaku.pro',
  'playembed.online',
  'anicdn.stream',
  'sbani.pro',
  'streamani.net',
  'gogoplay4.com',
  'gogoplay5.com',
  'sbplay2.com',
  'embedsito.com',
  'mixdrop.co',
  'mixdrop.to',
  'mixdrop.sx',
  'streamtape.com',
  'streamtape.to',
  'googleusercontent.com',
  'googleapis.com',
  // ViewAsian → vidmoly CDN hosts
  'vmpx.online',
  'vmptp.online',
  'vmeas.cloud',
  'vidmoly.biz',
  'staticmoly.me',
  // ViewAsian → hglink fallback
  'hglink.to',
];

function isAllowed(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname;
    return ALLOWED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

function makeProxyUrl(target: string, base: string): string {
  return `${base}/api/drama/stream?url=${encodeURIComponent(target)}`;
}

// Resolve a playlist URI against its playlist. Signed CDNs (vidmoly) put the
// token only on the playlist URL and list some segments relatively, e.g. the
// I-frame playlist's `seg-1-v1-a1.ts`; `new URL()` drops the base query, so
// those requests 403. Carry the playlist's query over when the URI has none.
function resolveUri(uri: string, baseUrl: string): string {
  const abs = new URL(uri, baseUrl);
  const base = new URL(baseUrl);
  if (!abs.search && base.search && abs.host === base.host) {
    abs.search = base.search;
  }
  return abs.toString();
}

function rewriteM3u8(text: string, baseUrl: string, proxyBase: string): string {
  return (
    text
      .split('\n')
      // Drop I-frame (trick-play) renditions: we never use them, and hls.js
      // could pick them as tiny byte-range "levels" that stall or 403.
      .filter((line) => !line.trim().startsWith('#EXT-X-I-FRAME-STREAM-INF'))
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return line;
        if (trimmed.startsWith('#')) {
          return line.replace(/URI="([^"]+)"/g, (_m, uri) => {
            return `URI="${makeProxyUrl(resolveUri(uri, baseUrl), proxyBase)}"`;
          });
        }
        return makeProxyUrl(resolveUri(trimmed, baseUrl), proxyBase);
      })
      .join('\n')
  );
}

export const config = {
  api: { responseLimit: false },
};

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  const { url } = req.query;
  if (!url || typeof url !== 'string') {
    res.status(400).json({ error: 'missing url' });
    return;
  }
  if (!isAllowed(url)) {
    res.status(403).json({ error: 'host not allowed' });
    return;
  }

  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  };

  const { range } = req.headers;
  if (range) headers.Range = range;

  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 30000);
    const upstream = await fetch(url, { headers, signal: ac.signal });
    clearTimeout(timer);

    if (!upstream.ok) {
      res.status(upstream.status).end();
      return;
    }

    const ct = upstream.headers.get('content-type') || '';
    const isM3u8 =
      ct.includes('mpegurl') ||
      ct.includes('vnd.apple') ||
      url.split('?')[0].endsWith('.m3u8');

    [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
    ].forEach((h) => {
      const v = upstream.headers.get(h);
      if (v) res.setHeader(h, v);
    });
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=300');

    if (upstream.status === 206) res.status(206);

    if (isM3u8) {
      const text = await upstream.text();
      // Root-relative proxy URLs: players resolve them against the playlist's
      // own origin, so they work behind any host/proto (prod, localhost).
      const rewritten = rewriteM3u8(text, url, '');
      res.setHeader('content-type', 'application/vnd.apple.mpegurl');
      res.send(rewritten);
      return;
    }

    // Pipe binary content (mp4 / ts segments). Static import: under Next 12's
    // webpack, `await import('stream')` yields `{ default }` and Readable is
    // undefined. Accept a Node Readable too, in case fetch is node-fetch.
    if (upstream.body) {
      const body = upstream.body as unknown as NodeJS.ReadableStream;
      const readable =
        typeof body.pipe === 'function'
          ? body
          : // eslint-disable-next-line @typescript-eslint/no-explicit-any
            Readable.fromWeb(upstream.body as any);
      readable.pipe(res);
      await new Promise<void>((resolve, reject) => {
        readable.on('end', resolve);
        readable.on('error', reject);
      });
    } else {
      res.end();
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[drama/stream] upstream failed', err);
    if (!res.headersSent) {
      res.status(502).json({ error: 'upstream fetch failed' });
    }
  }
}
