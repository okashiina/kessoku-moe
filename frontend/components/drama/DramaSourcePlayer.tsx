import { useEffect, useRef, useState } from 'react';

import HlsPlayer, { type Subtitle } from '@components/watch/HlsPlayer';

import DramaPlayer from './DramaPlayer';

// Prioritises our native HlsPlayer (server-side source resolution) and falls
// back to iframe embeds when sources aren't available.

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

const DramaSourcePlayer = ({ tmdbId, season, episode }: Props) => {
  const [phase, setPhase] = useState<Phase>('loading');
  const [sources, setSources] = useState<Source[]>([]);
  const [subtitles, setSubtitles] = useState<Subtitle[]>([]);
  const [provider, setProvider] = useState('');
  const [qIdx, setQIdx] = useState(0);

  const [attempt, setAttempt] = useState(0);
  const pending = useRef<AbortController | null>(null);

  const switchToEmbed = () => {
    pending.current?.abort();
    setPhase('embed');
  };

  useEffect(() => {
    setPhase('loading');
    setSources([]);
    setSubtitles([]);
    setQIdx(0);

    const controller = new AbortController();
    pending.current = controller;
    // A cold multi-hop lookup can outlast 15s. Skip stays available throughout.
    const timer = setTimeout(() => {
      controller.abort();
      setPhase('embed');
    }, 35000);

    fetch(
      `/api/drama/sources?tmdbId=${tmdbId}&season=${season}&episode=${episode}${
        attempt ? '&retry=1' : ''
      }`,
      // no-store: older responses were cached 10 min with now-dead tokens.
      { signal: controller.signal, cache: 'no-store' }
    )
      .then((r) => r.json() as Promise<SourceResponse>)
      .then((data) => {
        if (controller.signal.aborted) return;
        if (data.mode === 'direct' && data.sources && data.sources.length > 0) {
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
        if (!controller.signal.aborted) setPhase('embed');
      })
      .finally(() => clearTimeout(timer));

    return () => {
      pending.current = null;
      clearTimeout(timer);
      controller.abort();
    };
  }, [tmdbId, season, episode, attempt]);

  // ---- Embed fallback (the common path for most J-dramas) ----
  if (phase === 'embed') {
    return (
      <div className="space-y-2.5">
        <DramaPlayer
          tmdbId={tmdbId}
          season={season}
          episode={episode}
          onRetryDirect={() => setAttempt((n) => n + 1)}
        />
      </div>
    );
  }

  // ---- Loading (brief — 6s max) ----
  if (phase === 'loading') {
    return (
      <div className="space-y-2.5">
        <div className="aspect-w-16 aspect-h-9 w-full overflow-hidden rounded-2xl bg-canvas-2 shadow-card ring-1 ring-line/40">
          <div className="flex flex-col items-center justify-center gap-3 text-center">
            <span className="h-9 w-9 animate-spin rounded-full border-2 border-line border-t-accent" />
            <p className="text-sm text-muted">Finding the best source...</p>
          </div>
        </div>
        <button
          type="button"
          onClick={switchToEmbed}
          className="text-xs font-medium text-faint underline-offset-2 hover:text-fg hover:underline"
        >
          Skip &mdash; use embed servers
        </button>
      </div>
    );
  }

  // ---- Direct (native) player ----
  return (
    <div className="space-y-2.5">
      <HlsPlayer
        sources={sources}
        qIdx={qIdx}
        onQuality={setQIdx}
        provider={provider}
        subtitles={subtitles}
        onUseEmbed={switchToEmbed}
        onUnplayable={switchToEmbed}
      />
      <div className="flex flex-wrap items-center gap-2 text-xs text-faint">
        <span className="bg-aurora/20 rounded-full px-2.5 py-0.5 font-semibold text-accent">
          Kessoku player
        </span>
        <span>playing via {provider}</span>
        <span className="mx-1">&middot;</span>
        <button
          type="button"
          onClick={switchToEmbed}
          className="underline underline-offset-2 hover:text-fg"
        >
          Switch to embed server
        </button>
      </div>
    </div>
  );
};

export default DramaSourcePlayer;
