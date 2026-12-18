/**
 * AniList GraphQL endpoint resolution.
 *
 * AniList sits behind Cloudflare, which can block a datacenter egress IP outright
 * (Dec 2026: every request from the Railway asia-southeast1 container got a 403
 * "Sorry, you have been blocked" page, so SSR rails rendered empty). On the
 * server, `ANILIST_RELAY_URL` points at our own relay (services/anilist-relay) in
 * another region; the browser always talks to AniList directly. The relay URL is
 * a server-only env var (no NEXT_PUBLIC_ prefix), so it is never inlined into the
 * client bundle.
 */
export const ANILIST_DIRECT_ENDPOINT = 'https://graphql.anilist.co';

export const ANILIST_ENDPOINT: string =
  typeof window === 'undefined' && process.env.ANILIST_RELAY_URL
    ? process.env.ANILIST_RELAY_URL
    : ANILIST_DIRECT_ENDPOINT;
