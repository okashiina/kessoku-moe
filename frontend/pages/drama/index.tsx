import { GetServerSideProps, InferGetServerSidePropsType } from 'next';
import Link from 'next/link';

import { NextSeo } from 'next-seo';

import DramaCard from '@components/drama/DramaCard';
import DramaRow from '@components/drama/DramaRow';
import DramaStatePanel, { DramaState } from '@components/drama/DramaStatePanel';
import TmdbAttribution from '@components/drama/TmdbAttribution';
import Footer from '@components/Footer';
import Header from '@components/Header';
import FeaturedBanner from '@components/home/FeaturedBanner';
import SectionHeading from '@components/home/SectionHeading';
import styles from '@styles/Home.module.css';
import {
  airingDramas,
  discoverDramas,
  DramaGenre,
  DramaSummary,
  DramaUnavailableError,
  getDramaGenres,
  isDramaConfigured,
  searchDramas,
  topRatedDramas,
  trendingDramas,
} from '@utility/drama';

interface Props {
  state: DramaState | null;
  browse: boolean;
  query: string;
  genreId: number | null;
  page: number;
  totalPages: number;
  shows: DramaSummary[];
  spotlights: DramaSummary[];
  airing: DramaSummary[];
  trending: DramaSummary[];
  topRated: DramaSummary[];
  genres: DramaGenre[];
}

const EMPTY: Props = {
  state: null,
  browse: false,
  query: '',
  genreId: null,
  page: 1,
  totalPages: 1,
  shows: [],
  spotlights: [],
  airing: [],
  trending: [],
  topRated: [],
  genres: [],
};

const isUnavailable = (error: unknown): boolean =>
  error instanceof DramaUnavailableError ||
  (error as Error | undefined)?.name === 'DramaUnavailableError';

export const getServerSideProps: GetServerSideProps<Props> = async ({
  query,
}) => {
  const q = typeof query.q === 'string' ? query.q.trim().slice(0, 80) : '';
  const rawGenre = typeof query.genre === 'string' ? Number(query.genre) : NaN;
  const genreId =
    Number.isSafeInteger(rawGenre) && rawGenre > 0 ? rawGenre : null;
  const rawPage = typeof query.page === 'string' ? Number(query.page) : NaN;
  const page =
    !q && Number.isSafeInteger(rawPage) && rawPage > 0
      ? Math.min(rawPage, 500)
      : 1;
  const browse =
    query.view === 'browse' || Boolean(q) || genreId !== null || page > 1;
  const base: Props = { ...EMPTY, browse, query: q, genreId, page };

  if (!isDramaConfigured()) {
    return { props: { ...base, state: 'unconfigured' } };
  }

  try {
    if (browse) {
      const [result, genres] = await Promise.all([
        q
          ? searchDramas(q).then((shows) => ({
              shows,
              page: 1,
              totalPages: 1,
            }))
          : discoverDramas(page, genreId ?? undefined),
        getDramaGenres().catch(() => [] as DramaGenre[]),
      ]);
      return {
        props: {
          ...base,
          shows: result.shows,
          page: result.page,
          totalPages: result.totalPages,
          genres,
        },
      };
    }

    // One failing row must not take the page down, so settle them separately.
    const results = await Promise.allSettled([
      trendingDramas(),
      airingDramas(),
      topRatedDramas(),
      getDramaGenres(),
    ]);
    const failures = results.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected'
    );
    if (failures.some((failure) => isUnavailable(failure.reason))) {
      return { props: { ...base, state: 'unconfigured' } };
    }
    if (failures.length === results.length) {
      return { props: { ...base, state: 'unavailable' } };
    }
    const [trending, airing, topRated, genres] = results.map((result) =>
      result.status === 'fulfilled' ? result.value : []
    ) as [DramaSummary[], DramaSummary[], DramaSummary[], DramaGenre[]];
    const seen = new Set<number>();
    const spotlights = [...trending, ...airing, ...topRated]
      .filter((show) => {
        if (!show.backdrop || seen.has(show.id)) return false;
        seen.add(show.id);
        return true;
      })
      .slice(0, 5);
    return {
      props: { ...base, trending, airing, topRated, genres, spotlights },
    };
  } catch (error) {
    return {
      props: {
        ...base,
        state: isUnavailable(error) ? 'unconfigured' : 'unavailable',
      },
    };
  }
};

const summarize = (text: string): string => {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return 'Cast, episode guide and where to watch.';
  return clean.length > 220 ? `${clean.slice(0, 220).trimEnd()}…` : clean;
};

const metaFor = (show: DramaSummary): string =>
  [
    show.originalName !== show.name ? show.originalName : null,
    show.year,
    show.rating ? `${show.rating}/10` : null,
  ]
    .filter(Boolean)
    .join(' · ');

const GenreChips: React.FC<{
  genres: DramaGenre[];
  activeId: number | null;
}> = ({ genres, activeId }) => (
  <div className={styles.genreChips}>
    {genres.map((genre) => (
      <Link key={genre.id} href={`/drama?genre=${genre.id}`} passHref>
        <a
          aria-current={genre.id === activeId ? 'true' : undefined}
          className={`inline-flex min-h-[44px] items-center rounded-[5px] border px-3.5 py-2 text-[13px] transition [touch-action:manipulation] hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
            genre.id === activeId
              ? 'border-accent text-fg'
              : 'border-[#5a495f] text-[#c9bdc8]'
          }`}
        >
          {genre.name}
        </a>
      </Link>
    ))}
  </div>
);

const SearchForm: React.FC<{ query: string }> = ({ query }) => (
  <form
    action="/drama"
    method="get"
    role="search"
    className="flex w-full max-w-xl gap-2"
  >
    <label htmlFor="drama-search" className="sr-only">
      Search J-dramas
    </label>
    <input
      id="drama-search"
      name="q"
      type="search"
      defaultValue={query}
      maxLength={80}
      placeholder="Search by title"
      autoComplete="off"
      className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-line bg-surface px-4 text-base text-fg placeholder:text-faint focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    />
    <button
      type="submit"
      className="min-h-[44px] shrink-0 rounded-lg bg-accent px-5 text-sm font-bold text-accent-ink transition [touch-action:manipulation] hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      Search
    </button>
  </form>
);

const DramaIndex = ({
  state,
  browse,
  query,
  genreId,
  page,
  totalPages,
  shows,
  spotlights,
  airing,
  trending,
  topRated,
  genres,
}: InferGetServerSidePropsType<typeof getServerSideProps>) => {
  const seo = (
    <NextSeo
      title="J-drama | kessoku moe"
      description="Japanese live-action dramas with cast, episode guides and where to watch."
    />
  );

  if (state) {
    return (
      <div className="min-h-screen bg-canvas text-fg">
        {seo}
        <Header />
        <main className="mx-auto max-w-screen-2xl px-4 pb-20 pt-7 sm:px-6 lg:px-8">
          <DramaStatePanel state={state} retryHref="/drama" />
          <TmdbAttribution className="mt-12 text-center text-xs text-faint" />
        </main>
        <Footer />
      </div>
    );
  }

  const genreName = genres.find((genre) => genre.id === genreId)?.name;
  const hasSpotlight = !browse && spotlights.length > 0;
  const hasRows =
    airing.length > 0 || trending.length > 0 || topRated.length > 0;
  const catalogTitle = genreName ? `${genreName} dramas` : 'Browse J-dramas';
  const browseHref = (targetPage: number) => {
    const params = new URLSearchParams({ view: 'browse' });
    if (genreId !== null) params.set('genre', String(genreId));
    if (targetPage > 1) params.set('page', String(targetPage));
    return `/drama?${params.toString()}`;
  };

  let heading = 'J-drama';
  if (browse) heading = query ? `Results for “${query}”` : catalogTitle;

  const intro = (
    <div className="max-w-2xl">
      {!hasSpotlight && (
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-fg [overflow-wrap:anywhere]">
          {heading}
        </h1>
      )}
      {!browse && (
        <p className="mb-4 mt-2 max-w-prose text-sm leading-relaxed text-muted">
          Live-action Japanese dramas with cast, episode guides and official
          trailers. Full episodes play on the services we point you to.
        </p>
      )}
      <div className={browse ? 'mt-4' : ''}>
        <SearchForm query={query} />
      </div>
    </div>
  );

  let results = (
    <p className="text-muted">
      {query
        ? 'No J-drama matches that search. Try another title.'
        : 'Nothing on stage here yet. Try another genre.'}
    </p>
  );
  if (shows.length > 0) {
    results = (
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 xl:gap-6">
        {shows.map((show) => (
          <DramaCard key={show.id} show={show} />
        ))}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas text-fg">
      {seo}
      <Header />
      <main className="mx-auto max-w-screen-2xl px-4 pb-20 pt-7 sm:px-6 lg:px-8">
        {hasSpotlight && (
          <>
            <FeaturedBanner
              label="J-drama spotlight"
              ctaLabel="See this drama"
              items={spotlights.map((show) => ({
                id: show.id,
                title: show.name,
                cover: show.poster ?? undefined,
                backdrop: show.backdrop ?? undefined,
                summary: summarize(show.overview),
                meta: metaFor(show),
                href: `/drama/${show.id}`,
              }))}
            />
            <div className="mt-8">{intro}</div>
          </>
        )}
        {!hasSpotlight && <div className="mt-4">{intro}</div>}

        {!browse && (
          <>
            <DramaRow title="Airing this week" shows={airing} />
            <DramaRow title="Trending" shows={trending} />
            <DramaRow title="Highest rated" shows={topRated} />
            {!hasRows && (
              <p className="mt-10 text-muted">
                Nothing on stage right now. Try a search or a genre.
              </p>
            )}
            {genres.length > 0 && (
              <section className={styles.section}>
                <SectionHeading title="Browse by genre" />
                <GenreChips genres={genres} activeId={null} />
              </section>
            )}
          </>
        )}

        {browse && (
          <>
            <div
              id="drama-catalog"
              className="mb-6 mt-10 flex scroll-mt-28 flex-wrap items-end justify-between gap-3"
            >
              <p className="min-w-0 flex-1 text-sm text-muted">
                {query
                  ? `${shows.length} ${
                      shows.length === 1 ? 'drama' : 'dramas'
                    } found`
                  : `Page ${page} of ${totalPages}`}
              </p>
              <Link href="/drama" passHref>
                <a className="inline-flex min-h-[44px] shrink-0 items-center px-2 text-sm font-semibold text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                  Back to featured
                </a>
              </Link>
            </div>
            {genres.length > 0 && !query && (
              <div className="mb-6">
                <GenreChips genres={genres} activeId={genreId} />
              </div>
            )}
            {results}
            {!query && (page > 1 || page < totalPages) && (
              <nav
                aria-label="J-drama catalog pages"
                className="mt-10 flex items-center justify-center gap-3"
              >
                {page > 1 && (
                  <Link href={browseHref(page - 1)} passHref>
                    <a className="inline-flex min-h-[44px] items-center rounded-lg border border-line px-5 py-3 text-sm font-bold text-fg hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                      Previous
                    </a>
                  </Link>
                )}
                <span className="px-2 text-sm text-muted">Page {page}</span>
                {page < totalPages && (
                  <Link href={browseHref(page + 1)} passHref>
                    <a className="inline-flex min-h-[44px] items-center rounded-lg bg-accent px-5 py-3 text-sm font-bold text-accent-ink hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                      More dramas
                    </a>
                  </Link>
                )}
              </nav>
            )}
          </>
        )}

        <TmdbAttribution />
      </main>
      <Footer />
    </div>
  );
};

export default DramaIndex;
