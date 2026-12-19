import { useEffect, useRef, useState } from 'react';

import { GetServerSideProps, InferGetServerSidePropsType } from 'next';
import { useRouter } from 'next/router';

import { animePage, watchPage } from '@animeflix/api';
import {
  AnimeBannerFragment,
  AnimeInfoFragment,
  MediaType,
} from '@animeflix/api/aniList';
import { SparklesIcon, UserGroupIcon } from '@heroicons/react/outline';
import { NextSeo } from 'next-seo';

import RatingSelect from '@components/anime/RatingSelect';
import RelatedSection, {
  type RelationItem,
} from '@components/anime/RelatedSection';
import StatusSelect from '@components/anime/StatusSelect';
import CommentsSection from '@components/comments/CommentsSection';
import Genre from '@components/Genre';
import Header from '@components/Header';
import progressBar from '@components/Progress';
import RecommendationCard from '@components/watch/Card';
import CompanionChat from '@components/watch/CompanionChat';
import CompanionFab from '@components/watch/CompanionFab';
import Episode from '@components/watch/Episode';
import EpisodeRating from '@components/watch/EpisodeRating';
import FullscreenDock from '@components/watch/FullscreenDock';
import OverlayLayer from '@components/watch/OverlayLayer';
import RateShowPrompt from '@components/watch/RateShowPrompt';
import RoomUI from '@components/watch/RoomUI';
import SourcePlayer from '@components/watch/SourcePlayer';
import WatchControls from '@components/watch/WatchControls';
import useClientFallback from '@hooks/useClientFallback';
import { useSyncPlayer } from '@hooks/useSyncPlayer';
import { setAnime } from '@slices/anime';
import { setEpisode } from '@slices/episode';
import { setTotalEpisodes } from '@slices/gogoApi';
import { initialiseStore, useDispatch, useSelector } from '@store/store';
import { isAniListNotFound } from '@utility/anilist';
import { getResumeEpisode } from '@utility/progress';
import { useRoom } from '@utility/room';
import { useRoomUnread } from '@utility/roomChatStore';
import { cached } from '@utility/ssrCache';
import { convertToDate, convertToTime } from '@utility/time';
import { pickTitle, useTitleLang } from '@utility/titleLang';
import { arrayToString } from '@utility/utils';

interface WatchData {
  anime: AnimeInfoFragment & AnimeBannerFragment;
  recommended: (AnimeInfoFragment & AnimeBannerFragment)[];
  related: RelationItem[];
}

interface WatchProps {
  /** Fully built page data, or null when SSR could not reach AniList. */
  data: WatchData | null;
  /** Set with data=null: the browser fetches this AniList id itself. */
  fallbackId: number | null;
}

type WatchResponse = Awaited<ReturnType<typeof watchPage>>;

// Read a co-watch room code off the URL once, at render time, before the
// episode-sync effect rewrites the URL (which would otherwise drop ?room=).
const readRoomParam = (): string | undefined => {
  if (typeof window === 'undefined') return undefined;
  try {
    return new URLSearchParams(window.location.search).get('room') || undefined;
  } catch {
    return undefined;
  }
};

// Retry the AniList watch query with backoff so a transient rate limit / network
// blip clears within the request instead of 500-ing the page.
const fetchWatch = async (
  id: number,
  tries: number
): Promise<WatchResponse> => {
  try {
    return await watchPage({ id, perPage: 20 });
  } catch (err) {
    if (tries <= 1) throw err;
    await new Promise((resolve) => {
      setTimeout(resolve, 600);
    });
    return fetchWatch(id, tries - 1);
  }
};

// Lighter fallback fetch. Shares the `anime:<id>` cache the detail/browse pages
// already warm, so when the heavy watch query is rate-limited we can still get the
// anime (and the title the player needs) without another AniList round-trip.
const fetchAnime = async (
  id: number,
  tries: number
): Promise<Awaited<ReturnType<typeof animePage>>> => {
  try {
    return await animePage({ id, perPage: 12 });
  } catch (err) {
    if (tries <= 1) throw err;
    await new Promise((resolve) => {
      setTimeout(resolve, 600);
    });
    return fetchAnime(id, tries - 1);
  }
};

// Plain pass-through for the browser, where there is no SSR cache to share.
const uncached = <T,>(_key: string, _ttl: number, fn: () => Promise<T>) => fn();

/**
 * Loads everything the watch page renders. Shared by getServerSideProps (with
 * the per-instance SSR cache) and the browser fallback (no cache), so the
 * watch query, its lighter anime-detail fallback and the prop building stay in
 * one place. Resolves null when AniList has no such anime; rejects when AniList
 * is unreachable (Cloudflare 403, 429, 5xx, network).
 */
const loadWatchData = async (
  animeId: number,
  tries: number,
  cache: typeof cached = uncached
): Promise<WatchData | null> => {
  let data: WatchResponse;
  try {
    data = await cache(`watch:${animeId}`, 15 * 60_000, () =>
      fetchWatch(animeId, tries)
    );
  } catch (watchErr) {
    if (isAniListNotFound(watchErr)) return null;
    // The heavy watch query failed (rate limit / block). Fall back to the
    // lighter anime-detail data, which shares the `anime:<id>` cache the
    // detail/browse pages already warmed -- so clicking play on a title you just
    // opened still renders + gives the player its title.
    try {
      const fallback = await cache(`anime:${animeId}`, 15 * 60_000, () =>
        fetchAnime(animeId, tries)
      );
      if (!fallback.Media) return null;
      data = {
        anime: fallback.Media,
        recommended: { recommendations: [] },
      } as WatchResponse;
    } catch (animeErr) {
      if (isAniListNotFound(animeErr)) return null;
      throw animeErr;
    }
  }

  if (!data.anime) return null;

  const recommended = (data.recommended?.recommendations ?? []).map(
    (anime) => anime.mediaRecommendation
  );

  // Related franchise entries (sequels / side stories / OVAs, ANIME nodes only)
  // so viewers can jump within a series without leaving the watch page.
  const related: RelationItem[] = (data.anime.relations?.edges ?? [])
    .filter(
      (e) => e && e.node && e.node.type === MediaType.Anime && e.relationType
    )
    .map((e) => ({
      relationType: e.relationType as string,
      node: e.node as AnimeInfoFragment,
    }));

  return { anime: data.anime, recommended, related };
};

export const getServerSideProps: GetServerSideProps<WatchProps> = async (
  context
) => {
  const store = initialiseStore();

  const { id } = context.params;
  const { episode } = context.query;

  const animeId = parseInt(arrayToString(id), 10);
  if (!Number.isFinite(animeId)) return { notFound: true };
  store.dispatch(setAnime(animeId));

  if (episode) {
    store.dispatch(setEpisode(parseInt(arrayToString(episode), 10)));
  }

  // AniList rate-limits (429) and Cloudflare-blocks (403) our Railway egress
  // IPs. Both used to end here as a 404 on EVERY watch page, so "Watch now" was
  // dead whenever the server was blocked (Dec 2026). Now only AniList's own
  // "Not Found" is a 404; when AniList is unreachable from the server the page
  // renders and the visitor's browser (which AniList does not block) fetches
  // the same data -- the pattern the anime/manga pages already use.
  let data: WatchData | null;
  try {
    data = await loadWatchData(animeId, 3, cached);
  } catch {
    return {
      props: {
        data: null,
        fallbackId: animeId,
        initialReduxState: store.getState(),
      },
    };
  }

  if (!data) return { notFound: true };

  return {
    props: {
      data,
      fallbackId: null,
      initialReduxState: store.getState(),
    },
  };
};

const WatchView = ({ anime, recommended, related }: WatchData) => {
  // finish the progress bar
  progressBar.finish();

  const router = useRouter();

  const dispatch = useDispatch();
  const titleLang = useTitleLang();
  const [animeId, episode] = useSelector((store) => [
    store.anime.anime,
    store.episode.episode,
  ]);
  const routerRef = useRef(router);

  // Co-watch (Teleparty): captured render-time so the URL rewrite below keeps it.
  const [roomCode] = useState<string | undefined>(readRoomParam);
  // Run the playback-sync engine page-level so a room stays in lockstep no matter
  // which right-rail tab is showing.
  useSyncPlayer();

  useEffect(() => {
    // only run when the initial episode value was not supplied
    if (routerRef.current.query.episode) return;

    // resume from the saved progress entry (defaults to episode 1)
    dispatch(setEpisode(getResumeEpisode(animeId)));
  }, [animeId, dispatch]);

  // update the router url (preserve ?room= so an invite link stays shareable)
  useEffect(() => {
    routerRef.current.replace(
      {
        pathname: '/watch/[id]',
        query: {
          id: animeId,
          episode,
          ...(roomCode ? { room: roomCode } : {}),
        },
      },
      `/watch/${animeId}/?episode=${episode}${
        roomCode ? `&room=${roomCode}` : ''
      }`,
      {
        shallow: true,
      }
    );
  }, [animeId, episode, roomCode]);

  // total episode count comes from AniList: finished anime expose `episodes`,
  // while currently-airing ones expose the next airing episode instead.
  const totalEpisodes =
    anime.episodes ||
    (anime.nextAiringEpisode ? anime.nextAiringEpisode.episode - 1 : 0);

  useEffect(() => {
    dispatch(setTotalEpisodes(totalEpisodes));
  }, [dispatch, totalEpisodes]);

  // get data about next airing episode
  const { nextAiringEpisode } = anime;

  // Right rail switches between recommendations, the AI companion, and the
  // co-watch room.
  const [asideTab, setAsideTab] = useState<
    'recommended' | 'companion' | 'room'
  >('recommended');
  // Unread room chatter while the Together tab isn't the one showing — badges the tab.
  const roomUnread = useRoomUnread();

  // Follower lock: in a connected room with a known leader who isn't us, our
  // playback controls are driven by the leader, so the player locks them and
  // shows a calm indicator. The leader (and any solo / no-room viewer) is never
  // locked. The sync engine already ignores a follower's intent; this is the
  // matching UI lock so the controls don't *look* live when they aren't.
  const room = useRoom();
  const controlsLocked = Boolean(
    room.status === 'connected' &&
      room.leaderId &&
      room.selfId &&
      room.leaderId !== room.selfId
  );
  const leaderName =
    room.members.find((m) => m.clientId === room.leaderId)?.data.name ??
    'someone';
  // Land on the room tab when arriving through an invite link (post-hydration so
  // SSR markup stays consistent).
  useEffect(() => {
    if (roomCode) setAsideTab('room');
  }, [roomCode]);

  // Low-spoiler cast roster for the companion: names + role + JP voice actor
  // only, NO bios or arcs, capped to the top ~12. This lets it answer "who was
  // that again?" without inventing anything or leaking later-arc spoilers. We
  // also carry the AniList ids (character + VA) + images so the companion's
  // lookup tools resolve "who voices X" by id without a search, and so the
  // entity cards have faces. The watchPage query returns AnimeCast
  // (`anime.characters`/`anime.studios`), but the page prop type is
  // AnimeInfo & AnimeBanner, so read it through a narrow local cast.
  const cast = (
    anime as unknown as {
      characters?: {
        edges?:
          | ({
              role?: string | null;
              node?: {
                id?: number | null;
                name?: { full?: string | null } | null;
                image?: { medium?: string | null } | null;
              } | null;
              voiceActors?:
                | ({
                    id?: number | null;
                    name?: { full?: string | null } | null;
                    image?: { medium?: string | null } | null;
                  } | null)[]
                | null;
            } | null)[]
          | null;
      } | null;
      studios?: {
        edges?:
          | ({
              isMain?: boolean | null;
              node?: { id?: number | null; name?: string | null } | null;
            } | null)[]
          | null;
      } | null;
    }
  ).characters;

  const roster = (cast?.edges ?? [])
    .map((edge) => {
      const name = edge?.node?.name?.full;
      if (!name) return null;
      const va = edge?.voiceActors?.[0];
      const role = edge?.role ? edge.role.toLowerCase() : undefined;
      return {
        name,
        role,
        va: va?.name?.full || undefined,
        characterId: edge?.node?.id ?? undefined,
        vaId: va?.id ?? undefined,
        characterImage: edge?.node?.image?.medium ?? undefined,
        vaImage: va?.image?.medium ?? undefined,
      };
    })
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .slice(0, 18);

  const studios = (
    (
      anime as unknown as {
        studios?: {
          edges?:
            | ({
                isMain?: boolean | null;
                node?: { id?: number | null; name?: string | null } | null;
              } | null)[]
            | null;
        } | null;
      }
    ).studios?.edges ?? []
  )
    .map((edge) =>
      edge?.node?.id && edge.node.name
        ? {
            id: edge.node.id,
            name: edge.node.name,
            isMain: Boolean(edge.isMain),
          }
        : null
    )
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  // Earlier parts the viewer watched to get here (prequel / parent story). Tells
  // the companion this is a continuation, so returning characters + prior-season
  // events are already-watched and safe to discuss (a sequel shouldn't make it
  // forget who the leads are).
  const prequels = related
    .filter((r) => r.relationType === 'PREQUEL' || r.relationType === 'PARENT')
    .map((r) => r.node.title.english || r.node.title.romaji)
    .filter((t): t is string => Boolean(t));

  // Seed the companion with what it is allowed to know about the show up front.
  // The synopsis is HTML-stripped here; the per-moment subtitle window is pulled
  // live from the player at send time (see CompanionChat / companionContext).
  const companionSeed = {
    title: anime.title.english || anime.title.romaji || '',
    synopsis: (anime.description || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
    genres: anime.genres ?? [],
    format: anime.format || '',
    year: anime.startDate?.year ?? undefined,
    roster,
    studios,
    prequels,
  };

  const asideTabBtn = (active: boolean) =>
    `inline-flex min-h-[44px] items-center gap-2 rounded-[5px] px-[17px] py-[10px] text-sm font-bold transition duration-200 [touch-action:manipulation] ${
      active
        ? 'bg-accent text-accent-ink'
        : 'text-[#bfb2c1] hover:bg-[#332735] hover:text-fg'
    }`;

  return (
    <>
      <NextSeo
        title={`${
          anime.title.romaji || anime.title.english
        } | Episode ${episode}`}
        description={anime.description}
        openGraph={{
          images: [
            {
              type: 'large',
              url: anime.bannerImage,
              alt: `Banner Image for ${
                anime.title.english || anime.title.romaji
              }`,
            },
            {
              url: anime.coverImage.large || anime.coverImage.medium,
              alt: `Cover Image for ${
                anime.title.english || anime.title.romaji
              }`,
            },
          ],
        }}
      />

      <Header />

      <main className="mx-auto w-full max-w-[1440px] px-[5%] pb-20 pt-[30px] sm:pt-[42px]">
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
          {/* Player column */}
          <div className="min-w-0">
            <SourcePlayer
              titles={[anime.title.romaji, anime.title.english].filter(
                (t): t is string => Boolean(t)
              )}
              malId={anime.idMal}
              onNext={
                episode < totalEpisodes
                  ? () => dispatch(setEpisode(episode + 1))
                  : undefined
              }
              // Fullscreen "theater" dock: the companion AND the co-watch room,
              // tabbed. Shares the same animeId+episode thread and the same room
              // as the right-rail instances, so neither surface diverges.
              companionSlot={
                <FullscreenDock
                  seed={companionSeed}
                  animeId={animeId}
                  episode={episode}
                  total={totalEpisodes}
                  roomInitialCode={roomCode}
                />
              }
              // Danmaku + reaction floaties over the video (co-watch rooms).
              overlaySlot={<OverlayLayer />}
              // Follower lock: a non-leader in a connected room can't drive
              // playback, so the player locks the playback gestures + shows who
              // holds the remote. The leader / solo viewer sees no change.
              controlsLocked={controlsLocked}
              leaderName={leaderName}
            />

            <div className="mt-5">
              {anime.format !== 'MOVIE' && (
                <p className="text-xs font-bold uppercase tracking-[0.2em] text-faint">
                  Episode {episode}
                </p>
              )}
              <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
                <h1 className="font-display text-2xl font-extrabold leading-tight tracking-tight text-fg sm:text-3xl">
                  {pickTitle(anime.title, titleLang)}
                </h1>
                <div className="flex items-center gap-2">
                  <StatusSelect id={anime.id} />
                  <RatingSelect id={anime.id} />
                </div>
              </div>
            </div>

            {anime.genres?.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {anime.genres.map((genre) => (
                  <Genre key={genre} genre={genre} />
                ))}
              </div>
            )}

            {nextAiringEpisode ? (
              <p className="mt-4 rounded-lg border border-[#463b49] bg-surface/40 p-3 text-sm text-[#bfb2c1]">
                <span className="font-bold text-fg">
                  Episode {nextAiringEpisode.episode}
                </span>{' '}
                airs {convertToDate(nextAiringEpisode.airingAt * 1000)}. New
                episodes air every{' '}
                {convertToTime(nextAiringEpisode.airingAt * 1000)}.
              </p>
            ) : null}

            <div className="mt-4">
              <WatchControls />
            </div>

            <div className="mt-6">
              <EpisodeRating animeId={animeId} episode={episode} />
            </div>

            <div className="[&_h2]:font-extrabold [&_h2]:tracking-tight">
              <Episode
                title={anime.title.romaji || anime.title.english}
                altTitle={anime.title.english}
              />
            </div>

            <div className="mt-6">
              <h2 className="font-display text-lg font-extrabold tracking-tight text-fg">
                Synopsis
              </h2>
              <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#bfb2c1] line-clamp-6 md:line-clamp-none">
                {anime.description?.replace(/<\w*\\?>/g, '')}
              </p>
            </div>

            <CommentsSection
              anilistId={animeId}
              targetType="episode"
              episode={episode}
              title={`Episode ${episode} discussion`}
            />

            {/* Related franchise entries — jump to sequels/OVAs without leaving
                the watch page. flush: the column already has its own padding. */}
            <RelatedSection items={related} flush />
          </div>

          {/* Right rail: recommendations or the AI watch companion */}
          <aside className="mt-10 lg:mt-0">
            <div className="mb-3 flex gap-2 overflow-x-auto">
              <button
                type="button"
                onClick={() => setAsideTab('recommended')}
                className={asideTabBtn(asideTab === 'recommended')}
              >
                Recommended
              </button>
              <button
                type="button"
                onClick={() => setAsideTab('companion')}
                className={asideTabBtn(asideTab === 'companion')}
              >
                <SparklesIcon className="h-5 w-5 shrink-0" aria-hidden />
                Companion
              </button>
              <button
                type="button"
                onClick={() => setAsideTab('room')}
                className={`relative ${asideTabBtn(asideTab === 'room')}`}
              >
                <UserGroupIcon className="h-5 w-5 shrink-0" aria-hidden />
                Together
                {roomUnread > 0 && asideTab !== 'room' && (
                  <span className="absolute -right-1 -top-1 grid h-4 min-w-[1rem] animate-pulse place-items-center rounded-full bg-accent px-1 text-[10px] font-bold leading-none text-accent-ink">
                    {roomUnread > 9 ? '9+' : roomUnread}
                  </span>
                )}
              </button>
            </div>

            {asideTab === 'recommended' && (
              <div className="flex flex-col gap-3">
                {recommended.map((recommendation) => (
                  <div
                    key={recommendation.id}
                    className="min-h-[44px] overflow-hidden rounded-lg border border-[#463b49] bg-surface/40 [&_a]:min-h-[44px] [&_a]:rounded-none [&_a]:hover:bg-surface-2"
                  >
                    <RecommendationCard anime={recommendation} />
                  </div>
                ))}
              </div>
            )}
            {asideTab === 'companion' && (
              <CompanionChat
                seed={companionSeed}
                animeId={animeId}
                episode={episode}
                total={totalEpisodes}
              />
            )}
            {asideTab === 'room' && (
              <RoomUI
                initialCode={roomCode}
                companion={{
                  seed: companionSeed,
                  episode,
                  total: totalEpisodes,
                }}
              />
            )}
          </aside>
        </div>
      </main>

      {/* Mobile-only floating companion: the right rail above is hidden on
          phones, so this keeps the companion one tap away while watching. */}
      <CompanionFab
        seed={companionSeed}
        animeId={animeId}
        episode={episode}
        total={totalEpisodes}
      />

      {/* "Rate this show" nudge — fires when caught up / finished the finale,
          plus a rare mid-series nudge. Self-gating (skips if already rated). */}
      <RateShowPrompt
        animeId={animeId}
        episode={episode}
        totalEpisodes={totalEpisodes}
        title={pickTitle(anime.title, titleLang)}
      />
    </>
  );
};

// SSR could not reach AniList: fetch the watch data in the browser instead.
const WatchClientFallback: React.FC<{ id: number }> = ({ id }) => {
  const { data, loading } = useClientFallback<WatchData | null>(
    null,
    (d) => d === null,
    () => loadWatchData(id, 2),
    String(id)
  );

  // Keep the top progress bar from hanging while the browser fetch runs.
  useEffect(() => {
    progressBar.finish();
  }, []);

  if (data) return <WatchView {...data} />;

  return (
    <>
      <NextSeo title="Watch | kessoku moe" />
      <Header />
      <div className="mt-10 px-4 sm:px-6 lg:px-8">
        <div className="border-t border-line py-10 text-center">
          <h2 className="font-display text-xl font-extrabold tracking-tight text-fg sm:text-2xl">
            {loading ? 'Loading episode…' : 'Could not load this anime'}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            {loading
              ? 'Fetching the details from AniList.'
              : 'AniList did not answer. Reload the page to try again.'}
          </p>
        </div>
      </div>
    </>
  );
};

const Watch = ({
  data,
  fallbackId,
}: InferGetServerSidePropsType<typeof getServerSideProps>) => {
  if (data) return <WatchView {...data} />;
  return <WatchClientFallback id={fallbackId as number} />;
};

export default Watch;
