import { useEffect, useState } from 'react';

import { GetServerSideProps, InferGetServerSidePropsType } from 'next';

import { SparklesIcon } from '@heroicons/react/outline';
import { NextSeo } from 'next-seo';

import DramaSourcePlayer from '@components/drama/DramaSourcePlayer';
import Header from '@components/Header';
import CompanionChat, {
  type CompanionSeed,
} from '@components/watch/CompanionChat';
import CompanionFab from '@components/watch/CompanionFab';
import { getDramaProgress, saveDramaProgress } from '@utility/dramaProgress';
import { getSeason, getShow, img, TmdbEpisode, TmdbShow } from '@utility/tmdb';

interface Props {
  show: TmdbShow;
  episodes: TmdbEpisode[];
  initialSeason: number;
  initialEpisode: number;
  resumeSaved: boolean;
}

export const getServerSideProps: GetServerSideProps<Props> = async ({
  params,
  query,
}) => {
  const id = Number(params?.id);
  if (!Number.isSafeInteger(id) || id < 1) return { notFound: true };

  try {
    const show = await getShow(id);
    if (!show || !show.id) return { notFound: true };

    const requestedSeason = Number(query.season);
    const requestedEpisode = Number(query.episode);

    // Find real seasons (skip specials = season 0 unless it's the only one).
    const realSeasons = (show.seasons || []).filter(
      (s) => s.season_number > 0 && s.episode_count > 0
    );
    const firstSeason = realSeasons[0]?.season_number || 1;

    const targetSeason =
      Number.isSafeInteger(requestedSeason) && requestedSeason > 0
        ? requestedSeason
        : firstSeason;

    let seasonData;
    try {
      seasonData = await getSeason(id, targetSeason);
    } catch {
      seasonData = { episodes: [] };
    }

    const targetEpisode =
      Number.isSafeInteger(requestedEpisode) && requestedEpisode > 0
        ? requestedEpisode
        : seasonData.episodes?.[0]?.episode_number || 1;

    return {
      props: {
        show,
        episodes: seasonData.episodes || [],
        initialSeason: targetSeason,
        initialEpisode: targetEpisode,
        resumeSaved: query.season === undefined && query.episode === undefined,
      },
    };
  } catch {
    return { notFound: true };
  }
};

const DramaWatch = ({
  show,
  episodes: initialEpisodes,
  initialSeason,
  initialEpisode,
  resumeSaved,
}: InferGetServerSidePropsType<typeof getServerSideProps>) => {
  const [season, setSeason] = useState(initialSeason);
  const [episode, setEpisode] = useState(initialEpisode);
  const [episodes, setEpisodes] = useState(initialEpisodes);
  const [loadingSeason, setLoadingSeason] = useState(false);
  const [historyReady, setHistoryReady] = useState(false);

  const [asideTab, setAsideTab] = useState<'info' | 'companion'>('info');

  // Resume from saved progress on mount.
  useEffect(() => {
    if (!resumeSaved) {
      setHistoryReady(true);
      return;
    }
    const saved = getDramaProgress(show.id);
    if (saved) {
      setSeason(saved.season);
      setEpisode(saved.episode);
    }
    setHistoryReady(true);
  }, [resumeSaved, show.id]);

  // Save progress on episode change.
  useEffect(() => {
    if (historyReady) saveDramaProgress(show.id, season, episode);
  }, [historyReady, show.id, season, episode]);

  // Fetch episodes when season changes client-side (after initial SSR load).
  const changeSeason = async (newSeason: number) => {
    setSeason(newSeason);
    setLoadingSeason(true);
    try {
      const res = await fetch(
        `/api/drama/season?showId=${show.id}&season=${newSeason}`
      );
      if (res.ok) {
        const data = await res.json();
        setEpisodes(data.episodes || []);
        setEpisode(data.episodes?.[0]?.episode_number || 1);
      }
    } catch {
      // Keep existing episodes on failure.
    } finally {
      setLoadingSeason(false);
    }
  };

  const realSeasons = (show.seasons || []).filter(
    (s) => s.season_number > 0 && s.episode_count > 0
  );

  const currentEpisode = episodes.find((ep) => ep.episode_number === episode);

  const description = show.overview || '';
  const shortDescription =
    description.length > 500
      ? `${description.slice(0, 500).trimEnd()}...`
      : description;

  const seed: CompanionSeed = {
    title: show.name,
    synopsis: shortDescription,
    genres: show.genres?.map((g) => g.name) || [],
    format: `J-Drama · season ${season}`,
    year: Number(show.first_air_date?.slice(0, 4)) || undefined,
    roster: (show.credits?.cast || []).slice(0, 12).map((c) => ({
      name: c.name,
      role: c.character || undefined,
    })),
  };

  const tabClass = (active: boolean) =>
    `inline-flex min-h-[44px] items-center gap-2 rounded-[5px] px-[17px] py-[10px] text-sm font-bold transition duration-200 [touch-action:manipulation] ${
      active
        ? 'bg-accent text-accent-ink'
        : 'text-[#bfb2c1] hover:bg-[#332735] hover:text-fg'
    }`;

  const networkName =
    show.networks?.[0]?.name ||
    (show.original_language === 'ja' ? 'Japanese TV' : '');

  return (
    <>
      <NextSeo
        title={`${show.name} | S${season}E${episode} | kessoku moe`}
        description={shortDescription.slice(0, 160)}
        openGraph={{
          images: show.backdrop_path
            ? [
                {
                  url: img(show.backdrop_path, 'w1280'),
                  alt: `${show.name} backdrop`,
                },
              ]
            : [],
        }}
      />
      <Header />

      <main className="mx-auto w-full max-w-[1440px] px-[5%] pb-20 pt-[30px] sm:pt-[42px]">
        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
          <div className="min-w-0">
            <DramaSourcePlayer
              tmdbId={show.id}
              season={season}
              episode={episode}
            />

            <div className="mt-5">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-faint">
                Season {season} · Episode {episode}
                {currentEpisode?.name ? ` · ${currentEpisode.name}` : ''}
              </p>
              <h1 className="mt-1 font-display text-2xl font-extrabold leading-tight tracking-tight text-fg sm:text-3xl">
                {show.name}
              </h1>
              {show.original_name !== show.name && (
                <p className="mt-1 text-sm text-muted">{show.original_name}</p>
              )}
              <p className="mt-2 text-sm text-muted">
                {show.first_air_date?.slice(0, 4) || 'TBA'}
                {networkName ? ` · ${networkName}` : ''}
                {show.vote_average
                  ? ` · ${show.vote_average.toFixed(1)}/10`
                  : ''}
                {show.status ? ` · ${show.status}` : ''}
              </p>
            </div>

            {show.genres && show.genres.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {show.genres.map((genre) => (
                  <span
                    key={genre.id}
                    className="rounded-full border border-line/70 bg-surface px-3 py-1 text-xs font-medium text-muted"
                  >
                    {genre.name}
                  </span>
                ))}
              </div>
            )}

            {/* Episode selector */}
            <section className="mt-7">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold text-fg">
                  Episodes
                </h2>
                {loadingSeason && (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-accent" />
                )}
              </div>

              {realSeasons.length > 1 && (
                <div
                  className="mb-3 flex flex-wrap gap-2"
                  role="group"
                  aria-label="Choose season"
                >
                  {realSeasons.map((s) => (
                    <button
                      key={s.season_number}
                      type="button"
                      onClick={() => changeSeason(s.season_number)}
                      aria-pressed={s.season_number === season}
                      className={`min-h-[44px] rounded-[5px] border px-3 py-2.5 text-sm font-bold transition ${
                        s.season_number === season
                          ? 'border-transparent bg-accent text-accent-ink'
                          : 'border-[#463b49] text-[#bfb2c1] hover:bg-[#332735] hover:text-fg'
                      }`}
                    >
                      Season {s.season_number}
                    </button>
                  ))}
                </div>
              )}

              {/* Episode grid */}
              <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5">
                {episodes.map((ep) => (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => setEpisode(ep.episode_number)}
                    aria-current={
                      ep.episode_number === episode ? 'true' : undefined
                    }
                    aria-label={`Episode ${ep.episode_number}: ${ep.name}`}
                    title={ep.name}
                    className={`relative flex min-h-[44px] select-none items-center justify-center rounded-[5px] text-sm font-bold tabular-nums transition duration-150 active:scale-95 ${
                      ep.episode_number === episode
                        ? 'bg-accent text-accent-ink'
                        : 'border border-[#463b49] bg-surface text-[#bfb2c1] hover:bg-[#332735] hover:text-fg'
                    }`}
                  >
                    {ep.episode_number}
                  </button>
                ))}
              </div>

              {/* Current episode info */}
              {currentEpisode && (
                <div className="mt-4 rounded-lg border border-[#463b49] bg-surface/40 p-3">
                  <div className="flex gap-3">
                    {currentEpisode.still_path && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={img(currentEpisode.still_path, 'w300')}
                        alt=""
                        className="h-16 w-28 shrink-0 rounded object-cover"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-fg">
                        {currentEpisode.name}
                      </p>
                      {currentEpisode.runtime && (
                        <p className="mt-0.5 text-xs text-faint">
                          {currentEpisode.runtime} min
                        </p>
                      )}
                      {currentEpisode.overview && (
                        <p className="mt-1 text-xs leading-relaxed text-muted line-clamp-2">
                          {currentEpisode.overview}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Synopsis */}
            {description && (
              <section className="mt-7">
                <h2 className="font-display text-lg font-extrabold tracking-tight text-fg">
                  Synopsis
                </h2>
                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-[#bfb2c1]">
                  {description}
                </p>
              </section>
            )}

            {/* Cast */}
            {show.credits?.cast && show.credits.cast.length > 0 && (
              <section className="mt-7">
                <h2 className="font-display text-lg font-extrabold tracking-tight text-fg">
                  Cast
                </h2>
                <div className="mt-3 flex gap-3 overflow-x-auto pb-2">
                  {show.credits.cast.slice(0, 12).map((person) => (
                    <div
                      key={person.id}
                      className="flex w-20 shrink-0 flex-col items-center text-center"
                    >
                      <div className="h-16 w-16 overflow-hidden rounded-full bg-surface-2">
                        {person.profile_path ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={img(person.profile_path, 'w185')}
                            alt=""
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-lg font-bold text-muted">
                            {person.name.charAt(0)}
                          </div>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs font-semibold leading-tight text-fg">
                        {person.name}
                      </p>
                      {person.character && (
                        <p className="mt-0.5 text-[10px] leading-tight text-faint">
                          {person.character}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            <p className="mt-8 text-xs text-faint">
              Metadata from{' '}
              <a
                href={`https://www.themoviedb.org/tv/${show.id}`}
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                TMDB
              </a>
              .
            </p>
          </div>

          {/* Right rail */}
          <aside className="mt-10 lg:mt-0">
            <div className="mb-3 flex gap-2 overflow-x-auto">
              <button
                type="button"
                onClick={() => setAsideTab('info')}
                className={tabClass(asideTab === 'info')}
              >
                Details
              </button>
              <button
                type="button"
                onClick={() => setAsideTab('companion')}
                className={tabClass(asideTab === 'companion')}
              >
                <SparklesIcon className="h-5 w-5 shrink-0" aria-hidden />
                Companion
              </button>
            </div>

            {asideTab === 'companion' ? (
              <CompanionChat
                seed={seed}
                animeId={-show.id}
                episode={episode}
                total={episodes.length}
                mediaKind="drama"
              />
            ) : (
              <div className="space-y-4">
                {/* Poster */}
                {show.poster_path && (
                  <div className="overflow-hidden rounded-xl">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img(show.poster_path, 'w500')}
                      alt={show.name}
                      className="w-full"
                    />
                  </div>
                )}

                {/* Quick facts */}
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-faint">Seasons</span>
                    <span className="font-semibold text-fg">
                      {show.number_of_seasons}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-faint">Episodes</span>
                    <span className="font-semibold text-fg">
                      {show.number_of_episodes}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-faint">Status</span>
                    <span className="font-semibold text-fg">{show.status}</span>
                  </div>
                  {show.networks?.[0] && (
                    <div className="flex justify-between">
                      <span className="text-faint">Network</span>
                      <span className="font-semibold text-fg">
                        {show.networks[0].name}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </aside>
        </div>
      </main>

      <CompanionFab
        seed={seed}
        animeId={-show.id}
        episode={episode}
        total={episodes.length}
        mediaKind="drama"
      />
    </>
  );
};

const DramaWatchPage = (
  props: InferGetServerSidePropsType<typeof getServerSideProps>
) => (
  <DramaWatch
    key={`${props.show.id}:${props.initialSeason}:${props.initialEpisode}:${props.resumeSaved}`}
    {...props}
  />
);

export default DramaWatchPage;
