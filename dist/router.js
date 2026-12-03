import { loadConfig } from "./config.js";
import { homePage } from "./home.js";
import { TtlCache } from "./cache.js";
import { AppError, badRequest, notFound } from "./errors.js";
import { normalizeTrack, streamResponse, upstreamIdFromPublicId, } from "./normalize.js";
import { createProvider, createSourceProvider } from "./providers/index.js";
import { resolveGdStudioArtwork } from "./providers/gdstudio.js";
const CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
};
const VERSION = "1.6.1";
const manifests = {
    root: {
        id: "com.echomusic.lossless",
        name: "BitChord Hi-Res Max & Lossless",
        version: VERSION,
    },
    upstream: {
        id: "com.EchoMusic.qobuz.upstream",
        name: "Custom Upstream Addon",
        version: VERSION,
    },
    tidal: {
        id: "com.EchoMusic.qobuz.tidal",
        name: "Tidal Hi-Res & Atmos",
        version: VERSION,
    },
    gdstudio: {
        id: "com.EchoMusic.qobuz.gdstudio",
        name: "Hi-Res FLAC (NetEase)",
        version: VERSION,
    },
    qobuzdl: {
        id: "com.EchoMusic.qobuz.qobuzdl",
        name: "Qobuz-DL",
        version: VERSION,
    },
    lastbabe: {
        id: "com.EchoMusic.qobuz.lastbabe",
        name: "LastBabe",
        version: VERSION,
    },
    monochrome: {
        id: "com.EchoMusic.qobuz.monochrome",
        name: "Monochrome Lossless",
        version: VERSION,
    },
    deezer: {
        id: "com.EchoMusic.qobuz.deezer",
        name: "Deezer Fallback",
        version: VERSION,
    },
    eljohnzc: {
        id: "com.EchoMusic.qobuz.eljohnzc",
        name: "Eljohnzc Lossless",
        version: VERSION,
    },
    instable: {
        id: "com.EchoMusic.qobuz.instable",
        name: "Instable Lossless",
        version: VERSION,
    },
};
export const MANIFEST_SETTINGS = [
    {
        key: "quality",
        type: "select",
        default: "max",
        options: [
            {
                label: "Max Auto (Hi-Res 24-bit/192kHz → Lossless → Best)",
                value: "max",
            },
            {
                label: "Dolby Atmos + Hi-Res Max (Auto Fallback)",
                value: "atmos",
            },
            {
                label: "Hi-Res Lossless (24-bit / up to 192 kHz FLAC)",
                value: "hires",
            },
            {
                label: "Lossless CD (16-bit / 44.1 kHz FLAC)",
                value: "lossless",
            },
            { label: "High (320 kbps MP3 / AAC)", value: "high" },
            { label: "Medium (192 kbps MP3)", value: "medium" },
            { label: "Low (128 kbps MP3)", value: "low" },
            { label: "Minimum (64–96 kbps)", value: "lowest" },
        ],
    },
];
export function parseQuality(value) {
    const normalized = (value ?? "MAX").trim().toUpperCase();
    if (normalized === "MAX" ||
        normalized === "BEST" ||
        normalized === "AUTO" ||
        normalized === "MASTER" ||
        normalized === "ULTRA")
        return "MAX";
    if (normalized === "ATMOS" ||
        normalized === "DOLBY" ||
        normalized === "DOLBY_ATMOS" ||
        normalized === "SPATIAL")
        return "ATMOS";
    if (normalized === "HIRES" ||
        normalized === "HI_RES" ||
        normalized === "HI_RES_LOSSLESS" ||
        normalized === "HIRES_LOSSLESS" ||
        normalized === "24BIT" ||
        normalized === "192K" ||
        normalized === "96K")
        return "HIRES";
    if (normalized === "LOSSLESS" ||
        normalized === "FLAC" ||
        normalized === "CD" ||
        normalized === "16BIT")
        return "LOSSLESS";
    if (normalized === "HIGH" ||
        normalized === "320" ||
        normalized === "MP3" ||
        normalized === "AAC")
        return "HIGH";
    if (normalized === "MEDIUM" ||
        normalized === "MED" ||
        normalized === "192" ||
        normalized === "NORMAL" ||
        normalized === "STANDARD")
        return "MEDIUM";
    if (normalized === "LOW" || normalized === "128")
        return "LOW";
    if (normalized === "LOWEST" ||
        normalized === "MIN" ||
        normalized === "64" ||
        normalized === "96")
        return "LOWEST";
    // Tolerate unknown custom labels gracefully by falling back to MAX instead of 400.
    return "MAX";
}
function jsonResponse(status, body, headers = {}) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            ...CORS_HEADERS,
            "Content-Type": "application/json; charset=utf-8",
            ...headers,
        },
    });
}
function buildSearchQueries(params) {
    const q = params.get("q")?.trim() ?? "";
    const title = params.get("title")?.trim() ?? "";
    const artist = params.get("artist")?.trim() ?? "";
    const titleArtist = [title, artist].filter(Boolean).join(" ");
    return [
        ...new Set([q, titleArtist, title].filter((value) => value.length > 0)),
    ];
}
function hydrateArtworkUrl(track, origin) {
    if (!track.artworkURL?.startsWith("art://"))
        return track;
    const suffix = track.artworkURL.slice("art://".length);
    return {
        ...track,
        artworkURL: `${origin}/art/${suffix}`,
    };
}
function resolveRequestOrigin(request) {
    const protoHeader = request.headers.get("x-forwarded-proto");
    const hostHeader = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    if (hostHeader) {
        const proto = protoHeader?.split(",")[0]?.trim() || "https";
        const host = hostHeader.split(",")[0]?.trim();
        if (host)
            return `${proto}://${host}`;
    }
    const parsed = new URL(request.url);
    return parsed.origin;
}
export function createApp(env = {}, overrides) {
    const config = overrides?.config ?? loadConfig(env);
    const routes = [];
    const artworkCache = new TtlCache(24 * 60 * 60 * 1000);
    const dashStore = new TtlCache(15 * 60 * 1000);
    const get = (pattern, handler) => {
        routes.push({ pattern, handler });
    };
    get(/^\/$/, async () => {
        return new Response(homePage, {
            status: 200,
            headers: {
                ...CORS_HEADERS,
                "Content-Type": "text/html; charset=utf-8",
            },
        });
    });
    get(/^\/health$/, async () => jsonResponse(200, { ok: true }, {
        "Cache-Control": "public, max-age=30, s-maxage=60",
        "Vercel-CDN-Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
    }));
    get(/^\/art\/([a-z0-9_-]+)\/([^/]+)$/, async (_q, [source, rawPicId]) => {
        const picId = decodeURIComponent(rawPicId ?? "");
        const cacheKey = `${source}:${picId}`;
        let resolved = artworkCache.get(cacheKey);
        if (!resolved) {
            const fetched = await resolveGdStudioArtwork(config.gdStudioBaseUrl ?? "https://music-api.gdstudio.xyz", source ?? "netease", picId, config.requestTimeoutMs);
            if (!fetched)
                throw notFound("artwork not found");
            artworkCache.set(cacheKey, fetched);
            resolved = fetched;
        }
        return new Response(null, {
            status: 302,
            headers: {
                ...CORS_HEADERS,
                Location: resolved,
                "Cache-Control": "public, max-age=86400, s-maxage=86400",
            },
        });
    });
    get(/^\/dash\/([A-Za-z0-9_-]+)$/, async (_q, [token]) => {
        const xml = token ? dashStore.get(token) : undefined;
        if (!xml)
            throw notFound("dash manifest expired or not found");
        return new Response(xml, {
            status: 200,
            headers: {
                ...CORS_HEADERS,
                "Content-Type": "application/dash+xml; charset=utf-8",
                "Cache-Control": "private, max-age=600",
            },
        });
    });
    function registerAddon(prefix, provider, manifest, settings = MANIFEST_SETTINGS) {
        const searchCache = new TtlCache(config.cacheTtlMs);
        const streamCache = new TtlCache(300_000);
        get(new RegExp(`^${prefix}/manifest\\.json$`), async () => jsonResponse(200, {
            ...manifest,
            resources: ["search", "stream"],
            allowDownloads: 1,
            checkValidLossless: 0,
            settings,
        }, {
            "Cache-Control": "public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400",
            "Vercel-CDN-Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
        }));
        get(new RegExp(`^${prefix}/search$`), async (params, _p, origin) => {
            const queries = buildSearchQueries(params);
            if (queries.length === 0)
                throw badRequest("q is required");
            const quality = parseQuality(params.get("quality") ?? undefined);
            // Respect BitChord's own Settings -> Dolby Atmos toggle: BitChord sends ?atmos=auto ONLY
            // when enabled on a Dolby-capable device and omits it when disabled. Default strictly to "off".
            const atmos = params.get("atmos") ?? (quality === "ATMOS" ? "auto" : "off");
            const key = `${origin}\u0000${queries.join("\u0001")}\u0000${quality}\u0000${atmos}`;
            const cached = searchCache.get(key);
            if (cached) {
                return jsonResponse(200, { tracks: cached }, {
                    "Cache-Control": "public, max-age=120, s-maxage=1800, stale-while-revalidate=86400",
                    "Vercel-CDN-Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400",
                });
            }
            try {
                let tracks = [];
                for (const query of queries) {
                    const rawTracks = await provider.search(query, quality, atmos);
                    tracks = rawTracks.flatMap((track) => {
                        try {
                            const hydrated = hydrateArtworkUrl(track, origin);
                            return [normalizeTrack(hydrated, config.idSecret)];
                        }
                        catch {
                            return [];
                        }
                    });
                    if (tracks.length > 0)
                        break;
                }
                searchCache.set(key, tracks);
                return jsonResponse(200, { tracks }, {
                    "Cache-Control": "public, max-age=120, s-maxage=1800, stale-while-revalidate=86400",
                    "Vercel-CDN-Cache-Control": "public, s-maxage=1800, stale-while-revalidate=86400",
                });
            }
            catch (error) {
                const stale = searchCache.getStale(key);
                if (stale) {
                    return jsonResponse(200, { tracks: stale, stale: true }, {
                        "Cache-Control": "public, max-age=30, s-maxage=120, stale-while-revalidate=600",
                        "Vercel-CDN-Cache-Control": "public, s-maxage=120, stale-while-revalidate=600",
                    });
                }
                throw error;
            }
        });
        get(new RegExp(`^${prefix}/stream/([^/]+)$`), async (params, [rawId], origin) => {
            const quality = parseQuality(params.get("quality") ?? undefined);
            const atmos = params.get("atmos") ?? (quality === "ATMOS" ? "auto" : "off");
            const id = decodeURIComponent(rawId ?? "");
            if (!/^qobuz_[A-Za-z0-9_-]{10,160}$/.test(id))
                throw notFound("track not found");
            const upstreamId = upstreamIdFromPublicId(id, config.idSecret);
            if (!upstreamId)
                throw notFound("track not available");
            const cacheKey = `${upstreamId}\u0000${quality}\u0000${atmos}`;
            const cached = streamCache.get(cacheKey);
            if (cached) {
                return jsonResponse(200, cached, {
                    "Cache-Control": "public, max-age=300, s-maxage=600, stale-while-revalidate=60",
                    "Vercel-CDN-Cache-Control": "public, s-maxage=600, stale-while-revalidate=60",
                });
            }
            const stream = await provider.getStream(upstreamId, quality, atmos);
            if (!stream)
                throw notFound("track not available");
            const hydratedStream = stream.url.startsWith("dash://")
                ? {
                    ...stream,
                    url: `${origin}/dash/${encodeURIComponent(stream.url.slice("dash://".length))}`,
                }
                : stream;
            let result;
            try {
                result = streamResponse(hydratedStream, quality);
            }
            catch {
                throw notFound("track has no playable rendition");
            }
            streamCache.set(cacheKey, result);
            return jsonResponse(200, result, {
                "Cache-Control": "public, max-age=300, s-maxage=600, stale-while-revalidate=60",
                "Vercel-CDN-Cache-Control": "public, s-maxage=600, stale-while-revalidate=60",
            });
        });
    }
    registerAddon("", createProvider(config, dashStore), manifests.root);
    registerAddon("/u", createSourceProvider(config, "upstream", dashStore), manifests.upstream);
    get(/^\/sc(?:\/.*)?$/, async () => jsonResponse(410, {
        error: "SoundCloud support has been permanently discontinued due to an unmaintainable upstream error and is no longer available.",
    }));
    registerAddon("/t", createSourceProvider(config, "tidal", dashStore), manifests.tidal);
    registerAddon("/g", createSourceProvider(config, "gdstudio", dashStore), manifests.gdstudio);
    registerAddon("/a", createSourceProvider(config, "qobuzdl", dashStore), manifests.qobuzdl);
    registerAddon("/b", createSourceProvider(config, "lastbabe", dashStore), manifests.lastbabe);
    registerAddon("/c", createSourceProvider(config, "monochrome", dashStore), manifests.monochrome);
    registerAddon("/d", createSourceProvider(config, "deezer", dashStore), manifests.deezer);
    registerAddon("/e", createSourceProvider(config, "eljohnzc", dashStore), manifests.eljohnzc);
    registerAddon("/f", createSourceProvider(config, "instable", dashStore), manifests.instable);
    async function fetchHandler(request) {
        try {
            if (request.method === "OPTIONS") {
                return new Response(null, { status: 204, headers: CORS_HEADERS });
            }
            if (request.method !== "GET" && request.method !== "HEAD") {
                return jsonResponse(405, { error: "method not allowed" });
            }
            const origin = resolveRequestOrigin(request);
            const url = new URL(request.url);
            for (const route of routes) {
                const match = route.pattern.exec(url.pathname);
                if (match) {
                    const response = await route.handler(url.searchParams, match.slice(1), origin);
                    if (request.method === "HEAD") {
                        return new Response(null, {
                            status: response.status,
                            headers: response.headers,
                        });
                    }
                    return response;
                }
            }
            return jsonResponse(404, { error: "not found" });
        }
        catch (error) {
            if (error instanceof AppError) {
                return jsonResponse(error.statusCode, { error: error.message });
            }
            const candidate = error;
            const status = typeof candidate.statusCode === "number"
                ? candidate.statusCode
                : typeof candidate.status === "number"
                    ? candidate.status
                    : 500;
            console.error(JSON.stringify({
                level: "error",
                msg: error instanceof Error ? error.message : String(error),
            }));
            return jsonResponse(status, {
                error: status >= 500 ? "upstream service unavailable" : "request failed",
            });
        }
    }
    return { config, fetch: fetchHandler };
}
