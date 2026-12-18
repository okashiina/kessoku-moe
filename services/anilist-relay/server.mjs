// Minimal AniList GraphQL relay. AniList's Cloudflare blocks some datacenter
// egress IPs (Railway asia-southeast1 got a 403 in Dec 2026), so the frontend
// can point ANILIST_ENDPOINT here; this service runs in a different region.
import http from 'node:http';

const UPSTREAM = 'https://graphql.anilist.co';
const TOKEN = process.env.RELAY_TOKEN || '';
const PORT = Number(process.env.PORT || 8080);
const MAX_BODY = 256 * 1024;

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405).end();
    return;
  }
  // Token via header or as the URL path (`/<token>`), so callers can use the
  // relay URL as a drop-in GraphQL endpoint without extra headers.
  const pathToken = (req.url || '/').split('?')[0].slice(1);
  if (TOKEN && req.headers['x-relay-token'] !== TOKEN && pathToken !== TOKEN) {
    res.writeHead(401).end();
    return;
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) {
      res.writeHead(413).end();
      return;
    }
    chunks.push(c);
  }
  const headers = { 'content-type': 'application/json', accept: 'application/json' };
  if (req.headers.authorization) headers.authorization = req.headers.authorization;
  try {
    const up = await fetch(UPSTREAM, { method: 'POST', headers, body: Buffer.concat(chunks) });
    const out = {};
    for (const h of ['content-type', 'retry-after', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset']) {
      const v = up.headers.get(h);
      if (v) out[h] = v;
    }
    res.writeHead(up.status, out);
    res.end(Buffer.from(await up.arrayBuffer()));
  } catch (err) {
    res.writeHead(502, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ errors: [{ message: 'relay upstream error' }] }));
  }
});

server.listen(PORT, () => console.log(`anilist-relay on :${PORT}`));
