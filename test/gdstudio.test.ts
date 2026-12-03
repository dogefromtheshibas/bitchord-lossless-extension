import test from "node:test";
import assert from "node:assert/strict";
import { GdStudioProvider, resolveGdStudioArtwork } from "../src/providers/gdstudio.js";
import { PriorityProvider } from "../src/providers/fallback.js";
import type { Config } from "../src/config.js";
import type { QobuzProvider } from "../src/types.js";

const baseConfig: Config = {
  host: "127.0.0.1",
  port: 3000,
  requestTimeoutMs: 4000,
  upstreamRetries: 0,
  cacheTtlMs: 60000,
  idSecret: "test-secret",
  provider: "gdstudio",
  upstreamAddonUrls: [],
  tidalBaseUrls: [],
  gdStudioBaseUrl: "https://music-api.gdstudio.xyz",
  gdStudioSource: "netease",
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("GdStudioProvider searches and serves FLAC (LOSSLESS), MP3 320 (HIGH), and MP3 128 (LOW)", async () => {
  const fetchMock: typeof fetch = async (input) => {
    const url = new URL(String(input));
    const types = url.searchParams.get("types");
    if (types === "search") {
      return jsonResponse([
        {
          id: "26349642",
          url_id: "26349642",
          name: "Get Lucky",
          artist: ["Daft Punk", "Pharrell Williams"],
          album: "Random Access Memories",
          pic_id: "109951167934241950",
        },
      ]);
    }
    if (types === "url") {
      const br = url.searchParams.get("br");
      if (br === "999") {
        return jsonResponse({
          url: "http://m7.music.126.net/track.flac",
          br: 946,
          size: 39927896,
        });
      }
      if (br === "320") {
        return jsonResponse({
          url: "https://m8.music.126.net/track320.mp3",
          br: 320,
          size: 13503418,
        });
      }
      if (br === "128") {
        return jsonResponse({
          url: "https://m8.music.126.net/track128.mp3",
          br: 128,
          size: 5401488,
        });
      }
    }
    return jsonResponse({}, 404);
  };

  const provider = new GdStudioProvider(baseConfig, { fetchFn: fetchMock });

  const tracks = await provider.search("daft punk get lucky", "LOSSLESS", "auto");
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].title, "Get Lucky");
  assert.equal(tracks[0].artist, "Daft Punk, Pharrell Williams");
  assert.equal(tracks[0].artworkURL, "art://netease/109951167934241950");

  const flac = await provider.getStream("26349642", "LOSSLESS", "auto");
  assert.ok(flac);
  assert.equal(flac.url, "https://m7.music.126.net/track.flac");
  assert.equal(flac.format, "flac");
  assert.equal(flac.quality, "Lossless FLAC");
  assert.equal(flac.bitDepth, undefined);

  const mp3High = await provider.getStream("26349642", "HIGH", "auto");
  assert.ok(mp3High);
  assert.equal(mp3High.format, "mp3");
  assert.equal(mp3High.bitrate, 320000);
  assert.equal(mp3High.quality, "MP3 320 kbps");

  const mp3Low = await provider.getStream("26349642", "LOW", "auto");
  assert.ok(mp3Low);
  assert.equal(mp3Low.format, "mp3");
  assert.equal(mp3Low.bitrate, 128000);
});

test("GdStudioProvider skips size=0 responses and falls back from 999 to 320", async () => {
  const seenBitrates: string[] = [];
  const fetchMock: typeof fetch = async (input) => {
    const url = new URL(String(input));
    const br = url.searchParams.get("br") ?? "";
    seenBitrates.push(br);
    if (br === "999") {
      return jsonResponse({ url: "https://dead.example/x.flac", br: 999, size: 0 });
    }
    if (br === "740") {
      return jsonResponse({ url: "", br: 0, size: 0 });
    }
    return jsonResponse({
      url: "https://m8.music.126.net/fallback320.mp3",
      br: 320,
      size: 8324746,
    });
  };

  const provider = new GdStudioProvider(baseConfig, { fetchFn: fetchMock });
  const stream = await provider.getStream("12345", "LOSSLESS", "auto");
  assert.deepEqual(seenBitrates, ["999", "740", "320"]);
  assert.ok(stream);
  assert.equal(stream.url, "https://m8.music.126.net/fallback320.mp3");
  assert.equal(stream.format, "mp3");
});

test("resolveGdStudioArtwork resolves HTTPS 500x500 artwork URL", async () => {
  const fetchMock: typeof fetch = async () =>
    jsonResponse({
      url: "http://p2.music.126.net/abc/109951167934241950.jpg?param=500y500",
    });

  const art = await resolveGdStudioArtwork(
    "https://music-api.gdstudio.xyz",
    "netease",
    "109951167934241950",
    2000,
    fetchMock,
  );
  assert.equal(
    art,
    "https://p2.music.126.net/abc/109951167934241950.jpg?param=500y500",
  );
});

test("PriorityProvider returns primary tracks immediately without calling fallback", async () => {
  let fallbackCalled = false;
  const primary: QobuzProvider = {
    search: async () => [{ upstreamId: "42", title: "Song A" }],
    getStream: async (id) => ({ url: `https://cdn.example/${id}.flac`, format: "flac" }),
  };
  const fallback: QobuzProvider = {
    search: async () => {
      fallbackCalled = true;
      return [{ upstreamId: "99", title: "Song B" }];
    },
    getStream: async () => null,
  };

  const multi = new PriorityProvider([
    { name: "gdstudio", provider: primary },
    { name: "legacy", provider: fallback },
  ]);

  const tracks = await multi.search("song", "LOSSLESS", "auto");
  assert.equal(fallbackCalled, false);
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].upstreamId, "gdstudio:42");

  const stream = await multi.getStream("gdstudio:42", "LOSSLESS", "auto");
  assert.equal(stream?.url, "https://cdn.example/42.flac");
});
