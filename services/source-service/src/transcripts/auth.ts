import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

// Access control for the private transcript API (/v1). Keys live in env as
// "name:key" pairs so each person gets their own key and it can be revoked alone:
//   TRANSCRIPT_API_KEYS=dimas:kmt_xxx,illa:kmt_yyy
// No keys configured => the API is off (fails closed).

const MIN_KEY_LENGTH = 24;

const sha = (s: string): Buffer => createHash('sha256').update(s).digest();

export interface Client {
  name: string;
  hash: Buffer;
}

export function parseKeys(raw: string | undefined): Client[] {
  return (raw || '')
    .split(',')
    .map((pair) => {
      const i = pair.indexOf(':');
      return { name: pair.slice(0, i).trim(), key: pair.slice(i + 1).trim(), ok: i > 0 };
    })
    .filter((p) => p.ok && p.name && p.key.length >= MIN_KEY_LENGTH)
    .map((p) => ({ name: p.name, hash: sha(p.key) }));
}

/** Name of the client that owns `key`, or null. Compares hashes in constant time. */
export function identify(clients: Client[], key: string): string | null {
  if (!key) return null;
  const h = sha(key);
  let found: string | null = null;
  for (const c of clients) if (timingSafeEqual(c.hash, h)) found = c.name;
  return found;
}

const num = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};

export function createAuthHook(
  clients: Client[],
  rpm = num(process.env.TRANSCRIPT_RPM, 60)
) {
  const buckets = new Map<string, { tokens: number; last: number }>();

  return async (req: FastifyRequest, reply: FastifyReply): Promise<FastifyReply | void> => {
    reply.header('Cache-Control', 'private, no-store');
    reply.header('X-Robots-Tag', 'noindex');
    if (!clients.length) {
      return reply.code(503).send({ error: 'disabled', message: 'API transcript belum diaktifkan.' });
    }
    // Header only: a key in the query string would end up in access logs.
    const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '')?.[1];
    const header = req.headers['x-api-key'];
    const name = identify(clients, (bearer || (typeof header === 'string' ? header : '')).trim());
    if (!name) {
      return reply.code(401).send({
        error: 'unauthorized',
        message: 'API key salah atau tidak ada. Kirim header: Authorization: Bearer <key>',
      });
    }

    const now = Date.now();
    const b = buckets.get(name) || { tokens: rpm, last: now };
    b.tokens = Math.min(rpm, b.tokens + ((now - b.last) / 60000) * rpm);
    b.last = now;
    buckets.set(name, b);
    if (b.tokens < 1) {
      const retryAfter = Math.ceil(((1 - b.tokens) * 60) / rpm);
      return reply
        .code(429)
        .header('Retry-After', String(retryAfter))
        .send({ error: 'rate_limited', message: `Kebanyakan request, coba lagi ${retryAfter} detik lagi.` });
    }
    b.tokens -= 1;
    req.log.info({ transcriptClient: name }, 'transcript api');
    return undefined;
  };
}
