import Link from 'next/link';

import type { DramaSummary } from '@utility/drama';

export const dramaMeta = (show: DramaSummary): string =>
  [show.year, show.rating ? `${show.rating}/10` : null]
    .filter(Boolean)
    .join(' · ');

/** Poster tile for the browse and search grid. */
const DramaCard: React.FC<{ show: DramaSummary }> = ({ show }) => (
  <Link href={`/drama/${show.id}`} passHref>
    <a className="group min-w-0 rounded-xl [touch-action:manipulation] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
      <div className="aspect-w-2 aspect-h-3 relative overflow-hidden rounded-xl bg-surface-2">
        <div>
          <span className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#3a2940] via-[#26202c] to-[#17141c] p-5 text-center font-display text-xl font-bold leading-tight text-fg/70 [overflow-wrap:anywhere]">
            {show.name}
          </span>
          {show.poster && (
            // eslint-disable-next-line @next/next/no-img-element -- TMDB serves pre-sized poster images.
            <img
              src={show.poster}
              alt=""
              loading="lazy"
              className="relative z-10 h-full w-full object-cover transition duration-300 group-hover:scale-105"
            />
          )}
        </div>
      </div>
      <h3 className="mt-3 truncate font-semibold group-hover:text-accent">
        {show.name}
      </h3>
      {dramaMeta(show) && (
        <p className="mt-1 text-xs text-muted">{dramaMeta(show)}</p>
      )}
    </a>
  </Link>
);

export default DramaCard;
