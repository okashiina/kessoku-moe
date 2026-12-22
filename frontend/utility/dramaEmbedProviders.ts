// Third-party iframe players keyed by TMDB id for live-action drama (J-drama,
// K-drama, etc.). Same architecture as the anime embedProviders.ts — the
// iframe loads inside the user's browser and maintains its own source scrapers.
//
// Providers are ordered most-reliable first. The first entry is the default.
// Availability is PER-TITLE and changes over time, so the in-player switcher
// is the real mitigation.

export interface DramaEmbedProvider {
  id: string;
  name: string;
  build: (tmdbId: number, season: number, episode: number) => string;
}

export const dramaEmbedProviders: DramaEmbedProvider[] = [
  {
    // Verified frameable (no X-Frame-Options/CSP). Has player confirmed with
    // J-drama TMDB IDs. Good coverage and clean UI.
    id: 'vidlink',
    name: 'Vidlink',
    build: (id, s, ep) => `https://vidlink.pro/tv/${id}/${s}/${ep}`,
  },
  {
    // Verified frameable. Clean player with quality controls.
    id: 'cinelite',
    name: 'Cinelite',
    build: (id, s, ep) =>
      `https://embed.cinelite.xyz/embed/tv/${id}/${s}/${ep}`,
  },
  {
    // Verified frameable. Solid fallback with good player UI.
    id: 'vidgold',
    name: 'VidGold',
    build: (id, s, ep) =>
      `https://player.vidgold.net/embed/tv/${id}/${s}/${ep}`,
  },
  {
    // Verified frameable. Claimed strongest K/C/J-drama coverage.
    // CSP: frame-ancestors * / X-Frame-Options: ALLOWALL.
    id: 'nontongo',
    name: 'Nontongo',
    build: (id, s, ep) => `https://nontongo.win/embed/tv/${id}/${s}/${ep}`,
  },
  {
    // Keep the saved ID, but avoid Peachify's sandboxed inner frame.
    id: 'peachify',
    name: 'Moonflix',
    build: (id, s, ep) => `https://player.moonflix.website/tv/${id}/${s}/${ep}`,
  },
  {
    // Redirects to videasy.to but still frameable. Also used for anime.
    id: 'videasy',
    name: 'Videasy',
    build: (id, s, ep) => `https://player.videasy.net/tv/${id}/${s}/${ep}`,
  },
  {
    // Verified frameable. Also used for anime.
    id: 'megaplay',
    name: 'Megaplay',
    build: (id, s, ep) => `https://megaplay.buzz/stream/tv/${id}/${s}/${ep}`,
  },
  {
    // EmbedWave wraps this player in a sandbox too. Keep its saved ID.
    id: 'embedwave',
    name: 'NXsha',
    build: (id, s, ep) => `https://web.nxsha.app/embed/tv/${id}/${s}/${ep}`,
  },
  {
    // Verified frameable.
    id: 'moviepire',
    name: 'Moviepire',
    build: (id, s, ep) =>
      `https://video.moviepire.co/embed/tv/${id}/${s}/${ep}`,
  },
];

export const defaultDramaProviderId = dramaEmbedProviders[0].id;

export const getDramaProvider = (id: string): DramaEmbedProvider =>
  dramaEmbedProviders.find((p) => p.id === id) || dramaEmbedProviders[0];

const BY_TITLE_KEY = 'kessoku.drama.byTitle';

type ByTitle = Record<number, string>;

const readByTitle = (): ByTitle => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(BY_TITLE_KEY);
    return raw ? (JSON.parse(raw) as ByTitle) : {};
  } catch {
    return {};
  }
};

export const rememberDramaProvider = (
  tmdbId: number,
  providerId: string
): void => {
  if (typeof window === 'undefined' || !tmdbId) return;
  try {
    const map = readByTitle();
    if (map[tmdbId] === providerId) return;
    map[tmdbId] = providerId;
    window.localStorage.setItem(BY_TITLE_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
};

export const rememberedDramaProvider = (tmdbId: number): string | null => {
  if (!tmdbId) return null;
  const id = readByTitle()[tmdbId];
  return id && getDramaProvider(id).id === id ? id : null;
};
