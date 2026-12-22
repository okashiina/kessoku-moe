const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const path = require("node:path");

// Exercise the actual Next route with deterministic provider responses.
function route(main, backup, playlists = {}, va = []) {
  const load = (file, mocks) => {
    const source = fs.readFileSync(
      path.resolve(__dirname, "../frontend", file),
      "utf8"
    );
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    });
    const api = {};
    const fetch = async (url) => {
      if (url.includes("itempurl.com"))
        return { ok: true, json: async () => main };
      if (url.includes("onrender.com"))
        return { ok: true, json: async () => backup };
      if (!(url in playlists)) throw Error("No playlist");
      return new Response(playlists[url]);
    };
    new Function("exports", "require", "fetch", outputText)(
      api,
      (id) => mocks[id] || require(id),
      fetch
    );
    return api;
  };
  const mocks = {
    "@utility/tmdb": { getShow: async () => ({ name: "DREAM STAGE" }) },
    "@utility/dramaCoolProvider": { tryDramaCool: async () => null },
    "@utility/viewAsianProvider": { tryViewAsian: async () => va },
  };
  mocks["@utility/dramaStreamHosts"] = load(
    "utility/dramaStreamHosts.ts",
    mocks
  );
  mocks["@utility/dramaQuality"] = load("utility/dramaQuality.ts", mocks);
  const handler = load("pages/api/drama/sources.ts", mocks).default;
  return handler(
    { query: { tmdbId: "297730", season: "1", episode: "1" } },
    { setHeader() {}, json: (value) => value }
  );
}
const url = (n) => "https://cdn.vmpx.online/" + n + ".m3u8";
const source = (n) => ({ url: url(n), quality: "auto", isM3U8: true });
const variant = (height, bandwidth) =>
  "#EXT-X-STREAM-INF:BANDWIDTH=" +
  bandwidth +
  ",RESOLUTION=1280x" +
  height +
  "\nindex.m3u8\n";
const master = (h, b) => "#EXTM3U\n" + variant(h, b);

test("prefer a later 1080p source over the first 360p URL", async () => {
  const r = await route(
    { sources: [source(1), source(2)] },
    {},
    {
      [url(1)]: master(360, 500000),
      [url(2)]: master(1080, 4200000),
    }
  );
  assert.equal(r.sources[0].url, url(2));
});
test("compare backup bandwidth at equal height and keep adaptive master", async () => {
  const r = await route(
    { sources: [source(1)] },
    { m3u8: url(2) },
    {
      [url(1)]: master(720, 1141148),
      [url(2)]: master(360, 450000) + variant(720, 3000000),
    }
  );
  assert.equal(r.provider, "vidzy");
  assert.equal(r.sources[0].height, 720);
  assert.equal(r.sources[0].bandwidth, 3000000);
});
test("report real ViewAsian rendition without inventing 1080p", async () => {
  const r = await route({}, {}, { [url(1)]: master(720, 1141148) }, [
    source(1),
  ]);
  assert.equal(r.sources[0].quality, "720p");
});
test("retain SD if no higher source exists and ignore trick play", async () => {
  const r = await route(
    { sources: [source(1)] },
    {},
    {
      [url(1)]:
        master(480, 800000) +
        "#EXT-X-I-FRAME-STREAM-INF:RESOLUTION=1920x1080\n",
    }
  );
  assert.equal(r.sources[0].quality, "480p");
});
test("preserve embed fallback when no providers return video", async () => {
  assert.equal((await route({}, {})).mode, "embed");
});
test("probe failures preserve existing priority and signed paths", async () => {
  const signed = url(1) + "?test=1";
  const r = await route({ sources: [{ url: signed }] }, { m3u8: url(2) });
  assert.equal(r.sources[0].url, signed);
  assert.equal(r.sources[0].quality, "auto");
});
test("metadata beats overstated resolution and average bandwidth is not peak", async () => {
  const r = await route(
    { sources: [{ url: url(1), quality: "1080p" }] },
    { m3u8: url(2) },
    {
      [url(1)]: master(480, 1000000),
      [url(2)]: master(720, 2000000).replace(
        "BANDWIDTH",
        "AVERAGE-BANDWIDTH=900000,BANDWIDTH"
      ),
    }
  );
  assert.equal(r.sources[0].bandwidth, 2000000);
  assert.equal(r.sources[0].quality, "720p");
});
test("non-HLS labeled sources are sorted without fabricating measured values", async () => {
  const r = await route(
    {
      sources: [
        { url: "https://example.org/a.mp4", quality: "360p" },
        { url: "https://example.org/b.mp4", quality: "720p" },
      ],
    },
    {}
  );
  assert.equal(r.sources[0].quality, "720p");
  assert.equal(r.sources[0].height, undefined);
});
