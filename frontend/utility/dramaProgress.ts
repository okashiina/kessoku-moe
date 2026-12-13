// Watch-progress persistence for drama (TMDB-keyed).
// Mirrors the anime progress model: saves the last-watched season+episode per
// show so the viewer can pick up where they left off.

const KEY = 'kessoku.drama.progress';

interface DramaEntry {
  season: number;
  episode: number;
  updatedAt: number;
}

type ProgressMap = Record<number, DramaEntry>;

const read = (): ProgressMap => {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as ProgressMap) : {};
  } catch {
    return {};
  }
};

const write = (map: ProgressMap): void => {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(map));
  } catch {
    /* quota / blocked */
  }
};

export const saveDramaProgress = (
  tmdbId: number,
  season: number,
  episode: number
): void => {
  if (typeof window === 'undefined' || !tmdbId) return;
  const map = read();
  map[tmdbId] = { season, episode, updatedAt: Date.now() };
  write(map);
};

export const getDramaProgress = (
  tmdbId: number
): { season: number; episode: number } | undefined => {
  const entry = read()[tmdbId];
  return entry ? { season: entry.season, episode: entry.episode } : undefined;
};

export interface DramaContinueEntry {
  tmdbId: number;
  season: number;
  episode: number;
  updatedAt: number;
}

export const getDramaContinueList = (): DramaContinueEntry[] =>
  Object.entries(read())
    .map(([id, entry]) => ({
      tmdbId: Number(id),
      ...entry,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 20);
