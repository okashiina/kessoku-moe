import { animePage, getKitsuEpisodes } from '@animeflix/api';
import {
  AnimeBannerFragment,
  AnimeCastFragment,
  AnimeInfoFragment,
  MediaStatus,
  MediaType,
} from '@animeflix/api/aniList';
import { EpisodesListFragment } from '@animeflix/api/kitsu';

import type { RelationItem } from '@components/anime/RelatedSection';

// ---------------------------------------------------------------------------
// Everything the anime detail page (pages/anime/[id].tsx) renders, built from
// the AniList `animePage` query plus Kitsu episode metadata. Shared by
// getServerSideProps and the browser fallback (used when AniList blocks our
// datacenter IP), so this module must stay free of server-only imports.
// ---------------------------------------------------------------------------

export interface AnimeData {
  anime: AnimeInfoFragment & AnimeBannerFragment & AnimeCastFragment;
  recommended: AnimeInfoFragment[];
  related: RelationItem[];
  episodes: EpisodesListFragment;
  status: MediaStatus | null;
  startDate: { year: number | null; month: number | null; day: number | null };
}

export type AnimePageResponse = Awaited<ReturnType<typeof animePage>>;

export const fetchAnimePage = async (
  animeId: number,
  tries: number
): Promise<AnimePageResponse> => {
  try {
    return await animePage({ id: animeId, perPage: 12 });
  } catch (err) {
    if (tries <= 1) throw err;
    await new Promise((resolve) => {
      setTimeout(resolve, 600);
    });
    return fetchAnimePage(animeId, tries - 1);
  }
};

// Kitsu is nice-to-have episode metadata, but long-runners can make it drag.
// Never let it block the whole detail page; AniList still gives the aired count.
const withTimeout = <T>(p: Promise<T>, ms: number): Promise<T | null> =>
  Promise.race([
    p,
    new Promise<null>((resolve) => {
      setTimeout(() => resolve(null), ms);
    }),
  ]);

/** Turns an AniList `animePage` response (with Media present) into page data. */
export const buildAnimeData = async (
  data: AnimePageResponse
): Promise<AnimeData> => {
  const media = data.Media!;

  let episodes: EpisodesListFragment = {
    episodeCount: 0,
    episodes: null,
  };

  // dont fetch episodes if the anime hasn't released
  if (media.status !== MediaStatus.NotYetReleased) {
    // fetch episode list
    const { title, startDate, season } = media;
    const english = getKitsuEpisodes(title.english, season, startDate.year);
    const romaji = getKitsuEpisodes(title.romaji, season, startDate.year);
    const resolved = await withTimeout(
      Promise.all([english, romaji]).catch(() => null),
      4500
    );
    if (resolved) {
      episodes = resolved[0].episodeCount > 0 ? resolved[0] : resolved[1];
    } else {
      episodes = { episodeCount: 0, episodes: { nodes: [] } };
    }

    // Kitsu lag fallback: Kitsu often trails AniList for currently-airing
    // titles — it may not list the show at all, or miss its newest episodes.
    // AniList always knows how many have aired (nextAiringEpisode.episode - 1,
    // or the final `episodes` total once finished), so take the larger count
    // and keep whatever rich nodes Kitsu does have. A bare numbered entry is
    // still fully playable: the watch page resolves sources by AniList id +
    // episode number, not by Kitsu metadata.
    const aired = media.nextAiringEpisode
      ? media.nextAiringEpisode.episode - 1
      : media.episodes ?? 0;
    if (aired > (episodes.episodeCount ?? 0)) {
      episodes = {
        episodeCount: aired,
        episodes: episodes.episodes ?? { nodes: [] },
      };
    }
  }

  // Related franchise entries (sequels, side stories, OVAs, ...). Keep only
  // ANIME nodes — relations also point at the source manga/novel, which isn't
  // watchable here. RelatedSection handles labelling, de-duping and ordering.
  const related: RelationItem[] = (media.relations?.edges ?? [])
    .filter(
      (e) => e && e.node && e.node.type === MediaType.Anime && e.relationType
    )
    .map((e) => ({
      relationType: e.relationType as string,
      node: e.node as AnimeInfoFragment,
    }));

  return {
    anime: media,
    recommended: data.recommended.recommendations.map(
      (r) => r.mediaRecommendation
    ),
    related,
    episodes,
    status: media.status ?? null,
    startDate: {
      year: media.startDate?.year ?? null,
      month: media.startDate?.month ?? null,
      day: media.startDate?.day ?? null,
    },
  };
};

/**
 * Browser fallback: fetch + build the whole page from AniList directly.
 * Resolves null when AniList has no such media; rejects when it is unreachable.
 */
export const fetchAnimeDataClient = async (
  animeId: number
): Promise<AnimeData | null> => {
  const data = await fetchAnimePage(animeId, 2);
  if (!data.Media) return null;
  return buildAnimeData(data);
};
