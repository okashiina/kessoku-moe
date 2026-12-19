// AniList sits behind Cloudflare, which blocks some datacenter egress IPs, and
// Railway's egress IP changes between hosts/deploys. On the server, aniListFetch
// tries the path that last worked first and, on 403 / 429 / 5xx / network error,
// retries once over the other one: direct, or our relay (ANILIST_RELAY_URL,
// services/anilist-relay). Mirrors frontend/utility/anilistEndpoint.ts. Browsers
// always hit AniList directly.
export const aniListEndpoint = 'https://graphql.anilist.co';

let preferredPath = 0;

const timeoutSignal = (ms: number): AbortSignal => {
  const ctrl = new AbortController();
  setTimeout(() => ctrl.abort(), ms).unref?.();
  return ctrl.signal;
};

export const aniListFetch = async (
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> => {
  const relay =
    typeof window === 'undefined' && typeof process !== 'undefined'
      ? process.env.ANILIST_RELAY_URL
      : undefined;
  if (!relay || String(input) !== aniListEndpoint) return fetch(input, init);

  const paths = [aniListEndpoint, relay];
  const order = [preferredPath, 1 - preferredPath];
  const failOver = (status: number) =>
    status === 403 || status === 429 || status >= 500;
  let lastError: unknown;
  let lastResponse: Response | undefined;
  for (let i = 0; i < order.length; i += 1) {
    const idx = order[i];
    try {
      // eslint-disable-next-line no-await-in-loop
      const res = await fetch(paths[idx], {
        ...init,
        signal: init?.signal ?? timeoutSignal(8000),
      });
      if (!failOver(res.status)) {
        preferredPath = idx;
        return res;
      }
      lastResponse = res;
    } catch (err) {
      lastError = err;
      if (init?.signal?.aborted) throw err;
    }
  }
  if (lastResponse) return lastResponse;
  throw lastError;
};
export const kitsuEndpoint = 'https://kitsu.io/api/graphql';
