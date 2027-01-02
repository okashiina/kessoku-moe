import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';

const listen = async (server: Server): Promise<string> => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

// A solver that never answers, like FlareSolverr on a host that refuses connections.
let solves = 0;
const solver = createServer(() => {
  solves += 1;
});
// KAA itself: refuses connections until it is started again below.
const site = createServer((_req, res) => {
  res.statusCode = 403; // Cloudflare challenge: up, but needs the solver
  res.end('<html>');
});
process.env.FLARESOLVERR_URL = await listen(solver);
process.env.KAA_API = await listen(site);
site.close();
await once(site, 'close');

const { kaa } = await import('../src/providers/kaa.js');
const { resolve } = await import('../src/resolver.js');
const { isOpen } = await import('../src/circuitBreaker.js');
const params = { anilistId: 1, episode: 1, category: 'sub' as const, titles: ['Test'] };

after(() => {
  solver.closeAllConnections();
  solver.close();
  site.closeAllConnections();
  site.close();
});

test('an unreachable KAA fails fast, never starts the solver, and opens the breaker', { timeout: 10000 }, async () => {
  assert.equal(await resolve(params as never, 'kaa'), null);
  assert.equal(solves, 0);
  assert.equal(isOpen('kaa'), true);
});

test('a KAA that answers with a Cloudflare challenge still goes to the solver', { timeout: 10000 }, async () => {
  site.listen(Number(new URL(process.env.KAA_API!).port), '127.0.0.1');
  await once(site, 'listening');
  const called = once(solver, 'request');
  kaa.resolve(params as never).catch(() => undefined);
  await called;
  assert.equal(solves, 1);
});
