import { GetServerSideProps, InferGetServerSidePropsType } from 'next';
import Link from 'next/link';

import { NextSeo } from 'next-seo';

import DramaPlayer from '@components/drama/DramaPlayer';
import DramaStatePanel, { DramaState } from '@components/drama/DramaStatePanel';
import TmdbAttribution from '@components/drama/TmdbAttribution';
import WhereToWatch from '@components/drama/WhereToWatch';
import Footer from '@components/Footer';
import Header from '@components/Header';
import {
  DramaDetail,
  DramaEpisode,
  DramaNotFoundError,
  DramaSummary,
  DramaUnavailableError,
  getDrama,
  getDramaSeason,
  getSimilarDramas,
  isDramaConfigured,
} from '@utility/drama';

interface Props {
  state: DramaState | null;
  detail: DramaDetail | null;
  season: number | null;
  episodes: DramaEpisode[];
  episodesFailed: boolean;
  similar: DramaSummary[];
}

const EMPTY: Props = {
  state: null,
  detail: null,
  season: null,
  episodes: [],
  episodesFailed: false,
  similar: [],
};

const isUnavailable = (error: unknown): boolean =>
  error instanceof DramaUnavailableError ||
  (error as Error | undefined)?.name === 'DramaUnavailableError';

export const getServerSideProps: GetServerSideProps<Props> = async ({
  params,
  query,
}) => {
  const id = Number(params?.id);
  if (!Number.isSafeInteger(id) || id < 1) return { notFound: true };
  if (!isDramaConfigured()) {
    return { props: { ...EMPTY, state: 'unconfigured' } };
  }
  try {
    const detail = await getDrama(id);
    if (!detail) return { notFound: true };
    const requested = Number(query.season);
    const season =
      detail.seasons.find((item) => item.number === requested)?.number ??
      detail.seasons[0]?.number ??
      null;
    const [episodeResult, similarResult] = await Promise.allSettled([
      season === null ? Promise.resolve([]) : getDramaSeason(id, season),
      getSimilarDramas(id),
    ]);
    return {
      props: {
        ...EMPTY,
        detail,
        season,
        episodes:
          episodeResult.status === 'fulfilled' ? episodeResult.value : [],
        episodesFailed: episodeResult.status === 'rejected',
        similar:
          similarResult.status === 'fulfilled' ? similarResult.value : [],
      },
    };
  } catch (error) {
    // getDrama already maps a TMDB 404 to null; this catches a 404 from a
    // follow-up call (e.g. a season that vanished).
    if (error instanceof DramaNotFoundError) {
      return { notFound: true };
    }
    return {
      props: {
        ...EMPTY,
        state: isUnavailable(error) ? 'unconfigured' : 'unavailable',
      },
    };
  }
};

const formatDate = (iso: string | null): string | null => {
  if (!iso) return null;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
};

const focusRing =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent';

const DramaDetailPage = ({
  state,
  detail,
  season,
  episodes,
  episodesFailed,
  similar,
}: InferGetServerSidePropsType<typeof getServerSideProps>) => {
  if (state || !detail) {
    return (
      <>
        <NextSeo title="J-drama | kessoku moe" />
        <Header />
        <main className="mx-auto w-full max-w-[1440px] px-[5%] pb-20 pt-[30px] sm:pt-[42px]">
          <DramaStatePanel state={state || 'unavailable'} retryHref="/drama" />
          <TmdbAttribution className="mt-12 text-center text-xs text-faint" />
        </main>
        <Footer />
      </>
    );
  }

  const meta = [
    detail.year,
    detail.networks.slice(0, 2).join(' / ') || null,
    detail.rating ? `${detail.rating}/10` : null,
    detail.status || null,
  ]
    .filter(Boolean)
    .join(' · ');
  const facts = [
    detail.numberOfEpisodes ? `${detail.numberOfEpisodes} episodes` : null,
    detail.episodeRuntime ? `${detail.episodeRuntime} min each` : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const hasVideos = detail.videos.length > 0;

  return (
    <>
      <NextSeo
        title={`${detail.name} | kessoku moe`}
        description={detail.overview.slice(0, 160)}
      />
      <Header />
      <main className="mx-auto w-full max-w-[1440px] px-[5%] pb-20 pt-[30px] sm:pt-[42px]">
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
          <div className="min-w-0">
            {hasVideos ? (
              <DramaPlayer
                key={detail.id}
                title={detail.name}
                videos={detail.videos}
              />
            ) : (
              <div className="aspect-w-16 aspect-h-9 w-full overflow-hidden rounded-2xl bg-canvas-2 shadow-card ring-1 ring-line/40">
                <div className="relative flex items-center justify-center bg-gradient-to-br from-[#3a2940] via-[#26202c] to-[#17141c]">
                  {detail.backdrop && (
                    // eslint-disable-next-line @next/next/no-img-element -- TMDB serves pre-sized backdrop images.
                    <img
                      src={detail.backdrop}
                      alt=""
                      className="absolute inset-0 h-full w-full object-cover opacity-50"
                    />
                  )}
                  <p className="relative z-10 max-w-xs px-6 text-center text-sm text-fg">
                    No official trailer is listed for this title yet.
                  </p>
                </div>
              </div>
            )}

            <div className="mt-5 flex gap-4 sm:gap-5">
              <div className="aspect-w-2 aspect-h-3 relative hidden w-28 shrink-0 self-start overflow-hidden rounded-xl bg-surface-2 sm:block sm:w-32">
                <div>
                  <span className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#3a2940] via-[#26202c] to-[#17141c] p-3 text-center font-display text-sm font-bold leading-tight text-fg/70 [overflow-wrap:anywhere]">
                    {detail.name}
                  </span>
                  {detail.poster && (
                    // eslint-disable-next-line @next/next/no-img-element -- TMDB serves pre-sized poster images.
                    <img
                      src={detail.poster}
                      alt=""
                      className="relative z-10 h-full w-full object-cover"
                    />
                  )}
                </div>
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="font-display text-2xl font-extrabold leading-tight tracking-tight text-fg [overflow-wrap:anywhere] sm:text-3xl">
                  {detail.name}
                </h1>
                {detail.originalName !== detail.name && (
                  <p lang="ja" className="mt-1 text-sm text-muted">
                    {detail.originalName}
                  </p>
                )}
                {meta && <p className="mt-2 text-sm text-muted">{meta}</p>}
                {facts && <p className="mt-1 text-sm text-faint">{facts}</p>}
                {detail.genres.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {detail.genres.map((genre) => (
                      <li key={genre.id}>
                        <Link href={`/drama?genre=${genre.id}`} passHref>
                          <a
                            className={`inline-flex min-h-[44px] items-center rounded-[5px] border border-[#5a495f] px-3.5 py-2 text-[13px] text-[#c9bdc8] transition [touch-action:manipulation] hover:text-fg ${focusRing}`}
                          >
                            {genre.name}
                          </a>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {detail.overview && (
              <section className="mt-7">
                <h2 className="font-display text-lg font-extrabold tracking-tight text-fg">
                  Synopsis
                </h2>
                {detail.tagline && (
                  <p className="mt-1 text-sm italic text-faint">
                    {detail.tagline}
                  </p>
                )}
                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#bfb2c1]">
                  {detail.overview}
                </p>
              </section>
            )}

            <WhereToWatch
              providers={detail.providers}
              tmdbUrl={detail.tmdbUrl}
            />

            {season !== null && (
              <section
                id="episodes"
                className="mt-9 scroll-mt-24"
                aria-labelledby="episode-guide"
              >
                <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h2
                    id="episode-guide"
                    className="font-display text-lg font-extrabold tracking-tight text-fg"
                  >
                    Episode guide
                  </h2>
                  <span className="text-sm text-faint">
                    Season {season}
                    {episodes.length > 0
                      ? ` · ${episodes.length} episodes`
                      : ''}
                  </span>
                </div>
                {detail.seasons.length > 1 && (
                  <nav
                    aria-label="Choose season"
                    className="mb-3 flex flex-wrap gap-2"
                  >
                    {detail.seasons.map((item) => (
                      <Link
                        key={item.number}
                        href={`/drama/${detail.id}?season=${item.number}#episodes`}
                        scroll={false}
                        passHref
                      >
                        <a
                          aria-current={
                            item.number === season ? 'true' : undefined
                          }
                          className={`inline-flex min-h-[44px] items-center rounded-[5px] border px-3 py-2.5 text-sm font-bold transition [touch-action:manipulation] ${focusRing} ${
                            item.number === season
                              ? 'border-transparent bg-accent text-accent-ink'
                              : 'border-[#463b49] text-[#bfb2c1] hover:bg-[#332735] hover:text-fg'
                          }`}
                        >
                          Season {item.number}
                        </a>
                      </Link>
                    ))}
                  </nav>
                )}
                {episodes.length > 0 ? (
                  <ol className="divide-y divide-line/50 rounded-xl border border-line/60 bg-surface/40">
                    {episodes.map((episode) => {
                      const details = [
                        formatDate(episode.airDate),
                        episode.runtime ? `${episode.runtime} min` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ');
                      return (
                        <li
                          key={episode.id}
                          className="flex gap-3 p-3 sm:gap-4"
                        >
                          {episode.still && (
                            // eslint-disable-next-line @next/next/no-img-element -- TMDB serves pre-sized episode stills.
                            <img
                              src={episode.still}
                              alt=""
                              loading="lazy"
                              className="aspect-video hidden w-32 shrink-0 self-start rounded-lg object-cover sm:block"
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <h3 className="text-sm font-semibold text-fg [overflow-wrap:anywhere]">
                              <span className="mr-2 tabular-nums text-faint">
                                {episode.number}
                              </span>
                              {episode.name}
                            </h3>
                            {details && (
                              <p className="mt-0.5 text-xs text-faint">
                                {details}
                              </p>
                            )}
                            {episode.overview && (
                              <p className="mt-1.5 text-sm leading-relaxed text-muted line-clamp-2">
                                {episode.overview}
                              </p>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                ) : (
                  <p role="status" className="text-sm text-muted">
                    {episodesFailed
                      ? 'The episode guide could not be loaded. Reload to try again.'
                      : 'No episodes are listed for this season yet.'}
                  </p>
                )}
              </section>
            )}

            {detail.cast.length > 0 && (
              <section className="mt-9" aria-labelledby="drama-cast">
                <h2
                  id="drama-cast"
                  className="mb-3 font-display text-lg font-extrabold tracking-tight text-fg"
                >
                  Cast
                </h2>
                <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                  {detail.cast.map((member) => (
                    <li key={member.id} className="min-w-0">
                      <div className="aspect-w-2 aspect-h-3 relative overflow-hidden rounded-xl bg-surface-2">
                        <div>
                          <span className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#3a2940] via-[#26202c] to-[#17141c] p-3 text-center text-sm font-bold leading-tight text-fg/70 [overflow-wrap:anywhere]">
                            {member.name}
                          </span>
                          {member.photo && (
                            // eslint-disable-next-line @next/next/no-img-element -- TMDB serves pre-sized profile photos.
                            <img
                              src={member.photo}
                              alt=""
                              loading="lazy"
                              className="relative z-10 h-full w-full object-cover"
                            />
                          )}
                        </div>
                      </div>
                      <p className="mt-2 truncate text-sm font-semibold text-fg">
                        {member.name}
                      </p>
                      {member.character && (
                        <p className="truncate text-xs text-muted">
                          {member.character}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <TmdbAttribution className="mt-10 text-xs text-faint" />
          </div>

          <aside className="mt-10 lg:mt-0" aria-labelledby="drama-similar">
            <h2
              id="drama-similar"
              className="mb-3 font-display text-lg font-extrabold tracking-tight text-fg"
            >
              More like this
            </h2>
            <div className="flex flex-col gap-3">
              {similar.length === 0 && (
                <p className="text-sm text-muted">
                  No similar dramas found yet.
                </p>
              )}
              {similar.map((item) => (
                <Link key={item.id} href={`/drama/${item.id}`} passHref>
                  <a
                    className={`flex min-h-[88px] gap-3 overflow-hidden rounded-lg border border-[#463b49] bg-surface/40 p-2 transition [touch-action:manipulation] hover:bg-surface-2 ${focusRing}`}
                  >
                    <span className="relative flex h-[72px] w-12 shrink-0 items-center justify-center overflow-hidden rounded bg-surface-2">
                      {item.poster && (
                        // eslint-disable-next-line @next/next/no-img-element -- TMDB serves pre-sized poster images.
                        <img
                          src={item.poster}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      )}
                    </span>
                    <span className="min-w-0 self-center">
                      <span className="block font-semibold text-fg [overflow-wrap:anywhere]">
                        {item.name}
                      </span>
                      <span className="mt-1 block text-xs text-muted">
                        {item.year || 'J-drama'}
                      </span>
                    </span>
                  </a>
                </Link>
              ))}
            </div>
          </aside>
        </div>
      </main>
      <Footer />
    </>
  );
};

export default DramaDetailPage;
