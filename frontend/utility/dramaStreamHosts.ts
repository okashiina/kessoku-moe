const ALLOWED_HOSTS = [
  'macdn.hakunaymatata.com',
  'cdn2.boomchick.org',
  'cdn.boomchick.org',
  'boomchick.org',
  'hakunaymatata.com',
  // DramaCool / AsianLoad CDNs
  'biananset.net',
  'mcloud.bz',
  'megacloud.tv',
  'rapid-cloud.co',
  'dokicloud.one',
  'vizcloud.info',
  'vidstream.pro',
  'asianload.cc',
  'asianload.io',
  'embtaku.pro',
  'playembed.online',
  'anicdn.stream',
  'sbani.pro',
  'streamani.net',
  'gogoplay4.com',
  'gogoplay5.com',
  'sbplay2.com',
  'embedsito.com',
  'mixdrop.co',
  'mixdrop.to',
  'mixdrop.sx',
  'streamtape.com',
  'streamtape.to',
  'googleusercontent.com',
  'googleapis.com',
  // ViewAsian → vidmoly CDN hosts
  'vmpx.online',
  'vmptp.online',
  'vmeas.cloud',
  'vidmoly.biz',
  'staticmoly.me',
  // ViewAsian → hglink fallback
  'hglink.to',
];

export function isAllowed(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname;
    return ALLOWED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}
