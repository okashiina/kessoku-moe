// DramaCool stream extraction — searches dramacool.bg by title, finds the
// matching drama, grabs episode server URLs, and decrypts the AsianLoad
// encrypt-ajax response to get direct m3u8/mp4 stream URLs.
//
// Server-side only (uses cheerio + crypto-js). Called from /api/drama/sources.

import * as cheerio from 'cheerio';
import CryptoJS from 'crypto-js';

const BASE_URL = 'https://dramacool.bg';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const ASIANLOAD_KEY = CryptoJS.enc.Utf8.parse(
  '93422192433952489752342908585752'
);
const ASIANLOAD_IV = CryptoJS.enc.Utf8.parse('9262859232435825');

interface DramaCoolResult {
  url: string;
  quality: string;
  isM3U8: boolean;
}

async function dcFetch(url: string): Promise<string> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 8000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA },
      signal: ac.signal,
    });
    clearTimeout(t);
    if (!res.ok) return '';
    return await res.text();
  } catch {
    clearTimeout(t);
    return '';
  }
}

async function dcFetchJson(
  url: string,
  headers: Record<string, string> = {}
): Promise<unknown> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 8000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, ...headers },
      signal: ac.signal,
    });
    clearTimeout(t);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    clearTimeout(t);
    return null;
  }
}

// Step 1: search DramaCool for the title
async function searchDrama(
  query: string
): Promise<{ id: string; title: string }[]> {
  const sanitized = query.replace(/[\W_]+/g, '+');
  const html = await dcFetch(
    `${BASE_URL}/search?type=drama&keyword=${sanitized}`
  );
  if (!html) return [];

  const $ = cheerio.load(html);
  const results: { id: string; title: string }[] = [];

  $('div.block > div.tab-content > ul.list-episode-item > li').each((_, el) => {
    const href = $(el).find('a').attr('href') || '';
    const title = $(el).find('a > h3').text().trim();
    const id = href.split(`${BASE_URL}/`)[1] || href.replace(/^\//, '');
    if (id && title) results.push({ id, title });
  });

  return results;
}

// Step 2: get episode list from drama page
async function getEpisodes(
  dramaId: string
): Promise<{ id: string; episode: number }[]> {
  const html = await dcFetch(`${BASE_URL}/${dramaId}`);
  if (!html) return [];

  const $ = cheerio.load(html);
  const episodes: { id: string; episode: number }[] = [];

  $('div.content-left > div.block-tab > div > div > ul > li').each((_, el) => {
    const href = $(el).find('a').attr('href') || '';
    const id = href.split(`${BASE_URL}/`)[1] || href.replace(/^\//, '');
    const epNum = parseFloat(href.split('-episode-').pop() || '0');
    if (id) episodes.push({ id, episode: epNum });
  });

  episodes.reverse();
  return episodes;
}

// Step 3: get embed servers for an episode
async function getServers(
  episodeId: string
): Promise<{ name: string; url: string }[]> {
  const html = await dcFetch(`${BASE_URL}/${episodeId}`);
  if (!html) return [];

  const $ = cheerio.load(html);
  const standardSrc =
    $('div.anime_muti_link > ul > li.standard').attr('data-video') || '';
  if (!standardSrc) return [];

  const serverUrl = standardSrc.startsWith('//')
    ? `https:${standardSrc}`
    : standardSrc;

  const serversHtml = await dcFetch(serverUrl);
  if (!serversHtml) return [];

  const $$ = cheerio.load(serversHtml);
  const { origin } = new URL(serverUrl);
  const servers: { name: string; url: string }[] = [];

  $$('div#list-server-more ul.list-server-items li.linkserver').each(
    (_, el) => {
      let name = $$(el).attr('data-provider') || '';
      const video = $$(el).attr('data-video') || '';
      if (name.includes('serverwithtoken')) name = 'asianload';
      if (video) {
        let url = video;
        if (url.startsWith('//')) url = `https:${url}`;
        else if (url.startsWith('/')) url = `${origin}${url}`;
        servers.push({ name, url });
      }
    }
  );

  return servers;
}

// Step 4a: AsianLoad extractor — AES decrypt the encrypt-ajax response
async function extractAsianLoad(embedUrl: string): Promise<DramaCoolResult[]> {
  const html = await dcFetch(embedUrl);
  if (!html) return [];

  const $ = cheerio.load(html);
  const parsedUrl = new URL(embedUrl);
  const id = parsedUrl.searchParams.get('id') || '';
  if (!id) return [];

  const scriptVal = $("script[data-name='crypto']").data()?.value as string;
  if (!scriptVal) return [];

  const encryptedKey = CryptoJS.AES.encrypt(id, ASIANLOAD_KEY, {
    iv: ASIANLOAD_IV,
  }).toString();

  const decryptedToken = CryptoJS.AES.decrypt(scriptVal, ASIANLOAD_KEY, {
    iv: ASIANLOAD_IV,
  }).toString(CryptoJS.enc.Utf8);

  const ajaxUrl = `${parsedUrl.protocol}//${parsedUrl.hostname}/encrypt-ajax.php?id=${encryptedKey}&alias=${decryptedToken}`;
  const ajaxResp = (await dcFetchJson(ajaxUrl, {
    'X-Requested-With': 'XMLHttpRequest',
  })) as { data?: string } | null;

  if (!ajaxResp?.data) return [];

  const decrypted = CryptoJS.enc.Utf8.stringify(
    CryptoJS.AES.decrypt(ajaxResp.data, ASIANLOAD_KEY, { iv: ASIANLOAD_IV })
  );

  let parsed: { source?: { file: string }[]; source_bk?: { file: string }[] };
  try {
    parsed = JSON.parse(decrypted);
  } catch {
    return [];
  }

  return [...(parsed.source || []), ...(parsed.source_bk || [])]
    .filter((src: { file?: string }) => src.file)
    .map((src: { file: string }) => ({
      url: src.file,
      quality: 'auto',
      isM3U8: src.file.includes('.m3u8'),
    }));
}

async function tryDramaResult(
  result: { id: string; title: string },
  episode: number
): Promise<DramaCoolResult[] | null> {
  const episodes = await getEpisodes(result.id);
  if (episodes.length === 0) return null;

  const targetEp =
    episodes.find((ep) => ep.episode === episode) || episodes[episode - 1];
  if (!targetEp) return null;

  const servers = await getServers(targetEp.id);
  if (servers.length === 0) return null;

  const asianLoadServer = servers.find((s) => s.name === 'asianload');
  if (asianLoadServer) {
    const sources = await extractAsianLoad(asianLoadServer.url);
    if (sources.length > 0) return sources;
  }

  const idServers = servers.filter((s) => {
    if (s.name === 'asianload') return false;
    try {
      return new URL(s.url).searchParams.has('id');
    } catch {
      return false;
    }
  });
  const idResults = await Promise.all(
    idServers.map((s) => extractAsianLoad(s.url))
  );
  const hit = idResults.find((r) => r.length > 0);
  return hit ?? null;
}

export async function tryDramaCool(
  title: string,
  _season: number,
  episode: number
): Promise<DramaCoolResult[] | null> {
  const searchResults = await searchDrama(title);
  if (searchResults.length === 0) return null;

  const candidates = searchResults.slice(0, 3);
  const first = await tryDramaResult(candidates[0], episode);
  if (first) return first;
  if (candidates[1]) {
    const second = await tryDramaResult(candidates[1], episode);
    if (second) return second;
  }
  if (candidates[2]) {
    const third = await tryDramaResult(candidates[2], episode);
    if (third) return third;
  }
  return null;
}
