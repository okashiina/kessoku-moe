import { isAllowed } from '@utility/dramaStreamHosts';

export interface Candidate {
  provider: string;
  url: string;
  quality: string;
  isM3U8: boolean;
  height?: number;
  bandwidth?: number;
}

const MAX_BYTES = 64 * 1024;

function rankedHeight(source: Candidate) {
  // Use a provider label only if there is no measured playlist resolution.
  return (
    source.height || Number(/^(\d{3,4})p?$/i.exec(source.quality)?.[1]) || 0
  );
}

function compare(a: Candidate, b: Candidate) {
  return (
    rankedHeight(b) - rankedHeight(a) || (b.bandwidth || 0) - (a.bandwidth || 0)
  );
}

// Rank the master, not its child URLs. The player still needs the audio
// groups, subtitles and adaptive variants on the original signed URL.
async function inspect(source: Candidate): Promise<Candidate> {
  if (!source.isM3U8 || !isAllowed(source.url)) return source;
  const uri = new URL(source.url);
  if (uri.protocol !== 'https:' || uri.port || uri.username || uri.password)
    return source;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(source.url, {
      signal: controller.signal,
      redirect: 'error',
      headers: {
        Range: 'bytes=0-65535',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
    });
    if (!res.ok || !res.body) return source;
    const parts: Buffer[] = [];
    let size = 0;
    // eslint-disable-next-line no-restricted-syntax -- stop streaming at the byte cap
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_BYTES) return source;
      parts.push(Buffer.from(chunk));
    }
    const text = Buffer.concat(parts).toString('utf8');
    if (!text.startsWith('#EXTM3U')) return source;
    const lines = text.split(/\r?\n/);
    const variants: Candidate[] = [];
    lines.forEach((line, i) => {
      if (!line.startsWith('#EXT-X-STREAM-INF:')) return;
      const path = lines[i + 1]?.trim();
      if (!path || path.startsWith('#')) return;
      const height = Number(line.match(/[:,]RESOLUTION=\d+x(\d+)/i)?.[1]);
      if (!height) return;
      const bandwidth = Number(line.match(/[:,]BANDWIDTH=(\d+)/)?.[1]) || 0;
      variants.push({ ...source, height, bandwidth, quality: `${height}p` });
    });
    return variants.sort(compare)[0] || source;
  } catch {
    // Probe failures do not mean playback is unavailable.
    return source;
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

export async function rankSources(sources: Candidate[]) {
  const seen = new Set<string>();
  const unique = sources.filter((s) => {
    if (seen.has(s.url)) return false;
    seen.add(s.url);
    return true;
  });
  const checked = await Promise.all(unique.slice(0, 8).map(inspect));
  return [...checked, ...unique.slice(8)].sort(compare);
}
