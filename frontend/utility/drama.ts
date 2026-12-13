/* eslint-disable max-classes-per-file -- two small typed error classes the pages branch on. */
// J-drama catalog backed by the TMDB API (https://developer.themoviedb.org).
//
// Legal sources only: TMDB supplies metadata + artwork, TMDB/JustWatch supplies
// the "where to watch" list, and the only in-app playback is official YouTube
// videos (trailers, teasers, full episodes posted by the rights holder) that
// TMDB itself lists for the title. No scraping, no third-party stream embeds.
//
// TMDB_API_KEY is server-only. It accepts either a v3 API key (sent as the
// `api_key` query param) or a v4 read access token (a JWT, sent as a Bearer
// header). Unset = every helper throws DramaUnavailableError and the pages show
// a friendly empty state instead of crashing.

import { cached } from './ssrCache';

// TMDB_API_BASE exists only so local tests can point at a mock server.
const API = process.env.TMDB_API_BASE || 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p';

/** TMDB TV genre id for Animation. Anime lives elsewhere in the app. */
const ANIMATION_GENRE = 16;
/** Animation, Talk, News and Reality: none of these are dramas. */
const NON_DRAMA_GENRES = [ANIMATION_GENRE, 10767, 10763, 10764];

export const DEFAULT_WATCH_REGION = 'ID';
const FALLBACK_REGIONS = ['ID', 'SG', 'MY', 'PH', 'TH', 'JP', 'US', 'GB'];

export class DramaUnavailableError extends Error {
  constructor(message = 'TMDB is not configured') {
    super(message);
    this.name = 'DramaUnavailableError';
  }
}

export class DramaNotFoundError extends Error {
  constructor() {
    super('TMDB 404');
    this.name = 'DramaNotFoundError';
  }
}

export interface DramaSummary {
  id: number;
  name: string;
  originalName: string;
  overview: string;
  poster: string | null;
  backdrop: string | null;
  year: string | null;
  rating: number | null;
  genreIds: number[];
}

export interface DramaGenre {
  id: number;
  name: string;
}

export interface DramaCast {
  id: number;
  name: string;
  character: string;
  photo: string | null;
}

export interface DramaSeason {
  number: number;
  name: string;
  episodeCount: number;
  airDate: string | null;
}

export interface DramaEpisode {
  id: number;
  season: number;
  number: number;
  name: string;
  overview: string;
  airDate: string | null;
  runtime: number | null;
  still: string | null;
}

export interface DramaVideo {
  key: string;
  name: string;
  type: string;
  official: boolean;
  publishedAt: string | null;
}

export interface WatchProvider {
  id: number;
  name: string;
  logo: string | null;
}

export interface WatchProviders {
  region: string;
  /** TMDB watch page for the title; deep links live there (JustWatch). */
  link: string | null;
  stream: WatchProvider[];
  free: WatchProvider[];
  rent: WatchProvider[];
  buy: WatchProvider[];
}

export interface DramaDetail extends DramaSummary {
  tagline: string;
  status: string;
  genres: DramaGenre[];
  networks: string[];
  episodeRuntime: number | null;
  numberOfEpisodes: number | null;
  seasons: DramaSeason[];
  cast: DramaCast[];
  videos: DramaVideo[];
  providers: WatchProviders | null;
  homepage: string | null;
  tmdbUrl: string;
}

export const isDramaConfigured = (): boolean =>
  Boolean(process.env.TMDB_API_KEY?.trim());

const image = (path: string | null | undefined, size: string) =>
  path ? `${IMG}/${size}${path}` : null;

async function timedFetch(url: string, init: RequestInit = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

type Params = Record<string, string | number | boolean | undefined>;

async function tmdb<T>(path: string, params: Params = {}): Promise<T> {
  const key = process.env.TMDB_API_KEY?.trim();
  if (!key) throw new DramaUnavailableError();
  const isBearer = key.startsWith('eyJ');
  const search = new URLSearchParams({ language: 'en-US' });
  Object.entries(params).forEach(([name, value]) => {
    if (value !== undefined && value !== '') search.set(name, String(value));
  });
  if (!isBearer) search.set('api_key', key);
  const response = await timedFetch(`${API}${path}?${search.toString()}`, {
    headers: {
      Accept: 'application/json',
      ...(isBearer ? { Authorization: `Bearer ${key}` } : {}),
    },
  });
  if (response.status === 401)
    throw new DramaUnavailableError('TMDB key rejected');
  if (response.status === 404) throw new DramaNotFoundError();
  if (!response.ok) throw new Error(`TMDB ${response.status}`);
  return response.json() as Promise<T>;
}

interface RawTv {
  id: number;
  name: string;
  original_name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  first_air_date?: string | null;
  vote_average?: number;
  vote_count?: number;
  genre_ids?: number[];
  genres?: DramaGenre[];
  origin_country?: string[];
  original_language?: string;
}

interface Paged<T> {
  page: number;
  total_pages: number;
  results: T[];
}

const isJapaneseDrama = (show: RawTv): boolean => {
  const genreIds = show.genre_ids || show.genres?.map((g) => g.id) || [];
  const japanese =
    (show.origin_country || []).includes('JP') ||
    show.original_language === 'ja';
  return japanese && !genreIds.some((id) => NON_DRAMA_GENRES.includes(id));
};

const toSummary = (show: RawTv): DramaSummary => ({
  id: show.id,
  name: show.name,
  originalName: show.original_name || show.name,
  overview: show.overview || '',
  poster: image(show.poster_path, 'w342'),
  backdrop: image(show.backdrop_path, 'w1280'),
  year: show.first_air_date?.slice(0, 4) || null,
  rating:
    show.vote_average && (show.vote_count || 0) >= 5
      ? Math.round(show.vote_average * 10) / 10
      : null,
  genreIds: show.genre_ids || show.genres?.map((g) => g.id) || [],
});

const HOUR = 60 * 60 * 1000;

const discoverBase = {
  with_origin_country: 'JP',
  with_original_language: 'ja',
  without_genres: NON_DRAMA_GENRES.join(','),
  include_adult: false,
};

export interface DramaPage {
  shows: DramaSummary[];
  page: number;
  totalPages: number;
}

const toPage = (data: Paged<RawTv>): DramaPage => ({
  shows: data.results.filter(isJapaneseDrama).map(toSummary),
  page: data.page,
  totalPages: Math.min(data.total_pages, 500),
});

/** Popular J-dramas, optionally narrowed to one TMDB genre. */
export async function discoverDramas(
  page = 1,
  genreId?: number
): Promise<DramaPage> {
  return cached(
    `drama:discover:${genreId || 'all'}:${page}`,
    6 * HOUR,
    async () =>
      toPage(
        await tmdb<Paged<RawTv>>('/discover/tv', {
          ...discoverBase,
          sort_by: 'popularity.desc',
          'vote_count.gte': 3,
          with_genres: genreId,
          page,
        })
      )
  );
}

/** J-dramas with an episode airing in the last week or the next one. */
export async function airingDramas(): Promise<DramaSummary[]> {
  return cached('drama:airing', 3 * HOUR, async () => {
    const day = 24 * HOUR;
    const iso = (offset: number) =>
      new Date(Date.now() + offset).toISOString().slice(0, 10);
    const data = await tmdb<Paged<RawTv>>('/discover/tv', {
      ...discoverBase,
      sort_by: 'popularity.desc',
      'air_date.gte': iso(-7 * day),
      'air_date.lte': iso(7 * day),
    });
    return toPage(data).shows;
  });
}

/** Weekly TMDB trending TV, kept to Japanese live-action. */
export async function trendingDramas(): Promise<DramaSummary[]> {
  return cached('drama:trending', 3 * HOUR, async () => {
    const pages = await Promise.all(
      [1, 2, 3].map((page) =>
        tmdb<Paged<RawTv>>('/trending/tv/week', { page }).catch(() => null)
      )
    );
    const shows = pages
      .flatMap((data) => data?.results || [])
      .filter(isJapaneseDrama)
      .map(toSummary);
    // Trending across all TV rarely holds many J-dramas; top up with the
    // most-voted recent ones so the row is never empty.
    if (shows.length >= 6) return shows;
    const extra = await discoverDramas(1);
    const seen = new Set(shows.map((show) => show.id));
    return [...shows, ...extra.shows.filter((show) => !seen.has(show.id))];
  });
}

export async function topRatedDramas(): Promise<DramaSummary[]> {
  return cached(
    'drama:top',
    12 * HOUR,
    async () =>
      toPage(
        await tmdb<Paged<RawTv>>('/discover/tv', {
          ...discoverBase,
          sort_by: 'vote_average.desc',
          'vote_count.gte': 80,
        })
      ).shows
  );
}

export async function searchDramas(query: string): Promise<DramaSummary[]> {
  const term = query.trim().slice(0, 80);
  if (!term) return [];
  return cached(`drama:search:${term.toLowerCase()}`, HOUR, async () => {
    const pages = await Promise.all(
      [1, 2].map((page) =>
        tmdb<Paged<RawTv>>('/search/tv', {
          query: term,
          include_adult: false,
          page,
        }).catch(() => null)
      )
    );
    if (pages.every((data) => data === null))
      throw new Error('TMDB search failed');
    return pages
      .flatMap((data) => data?.results || [])
      .filter(isJapaneseDrama)
      .map(toSummary);
  });
}

export async function getDramaGenres(): Promise<DramaGenre[]> {
  return cached('drama:genres', 24 * HOUR, async () => {
    const data = await tmdb<{ genres: DramaGenre[] }>('/genre/tv/list');
    return data.genres.filter((genre) => !NON_DRAMA_GENRES.includes(genre.id));
  });
}

interface RawProvider {
  provider_id: number;
  provider_name: string;
  logo_path?: string | null;
}

interface RawRegionProviders {
  link?: string;
  flatrate?: RawProvider[];
  free?: RawProvider[];
  ads?: RawProvider[];
  rent?: RawProvider[];
  buy?: RawProvider[];
}

const toProviders = (list: RawProvider[] | undefined): WatchProvider[] =>
  (list || []).map((p) => ({
    id: p.provider_id,
    name: p.provider_name,
    logo: image(p.logo_path, 'w92'),
  }));

/** Region `preferred` first, then the fallback list, then any region at all. */
export function pickProviders(
  results: Record<string, RawRegionProviders> | undefined,
  preferred = DEFAULT_WATCH_REGION
): WatchProviders | null {
  if (!results) return null;
  const order = [
    preferred.toUpperCase(),
    ...FALLBACK_REGIONS,
    ...Object.keys(results),
  ];
  const region = order.find((code) => {
    const entry = results[code];
    return (
      entry &&
      [entry.flatrate, entry.free, entry.ads, entry.rent, entry.buy].some(
        (list) => list && list.length > 0
      )
    );
  });
  if (!region) return null;
  const entry = results[region];
  return {
    region,
    link: entry.link || null,
    stream: toProviders(entry.flatrate),
    free: [...toProviders(entry.free), ...toProviders(entry.ads)],
    rent: toProviders(entry.rent),
    buy: toProviders(entry.buy),
  };
}

interface RawDetail extends RawTv {
  tagline?: string;
  status?: string;
  homepage?: string;
  networks?: Array<{ name: string }>;
  episode_run_time?: number[];
  number_of_episodes?: number;
  seasons?: Array<{
    season_number: number;
    name: string;
    episode_count: number;
    air_date: string | null;
  }>;
  aggregate_credits?: {
    cast: Array<{
      id: number;
      name: string;
      profile_path?: string | null;
      roles?: Array<{ character: string }>;
    }>;
  };
  videos?: {
    results: Array<{
      key: string;
      name: string;
      site: string;
      type: string;
      official: boolean;
      published_at?: string;
    }>;
  };
  'watch/providers'?: { results: Record<string, RawRegionProviders> };
}

const VIDEO_ORDER = [
  'Trailer',
  'Teaser',
  'Opening Credits',
  'Clip',
  'Featurette',
  'Behind the Scenes',
];

/**
 * Full detail for one title, or null when the id is not a J-drama.
 * Videos are YouTube-only and limited to entries TMDB lists for the title;
 * official uploads sort first.
 */
export async function getDrama(
  id: number,
  region = DEFAULT_WATCH_REGION
): Promise<DramaDetail | null> {
  let raw: RawDetail;
  try {
    raw = await cached(`drama:detail:${id}`, 6 * HOUR, () =>
      tmdb<RawDetail>(`/tv/${id}`, {
        append_to_response: 'aggregate_credits,videos,watch/providers',
        include_video_language: 'en,ja,null',
      })
    );
  } catch (error) {
    if (error instanceof DramaNotFoundError) return null;
    throw error;
  }
  if (!isJapaneseDrama(raw)) return null;
  const videos: DramaVideo[] = (raw.videos?.results || [])
    .filter((v) => v.site === 'YouTube' && /^[\w-]{11}$/.test(v.key))
    .map((v) => ({
      key: v.key,
      name: v.name,
      type: v.type,
      official: Boolean(v.official),
      publishedAt: v.published_at || null,
    }))
    .sort((a, b) => {
      if (a.official !== b.official) return a.official ? -1 : 1;
      const rank = (type: string) => {
        const index = VIDEO_ORDER.indexOf(type);
        return index === -1 ? VIDEO_ORDER.length : index;
      };
      return rank(a.type) - rank(b.type);
    });
  const summary = toSummary(raw);
  return {
    ...summary,
    tagline: raw.tagline || '',
    status: raw.status || '',
    genres: raw.genres || [],
    networks: (raw.networks || []).map((n) => n.name),
    episodeRuntime: raw.episode_run_time?.[0] || null,
    numberOfEpisodes: raw.number_of_episodes || null,
    seasons: (raw.seasons || [])
      .filter((s) => s.season_number > 0 && s.episode_count > 0)
      .map((s) => ({
        number: s.season_number,
        name: s.name,
        episodeCount: s.episode_count,
        airDate: s.air_date,
      })),
    cast: (raw.aggregate_credits?.cast || []).slice(0, 12).map((c) => ({
      id: c.id,
      name: c.name,
      character: c.roles?.[0]?.character || '',
      photo: image(c.profile_path, 'w185'),
    })),
    videos,
    providers: pickProviders(raw['watch/providers']?.results, region),
    homepage: raw.homepage || null,
    tmdbUrl: `https://www.themoviedb.org/tv/${raw.id}`,
  };
}

export async function getDramaSeason(
  id: number,
  season: number
): Promise<DramaEpisode[]> {
  return cached(`drama:season:${id}:${season}`, 6 * HOUR, async () => {
    const data = await tmdb<{
      episodes: Array<{
        id: number;
        season_number: number;
        episode_number: number;
        name: string;
        overview?: string;
        air_date?: string | null;
        runtime?: number | null;
        still_path?: string | null;
      }>;
    }>(`/tv/${id}/season/${season}`);
    return data.episodes.map((e) => ({
      id: e.id,
      season: e.season_number,
      number: e.episode_number,
      name: e.name,
      overview: e.overview || '',
      airDate: e.air_date || null,
      runtime: e.runtime || null,
      still: image(e.still_path, 'w300'),
    }));
  });
}

export async function getSimilarDramas(id: number): Promise<DramaSummary[]> {
  return cached(`drama:similar:${id}`, 12 * HOUR, async () => {
    const data = await tmdb<Paged<RawTv>>(`/tv/${id}/recommendations`);
    return data.results.filter(isJapaneseDrama).map(toSummary).slice(0, 10);
  });
}
