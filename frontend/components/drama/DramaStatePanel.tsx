import Link from 'next/link';

export type DramaState = 'unconfigured' | 'unavailable';

const COPY: Record<DramaState, { title: string; body: string }> = {
  unconfigured: {
    title: 'J-drama is not on stage yet',
    body: 'The catalog is not connected on this server, so there is nothing to show. Check back soon.',
  },
  unavailable: {
    title: 'The J-drama catalog is taking a break',
    body: 'The catalog is temporarily unavailable. Try again in a minute.',
  },
};

/** Friendly full-width state for a missing or failing catalog. */
const DramaStatePanel: React.FC<{ state: DramaState; retryHref: string }> = ({
  state,
  retryHref,
}) => (
  <section
    role="status"
    className="mx-auto mt-12 max-w-xl rounded-2xl border border-line bg-surface/40 p-6 text-center sm:p-8"
  >
    <h1 className="font-display text-2xl font-bold text-fg">
      {COPY[state].title}
    </h1>
    <p className="mt-3 text-sm leading-relaxed text-muted">
      {COPY[state].body}
    </p>
    <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
      {state === 'unavailable' && (
        <Link href={retryHref} passHref>
          <a className="inline-flex min-h-[44px] items-center rounded-lg bg-accent px-5 py-3 text-sm font-bold text-accent-ink transition [touch-action:manipulation] hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
            Try again
          </a>
        </Link>
      )}
      <Link href="/home" passHref>
        <a className="inline-flex min-h-[44px] items-center rounded-lg border border-line px-5 py-3 text-sm font-bold text-fg transition [touch-action:manipulation] hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
          Back to home
        </a>
      </Link>
    </div>
  </section>
);

export default DramaStatePanel;
