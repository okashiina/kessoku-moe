import type { FastifyInstance, FastifyReply } from 'fastify';
import { createAuthHook, parseKeys } from './auth.js';
import { getAnime, searchAnime, UpstreamError, type Anime } from './anilist.js';
import { toSrt, toText, toVttText } from './cues.js';
import { getMany, getTranscript } from './service.js';
import type { Lang, Transcript } from './store.js';

// Private transcript API, mounted under /v1. Read-only, key required.

const LANGS: Lang[] = ['en', 'id'];
const FORMATS = ['json', 'txt', 'srt', 'vtt', 'brief'] as const;
type Format = (typeof FORMATS)[number];
const MAX_RANGE = 13; // one cour

class BadRequest extends Error {}
class NotFound extends Error {}

function int(v: string | undefined, name: string): number {
  if (!v || !/^\d{1,7}$/.test(v) || Number(v) < 1) throw new BadRequest(`${name} harus angka, minimal 1.`);
  return Number(v);
}

function pick<T extends string>(v: string | undefined, allowed: readonly T[], name: string): T {
  if (!v) return allowed[0];
  if (!allowed.includes(v as T)) throw new BadRequest(`${name} harus salah satu dari: ${allowed.join(', ')}.`);
  return v as T;
}

async function animeOr404(id: number): Promise<Anime> {
  const anime = await getAnime(id);
  if (!anime) throw new NotFound(`Anime dengan id ${id} tidak ada. Cari id-nya lewat /v1/anime?q=judul`);
  return anime;
}

const summary = ({ episodeTitles: _titles, ...rest }: Anime) => rest;

const meta = (anime: Anime, t: Transcript) => ({
  episode: t.episode,
  episodeTitle: anime.episodeTitles[t.episode] ?? null,
  lang: t.lang,
  source: t.source,
  warning: t.warning,
  lines: t.cues.length,
  durationSec: Math.round(t.cues[t.cues.length - 1].end),
});

const heading = (anime: Anime, t: Transcript): string => {
  const name = anime.episodeTitles[t.episode];
  return (
    `# ${anime.title} - Episode ${t.episode}${name ? `: ${name}` : ''} (${t.lang})` +
    `${t.warning ? `\nPERINGATAN: ${t.warning}` : ''}`
  );
};

const BRIEF = `Kamu partner brainstorm untuk channel animasi recap anime (YouTube Shorts, Reels, TikTok).
Baca transcript episode di bawah, lalu kerjakan berurutan dalam Bahasa Indonesia santai:

1. Ringkas episodenya dalam 5 kalimat: siapa mau apa, apa halangannya, gimana akhirnya.
2. Daftar 5 momen terkuat (twist, emosi, lucu, aksi), masing-masing dengan timestamp.
3. Usulkan 5 ide video 45-90 detik. Tiap ide: sudut cerita, hook satu kalimat, momen yang dipakai.
4. Berhenti dan tanya ide mana yang dipilih. Setelah dipilih, tulis script lengkap:
   tabel waktu | narasi | visual animasi | timestamp sumber.

Aturan:
- Tulis ulang dengan kata-kata sendiri. Kutip dialog asli paling banyak 1-2 baris pendek.
- Jangan mengarang kejadian yang tidak ada di transcript. Kalau tidak yakin, tulis [cek].
- Transcript cuma berisi teks subtitle: tidak ada nama pembicara dan aksi tanpa dialog tidak
  tertulis. Tandai bagian yang perlu dicek langsung di episodenya.
- Lirik opening/ending bisa ikut tercatat. Abaikan.`;

const brief = (anime: Anime, body: string): string =>
  `${BRIEF}\n\n## Tentang anime\n${anime.title} (${anime.year ?? '?'}), ${anime.genres.join(', ')}\n` +
  `${anime.synopsis}\n\n## Transcript\n${body}\n`;

function sendText(reply: FastifyReply, body: string, type = 'text/plain'): FastifyReply {
  return reply.type(`${type}; charset=utf-8`).send(body);
}

const GUIDE = {
  name: 'Kessoku Moe Transcript API',
  auth: 'Header: Authorization: Bearer <key>',
  endpoints: {
    'GET /v1/anime?q=judul': 'Cari anime, dapat anilistId.',
    'GET /v1/anime/:id': 'Sinopsis, jumlah episode, judul tiap episode.',
    'GET /v1/anime/:id/episodes/:ep/transcript': 'Transcript penuh satu episode.',
    'GET /v1/anime/:id/transcripts?from=1&to=12': `Beberapa episode sekaligus, maksimal ${MAX_RANGE}.`,
  },
  params: {
    lang: 'en (default, paling lengkap) | id (cuma kalau sumbernya punya subtitle Indonesia)',
    format: 'json (default) | txt | srt | vtt | brief (transcript + instruksi brainstorm, tinggal kasih ke AI)',
    timestamps: '0 untuk txt tanpa timestamp',
  },
};

export async function transcriptRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('onRequest', createAuthHook(parseKeys(process.env.TRANSCRIPT_API_KEYS)));

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof BadRequest) return reply.code(400).send({ error: 'bad_request', message: err.message });
    if (err instanceof NotFound) return reply.code(404).send({ error: 'not_found', message: err.message });
    if (err instanceof UpstreamError) return reply.code(502).send({ error: 'upstream', message: err.message });
    req.log.error(err);
    return reply.code(500).send({ error: 'internal', message: 'Ada error di server.' });
  });

  app.get('/', async () => GUIDE);

  app.get('/anime', async (req) => {
    const q = ((req.query as Record<string, string>).q || '').trim().slice(0, 100);
    if (!q) throw new BadRequest('Isi ?q= dengan judul anime.');
    return { results: (await searchAnime(q)).map(summary) };
  });

  app.get('/anime/:id', async (req) => {
    const anime = await animeOr404(int((req.params as Record<string, string>).id, 'id'));
    const list = Array.from({ length: Math.min(anime.episodes ?? 0, 2000) }, (_, i) => ({
      episode: i + 1,
      title: anime.episodeTitles[i + 1] ?? null,
    }));
    return { ...summary(anime), episodeList: list };
  });

  app.get('/anime/:id/episodes/:ep/transcript', async (req, reply) => {
    const p = req.params as Record<string, string>;
    const q = req.query as Record<string, string>;
    const ep = int(p.ep, 'episode');
    const lang = pick(q.lang, LANGS, 'lang');
    const format: Format = pick(q.format, FORMATS, 'format');
    const anime = await animeOr404(int(p.id, 'id'));
    if (anime.episodes && ep > anime.episodes) {
      throw new NotFound(`${anime.title} baru ada ${anime.episodes} episode.`);
    }
    const t = await getTranscript(anime, ep, lang);
    if (!t) throw new NotFound(`Subtitle ${lang} untuk episode ${ep} belum ketemu.${lang === 'id' ? ' Pakai lang=en, AI bisa langsung nulis script Indonesia dari situ.' : ''}`);

    if (format === 'srt') return sendText(reply, toSrt(t.cues), 'application/x-subrip');
    if (format === 'vtt') return sendText(reply, toVttText(t.cues), 'text/vtt');
    if (format === 'json') return { anime: summary(anime), ...meta(anime, t), cues: t.cues };
    const body = `${heading(anime, t)}\n\n${toText(t.cues, q.timestamps !== '0')}\n`;
    return sendText(reply, format === 'brief' ? brief(anime, body) : body);
  });

  app.get('/anime/:id/transcripts', async (req, reply) => {
    const q = req.query as Record<string, string>;
    const from = int(q.from || '1', 'from');
    const to = int(q.to || String(from), 'to');
    const lang = pick(q.lang, LANGS, 'lang');
    const format = pick(q.format, ['json', 'txt', 'brief'] as const, 'format');
    if (to < from) throw new BadRequest('to harus sama atau lebih besar dari from.');
    if (to - from + 1 > MAX_RANGE) throw new BadRequest(`Maksimal ${MAX_RANGE} episode sekali ambil.`);
    const anime = await animeOr404(int((req.params as Record<string, string>).id, 'id'));
    const last = Math.min(to, anime.episodes || to);
    if (from > last) throw new NotFound(`${anime.title} baru ada ${anime.episodes} episode.`);

    const eps = Array.from({ length: last - from + 1 }, (_, i) => from + i);
    const got = await getMany(anime, eps, lang);
    const found = got.filter((t): t is Transcript => t !== null);
    const missing = eps.filter((_, i) => !got[i]);
    if (!found.length) throw new NotFound(`Subtitle ${lang} untuk episode ${from}-${last} belum ketemu.`);

    if (format === 'json') {
      return {
        anime: summary(anime),
        missing,
        episodes: found.map((t) => ({ ...meta(anime, t), cues: t.cues })),
      };
    }
    const body =
      found.map((t) => `${heading(anime, t)}\n\n${toText(t.cues, q.timestamps !== '0')}`).join('\n\n') +
      (missing.length ? `\n\n(Tidak ketemu: episode ${missing.join(', ')})` : '');
    return sendText(reply, format === 'brief' ? brief(anime, body) : `${body}\n`);
  });
}
