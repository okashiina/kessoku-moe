import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { createAuthHook, identify, parseKeys } from '../src/transcripts/auth.js';
import { tracksIn } from '../src/transcripts/service.js';
import { parseVtt, toSrt, toText } from '../src/transcripts/cues.js';

const KEY = 'kmt_0123456789abcdef0123456789';

test('parseVtt strips markup, joins lines, decodes entities, drops layered repeats', () => {
  const cues = parseVtt(
    'WEBVTT\r\n\r\n1\r\n00:01:24.290 --> 00:01:26.290 line:90%\r\nWe <i>will </i>slay it\r\nTom &amp; Jerry\r\n\r\n' +
      '01:26.290 --> 01:27.000\n{\\an8}Sign\n\n01:26.290 --> 01:28.000\nSign\n\n' +
      'NOTE hi\n\n01:02:03.500 --> 01:02:04.000\n&#39;I < you&#39;\n'
  );
  assert.deepEqual(cues.map((c) => c.text), ['We will slay it Tom & Jerry', 'Sign', "'I < you'"]);
  assert.equal(cues[1].end, 88);
  assert.equal(cues[2].start, 3723.5);
  assert.match(toSrt(cues), /^1\n00:01:24,290 --> 00:01:26,290\n/);
  assert.match(toText(cues), /^\[01:24\] We will/);
  assert.match(toText(cues, false), /^We will/);
});

test('tracksIn trusts the label over a wrong language code', () => {
  const t = (lang: string, label?: string) => ({ url: `${lang}-${label}`, lang, label });
  const subs = [t('en', 'Russian'), t('en', 'English (English -)'), t('en', 'Portuguese - Portuguese(Brazil)'), t('id', 'Bahasa Indonesia')];
  assert.deepEqual(tracksIn(subs, 'en').map((s) => s.label), ['English (English -)']);
  assert.deepEqual(tracksIn(subs, 'id').map((s) => s.label), ['Bahasa Indonesia']);
  assert.equal(tracksIn([t('en', 'en'), t('en')], 'en').length, 2);
});

test('keys: short or malformed entries are ignored, lookup is exact', () => {
  const clients = parseKeys(`dimas:${KEY}, bad:short,nokey,:${KEY}x`);
  assert.deepEqual(clients.map((c) => c.name), ['dimas']);
  assert.equal(identify(clients, KEY), 'dimas');
  assert.equal(identify(clients, `${KEY}x`), null);
  assert.equal(identify(clients, ''), null);
});

test('auth hook: closed without keys, 401 without key, 429 past the limit', async () => {
  const make = async (raw: string, rpm: number) => {
    const app = Fastify();
    await app.register(
      async (s) => {
        s.addHook('onRequest', createAuthHook(parseKeys(raw), rpm));
        s.get('/', async () => 'ok');
      },
      { prefix: '/v1' }
    );
    return app;
  };
  assert.equal((await (await make('', 5)).inject('/v1/')).statusCode, 503);

  const app = await make(`dimas:${KEY}`, 2);
  assert.equal((await app.inject('/v1/')).statusCode, 401);
  assert.equal((await app.inject(`/v1/?key=${KEY}`)).statusCode, 401);
  const hit = async (headers: Record<string, string>) =>
    (await app.inject({ url: '/v1/', headers })).statusCode;
  assert.equal(await hit({ authorization: `Bearer ${KEY}` }), 200);
  assert.equal(await hit({ 'x-api-key': KEY }), 200);
  assert.equal(await hit({ 'x-api-key': KEY }), 429);
});
