import { useEffect, useState } from 'react';

import { GetServerSideProps, InferGetServerSidePropsType } from 'next';
import Link from 'next/link';
import { useRouter } from 'next/router';

import { SearchIcon } from '@heroicons/react/outline';
import { NextSeo } from 'next-seo';

import Footer from '@components/Footer';
import Header from '@components/Header';
import {
  discoverJDrama,
  getPopularJDrama,
  getRecentJDrama,
  hasTmdbKey,
  img,
  searchDrama,
  TmdbShow,
} from '@utility/tmdb';

interface Props {
  popular: TmdbShow[];
  recent: TmdbShow[];
  trending: TmdbShow[];
  searchResults: TmdbShow[];
  query: string;
  page: number;
  totalPages: number;
  unavailable: boolean;
}

export const getServerSideProps: GetServerSideProps<Props> = async ({
  query: params,
}) => {
  if (!hasTmdbKey()) {
    return {
      props: {
        popular: [],
        recent: [],
        trending: [],
        searchResults: [],
        query: '',
        page: 1,
        totalPages: 1,
        unavailable: true,
      },
    };
  }

  const q = typeof params.q === 'string' ? params.q.trim().slice(0, 80) : '';
  const requestedPage = Number(params.page);
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? Math.min(requestedPage, 500)
      : 1;

  try {
    if (q) {
      const data = await searchDrama(q, page);
      const jpResults = data.results.filter(
        (s) => s.origin_country?.includes('JP') || s.original_language === 'ja'
      );
      return {
        props: {
          popular: [],
          recent: [],
          trending: [],
          searchResults: jpResults,
          query: q,
          page: data.page,
          totalPages: data.total_pages,
          unavailable: false,
        },
      };
    }

    const [popularData, recentData, trendingData] = await Promise.all([
      getPopularJDrama(),
      getRecentJDrama(),
      discoverJDrama(),
    ]);

    return {
      props: {
        popular: popularData.results.slice(0, 10),
        recent: recentData.results.slice(0, 10),
        trending: trendingData.results.slice(0, 20),
        searchResults: [],
        query: '',
        page: 1,
        totalPages: 1,
        unavailable: false,
      },
    };
  } catch {
    return {
      props: {
        popular: [],
        recent: [],
        trending: [],
        searchResults: [],
        query: q || '',
        page: 1,
        totalPages: 1,
        unavailable: true,
      },
    };
  }
};

const ShowCard = ({ show }: { show: TmdbShow }) => (
  <Link href={`/drama/${show.id}`} passHref>
    <a className="group min-w-0 rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
      <div className="aspect-w-2 aspect-h-3 relative overflow-hidden rounded-xl bg-surface-2">
        <div>
          <span className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#3a2940] via-[#26202c] to-[#17141c] p-5 text-center font-display text-lg font-bold leading-tight text-fg/70">
            {show.name}
          </span>
          {show.poster_path && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={img(show.poster_path, 'w342')}
              alt=""
              loading="lazy"
              className="relative z-10 h-full w-full object-cover transition duration-300 group-hover:scale-105"
            />
          )}
          {show.vote_average > 0 && (
            <span className="absolute right-2 top-2 z-20 rounded-lg bg-canvas/70 px-1.5 py-0.5 text-xs font-bold text-accent backdrop-blur-sm">
              {show.vote_average.toFixed(1)}
            </span>
          )}
        </div>
      </div>
      <h3 className="mt-3 truncate text-sm font-semibold group-hover:text-accent">
        {show.name}
      </h3>
      <p className="mt-0.5 text-xs text-muted">
        {show.first_air_date?.slice(0, 4) || 'TBA'}
        {show.original_language === 'ja' ? ' · Japanese' : ''}
      </p>
    </a>
  </Link>
);

const SectionHeading = ({
  children,
  href,
}: {
  children: React.ReactNode;
  href?: string;
}) => (
  <div className="mb-4 flex items-end justify-between gap-3">
    <h2 className="font-display text-xl font-bold tracking-tight text-fg">
      {children}
    </h2>
    {href && (
      <Link href={href} passHref>
        <a className="shrink-0 text-sm font-semibold text-accent hover:underline">
          See all
        </a>
      </Link>
    )}
  </div>
);

const DramaIndex = ({
  popular,
  recent,
  trending,
  searchResults,
  query,
  page,
  totalPages,
  unavailable,
}: InferGetServerSidePropsType<typeof getServerSideProps>) => {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState(query);
  const isSearch = Boolean(query);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = searchInput.trim();
    if (trimmed) {
      router.push(`/drama?q=${encodeURIComponent(trimmed)}`);
    }
  };

  useEffect(() => {
    setSearchInput(query);
  }, [query]);

  // Hero spotlight — the highest-rated popular drama with a backdrop
  const hero = popular.find((s) => s.backdrop_path) || trending[0];

  return (
    <div className="min-h-screen bg-canvas text-fg">
      <NextSeo
        title="J-Drama | kessoku moe"
        description="Stream Japanese drama series free on kessoku moe. Browse popular, trending, and new J-drama."
      />
      <Header />

      {/* Hero */}
      {!isSearch && hero && (
        <div className="relative -mt-16 overflow-hidden pt-16">
          <div
            className="absolute inset-0 bg-cover bg-center"
            style={{
              backgroundImage: `url(${img(hero.backdrop_path, 'w1280')})`,
            }}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-canvas via-canvas/70 to-canvas/30" />
          <div className="relative mx-auto flex max-w-screen-2xl flex-col items-start justify-end px-4 pb-10 pt-32 sm:px-6 sm:pb-14 sm:pt-40 lg:px-8">
            <span className="mb-2 rounded-full bg-accent/20 px-3 py-1 text-xs font-bold uppercase tracking-wider text-accent backdrop-blur-sm">
              J-Drama
            </span>
            <h1 className="max-w-2xl font-display text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
              {hero.name}
            </h1>
            <p className="mt-3 max-w-xl text-sm leading-relaxed text-fg/80 line-clamp-3">
              {hero.overview}
            </p>
            <Link href={`/drama/${hero.id}`} passHref>
              <a className="mt-5 inline-flex min-h-[44px] items-center rounded-xl bg-accent px-6 py-3 text-sm font-bold text-accent-ink shadow-glow transition hover:opacity-90 active:scale-95">
                Watch now
              </a>
            </Link>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-screen-2xl px-4 pb-20 pt-7 sm:px-6 lg:px-8">
        {/* Search bar */}
        <form onSubmit={handleSearch} className="mb-8 flex items-center gap-2">
          <div className="relative flex-1">
            <SearchIcon className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-faint" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search J-drama..."
              className="h-12 w-full rounded-xl border border-line/60 bg-surface pl-10 pr-4 text-sm text-fg placeholder-faint outline-none transition focus:border-accent focus:ring-1 focus:ring-accent"
            />
          </div>
          <button
            type="submit"
            className="inline-flex h-12 shrink-0 items-center rounded-xl bg-accent px-5 text-sm font-bold text-accent-ink transition hover:opacity-90 active:scale-95"
          >
            Search
          </button>
          {isSearch && (
            <Link href="/drama" passHref>
              <a className="inline-flex h-12 shrink-0 items-center px-3 text-sm font-semibold text-accent">
                Clear
              </a>
            </Link>
          )}
        </form>

        {unavailable && (
          <div className="rounded-xl border border-line/50 bg-surface/40 p-6 text-center">
            <p className="text-muted">
              Drama catalog unavailable.{' '}
              {!hasTmdbKey ? (
                <span className="text-fg">
                  Set the <code className="text-accent">TMDB_API_KEY</code>{' '}
                  environment variable to enable J-drama browsing.
                </span>
              ) : (
                'Please try again later.'
              )}
            </p>
          </div>
        )}

        {/* Search results */}
        {isSearch && !unavailable && (
          <>
            <h1 className="mb-6 font-display text-2xl font-bold">
              Results for &ldquo;{query}&rdquo;
            </h1>
            {searchResults.length === 0 ? (
              <p className="text-muted">
                No matching J-drama. Try another title.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 xl:gap-6">
                {searchResults.map((show) => (
                  <ShowCard key={show.id} show={show} />
                ))}
              </div>
            )}
            {totalPages > 1 && (
              <nav
                aria-label="Search pages"
                className="mt-10 flex items-center justify-center gap-3"
              >
                {page > 1 && (
                  <Link
                    href={`/drama?q=${encodeURIComponent(query)}&page=${
                      page - 1
                    }`}
                    passHref
                  >
                    <a className="min-h-[44px] rounded-lg border border-line px-5 py-3 text-sm font-bold text-fg hover:border-accent">
                      Previous
                    </a>
                  </Link>
                )}
                <span className="px-2 text-sm text-muted">
                  Page {page} of {totalPages}
                </span>
                {page < totalPages && (
                  <Link
                    href={`/drama?q=${encodeURIComponent(query)}&page=${
                      page + 1
                    }`}
                    passHref
                  >
                    <a className="min-h-[44px] rounded-lg bg-accent px-5 py-3 text-sm font-bold text-canvas hover:opacity-90">
                      Next
                    </a>
                  </Link>
                )}
              </nav>
            )}
          </>
        )}

        {/* Landing sections */}
        {!isSearch && !unavailable && (
          <>
            {popular.length > 0 && (
              <section className="mt-6">
                <SectionHeading>Top Rated</SectionHeading>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 xl:gap-6">
                  {popular.map((show) => (
                    <ShowCard key={show.id} show={show} />
                  ))}
                </div>
              </section>
            )}

            {recent.length > 0 && (
              <section className="mt-12">
                <SectionHeading>New Releases</SectionHeading>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 xl:gap-6">
                  {recent.map((show) => (
                    <ShowCard key={show.id} show={show} />
                  ))}
                </div>
              </section>
            )}

            {trending.length > 0 && (
              <section className="mt-12">
                <SectionHeading>Trending This Week</SectionHeading>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 xl:gap-6">
                  {trending.map((show) => (
                    <ShowCard key={show.id} show={show} />
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        <p className="mt-12 text-xs text-muted">
          Metadata and artwork from{' '}
          <a
            className="underline"
            href="https://www.themoviedb.org/"
            target="_blank"
            rel="noreferrer"
          >
            TMDB
          </a>
          . This product uses the TMDB API but is not endorsed or certified by
          TMDB.
        </p>
      </main>
      <Footer />
    </div>
  );
};

export default DramaIndex;
