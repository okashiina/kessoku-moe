/**
 * AniList GraphQL endpoint + server-side failover fetch.
 *
 * AniList sits behind Cloudflare, which blocks some datacenter egress IPs outright
 * (403 "Sorry, you have been blocked"). On Railway the egress IP changes between
 * hosts and deploys, so any single path can be blocked on a given day (Dec 2026:
 * first the frontend's IP, then the relay's). On the server, `anilistFetch` tries
 * the path that last worked first and, on a block / rate limit / 5xx / network
 * error, retries once over the other path: direct AniList or our relay
 * (`ANILIST_RELAY_URL`, services/anilist-relay). Two independent egress IPs, each
 * with its own rate-limit bucket. The browser always talks to AniList directly.
 * The relay URL is a server-only env var (no NEXT_PUBLIC_ prefix), so it is never
 * inlined into the client bundle.
 */
export const ANILIST_DIRECT_ENDPOINT = 'https://graphql.anilist.co';

/** Kept for call sites; the server-side path choice happens in anilistFetch. */
export const ANILIST_ENDPOINT = ANILIST_DIRECT_ENDPOINT;

const ATTEMPT_TIMEOUT_MS = 8000;

// 403 = Cloudflare block page, 429 = this IP's rate-limit bucket is spent,
// 5xx = upstream/relay trouble. A 400/404 is a GraphQL error and would fail the
// same way on the other path, so it is returned as-is.
const shouldFailOver = (status: number): boolean =>
  status === 403 || status === 429 || status >= 500;

// Index into the server paths of the one that last succeeded.
let preferred = 0;

// Per-path cooldown. A Cloudflare block (403) lasts hours, and retrying a blocked
// IP on every SSR request keeps it flagged, so a blocked path is skipped for a
// while. When every path is cooling down the fetch fails fast with a 503 and the
// page renders its browser-side fallback (users' own IPs reach AniList fine).
const BLOCK_COOLDOWN_MS = 3 * 60_000;
const RATE_LIMIT_COOLDOWN_MS = 30_000;
const blockedUntil: number[] = [];

const cooldownFor = (res: Response): number => {
  if (res.status === 403) return BLOCK_COOLDOWN_MS;
  if (res.status === 429) {
    const secs = Number(res.headers.get('retry-after'));
    return Number.isFinite(secs) && secs > 0
      ? Math.min(secs * 1000, BLOCK_COOLDOWN_MS)
      : RATE_LIMIT_COOLDOWN_MS;
  }
  return 0;
};

const unavailable = (): Response =>
  new Response(
    JSON.stringify({
      errors: [{ message: 'AniList unreachable from server' }],
    }),
    { status: 503, headers: { 'content-type': 'application/json' } }
  );

const serverPaths = (): string[] => {
  const relay = process.env.ANILIST_RELAY_URL;
  return relay ? [ANILIST_DIRECT_ENDPOINT, relay] : [ANILIST_DIRECT_ENDPOINT];
};

const withTimeout = (init: RequestInit | undefined): RequestInit => {
  if (init?.signal) return init;
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), ATTEMPT_TIMEOUT_MS).unref?.();
  return { ...init, signal: ctrl.signal };
};

/**
 * Drop-in for `fetch(ANILIST_ENDPOINT, init)`. Any other URL, and every call in
 * the browser, is a plain fetch.
 */
export const anilistFetch = async (
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> => {
  const url = typeof input === 'string' ? input : String(input);
  if (typeof window !== 'undefined' || url !== ANILIST_DIRECT_ENDPOINT) {
    return fetch(input, init);
  }

  const paths = serverPaths();
  const now = Date.now();
  const order = paths
    .map((_, i) => (preferred + i) % paths.length)
    .filter((i) => (blockedUntil[i] ?? 0) <= now);
  if (!order.length) return unavailable();
  let lastError: unknown;
  let lastResponse: Response | undefined;

  for (let i = 0; i < order.length; i += 1) {
    const idx = order[i];
    try {
      // eslint-disable-next-line no-await-in-loop
      const res = await fetch(paths[idx], withTimeout(init));
      if (!shouldFailOver(res.status)) {
        preferred = idx;
        blockedUntil[idx] = 0;
        return res;
      }
      const cool = cooldownFor(res);
      if (cool) blockedUntil[idx] = Date.now() + cool;
      if (idx === order[order.length - 1]) return res;
      lastResponse = res;
    } catch (err) {
      lastError = err;
      if (init?.signal?.aborted) throw err;
    }
  }

  if (lastResponse) return lastResponse;
  throw lastError;
};
