import { LRUCache } from 'lru-cache';

// Minimal AniList client: search + the metadata a script writer needs.

export interface Anime {
  anilistId: number;
  title: string;
  titleRomaji: string;
  year: number | null;
  format: string | null;
  status: string | null;
  episodes: number | null; // episodes already out (total once finished)
  genres: string[];
  synopsis: string;
  episodeTitles: Record<number, string>;
  url: string;
}

interface Media {
  id: number;
  title: { romaji?: string; english?: string };
  seasonYear?: number;
  format?: string;
  status?: string;
  episodes?: number;
  genres?: string[];
  description?: string;
  nextAiringEpisode?: { episode: number } | null;
  streamingEpisodes?: { title?: string }[];
}

export class UpstreamError extends Error {}

const FIELDS =
  'id title{romaji english} seasonYear format status episodes genres description(asHtml:false) nextAiringEpisode{episode}';

async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new UpstreamError('AniList tidak bisa dihubungi');
  }
  // AniList answers an unknown id with HTTP 404 and data.Media = null.
  if (!res.ok && res.status !== 404) throw new UpstreamError(`AniList HTTP ${res.status}`);
  const body = (await res.json().catch(() => null)) as { data?: T } | null;
  if (!body?.data) throw new UpstreamError('AniList tidak mengirim data');
  return body.data;
}

function toAnime(m: Media): Anime {
  const romaji = m.title.romaji || m.title.english || '';
  const episodeTitles: Record<number, string> = {};
  for (const e of m.streamingEpisodes || []) {
    const hit = /^Episode\s+(\d+)\s*-\s*(.+)$/i.exec(e.title || '');
    if (hit) episodeTitles[Number(hit[1])] = hit[2].trim();
  }
  return {
    anilistId: m.id,
    title: m.title.english || romaji,
    titleRomaji: romaji,
    year: m.seasonYear ?? null,
    format: m.format ?? null,
    status: m.status ?? null,
    episodes: m.nextAiringEpisode ? m.nextAiringEpisode.episode - 1 : m.episodes ?? null,
    genres: m.genres || [],
    synopsis: (m.description || '').replace(/<[^>]*>/g, '').replace(/\n{3,}/g, '\n\n').trim(),
    episodeTitles,
    url: `https://kessoku-moe.cc/anime/${m.id}`,
  };
}

const cache = new LRUCache<number, Anime>({ max: 500, ttl: 60 * 60 * 1000 });

export async function getAnime(id: number): Promise<Anime | null> {
  const hit = cache.get(id);
  if (hit) return hit;
  const { Media: m } = await gql<{ Media: Media | null }>(
    `query($id:Int){Media(id:$id,type:ANIME){${FIELDS} streamingEpisodes{title}}}`,
    { id }
  );
  if (!m) return null;
  const anime = toAnime(m);
  cache.set(id, anime);
  return anime;
}

export async function searchAnime(q: string): Promise<Anime[]> {
  const { Page } = await gql<{ Page: { media: Media[] } }>(
    `query($q:String){Page(perPage:10){media(search:$q,type:ANIME,isAdult:false){${FIELDS}}}}`,
    { q }
  );
  return Page.media.map(toAnime);
}
