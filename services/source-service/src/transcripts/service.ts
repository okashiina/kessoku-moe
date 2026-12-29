import { config } from '../config.js';
import { isOpen } from '../circuitBreaker.js';
import { getProvider } from '../providers/index.js';
import { isFetchUrlSafe } from '../ssrfGuard.js';
import type { ResolveResult, Subtitle } from '../types.js';
import type { Anime } from './anilist.js';
import { parseVtt, type Cue } from './cues.js';
import { load, save, type Lang, type Transcript } from './store.js';

// Providers that carry soft subtitles (the hardsub ones have no text to read).
const SOFT_SUB_PROVIDERS = ['hianime', 'kaa'];
const MIN_CUES = 10; // fewer than this is a signs-only or broken file

async function providerCues(url: string, referer: string): Promise<Cue[]> {
  if (!(await isFetchUrlSafe(url))) return [];
  const res = await fetch(url, {
    headers: {
      'User-Agent': config.userAgent,
      ...(referer ? { Referer: referer, Origin: new URL(referer).origin } : {}),
    },
    signal: AbortSignal.timeout(15000),
  });
  return res.ok ? parseVtt(await res.text()) : [];
}

const LABELS: Record<Lang, RegExp> = { en: /\benglish\b/i, id: /\b(bahasa )?indonesian?\b/i };

/**
 * Tracks really in `lang`. The label decides, because hianime tags every track "en"
 * (German, Russian, Portuguese...); the code only counts when there is no label.
 */
export function tracksIn(subs: Subtitle[], lang: Lang): Subtitle[] {
  return subs.filter((s) =>
    s.label && s.label.toLowerCase() !== s.lang ? LABELS[lang].test(s.label) : s.lang === lang
  );
}

interface Found {
  cues: Cue[];
  source: string;
  matchedTitle: string | null;
  exact: boolean;
}

// Calls the providers directly instead of through resolver.ts: its cache is keyed by
// id only and /watch lets callers pass any titles, so a bad /watch call could plant
// the wrong show here, and this store is permanent.
async function fromProviders(anime: Anime, episode: number, lang: Lang): Promise<Found | null> {
  let loose: Found | null = null;
  for (const id of SOFT_SUB_PROVIDERS) {
    const provider = getProvider(id);
    if (!provider || isOpen(id)) continue;
    try {
      const r: ResolveResult | null = await provider.resolve({
        anilistId: anime.anilistId,
        episode,
        category: 'sub',
        titles: [...new Set([anime.title, anime.titleRomaji])],
      });
      // Some releases list a signs/songs track next to the dialogue: longest wins.
      let best: Cue[] = [];
      for (const s of tracksIn(r?.subtitles || [], lang)) {
        const cues = await providerCues(s.url, r?.headers?.Referer || '').catch(() => []);
        if (cues.length > best.length) best = cues;
      }
      if (r && best.length >= MIN_CUES) {
        const found: Found = {
          cues: best,
          source: id,
          matchedTitle: r.matchedTitle ?? null,
          exact: r.exactTitle === true,
        };
        if (found.exact) return found;
        loose = loose || found;
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.warn(`[transcripts] ${id}:`, err instanceof Error ? err.message : err);
    }
  }
  return loose;
}

async function build(anime: Anime, episode: number, lang: Lang): Promise<Transcript | null> {
  const found = await fromProviders(anime, episode, lang);
  if (!found) return null;

  const t: Transcript = {
    anilistId: anime.anilistId,
    episode,
    lang,
    source: found.source,
    matchedTitle: found.matchedTitle,
    warning: found.exact
      ? null
      : `Judul di sumber ("${found.matchedTitle ?? '?'}") tidak persis sama dengan "${anime.title}". Cek dulu, bisa jadi season atau anime lain.`,
    fetchedAt: new Date().toISOString(),
    cues: found.cues,
  };
  // Only certain matches go in the permanent store.
  if (found.exact) {
    await save(t).catch((err: unknown) => {
      // eslint-disable-next-line no-console
      console.error('[transcripts] save failed:', err);
    });
  }
  return t;
}

const inFlight = new Map<string, Promise<Transcript | null>>();

/** One episode's transcript: from the store, else fetched once and stored. */
export async function getTranscript(
  anime: Anime,
  episode: number,
  lang: Lang
): Promise<Transcript | null> {
  const stored = await load(anime.anilistId, episode, lang);
  if (stored) return stored;
  const key = `${anime.anilistId}:${episode}:${lang}`;
  const running = inFlight.get(key);
  if (running) return running;
  const job = build(anime, episode, lang).finally(() => inFlight.delete(key));
  inFlight.set(key, job);
  return job;
}

/** Several episodes, two at a time so a season pull can't crowd out playback. */
export async function getMany(
  anime: Anime,
  episodes: number[],
  lang: Lang
): Promise<(Transcript | null)[]> {
  const out: (Transcript | null)[] = new Array(episodes.length).fill(null);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < episodes.length) {
      const i = next;
      next += 1;
      out[i] = await getTranscript(anime, episodes[i], lang);
    }
  };
  await Promise.all([worker(), worker()]);
  return out;
}
