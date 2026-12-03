import test from "node:test";
import assert from "node:assert/strict";
import { TidalHifiProvider } from "../src/providers/tidal.js";
import { GdStudioProvider } from "../src/providers/gdstudio.js";
import { TtlCache } from "../src/cache.js";
import worker from "../src/worker.js";
import type { Config } from "../src/config.js";

const baseConfig: Config = {
  host: "127.0.0.1",
  port: 3000,
  requestTimeoutMs: 4000,
  upstreamRetries: 0,
  cacheTtlMs: 60000,
  idSecret: "test-secret",
  provider: "tidal",
  upstreamAddonUrls: [],
  tidalBaseUrls: ["https://tidal-mock.example"],
  sourcesListUrl: "",
  gdStudioBaseUrl: "https://music-api.gdstudio.xyz",
  gdStudioSource: "netease",
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("TidalHifiProvider decodes BTS 24-bit Hi-Res FLAC and DASH Hi-Res manifests", async () => {
  const dashStore = new TtlCache<string>(60_000);
  const btsManifest = Buffer.from(
    JSON.stringify({
      codecs: "flac",
      urls: ["https://sp-pr-fa.audio.tidal.com/hires-track.flac"],
    }),
  ).toString("base64");
  const dashXml = `<MPD type="static"><Period><AdaptationSet mimeType="audio/mp4"/></Period></MPD>`;
  const dashManifest = Buffer.from(dashXml).toString("base64");

  const fetchMock: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/search/") {
      return jsonResponse({
        data: {
          items: [
            {
              id: 777123,
              title: "So What",
              duration: 562,
              audioQuality: "HI_RES_LOSSLESS",
              artist: { name: "Miles Davis" },
              album: {
                title: "Kind of Blue",
                cover: "aa-bb-cc-dd",
              },
            },
          ],
        },
      });
    }
    if (url.pathname === "/track/") {
      const id = url.searchParams.get("id");
      if (id === "777123") {
        return jsonResponse({
          data: {
            manifestMimeType: "application/vnd.tidal.bts",
            manifest: btsManifest,
            sampleRate: 192000,
            bitDepth: 24,
          },
        });
      }
      if (id === "888456") {
        return jsonResponse({
          data: {
            manifestMimeType: "application/dash+xml",
            manifest: dashManifest,
            sampleRate: 96000,
            bitDepth: 24,
          },
        });
      }
    }
    return jsonResponse({}, 404);
  };

  const tidal = new TidalHifiProvider(baseConfig, { fetchFn: fetchMock, dashStore });
  const tracks = await tidal.search("miles davis so what", "LOSSLESS", "auto");
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].title, "So What");
  assert.equal(tracks[0].artist, "Miles Davis");
  assert.equal(
    tracks[0].artworkURL,
    "https://resources.tidal.com/images/aa/bb/cc/dd/640x640.jpg",
  );

  const btsStream = await tidal.getStream("777123", "LOSSLESS", "auto");
  assert.ok(btsStream);
  assert.equal(btsStream.format, "flac");
  assert.equal(btsStream.bitDepth, 24);
  assert.equal(btsStream.sampleRate, 192000);
  assert.equal(btsStream.manifest, "none");

  const dashStream = await tidal.getStream("888456", "LOSSLESS", "auto");
  assert.ok(dashStream);
  assert.equal(dashStream.manifest, "dash");
  assert.ok(dashStream.url.startsWith("dash://"));
  const token = dashStream.url.slice("dash://".length);
  assert.equal(dashStore.get(token), dashXml);
});

test("GdStudioProvider does NOT fabricate Hi-Res when FLAC header probe is unavailable", async () => {
  const fetchMock: typeof fetch = async (input) => {
    if (String(input).endsWith(".flac")) return new Response("", { status: 404 });
    return jsonResponse({
      url: "https://m801.music.126.net/hires.flac",
      br: 1580,
      size: 111233799,
    });
  };
  const provider = new GdStudioProvider(baseConfig, { fetchFn: fetchMock });
  const stream = await provider.getStream("21335863", "LOSSLESS", "auto");
  assert.ok(stream);
  assert.equal(stream.format, "flac");
  assert.equal(stream.bitDepth, undefined);
  assert.equal(stream.quality, "Lossless FLAC");
});

test("Cloudflare Worker entrypoint serves manifest, health, and Tidal route manifest", async () => {
  const env = { QOBUZ_PROVIDER: "stub", QOBUZ_ID_SECRET: "worker-secret-test" };

  const health = await worker.fetch(new Request("https://addon.workers.dev/health"), env);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });

  const manifestRes = await worker.fetch(
    new Request("https://addon.workers.dev/manifest.json"),
    env,
  );
  assert.equal(manifestRes.status, 200);
  const manifest = (await manifestRes.json()) as Record<string, unknown>;
  assert.equal(manifest.checkValidLossless, 0);
  assert.equal(manifest.allowDownloads, 1);
  assert.equal(manifest.version, "1.6.1");

  const tidalManifest = await worker.fetch(
    new Request("https://addon.workers.dev/t/manifest.json"),
    env,
  );
  assert.equal(tidalManifest.status, 200);
  const tm = (await tidalManifest.json()) as Record<string, unknown>;
  assert.equal(tm.name, "Tidal Hi-Res & Atmos");
});

test("pure-TS SHA-256 and HMAC-SHA256 match node:crypto bit-for-bit (Vercel Edge / Workers safe)", async () => {
  const { createHash, createHmac } = await import("node:crypto");
  const { sha256Hex, hmacSha256Base64Url, utf8ToBase64Url, base64UrlToUtf8 } = await import("../src/crypto.js");

  for (const input of ["", "abc", "gdstudio:21335863", "a".repeat(200)]) {
    assert.equal(
      sha256Hex(input),
      createHash("sha256").update(input).digest("hex"),
    );
    assert.equal(
      hmacSha256Base64Url("my-secret-key-1234567890", input),
      createHmac("sha256", "my-secret-key-1234567890").update(input).digest("base64url"),
    );
    assert.equal(base64UrlToUtf8(utf8ToBase64Url(input)), input);
  }
});
