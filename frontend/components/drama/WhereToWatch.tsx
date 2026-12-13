import type { WatchProvider, WatchProviders } from '@utility/drama';

interface Props {
  providers: WatchProviders | null;
  tmdbUrl: string;
}

const GROUPS: Array<{
  key: 'stream' | 'free' | 'rent' | 'buy';
  label: string;
}> = [
  { key: 'stream', label: 'Stream' },
  { key: 'free', label: 'Free' },
  { key: 'rent', label: 'Rent' },
  { key: 'buy', label: 'Buy' },
];

const ProviderChip: React.FC<{ provider: WatchProvider }> = ({ provider }) => (
  <li className="flex min-h-[44px] items-center gap-2.5 rounded-lg border border-line/60 bg-surface/40 py-1.5 pl-1.5 pr-3">
    {provider.logo ? (
      // eslint-disable-next-line @next/next/no-img-element -- TMDB serves small pre-sized provider logos.
      <img
        src={provider.logo}
        alt={provider.name}
        loading="lazy"
        className="h-8 w-8 shrink-0 rounded-md object-cover"
      />
    ) : (
      <span
        aria-hidden
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-surface-2 text-xs font-bold text-muted"
      >
        {provider.name.slice(0, 1)}
      </span>
    )}
    <span className="text-sm font-semibold text-fg [overflow-wrap:anywhere]">
      {provider.name}
    </span>
  </li>
);

const WhereToWatch: React.FC<Props> = ({ providers, tmdbUrl }) => {
  const groups = providers
    ? GROUPS.filter(({ key }) => providers[key].length > 0)
    : [];

  return (
    <section className="mt-7" aria-labelledby="where-to-watch">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2
          id="where-to-watch"
          className="font-display text-lg font-extrabold tracking-tight text-fg"
        >
          Where to watch
        </h2>
        {providers && (
          <span className="text-sm text-faint">
            Available in {providers.region}
          </span>
        )}
      </div>

      {providers && groups.length > 0 ? (
        <>
          <div className="space-y-4">
            {groups.map(({ key, label }) => (
              <div key={key}>
                <h3 className="mb-2 text-xs font-bold text-faint">{label}</h3>
                <ul className="flex flex-wrap gap-2">
                  {providers[key].map((provider) => (
                    <ProviderChip
                      key={`${key}-${provider.id}`}
                      provider={provider}
                    />
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {providers.link && (
            <a
              href={providers.link}
              target="_blank"
              rel="noreferrer"
              className="mt-4 inline-flex min-h-[44px] items-center rounded-lg bg-accent px-5 py-3 text-sm font-bold text-accent-ink transition [touch-action:manipulation] hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              See all options
            </a>
          )}
        </>
      ) : (
        <p className="max-w-xl text-sm leading-relaxed text-muted">
          No streaming service is listed for this title yet.{' '}
          <a
            href={tmdbUrl}
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-accent underline underline-offset-2"
          >
            Check the TMDB page
          </a>{' '}
          for updates.
        </p>
      )}

      <p className="mt-4 text-xs text-faint">
        Streaming data from{' '}
        <a
          href="https://www.justwatch.com"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          JustWatch
        </a>
      </p>
    </section>
  );
};

export default WhereToWatch;
