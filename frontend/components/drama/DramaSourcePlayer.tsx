import { useCallback, useEffect, useState } from 'react';

import HlsPlayer, { type Subtitle } from '@components/watch/HlsPlayer';

import DramaPlayer from './DramaPlayer';

// Drama source player: prioritises our self-hosted pipeline (server-side
// source resolution → native HlsPlayer) and falls back to the third-party
// iframe embed switcher (DramaPlayer) when our server can't resolve a source
// or the stream can't be decoded. Same pattern as SourcePlayer for anime.

interface Source {
  url: string;
  quality?: string;
  isM3U8?: boolean;
}

interface SourceResponse {
  mode: 'direct' | 'embed';
  provider?: string;
  sources?: Source[];
  subtitles?: Subtitle[];
}

interface Props {
  tmdbId: number;
  season: number;
  episode: number;
}

type Phase = 'loading' | 'direct' | 'embed';

const Frame: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="aspect-w-16 aspect-h-9 w-full overflow-hidden rounded-2xl bg-canvas-2 shadow-card ring-1 ring-line/40">
    {children}
  </div>
);

const DramaSourcePlayer = ({ tmdbId, season, episode }: Props) => {
  const [phase, setPhase] = useState<Phase>('loading');
  const [sources, setSources] = useState<Source[]>([]);
  const [subtitles, setSubtitles] = useState<Subtitle[]>([]);
  const [provider, setProvider] = useState('');
  const [qIdx, setQIdx] = useState(0);
  const [decodeFailed, setDecodeFailed] = useState(false);

  const resolve = useCallback(() => {
    setPhase('loading');
    setSources([]);
    setSubtitles([]);
    setQIdx(0);
    setDecodeFailed(false);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    let superseded = false;

    fetch(
      `/api/drama/sources?tmdbId=${tmdbId}&season=${season}&episode=${episode}`,
      { signal: controller.signal }
    )
      .then((r) => r.json() as Promise<SourceResponse>)
      .then((data) => {
        if (superseded) return;
        if (data.mode === 'direct' && data.sources && data.sources.length > 0) {
          // If the source needs proxying (m3u8 from certain CDNs), route through
          // our /api/drama/stream proxy to handle CORS + playlist rewriting.
          const proxied = data.sources.map((s) => {
            if (s.isM3U8) {
              return {
                ...s,
                url: `/api/drama/stream?url=${encodeURIComponent(s.url)}`,
              };
            }
            return s;
          });
          setSources(proxied);
          setSubtitles(data.subtitles || []);
          setProvider(data.provider || 'kessoku');
          setPhase('direct');
        } else {
          setPhase('embed');
        }
      })
      .catch(() => {
        if (!superseded) setPhase('embed');
      })
      .finally(() => clearTimeout(timer));

    return () => {
      superseded = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [tmdbId, season, episode]);

  useEffect(() => resolve(), [resolve]);

  const hasOurPlayer = sources.length > 0;

  // ---- Embed fallback ----
  if (phase === 'embed') {
    let switchLabel = 'Try Kessoku player';
    if (decodeFailed) switchLabel = 'Retry Kessoku player';
    else if (hasOurPlayer) switchLabel = 'Switch to Kessoku player (HD)';

    const switchHint = decodeFailed
      ? "our player couldn't decode this episode — using an embed server"
      : 'or pick a third-party server below';

    const onSwitch = () => {
      if (decodeFailed || !hasOurPlayer) resolve();
      else setPhase('direct');
    };

    return (
      <div className="space-y-2.5">
        <DramaPlayer tmdbId={tmdbId} season={season} episode={episode} />
        <div className="flex flex-wrap items-center gap-2 text-xs text-faint">
          <button
            type="button"
            onClick={onSwitch}
            className="rounded-full bg-aurora px-3 py-1 font-semibold text-accent-ink shadow-glow transition active:scale-95"
          >
            {switchLabel}
          </button>
          <span>{switchHint}</span>
        </div>
      </div>
    );
  }

  // ---- Loading ----
  if (phase === 'loading') {
    return (
      <div className="space-y-2.5">
        <Frame>
          <div className="flex flex-col items-center justify-center gap-3 text-center">
            <span className="h-9 w-9 animate-spin rounded-full border-2 border-line border-t-accent" />
            <p className="text-sm text-muted">Finding the best source...</p>
            <p className="text-xs text-faint">resolving via Kessoku server</p>
          </div>
        </Frame>
        <button
          type="button"
          onClick={() => setPhase('embed')}
          className="text-xs font-medium text-faint underline-offset-2 hover:text-fg hover:underline"
        >
          Taking too long? Watch on an embed server instead
        </button>
      </div>
    );
  }

  // ---- Direct (our) player ----
  return (
    <div className="space-y-2.5">
      <HlsPlayer
        sources={sources}
        qIdx={qIdx}
        onQuality={setQIdx}
        provider={provider}
        subtitles={subtitles}
        onUseEmbed={() => setPhase('embed')}
        onUnplayable={() => {
          setDecodeFailed(true);
          setPhase('embed');
        }}
      />
      <div className="flex flex-wrap items-center gap-2 text-xs text-faint">
        <span className="bg-aurora/20 rounded-full px-2.5 py-0.5 font-semibold text-accent">
          Kessoku player
        </span>
        <span>playing via {provider}</span>
        <span className="mx-1">·</span>
        <button
          type="button"
          onClick={() => setPhase('embed')}
          className="underline underline-offset-2 hover:text-fg"
        >
          Switch to embed server
        </button>
      </div>
    </div>
  );
};

export default DramaSourcePlayer;
