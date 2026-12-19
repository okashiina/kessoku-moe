import { GetServerSideProps, InferGetServerSidePropsType } from 'next';
import Image from 'next/image';
import Link from 'next/link';

import { NextSeo } from 'next-seo';

import Header from '@components/Header';
import MangaBookmarkButton from '@components/manga/BookmarkButton';
import ChapterList, { ChapterLite } from '@components/manga/ChapterList';
import MangaNotifyBell from '@components/manga/NotifyBell';
import MangaRatingSelect from '@components/manga/RatingSelect';
import SeriesCatchUp from '@components/manga/SeriesCatchUp';
import MangaStatusSelect from '@components/manga/StatusSelect';
import progressBar from '@components/Progress';
import useClientFallback from '@hooks/useClientFallback';
import { isAniListNotFound } from '@utility/anilist';
import {
  fetchMangaDetailStrict,
  MangaDetail,
  mangaSearchTitles,
  originLabel,
  defaultWebtoon,
} from '@utility/manga';
import { encodeRef } from '@utility/mangaRef';
import { nsfwFromCookie } from '@utility/nsfw';
import { getMadaraChapters, searchMadara } from '@utility/server/madara';
import {
  chapterGroupName,
  getChapterFeed,
  MdChapter,
  resolveByAniList,
} from '@utility/server/mangadex';
import { getWeebChapters, searchWeeb } from '@utility/server/weebcentral';
import { cached } from '@utility/ssrCache';

const stripHtml = (s: string | null): string =>
  s
    ? s
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, '')
        .trim()
    : '';

const chapterNum = (raw: string | null): number => {
  if (!raw) return 0;
  const n = parseFloat(raw);
  return Number.isFinite(n) ? n : 0;
};

const FETCH_LANGS = ['id', 'en', 'ja'];

// One chapter per (lang, number) from the MangaDex feed, preferring the version
// with the most pages, bucketed by language. Ids are encoded as provider refs.
const groupByLang = (chapters: MdChapter[]): Record<string, ChapterLite[]> => {
  const byLang: Record<string, Map<number, ChapterLite>> = {};
  chapters
    .filter((c) => !c.attributes.externalUrl)
    .forEach((c) => {
      const lang = c.attributes.translatedLanguage;
      const n = chapterNum(c.attributes.chapter);
      const lite: ChapterLite = {
        id: encodeRef({ provider: 'md', chapterId: c.id }),
        chapterNum: n,
        label: c.attributes.chapter ? `Ch. ${c.attributes.chapter}` : 'Oneshot',
        title: c.attributes.title || null,
        group: chapterGroupName(c),
        pages: c.attributes.pages ?? 0,
        volume: c.attributes.volume ?? null,
      };
      if (!byLang[lang]) byLang[lang] = new Map();
      const prev = byLang[lang].get(n);
      if (!prev || lite.pages > prev.pages) byLang[lang].set(n, lite);
    });
  return Object.fromEntries(
    Object.entries(byLang).map(([lang, map]) => [
      lang,
      Array.from(map.values()),
    ])
  );
};

interface DetailProps {
  detail: MangaDetail | null;
  chaptersByLang: Record<string, ChapterLite[]>;
  languages: string[];
  defaultLang: string;
  notFoundSource: boolean;
  /**
   * Set (with detail=null) when SSR could not reach AniList: the browser fetches
   * the series metadata itself. Chapter sources are looked up server-side from the
   * AniList titles, so they are unavailable until a reload reaches AniList.
   */
  fallbackId: number | null;
}

export const getServerSideProps: GetServerSideProps<DetailProps> = async ({
  params,
  req,
}) => {
  const id = Number(params?.id);
  if (!Number.isFinite(id)) return { notFound: true };
  const nsfw = nsfwFromCookie(req.headers.cookie);

  let detail: MangaDetail | null;
  try {
    detail = await cached(`md:detail:${id}`, 30 * 60_000, () =>
      fetchMangaDetailStrict(id)
    );
  } catch (err) {
    // AniList says there is no such manga: a real 404.
    if (isAniListNotFound(err)) return { notFound: true };
    // AniList unreachable from here right now (Cloudflare 403 on our datacenter
    // IP): render the page and let the visitor's browser fetch the metadata.
    return {
      props: {
        detail: null,
        chaptersByLang: {},
        languages: [],
        defaultLang: 'en',
        notFoundSource: true,
        fallbackId: id,
      },
    };
  }
  if (!detail) return { notFound: true };

  const titles = mangaSearchTitles(detail);
  const langs = Array.from(
    new Set([...FETCH_LANGS, (detail.countryOfOrigin || '').toLowerCase()])
  ).filter(Boolean);

  // Cap any single provider so one slow source can't hang the whole page (worst
  // case was ~30s). Returns null on timeout, same as a failed lookup.
  const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T | null> =>
    Promise.race([
      p,
      new Promise<null>((resolve) => {
        setTimeout(() => resolve(null), ms);
      }),
    ]);

  const resolveMd = async (): Promise<Record<string, ChapterLite[]> | null> => {
    try {
      return await cached(
        `md:ch:${id}:${langs.join(',')}:${nsfw}`,
        10 * 60_000,
        async () => {
          const md = await resolveByAniList(id, titles, nsfw);
          if (!md) return null;
          return groupByLang(await getChapterFeed(md.id, langs, nsfw));
        }
      );
    } catch {
      return null;
    }
  };

  const resolveWeeb = async (): Promise<ChapterLite[] | null> => {
    try {
      const series = await searchWeeb(titles[0] ?? '', titles);
      if (!series) return null;
      const chs = await getWeebChapters(series.id);
      if (!chs.length) return null;
      return chs.map<ChapterLite>((c) => ({
        id: encodeRef({
          provider: 'wc',
          weebSeriesId: series.id,
          chapterId: c.id,
        }),
        chapterNum: c.num,
        label: c.label,
        title: null,
        group: 'Weeb Central',
        pages: 0,
        volume: null,
      }));
    } catch {
      return null;
    }
  };

  const resolveMadara = async (): Promise<ChapterLite[] | null> => {
    try {
      const series = await searchMadara(titles[0] ?? '', titles);
      if (!series) return null;
      const chs = await getMadaraChapters(series.slug);
      if (!chs.length) return null;
      return chs.map<ChapterLite>((c) => ({
        id: encodeRef({
          provider: 'mh',
          madaraSlug: series.slug,
          chapterId: c.slug,
        }),
        chapterNum: c.num,
        label: c.label,
        title: null,
        group: 'manhwatop',
        pages: 0,
        volume: null,
      }));
    } catch {
      return null;
    }
  };

  // MangaDex is the primary + cached source. Scraped English fallbacks (Weeb /
  // manhwatop) are slow and Cloudflare-gated, so we only pay them when MD English
  // is thin — not merely "non-empty". Old gate was `en|id.length > 0`, which left
  // official-WEBTOON manhwa stuck at 1–2 MD uploads (e.g. I'm Not a Soccer Genius)
  // while Weeb/Madara had the rest. Well-covered MD titles (HxH, etc.) still skip.
  const mdChapters = await withTimeout(resolveMd(), 12000);
  const mdEnCount = mdChapters?.en?.length ?? 0;
  // Absolute floor: a handful of EN uploads almost always means incomplete feed.
  // Relative: if AniList knows ~N chapters and MD has < half, gap-fill.
  const mdEnThin = (enCount: number): boolean => {
    if (enCount === 0) return true;
    if (enCount < 8) return true;
    const expected = detail.chapters;
    if (
      expected != null &&
      expected > 0 &&
      enCount < Math.ceil(expected * 0.5)
    ) {
      return true;
    }
    return false;
  };

  const weeb = mdEnThin(mdEnCount)
    ? await withTimeout(resolveWeeb(), 8000)
    : null;

  // Estimate unique EN chapter count after Weeb merge without building the map twice.
  const enAfterWeeb = (() => {
    if (!weeb?.length) return mdEnCount;
    const nums = new Set((mdChapters?.en ?? []).map((c) => c.chapterNum));
    weeb.forEach((c) => nums.add(c.chapterNum));
    return nums.size;
  })();

  // manhwatop is the slowest path (residential relay). Still only when English
  // remains thin after MD + Weeb — covers licensed BL/adult MD lacks entirely,
  // and thin manhwa Weeb didn't match.
  const madara = mdEnThin(enAfterWeeb)
    ? await withTimeout(resolveMadara(), 10000)
    : null;

  const chaptersByLang: Record<string, ChapterLite[]> = {
    ...(mdChapters ?? {}),
  };

  // Merge English-only providers into gaps. Priority md > wc > mh: first provider
  // that has a given chapter number wins (keeps MD page counts when present).
  const enExtra = [...(weeb ?? []), ...(madara ?? [])];
  if (enExtra.length) {
    const byNum = new Map<number, ChapterLite>();
    (chaptersByLang.en ?? []).forEach((c) => byNum.set(c.chapterNum, c));
    enExtra.forEach((c) => {
      if (!byNum.has(c.chapterNum)) byNum.set(c.chapterNum, c);
    });
    chaptersByLang.en = Array.from(byNum.values()).sort(
      (a, b) => a.chapterNum - b.chapterNum
    );
  }

  const notFoundSource = Object.keys(chaptersByLang).length === 0;

  const available = Object.keys(chaptersByLang).sort(
    (a, b) =>
      (chaptersByLang[b]?.length ?? 0) - (chaptersByLang[a]?.length ?? 0)
  );
  const priority = ['id', 'en', 'ja'];
  const languages = [
    ...priority.filter((l) => available.includes(l)),
    ...available.filter((l) => !priority.includes(l)),
  ];
  const defaultLang = languages.find((l) => l === 'id') ?? languages[0] ?? 'en';

  return {
    props: {
      detail,
      chaptersByLang,
      languages,
      defaultLang,
      notFoundSource,
      fallbackId: null,
    },
  };
};

interface DetailViewProps {
  detail: MangaDetail;
  chaptersByLang: Record<string, ChapterLite[]>;
  languages: string[];
  defaultLang: string;
  notFoundSource: boolean;
  /** Metadata came from the browser; chapter sources need a server round-trip. */
  chaptersUnavailable?: boolean;
}

const MangaDetailView = ({
  detail,
  chaptersByLang,
  languages,
  defaultLang,
  notFoundSource,
  chaptersUnavailable = false,
}: DetailViewProps) => {
  const title =
    detail.title.english ||
    detail.title.romaji ||
    detail.title.native ||
    'Untitled';
  const cover = detail.coverImage.large || detail.coverImage.medium;
  const desc = stripHtml(detail.description);
  const webtoon = defaultWebtoon(detail.countryOfOrigin);
  let emptyChaptersNote =
    'No chapters are available in these languages right now.';
  if (chaptersUnavailable) {
    emptyChaptersNote =
      'The chapter sources could not be reached just now. Reload the page in a moment to try again.';
  } else if (notFoundSource) {
    emptyChaptersNote = "We couldn't match this title to a chapter source yet.";
  }

  return (
    <>
      <NextSeo
        title={`${title} | kessoku moe`}
        description={desc.slice(0, 160)}
      />
      <Header />

      <main className="bg-canvas pb-20">
        {/* Banner */}
        <div className="relative isolate h-44 w-full overflow-hidden sm:h-64 lg:h-80">
          {detail.bannerImage ? (
            <Image
              alt=""
              src={detail.bannerImage}
              layout="fill"
              objectFit="cover"
              objectPosition="center"
              priority
            />
          ) : (
            <div className="h-full w-full bg-surface" />
          )}
          <div className="via-[#17141c]/55 absolute inset-0 bg-gradient-to-t from-[#17141c] to-transparent" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#17141c] via-[#17141c]/70 to-transparent" />
        </div>

        <div className="mx-auto -mt-20 w-full max-w-screen-xl px-4 sm:-mt-24 sm:px-6 lg:px-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
            {/* Cover (inline aspect-ratio: the core aspectRatio plugin is off, so
                aspect-[2/3] would collapse to 0 height) */}
            <div
              style={{ aspectRatio: '2 / 3' }}
              className="relative w-32 shrink-0 overflow-hidden rounded-lg bg-surface ring-1 ring-[#463b49] sm:w-44"
            >
              {cover && (
                <Image
                  alt={title}
                  src={cover}
                  layout="fill"
                  objectFit="cover"
                />
              )}
            </div>

            <div className="min-w-0 flex-1 pb-1">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="rounded-[5px] bg-accent px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent-ink">
                  {originLabel(detail.countryOfOrigin)}
                </span>
                {detail.status && (
                  <span className="rounded-[5px] border border-[#463b49] px-2.5 py-0.5 text-xs font-medium capitalize text-muted">
                    {detail.status.toLowerCase().replace(/_/g, ' ')}
                  </span>
                )}
                {detail.meanScore && (
                  <span className="rounded-[5px] border border-[#463b49] px-2.5 py-0.5 text-xs font-medium text-muted">
                    {detail.meanScore}%
                  </span>
                )}
                {detail.isAdult && (
                  <span className="rounded-[5px] border border-accent/50 bg-accent/10 px-2.5 py-0.5 text-xs font-bold text-accent">
                    18+
                  </span>
                )}
                {webtoon && (
                  <span className="rounded-[5px] border border-[#463b49] px-2.5 py-0.5 text-xs font-medium text-muted">
                    Webtoon
                  </span>
                )}
              </div>
              <h1 className="font-display text-[clamp(28px,5vw,48px)] font-extrabold leading-[1.1] tracking-[-0.05em] text-fg">
                {title}
              </h1>
              {detail.title.native && (
                <p className="mt-1 text-sm text-muted">{detail.title.native}</p>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <MangaBookmarkButton
                  id={detail.id}
                  title={title}
                  cover={cover}
                  country={detail.countryOfOrigin}
                />
                <MangaNotifyBell mangaId={detail.id} title={title} />
              </div>
              {/* Local reading status + score shelf. Rate is first so its wider
                  1-10 popover opens from the left margin and never clips the
                  right edge at 360px (mobile-pwa-audit). flex-wrap keeps it tidy. */}
              <div className="mt-3 flex flex-wrap gap-3">
                <MangaRatingSelect
                  id={detail.id}
                  title={title}
                  cover={cover}
                  country={detail.countryOfOrigin}
                />
                <MangaStatusSelect
                  id={detail.id}
                  title={title}
                  cover={cover}
                  country={detail.countryOfOrigin}
                />
              </div>
              {Number.isFinite(detail.id) && detail.id > 0 && (
                <SeriesCatchUp anilistId={detail.id} title={title} />
              )}
            </div>
          </div>

          {/* Genres */}
          {detail.genres && detail.genres.length > 0 && (
            <div className="mt-6 flex flex-wrap gap-2">
              {detail.genres.map((g) => (
                <Link
                  key={g}
                  href={`/manga?genre=${encodeURIComponent(g)}`}
                  passHref
                >
                  <a className="inline-flex min-h-[44px] items-center rounded-[5px] border border-[#66516a] px-3.5 text-sm font-medium text-muted transition duration-200 hover:text-fg">
                    {g}
                  </a>
                </Link>
              ))}
            </div>
          )}

          {/* Description */}
          {desc && (
            <p className="mt-6 max-w-3xl whitespace-pre-line text-sm leading-relaxed text-muted">
              {desc}
            </p>
          )}

          {/* Chapters */}
          <div className="mt-10">
            <h2 className="mb-4 font-display text-xl font-extrabold tracking-tight text-fg sm:text-2xl">
              Chapters
            </h2>

            {languages.length > 0 ? (
              <ChapterList
                anilistId={detail.id}
                chaptersByLang={chaptersByLang}
                languages={languages}
                defaultLang={defaultLang}
                title={title}
                cover={cover}
              />
            ) : (
              <div className="border-t border-[#463b49] py-10 text-center">
                <h3 className="font-display text-xl font-extrabold tracking-tight text-fg sm:text-2xl">
                  No readable chapters found
                </h3>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted">
                  {emptyChaptersNote}
                </p>
              </div>
            )}

            <p className="mt-4 text-xs text-muted">
              Chapters via MangaDex, Weeb Central, and the scanlation groups
              credited above. Metadata via AniList.
            </p>
          </div>
        </div>
      </main>
    </>
  );
};

// SSR could not reach AniList: fetch the series metadata in the browser instead.
const MangaDetailClientFallback: React.FC<{ id: number }> = ({ id }) => {
  const { data: detail, loading } = useClientFallback<MangaDetail | null>(
    null,
    (d) => d === null,
    () => fetchMangaDetailStrict(id),
    String(id)
  );

  if (detail) {
    return (
      <MangaDetailView
        detail={detail}
        chaptersByLang={{}}
        languages={[]}
        defaultLang="en"
        notFoundSource
        chaptersUnavailable
      />
    );
  }

  return (
    <>
      <NextSeo title="Manga | kessoku moe" />
      <Header />
      <main className="bg-canvas pb-20">
        <div className="mx-auto w-full max-w-screen-xl px-4 py-24 text-center sm:px-6 lg:px-8">
          <h1 className="font-display text-xl font-extrabold tracking-tight text-fg sm:text-2xl">
            {loading ? 'Loading manga…' : 'Could not load this manga'}
          </h1>
          <p className="mt-2 text-sm text-muted">
            {loading
              ? 'Fetching the details from AniList.'
              : 'AniList did not answer. Reload the page to try again.'}
          </p>
        </div>
      </main>
    </>
  );
};

const MangaDetailPage = ({
  detail,
  chaptersByLang,
  languages,
  defaultLang,
  notFoundSource,
  fallbackId,
}: InferGetServerSidePropsType<typeof getServerSideProps>) => {
  progressBar.finish();
  if (detail) {
    return (
      <MangaDetailView
        detail={detail}
        chaptersByLang={chaptersByLang}
        languages={languages}
        defaultLang={defaultLang}
        notFoundSource={notFoundSource}
      />
    );
  }
  if (fallbackId !== null) return <MangaDetailClientFallback id={fallbackId} />;
  return null;
};

export default MangaDetailPage;
