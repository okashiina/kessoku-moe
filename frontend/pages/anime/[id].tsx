import { GetServerSideProps, InferGetServerSidePropsType } from 'next';
import Image from 'next/image';
import Link from 'next/link';

import { AnimeCastFragment, MediaStatus } from '@animeflix/api/aniList';
import { NextSeo } from 'next-seo';

import Banner from '@components/anime/Banner';
import EpisodeSection from '@components/anime/EpisodeSection';
import NotifyBell from '@components/anime/NotifyBell';
import RatingSelect from '@components/anime/RatingSelect';
import RelatedSection from '@components/anime/RelatedSection';
import Section from '@components/anime/Section';
import SeriesCatchUp from '@components/anime/SeriesCatchUp';
import StatusSelect from '@components/anime/StatusSelect';
import CommentsSection from '@components/comments/CommentsSection';
import Header from '@components/Header';
import useClientFallback from '@hooks/useClientFallback';
import { isAniListNotFound } from '@utility/anilist';
import {
  AnimeData,
  AnimePageResponse,
  buildAnimeData,
  fetchAnimeDataClient,
  fetchAnimePage,
} from '@utility/animePageData';
import { cached } from '@utility/ssrCache';

interface AnimeProps {
  /** Fully built page data, or null when SSR could not reach AniList. */
  data: AnimeData | null;
  /** Set with data=null: the browser fetches this AniList id itself. */
  fallbackId: number | null;
}

// AniList rate-limits SSR from Railway's shared datacenter IP (a degraded
// ~30 req/min) and Cloudflare 403s it outright now and then, which used to
// throw straight out of getServerSideProps -> a 500 / 404 on every anime page.
// Retry a few times, then cache the result so revisits are instant + stable. A
// total failure no longer 404s: the page renders and the visitor's browser (which
// AniList does not block) fetches the same data. Only AniList's own "Not Found"
// stays a real 404.
export const getServerSideProps: GetServerSideProps<AnimeProps> = async (
  context
) => {
  let { id } = context.params;

  id = typeof id === 'string' ? id : id.join(' ');
  // const so the closure below keeps the narrowed `number` (a captured `let` would
  // widen back to string | string[] and fail typecheck).
  const animeId = parseInt(id, 10);
  if (!Number.isFinite(animeId)) return { notFound: true };

  let data: AnimePageResponse;
  try {
    data = await cached(`anime:${id}`, 15 * 60_000, () =>
      fetchAnimePage(animeId, 3)
    );
  } catch (err) {
    // AniList says there is no such anime: a real 404.
    if (isAniListNotFound(err)) return { notFound: true };
    // AniList unreachable from here right now: let the browser fetch it.
    return { props: { data: null, fallbackId: animeId } };
  }

  if (!data.Media) {
    return {
      notFound: true,
    };
  }

  return { props: { data: await buildAnimeData(data), fallbackId: null } };
};

const EmptyState: React.FC<{ heading: string; detail: string }> = ({
  heading,
  detail,
}) => (
  <div className="mt-10 px-4 sm:px-6 lg:px-8">
    <div className="border-t border-line py-10 text-center">
      <h2 className="font-display text-xl font-extrabold tracking-tight text-fg sm:text-2xl">
        {heading}
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">{detail}</p>
    </div>
  </div>
);

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

// Premiere date, formatted in UTC for deterministic SSR/CSR output.
const premiereLabel = (
  airingAt: number | null,
  startDate: { year: number | null; month: number | null; day: number | null }
): string | null => {
  if (airingAt) {
    const d = new Date(airingAt * 1000);
    return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  }
  if (startDate.year) {
    const { year, month, day } = startDate;
    if (month && day) return `${day} ${MONTHS[month - 1]} ${year}`;
    if (month) return `${MONTHS[month - 1]} ${year}`;
    return `${year}`;
  }
  return null;
};

const ComingSoon: React.FC<{ label: string | null }> = ({ label }) => (
  <div className="mt-10 px-4 sm:px-6 lg:px-8">
    <div className="border-t border-line py-10 text-center">
      <h2 className="font-display text-xl font-extrabold tracking-tight text-fg sm:text-2xl">
        Not aired yet
      </h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">
        {label ? `Premieres ${label}.` : 'This title has not started airing.'}
      </p>
    </div>
  </div>
);

// Studio chips under the key art. Main studios (the ones who actually animated
// the show) lead; we keep a couple of others so the credit reads honestly.
const StudioRow: React.FC<{
  studios: AnimeCastFragment['studios'];
}> = ({ studios }) => {
  const edges = (studios?.edges ?? []).filter((e): e is NonNullable<typeof e> =>
    Boolean(e && e.node)
  );

  if (edges.length === 0) return null;

  // Main animators first, then the rest, capped so the row stays a credit not a
  // wall. De-dupe by id in case AniList lists a studio twice.
  const seen = new Set<number>();
  const ordered = edges
    .slice()
    .sort((a, b) => Number(b.isMain) - Number(a.isMain))
    .filter((e) => {
      const { node } = e;
      if (!node || seen.has(node.id)) return false;
      seen.add(node.id);
      return true;
    })
    .slice(0, 5);

  return (
    <section className="mt-10 px-4 sm:px-6 lg:px-8">
      <h2 className="mb-3 font-display text-xl font-extrabold tracking-tight text-fg sm:text-2xl">
        Studio
      </h2>

      <div className="flex flex-wrap gap-2">
        {ordered.map((edge) => (
          <Link key={edge.node.id} href={`/studio/${edge.node.id}`} passHref>
            <a className="group inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-line bg-surface px-3.5 text-sm font-medium text-muted transition duration-200 hover:text-accent">
              <span className="text-fg group-hover:text-accent">
                {edge.node.name}
              </span>
              {edge.isMain && (
                <span className="rounded-[5px] bg-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent-ink">
                  Main
                </span>
              )}
            </a>
          </Link>
        ))}
      </div>
    </section>
  );
};

// Cast rail: character on the left, the title's Japanese VA on the right.
// Tapping the VA opens their page so you can chase the rest of their roles.
const CastSection: React.FC<{
  characters: AnimeCastFragment['characters'];
}> = ({ characters }) => {
  const edges = (characters?.edges ?? [])
    .filter((e): e is NonNullable<typeof e> => Boolean(e && e.node))
    .slice(0, 12);

  if (edges.length === 0) return null;

  return (
    <section className="mt-10 px-4 sm:px-6 lg:px-8">
      <h2 className="mb-3 font-display text-xl font-extrabold tracking-tight text-fg sm:text-2xl">
        Cast
      </h2>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {edges.map((edge) => {
          const character = edge.node;
          const va = (edge.voiceActors ?? []).find((v) => v && v.id) ?? null;
          const role = edge.role
            ? edge.role.charAt(0) + edge.role.slice(1).toLowerCase()
            : null;

          return (
            <div
              key={character.id}
              className="flex min-h-[44px] items-stretch justify-between gap-3 rounded-lg border border-line bg-surface p-2.5"
            >
              {/* Character side — opens the character's page (bio + where they
                  appear), mirroring the VA link on the right. */}
              <Link href={`/character/${character.id}`} passHref>
                <a className="group flex min-w-0 items-center gap-3">
                  <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full bg-surface-2 ring-1 ring-line/40 transition group-hover:ring-accent/50">
                    {character.image?.medium && (
                      <Image
                        alt={character.name?.full ?? 'Character'}
                        src={character.image.medium}
                        layout="fill"
                        objectFit="cover"
                      />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-fg transition group-hover:text-accent">
                      {character.name?.full ?? 'Unknown'}
                    </p>
                    {role && <p className="text-xs text-faint">{role}</p>}
                  </div>
                </a>
              </Link>

              {/* Voice actor side (Japanese) */}
              {va ? (
                <Link href={`/staff/${va.id}`} passHref>
                  <a className="group flex min-w-0 items-center gap-3 text-right">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-muted transition group-hover:text-accent">
                        {va.name?.full ?? 'Voice actor'}
                      </p>
                      <p className="text-xs text-faint">Japanese</p>
                    </div>
                    <span className="relative h-12 w-12 shrink-0 overflow-hidden rounded-full bg-surface-2 ring-1 ring-line/40 transition group-hover:ring-accent/50">
                      {va.image?.medium && (
                        <Image
                          alt={va.name?.full ?? 'Voice actor'}
                          src={va.image.medium}
                          layout="fill"
                          objectFit="cover"
                        />
                      )}
                    </span>
                  </a>
                </Link>
              ) : (
                <div className="flex items-center pr-1 text-xs text-faint">
                  No VA listed
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
};

const AnimeView = ({
  anime,
  recommended,
  related,
  episodes,
  status,
  startDate,
}: AnimeData) => {
  return (
    <>
      <NextSeo
        title={`${anime.title.romaji || anime.title.english} | kessoku moe`}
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
              type: 'small',
              url: anime.coverImage.large || anime.coverImage.medium,
              alt: `Cover Image for ${
                anime.title.english || anime.title.romaji
              }`,
            },
          ],
        }}
      />

      <Header />
      <Banner anime={anime} />

      {/* Action row under the key art — Watch lives in the banner CTA, so this
          surfaces the list-status picker alongside it. */}
      <div className="mx-auto mt-6 flex w-full max-w-screen-2xl flex-wrap gap-3 px-4 sm:px-6 lg:px-8">
        <StatusSelect id={anime.id} />
        <RatingSelect id={anime.id} />
        <NotifyBell animeId={anime.id} />
      </div>

      <SeriesCatchUp
        anilistId={anime.id}
        title={anime.title.english || anime.title.romaji || 'this anime'}
      />

      <main className="mx-auto w-full max-w-screen-2xl pb-20">
        {/* Don't show episode section if format is movie */}
        {anime.format !== 'MOVIE' && episodes.episodeCount > 0 && (
          <EpisodeSection anime={anime} episodes={episodes} />
        )}

        {anime.format !== 'MOVIE' &&
          episodes.episodeCount === 0 &&
          (status === MediaStatus.NotYetReleased ? (
            <ComingSoon
              label={premiereLabel(
                anime.nextAiringEpisode?.airingAt ?? null,
                startDate
              )}
            />
          ) : (
            <EmptyState
              heading="No episodes found"
              detail="Episode data is not available for this title yet."
            />
          ))}

        <RelatedSection items={related} />

        <StudioRow studios={anime.studios} />

        <CastSection characters={anime.characters} />

        {recommended.length > 0 ? (
          <Section animeList={recommended} title="Recommended" />
        ) : (
          <EmptyState
            heading="No recommendations found"
            detail="AniList did not return any similar titles for this show."
          />
        )}

        <div className="mt-10 border-t border-line px-4 pt-10 sm:px-6 lg:px-8">
          <CommentsSection
            anilistId={anime.id}
            targetType="anime"
            title="Comments"
          />
        </div>
      </main>
    </>
  );
};

// SSR could not reach AniList: fetch the page data in the browser instead.
const AnimeClientFallback: React.FC<{ id: number }> = ({ id }) => {
  const { data, loading } = useClientFallback<AnimeData | null>(
    null,
    (d) => d === null,
    () => fetchAnimeDataClient(id),
    String(id)
  );

  if (data) return <AnimeView {...data} />;

  return (
    <>
      <NextSeo title="Anime | kessoku moe" />
      <Header />
      <EmptyState
        heading={loading ? 'Loading anime…' : 'Could not load this anime'}
        detail={
          loading
            ? 'Fetching the details from AniList.'
            : 'AniList did not answer. Reload the page to try again.'
        }
      />
    </>
  );
};

const Anime = ({
  data,
  fallbackId,
}: InferGetServerSidePropsType<typeof getServerSideProps>) => {
  if (data) return <AnimeView {...data} />;
  return <AnimeClientFallback id={fallbackId as number} />;
};

export default Anime;
