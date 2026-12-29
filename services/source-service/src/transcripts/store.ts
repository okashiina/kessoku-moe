import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Cue } from './cues.js';

// The transcript database: one JSON file per anime / episode / language. Every
// episode pulled once stays available, even when the provider later dies.

export type Lang = 'en' | 'id';

export interface Transcript {
  anilistId: number;
  episode: number;
  lang: Lang;
  source: string; // where the text came from, e.g. "hianime"
  matchedTitle: string | null; // show title on the source site
  warning: string | null;
  fetchedAt: string;
  cues: Cue[];
}

const DIR = process.env.TRANSCRIPT_DIR || './data/transcripts';

// All three parts are validated numbers / a fixed language, never raw user text.
const fileFor = (id: number, ep: number, lang: Lang): string =>
  join(DIR, String(id), `${ep}.${lang}.json`);

export async function load(id: number, ep: number, lang: Lang): Promise<Transcript | null> {
  try {
    return JSON.parse(await readFile(fileFor(id, ep, lang), 'utf8')) as Transcript;
  } catch {
    return null;
  }
}

export async function save(t: Transcript): Promise<void> {
  const file = fileFor(t.anilistId, t.episode, t.lang);
  await mkdir(join(DIR, String(t.anilistId)), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, JSON.stringify(t));
  await rename(tmp, file); // atomic: a crash never leaves half a transcript
}
