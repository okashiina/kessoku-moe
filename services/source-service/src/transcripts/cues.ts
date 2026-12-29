// WebVTT -> clean spoken lines, and the output formats the transcript API serves.

export interface Cue {
  start: number; // seconds
  end: number;
  text: string;
}

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', lrm: '', rlm: '',
};

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? all;
    const code = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

function clean(raw: string): string {
  return decode(
    raw
      .replace(/\{\\[^}]*\}/g, '') // leftover ASS tags
      .replace(/<\/?[a-z][^>]*>/gi, '') // <i>, <b>, <v Name>, <c.color>
      .replace(/<\d[\d:.]*>/g, '') // karaoke timestamps
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function seconds(t: string): number {
  return t
    .replace(',', '.')
    .split(':')
    .reduce((acc, part) => acc * 60 + Number(part), 0);
}

const TIMING = /((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3})/;

export function parseVtt(vtt: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of vtt.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const at = lines.findIndex((l) => TIMING.test(l));
    if (at === -1) continue;
    const m = TIMING.exec(lines[at])!;
    const text = clean(lines.slice(at + 1).join('\n'));
    if (text) cues.push({ start: seconds(m[1]), end: seconds(m[2]), text });
  }
  cues.sort((a, b) => a.start - b.start);
  // Styled releases repeat the same line on several layers / frames: keep one.
  const out: Cue[] = [];
  for (const c of cues) {
    const dup = out.slice(-4).find((p) => p.text === c.text && c.start - p.end < 0.5);
    if (dup) dup.end = Math.max(dup.end, c.end);
    else out.push(c);
  }
  return out;
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0');

function stamp(sec: number, msSep: string): string {
  const ms = Math.round(sec * 1000);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor(ms / 60000) % 60;
  return `${pad(h)}:${pad(m)}:${pad(Math.floor(ms / 1000) % 60)}${msSep}${pad(ms % 1000, 3)}`;
}

const clock = (sec: number): string => `${pad(Math.floor(sec / 60))}:${pad(Math.floor(sec) % 60)}`;

export const toVttText = (cues: Cue[]): string =>
  `WEBVTT\n\n${cues.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`).join('\n')}`;

export const toSrt = (cues: Cue[]): string =>
  cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`).join('\n');

export const toText = (cues: Cue[], timestamps = true): string =>
  cues.map((c) => (timestamps ? `[${clock(c.start)}] ${c.text}` : c.text)).join('\n');
