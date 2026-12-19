import { useEffect, useRef, useState } from 'react';

// ---------------------------------------------------------------------------
// Browser fallback for AniList data.
//
// Pages fetch AniList in getServerSideProps, but AniList's Cloudflare keeps
// 403-blocking our datacenter egress IPs, and every rail then renders empty.
// A visitor's browser (residential IP, CORS allowed) can almost always reach
// AniList directly, so when the SSR value comes back empty we run the same
// fetch once on mount in the browser and render that instead.
//
// SSR stays the primary path: a non-empty SSR value is returned untouched and
// nothing is fetched. One fetch per `key` (pass the URL / id so a client-side
// navigation that re-runs getServerSideProps and comes back empty again
// refetches); no polling, no retry loop.
// ---------------------------------------------------------------------------

export interface ClientFallbackResult<T> {
  /** The SSR value, or the browser-fetched one once the fallback has run. */
  data: T;
  /** True while the SSR value is empty and the browser fetch is in flight. */
  loading: boolean;
  /** True when `data` came from the browser fetch rather than SSR. */
  fromClient: boolean;
}

interface Settled<T> {
  key: string;
  ok: boolean;
  value: T | undefined;
}

const useClientFallback = <T>(
  ssrValue: T,
  isEmpty: (value: T) => boolean,
  fetcher: () => Promise<T>,
  key = ''
): ClientFallbackResult<T> => {
  const needsFallback = isEmpty(ssrValue);
  const [settled, setSettled] = useState<Settled<T> | null>(null);

  // Always call the latest fetcher without re-triggering the effect when the
  // caller passes a fresh closure every render.
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    if (!needsFallback) return undefined;
    let cancelled = false;
    fetcherRef
      .current()
      .then((value) => {
        if (!cancelled) setSettled({ key, ok: true, value });
      })
      .catch(() => {
        if (!cancelled) setSettled({ key, ok: false, value: undefined });
      });
    return () => {
      cancelled = true;
    };
  }, [needsFallback, key]);

  if (!needsFallback) {
    return { data: ssrValue, loading: false, fromClient: false };
  }
  if (settled && settled.key === key) {
    // A failed browser fetch leaves the (empty) SSR value in place.
    return settled.ok
      ? { data: settled.value as T, loading: false, fromClient: true }
      : { data: ssrValue, loading: false, fromClient: false };
  }
  return { data: ssrValue, loading: true, fromClient: false };
};

export default useClientFallback;
