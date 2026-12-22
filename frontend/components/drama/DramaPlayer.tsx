import { useEffect, useRef, useState } from 'react';

import {
  dramaEmbedProviders,
  getDramaProvider,
  rememberDramaProvider,
  rememberedDramaProvider,
} from '@utility/dramaEmbedProviders';

const LOAD_TIMEOUT_MS = 11000;
const PROVIDER_KEY = 'kessoku.drama.provider';

interface Props {
  tmdbId: number;
  season: number;
  episode: number;
  onRetryDirect: () => void;
}

const DramaPlayer = ({ tmdbId, season, episode, onRetryDirect }: Props) => {
  const [provider, setProviderState] = useState(() => {
    if (typeof window === 'undefined') return dramaEmbedProviders[0].id;
    try {
      const saved = window.localStorage.getItem(PROVIDER_KEY);
      if (saved && getDramaProvider(saved).id === saved) return saved;
    } catch {
      /* ignore */
    }
    return dramaEmbedProviders[0].id;
  });

  const persistProvider = (id: string) => {
    setProviderState(id);
    try {
      window.localStorage.setItem(PROVIDER_KEY, id);
    } catch {
      /* ignore */
    }
  };

  const userPickedRef = useRef(false);
  const attemptsRef = useRef(0);

  useEffect(() => {
    userPickedRef.current = false;
    const remembered = rememberedDramaProvider(tmdbId);
    if (remembered && remembered !== provider) persistProvider(remembered);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tmdbId]);

  useEffect(() => {
    attemptsRef.current = 0;
  }, [tmdbId, season, episode]);

  const src = getDramaProvider(provider).build(tmdbId, season, episode);

  // Cross-origin error pages also fire onLoad. Keep recovery available.
  const fallback = getDramaProvider(
    provider === 'embedwave' ? 'vidlink' : 'embedwave'
  );

  const [stalled, setStalled] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  const advanceProvider = () => {
    const idx = dramaEmbedProviders.findIndex((p) => p.id === provider);
    const next =
      dramaEmbedProviders[(idx + 1) % dramaEmbedProviders.length] ??
      dramaEmbedProviders[0];
    persistProvider(next.id);
  };

  const pickProvider = (id: string) => {
    userPickedRef.current = true;
    attemptsRef.current = 0;
    setStalled(false);
    persistProvider(id);
  };

  const tryAnother = () => {
    userPickedRef.current = true;
    setStalled(false);
    advanceProvider();
  };

  useEffect(() => {
    setStalled(false);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      if (
        !userPickedRef.current &&
        attemptsRef.current < dramaEmbedProviders.length - 1
      ) {
        attemptsRef.current += 1;
        advanceProvider();
      } else {
        setStalled(true);
      }
    }, LOAD_TIMEOUT_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);

  const handleLoad = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setStalled(false);
    rememberDramaProvider(tmdbId, provider);
  };

  return (
    <div className="space-y-2.5">
      <div className="aspect-w-16 aspect-h-9 relative w-full overflow-hidden rounded-2xl bg-canvas-2 shadow-card ring-1 ring-line/40">
        <iframe
          key={src}
          src={src}
          title="Drama video player"
          className="border-0"
          allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
          allowFullScreen
          referrerPolicy="no-referrer"
          onLoad={handleLoad}
        />

        {stalled && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-canvas/80 px-6 text-center backdrop-blur-sm">
            <p className="max-w-xs text-sm text-muted">
              <span className="font-semibold text-fg">
                {getDramaProvider(provider).name}
              </span>{' '}
              is slow or blocked. Try another server.
            </p>
            <button
              type="button"
              onClick={tryAnother}
              className="rounded-lg bg-aurora px-4 py-2 text-sm font-semibold text-accent-ink shadow-glow transition active:scale-95"
            >
              Try another server
            </button>
          </div>
        )}
      </div>

      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label="Video server"
      >
        <span className="mr-0.5 text-xs font-medium uppercase tracking-wide text-faint">
          Server
        </span>
        <button
          type="button"
          onClick={onRetryDirect}
          className="rounded-full border border-line/70 bg-surface px-3 py-1 text-xs font-medium text-fg hover:bg-surface-2"
        >
          Kessoku
        </button>
        {dramaEmbedProviders.map((p) => {
          const active = p.id === provider;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => pickProvider(p.id)}
              aria-pressed={active}
              className={`rounded-full px-3 py-1 text-xs font-medium transition duration-150 active:scale-95 ${
                active
                  ? 'bg-aurora text-accent-ink shadow-glow'
                  : 'border border-line/70 bg-surface text-muted hover:bg-surface-2 hover:text-fg'
              }`}
            >
              {p.name}
            </button>
          );
        })}
      </div>

      <p className="text-xs text-faint">
        Not playing?{' '}
        <button
          type="button"
          className="font-medium text-fg underline underline-offset-2"
          onClick={() => pickProvider(fallback.id)}
        >
          Try {fallback.name}
        </button>
      </p>
    </div>
  );
};

export default DramaPlayer;
