// TMDB API utility — server-side only (uses process.env.TMDB_API_KEY).
// Provides search, discover, show details, and season/episode data.

const API_KEY = process.env.TMDB_API_KEY || '';
const BASE = 'https://api.themoviedb.org/3';

const tmdbFetch = async <T>(
  path: string,
  params: Record<string, string> = {}
): Promise<T> => {
  if (!API_KEY) throw new Error('TMDB_API_KEY not configured');
  const url = new URL(`${BASE}${path}`);
  url.searchParams.set('api_key', API_KEY);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`TMDB ${res.status}: ${path}`);
  return res.json() as Promise<T>;
};

export interface TmdbShow {
  id: number;
  name: string;
  original_name: string;
  overview: string;
  poster_path: string | null;
  backdrop_path: string | null;
  first_air_date: string;
  vote_average: number;
  genre_ids?: number[];
  genres?: { id: number; name: string }[];
  origin_country: string[];
  original_language: string;
  number_of_seasons: number;
  number_of_episodes: number;
  status: string;
  networks?: { id: number; name: string; logo_path: string | null }[];
  seasons?: TmdbSeason[];
  credits?: { cast: TmdbCast[] };
}

export interface TmdbSeason {
  id: number;
  season_number: number;
  name: string;
  episode_count: number;
  air_date: string | null;
  poster_path: string | null;
}

export interface TmdbEpisode {
  id: number;
  episode_number: number;
  season_number: number;
  name: string;
  overview: string;
  still_path: string | null;
  air_date: string | null;
  vote_average: number;
  runtime: number | null;
}

export interface TmdbCast {
  id: number;
  name: string;
  character: string;
  profile_path: string | null;
  order: number;
}

interface DiscoverResponse {
  page: number;
  total_pages: number;
  total_results: number;
  results: TmdbShow[];
}

interface SeasonResponse {
  id: number;
  season_number: number;
  episodes: TmdbEpisode[];
}

export const img = (path: string | null, size = 'w500'): string =>
  path ? `https://image.tmdb.org/t/p/${size}${path}` : '';

export const discoverJDrama = async (page = 1): Promise<DiscoverResponse> =>
  tmdbFetch<DiscoverResponse>('/discover/tv', {
    with_origin_country: 'JP',
    with_genres: '18',
    without_genres: '16',
    sort_by: 'popularity.desc',
    page: String(page),
    language: 'en-US',
  });

export const searchDrama = async (
  query: string,
  page = 1
): Promise<DiscoverResponse> => {
  const data = await tmdbFetch<DiscoverResponse>('/search/tv', {
    query,
    page: String(page),
    language: 'en-US',
  });
  // TMDB search/tv has no genre or origin filter params, so we post-filter:
  // keep only JP-origin live-action (exclude genre 16 = Animation).
  data.results = data.results.filter(
    (s) =>
      (s.origin_country?.includes('JP') || s.original_language === 'ja') &&
      !(s.genre_ids ?? []).includes(16)
  );
  return data;
};

export const getShow = async (id: number): Promise<TmdbShow> =>
  tmdbFetch<TmdbShow>(`/tv/${id}`, {
    language: 'en-US',
    append_to_response: 'credits',
  });

export const getSeason = async (
  showId: number,
  seasonNumber: number
): Promise<SeasonResponse> =>
  tmdbFetch<SeasonResponse>(`/tv/${showId}/season/${seasonNumber}`, {
    language: 'en-US',
  });

export const getTrending = async (): Promise<DiscoverResponse> => {
  const data = await tmdbFetch<DiscoverResponse>('/trending/tv/week', {
    language: 'en-US',
  });
  // Trending is global — post-filter to JP live-action only.
  data.results = data.results.filter(
    (s) =>
      (s.origin_country?.includes('JP') || s.original_language === 'ja') &&
      !(s.genre_ids ?? []).includes(16)
  );
  return data;
};

export const getPopularJDrama = async (page = 1): Promise<DiscoverResponse> =>
  tmdbFetch<DiscoverResponse>('/discover/tv', {
    with_origin_country: 'JP',
    without_genres: '16',
    sort_by: 'vote_count.desc',
    'vote_average.gte': '7',
    page: String(page),
    language: 'en-US',
  });

export const getRecentJDrama = async (page = 1): Promise<DiscoverResponse> =>
  tmdbFetch<DiscoverResponse>('/discover/tv', {
    with_origin_country: 'JP',
    with_genres: '18',
    without_genres: '16',
    sort_by: 'first_air_date.desc',
    'first_air_date.lte': new Date().toISOString().slice(0, 10),
    page: String(page),
    language: 'en-US',
  });

export const hasTmdbKey = (): boolean => Boolean(API_KEY);
