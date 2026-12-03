import { TtlCache } from "../cache.js";
import { UpstreamError } from "./http.js";
import { probeFlacHeader } from "./flac-probe.js";
const DEFAULT_BASE_URL = "https://music-api.gdstudio.xyz";
const DEFAULT_SOURCE = "netease";
const NETEASE_DETAIL_URL = "https://music.163.com/api/song/detail/";
/**
 * GDStudio public music gateway adapter (NetEase Cloud Music by default).
 * - Serves 24-bit Hi-Res FLAC, 16-bit Lossless FLAC, MP3 320, MP3 192, MP3 128.
 * - Hydrates exact track durations & direct HTTPS artwork via a single batch
 *   NetEase detail lookup so BitChord Android's strict length matcher (`±2s`)
 *   auto-upgrades tracks instantly on Play and Download.
 * - Probes exact FLAC STREAMINFO headers (`Range: bytes=0-41`, 350ms cap) to
 *   report real hardware bit depth and sample rate (Hz).
 */
export class GdStudioProvider {
    config;
    baseUrl;
    source;
    fetchFn;
    probeFlac;
    enrichDetails;
    prewarmTopStreams;
    detailCache = new TtlCache(24 * 60 * 60 * 1000);
    flacMetaCache = new TtlCache(24 * 60 * 60 * 1000);
    prewarmedStreams = new TtlCache(5 * 60 * 1000);
    constructor(config, options) {
        this.config = config;
        this.baseUrl = (options?.baseUrl ??
            config.gdStudioBaseUrl ??
            DEFAULT_BASE_URL).replace(/\/+$/, "");
        this.source = (options?.source ??
            config.gdStudioSource ??
            DEFAULT_SOURCE)
            .trim()
            .toLowerCase();
        this.fetchFn = options?.fetchFn ?? fetch;
        this.probeFlac = options?.probeFlac ?? true;
        this.enrichDetails = options?.enrichDetails ?? true;
        this.prewarmTopStreams = options?.prewarmTopStreams ?? true;
    }
    async search(query, quality, atmos) {
        const body = await this.request({
            types: "search",
            source: this.source,
            name: query,
            count: "15",
            pages: "1",
        });
        if (!Array.isArray(body))
            return [];
        const tracks = [];
        for (const item of body) {
            if (!isRecord(item))
                continue;
            const track = toTrack(item, this.source, quality);
            if (track)
                tracks.push(track);
        }
        if (tracks.length > 0) {
            // Pre-warm top #1 track stream IN PARALLEL while NetEase detail hydration runs!
            // Zero extra ms added to /search, and makes BitChord's immediate /stream call hit cache!
            const topId = tracks[0].upstreamId;
            const prewarmKey = `${topId}\u0000${quality}`;
            const prewarmPromise = this.prewarmTopStreams && !this.prewarmedStreams.get(prewarmKey)
                ? this.getStream(topId, quality, atmos).catch(() => null)
                : undefined;
            if (this.enrichDetails && this.source === "netease") {
                const metaMap = await this.fetchNetEaseDetails(tracks.map((t) => t.upstreamId));
                for (const track of tracks) {
                    const meta = metaMap.get(track.upstreamId);
                    if (!meta)
                        continue;
                    if (meta.durationSec && meta.durationSec > 0) {
                        track.duration = meta.durationSec;
                    }
                    if (meta.artworkURL) {
                        track.artworkURL = meta.artworkURL;
                    }
                }
            }
            // Never block /search waiting on prewarm — let it finish at most 15ms if already nearly done.
            if (prewarmPromise) {
                await Promise.race([
                    prewarmPromise,
                    new Promise((resolve) => setTimeout(resolve, 15)),
                ]);
            }
        }
        return tracks;
    }
    async getStream(trackId, quality, _atmos) {
        if (!trackId.trim())
            return null;
        const cacheKey = `${trackId}\u0000${quality}`;
        const cached = this.prewarmedStreams.get(cacheKey);
        if (cached)
            return cached;
        const bitrates = bitrateLadder(quality);
        for (const br of bitrates) {
            let body;
            try {
                body = await this.request({
                    types: "url",
                    source: this.source,
                    id: trackId,
                    br,
                });
            }
            catch {
                continue;
            }
            if (!isRecord(body))
                continue;
            const rawUrl = typeof body.url === "string" ? body.url.trim() : "";
            if (!rawUrl)
                continue;
            const size = typeof body.size === "number" ? body.size : undefined;
            if (size === 0)
                continue;
            const url = normalizeHttpsUrl(rawUrl);
            if (!url)
                continue;
            const reportedBr = Number(body.br) || Number(br) || 0;
            const stream = await this.buildStream(trackId, url, reportedBr, quality);
            this.prewarmedStreams.set(cacheKey, stream);
            return stream;
        }
        return null;
    }
    async fetchNetEaseDetails(ids) {
        const numericIds = ids.filter((id) => /^\d+$/.test(id)).slice(0, 12);
        const result = new Map();
        const missing = [];
        for (const id of numericIds) {
            const cached = this.detailCache.get(id);
            if (cached)
                result.set(id, cached);
            else
                missing.push(id);
        }
        if (missing.length === 0)
            return result;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 2200);
        try {
            const url = `${NETEASE_DETAIL_URL}?ids=${encodeURIComponent(`[${missing.join(",")}]`)}`;
            const response = await this.fetchFn(url, {
                headers: {
                    accept: "application/json",
                    referer: "https://music.163.com/",
                },
                signal: controller.signal,
            });
            if (!response.ok)
                return result;
            const payload = (await response.json());
            if (!isRecord(payload) || !Array.isArray(payload.songs))
                return result;
            for (const song of payload.songs) {
                if (!isRecord(song))
                    continue;
                const id = typeof song.id === "number" || typeof song.id === "string"
                    ? String(song.id)
                    : "";
                if (!id)
                    continue;
                const durMs = typeof song.duration === "number"
                    ? song.duration
                    : typeof song.dt === "number"
                        ? song.dt
                        : 0;
                const durationSec = durMs > 0 ? Math.round(durMs / 1000) : undefined;
                const album = isRecord(song.album)
                    ? song.album
                    : isRecord(song.al)
                        ? song.al
                        : undefined;
                const rawPic = album && typeof album.picUrl === "string" ? album.picUrl.trim() : "";
                const picHttps = rawPic ? normalizeHttpsUrl(rawPic) : null;
                const artworkURL = picHttps
                    ? picHttps.includes("?")
                        ? picHttps
                        : `${picHttps}?param=500y500`
                    : undefined;
                const meta = { durationSec, artworkURL };
                this.detailCache.set(id, meta);
                result.set(id, meta);
            }
        }
        catch {
            // Non-fatal: search still returns tracks with proxy artwork if detail batch times out.
        }
        finally {
            clearTimeout(timer);
        }
        return result;
    }
    async buildStream(trackId, url, reportedBr, requested) {
        const pathname = new URL(url).pathname.toLowerCase();
        const isFlac = pathname.endsWith(".flac") || reportedBr >= 500;
        if (isFlac) {
            let probed = this.flacMetaCache.get(trackId);
            if (!probed && this.probeFlac) {
                probed = await probeFlacHeader(url, 600, this.fetchFn);
                if (probed)
                    this.flacMetaCache.set(trackId, probed);
            }
            if (probed) {
                // True Hi-Res Lossless requires > 48 kHz (88.2 / 96 / 176.4 / 192 kHz) and >= 24-bit.
                // 16-bit/44.1kHz, 16-bit/48kHz, and 24-bit/44.1-48kHz are Lossless (never falsely tagged Hi-Res).
                const isTrueHiRes = probed.bitDepth >= 24 && probed.sampleRate > 48000;
                const khz = formatKhz(probed.sampleRate);
                return {
                    url,
                    format: "flac",
                    codec: "flac",
                    container: "flac",
                    manifest: "none",
                    encrypted: false,
                    audioMode: "STEREO",
                    quality: isTrueHiRes
                        ? `Hi-Res FLAC (${probed.bitDepth}-bit / ${khz} kHz)`
                        : `Lossless FLAC (${probed.bitDepth}-bit / ${khz} kHz)`,
                    sampleRate: probed.sampleRate,
                    bitDepth: probed.bitDepth,
                    bitrate: reportedBr > 0 ? reportedBr * 1000 : undefined,
                };
            }
            // Header probe did not complete in time: do NOT guess 24-bit or Hi-Res;
            // let BitChord's native FLAC decoder read the real bit depth & sample rate.
            return {
                url,
                format: "flac",
                codec: "flac",
                container: "flac",
                manifest: "none",
                encrypted: false,
                audioMode: "STEREO",
                quality: "Lossless FLAC",
                bitrate: reportedBr > 0 ? reportedBr * 1000 : undefined,
            };
        }
        const isM4a = pathname.endsWith(".m4a") || pathname.endsWith(".mp4");
        const format = isM4a ? "aac" : "mp3";
        const label = reportedBr > 0
            ? `${format.toUpperCase()} ${reportedBr} kbps`
            : requested === "LOW" || requested === "LOWEST"
                ? "MP3 128 kbps"
                : requested === "MEDIUM"
                    ? "MP3 192 kbps"
                    : "MP3 320 kbps";
        return {
            url,
            format,
            codec: format,
            container: isM4a ? "mp4" : "mp3",
            manifest: "none",
            encrypted: false,
            audioMode: "STEREO",
            quality: label,
            bitrate: reportedBr > 0 ? reportedBr * 1000 : undefined,
        };
    }
    async request(params) {
        const url = new URL("/api.php", `${this.baseUrl}/`);
        for (const [key, value] of Object.entries(params)) {
            url.searchParams.set(key, value);
        }
        let lastError;
        const maxAttempts = Math.max(this.config.upstreamRetries, 1);
        for (let attempt = 0; attempt <= maxAttempts; attempt += 1) {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), Math.max(this.config.requestTimeoutMs, 6000));
            try {
                const response = await this.fetchFn(url, {
                    headers: { accept: "application/json" },
                    signal: controller.signal,
                });
                let body;
                try {
                    body = await response.json();
                }
                catch {
                    const ct = response.headers.get("content-type") ?? "unknown";
                    throw new UpstreamError(502, `GDStudio returned non-JSON (HTTP ${response.status}, ${ct})`);
                }
                if (!response.ok) {
                    const retryable = response.status === 408 ||
                        response.status === 425 ||
                        response.status === 429 ||
                        response.status >= 500;
                    const error = new UpstreamError(retryable ? 502 : response.status, "GDStudio upstream request failed");
                    if (!retryable || attempt >= maxAttempts)
                        throw error;
                    lastError = error;
                }
                else {
                    return body;
                }
            }
            catch (error) {
                if (error instanceof UpstreamError) {
                    if (error.status !== 502 || attempt >= maxAttempts)
                        throw error;
                    lastError = error;
                }
                else {
                    lastError = error;
                }
            }
            finally {
                clearTimeout(timeout);
            }
            await delay(120 * 2 ** attempt);
        }
        throw lastError instanceof UpstreamError
            ? lastError
            : new UpstreamError(502, "GDStudio upstream request failed");
    }
}
export async function resolveGdStudioArtwork(baseUrl, source, picId, timeoutMs = 5000, fetchFn = fetch) {
    if (!/^[a-z0-9_-]{1,24}$/i.test(source) ||
        !/^[A-Za-z0-9_=-]{1,128}$/.test(picId)) {
        return null;
    }
    const url = new URL("/api.php", `${baseUrl.replace(/\/+$/, "")}/`);
    url.searchParams.set("types", "pic");
    url.searchParams.set("source", source);
    url.searchParams.set("id", picId);
    url.searchParams.set("size", "500");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const response = await fetchFn(url, {
            headers: { accept: "application/json" },
            signal: controller.signal,
        });
        if (!response.ok)
            return null;
        const body = (await response.json());
        if (!isRecord(body) || typeof body.url !== "string")
            return null;
        return normalizeHttpsUrl(body.url.trim());
    }
    catch {
        return null;
    }
    finally {
        clearTimeout(timeout);
    }
}
function bitrateLadder(quality) {
    switch (quality) {
        case "MAX":
        case "ATMOS":
        case "HIRES":
        case "LOSSLESS":
            return ["999", "740", "320", "192", "128"];
        case "HIGH":
            return ["320", "192", "128"];
        case "MEDIUM":
            return ["192", "128", "320"];
        case "LOW":
            return ["128", "64", "192"];
        case "LOWEST":
            return ["64", "128"];
    }
}
function formatKhz(sampleRate) {
    const khz = sampleRate / 1000;
    return Number.isInteger(khz) ? String(khz) : khz.toFixed(1);
}
function normalizeHttpsUrl(raw) {
    try {
        const parsed = new URL(raw);
        if (parsed.protocol === "http:") {
            parsed.protocol = "https:";
        }
        if (parsed.protocol !== "https:")
            return null;
        return parsed.toString();
    }
    catch {
        return null;
    }
}
function toTrack(raw, source, _quality) {
    const id = raw.url_id ?? raw.id;
    const title = raw.name ?? raw.title;
    if ((typeof id !== "number" && typeof id !== "string") ||
        typeof title !== "string" ||
        !title.trim()) {
        return null;
    }
    const artist = Array.isArray(raw.artist)
        ? raw.artist
            .filter((v) => typeof v === "string" && v.trim().length > 0)
            .join(", ")
        : typeof raw.artist === "string"
            ? raw.artist.trim()
            : undefined;
    const album = typeof raw.album === "string" && raw.album.trim()
        ? raw.album.trim()
        : undefined;
    const picId = typeof raw.pic_id === "string" || typeof raw.pic_id === "number"
        ? String(raw.pic_id).trim()
        : "";
    // Do NOT fabricate HI_RES_LOSSLESS or FLAC on search rows — real format,
    // bit depth, and sample rate are reported honestly from the actual audio file on /stream.
    return {
        upstreamId: String(id),
        title: title.trim(),
        artist: artist || undefined,
        album,
        artworkURL: picId
            ? `art://${source}/${encodeURIComponent(picId)}`
            : undefined,
    };
}
function isRecord(value) {
    return typeof value === "object" && value !== null;
}
function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
