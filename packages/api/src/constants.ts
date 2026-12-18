// Server-side requests go through our relay when ANILIST_RELAY_URL is set:
// AniList's Cloudflare can block a datacenter egress IP (see
// frontend/utility/anilistEndpoint.ts). Browsers always hit AniList directly.
export const aniListEndpoint: string =
  typeof window === 'undefined' &&
  typeof process !== 'undefined' &&
  process.env.ANILIST_RELAY_URL
    ? process.env.ANILIST_RELAY_URL
    : 'https://graphql.anilist.co';
export const kitsuEndpoint = 'https://kitsu.io/api/graphql';
