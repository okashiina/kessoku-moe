import { useState } from 'react';

import type { DramaVideo } from '@utility/drama';

interface Props {
  title: string;
  videos: DramaVideo[];
}

/**
 * Official YouTube trailers and clips that TMDB lists for the title.
 * Nothing else is ever embedded here.
 */
const DramaPlayer: React.FC<Props> = ({ title, videos }) => {
  const [selected, setSelected] = useState(0);
  const video = videos[Math.min(selected, videos.length - 1)];
  if (!video) return null;

  return (
    <div className="space-y-2.5">
      <div className="aspect-w-16 aspect-h-9 relative w-full overflow-hidden rounded-2xl bg-canvas-2 shadow-card ring-1 ring-line/40">
        <iframe
          key={video.key}
          src={`https://www.youtube-nocookie.com/embed/${video.key}?rel=0`}
          title={`${title}, ${video.name}`}
          className="border-0"
          allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      {videos.length > 1 && (
        <div
          className="flex flex-wrap items-center gap-1.5 text-xs text-faint"
          role="group"
          aria-label="Choose a video"
        >
          {videos.map((item, index) => {
            const active = index === selected;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setSelected(index)}
                aria-pressed={active}
                className={`inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-full px-3 font-semibold transition [touch-action:manipulation] focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent ${
                  active
                    ? 'bg-aurora text-accent-ink shadow-glow'
                    : 'border border-line/60 text-muted hover:text-fg'
                }`}
              >
                <span className="truncate">{item.name}</span>
                {item.official && (
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      active
                        ? 'bg-canvas/20 text-accent-ink'
                        : 'bg-surface-2 text-accent'
                    }`}
                  >
                    Official
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      <p className="text-xs text-faint">
        Official clips and trailers, hosted by YouTube. Full episodes are on the
        services under Where to watch.
      </p>
    </div>
  );
};

export default DramaPlayer;
