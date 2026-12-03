/**
 * Generic BitChord-compatible upstream addon bridge.
 * Activated ONLY when the deployment owner sets `UPSTREAM_ADDON_URL` privately
 * in environment variables. Preserves the upstream's exact real format,
 * bitDepth, sampleRate, audioQuality, and Dolby Atmos metadata untouched.
 */
export class UpstreamAddonProvider {
    config;
    baseUrls;
    fetchFn;
    constructor(config, options) {
        this.config = config;
        this.baseUrls = (options?.baseUrls ?? config.upstreamAddonUrls ?? [])
            .map((u) => u.trim().replace(/\/manifest\.json$/i, "").replace(/\/+$/, ""))
            .filter((u) => /^https:\/\//i.test(u));
        this.fetchFn = options?.fetchFn ?? fetch;
    }
    hasConfiguredUpstream() {
        return this.baseUrls.length > 0;
    }
    async search(query, quality, atmos) {
        if (this.baseUrls.length === 0)
            return [];
        const upstreamQuality = mapQualityForUpstream(quality);
        for (let idx = 0; idx < this.baseUrls.length; idx += 1) {
            const base = this.baseUrls[idx];
            const url = new URL(`${base}/search`);
            url.searchParams.set("q", query);
            url.searchParams.set("quality", upstreamQuality);
            if (atmos)
                url.searchParams.set("atmos", atmos);
            const body = await this.fetchJson(url.toString(), 4500);
            if (!body)
                continue;
            const list = isRecord(body) && Array.isArray(body.tracks)
                ? body.tracks
                : Array.isArray(body)
                    ? body
                    : [];
            const tracks = [];
            for (const item of list) {
                if (!isRecord(item))
                    continue;
                const track = parseUpstreamTrack(item, idx);
                if (track)
                    tracks.push(track);
            }
            if (tracks.length > 0)
                return tracks;
        }
        return [];
    }
    async getStream(trackId, quality, atmos) {
        if (this.baseUrls.length === 0)
            return null;
        const sep = trackId.indexOf(":");
        const idx = sep > 0 ? Number(trackId.slice(0, sep)) : 0;
        const rawId = sep > 0 ? trackId.slice(sep + 1) : trackId;
        const base = this.baseUrls[Number.isInteger(idx) && idx >= 0 && idx < this.baseUrls.length ? idx : 0];
        if (!base || !rawId)
            return null;
        const url = new URL(`${base}/stream/${encodeURIComponent(rawId)}`);
        url.searchParams.set("quality", mapQualityForUpstream(quality));
        if (atmos)
            url.searchParams.set("atmos", atmos);
        const body = await this.fetchJson(url.toString(), 5000);
        if (!isRecord(body) || typeof body.url !== "string" || !/^https:\/\//i.test(body.url)) {
            return null;
        }
        const manifest = body.manifest === "hls" || body.manifest === "dash"
            ? body.manifest
            : "none";
        return {
            url: body.url,
            format: asString(body.format),
            quality: asString(body.quality) ?? asString(body.audioQuality),
            codec: asString(body.codec) ?? asString(body.fileCodec),
            container: asString(body.container),
            manifest,
            encrypted: body.encrypted === true,
            sampleRate: asPositiveNumber(body.sampleRate),
            bitDepth: asPositiveNumber(body.bitDepth),
            bitrate: asPositiveNumber(body.bitrate),
            audioMode: asString(body.audioMode),
        };
    }
    async fetchJson(url, timeoutMs) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
            const response = await this.fetchFn(url, {
                headers: { accept: "application/json" },
                signal: controller.signal,
            });
            if (!response.ok)
                return null;
            return await response.json();
        }
        catch {
            return null;
        }
        finally {
            clearTimeout(timer);
        }
    }
}
function mapQualityForUpstream(quality) {
    switch (quality) {
        case "MAX":
        case "ATMOS":
        case "HIRES":
        case "LOSSLESS":
            return "lossless";
        case "HIGH":
        case "MEDIUM":
            return "high";
        case "LOW":
        case "LOWEST":
            return "low";
    }
}
function parseUpstreamTrack(raw, idx) {
    const id = raw.id ?? raw.trackId;
    const title = raw.title ?? raw.name;
    if ((typeof id !== "number" && typeof id !== "string") ||
        typeof title !== "string" ||
        !title.trim()) {
        return null;
    }
    const artist = typeof raw.artist === "string"
        ? raw.artist.trim()
        : Array.isArray(raw.artists)
            ? raw.artists
                .map((a) => (typeof a === "string" ? a : isRecord(a) && typeof a.name === "string" ? a.name : ""))
                .filter(Boolean)
                .join(", ")
            : isRecord(raw.artist) && typeof raw.artist.name === "string"
                ? raw.artist.name.trim()
                : undefined;
    const album = typeof raw.album === "string"
        ? raw.album.trim()
        : isRecord(raw.album) && typeof raw.album.title === "string"
            ? raw.album.title.trim()
            : undefined;
    const duration = asPositiveNumber(raw.duration);
    const artworkURL = asString(raw.artworkURL) ??
        asString(raw.albumArtworkURL) ??
        asString(raw.artwork);
    const audioModes = Array.isArray(raw.audioModes)
        ? raw.audioModes.filter((m) => typeof m === "string")
        : undefined;
    const atmos = typeof raw.atmos === "boolean" ? raw.atmos : undefined;
    return {
        upstreamId: `${idx}:${String(id)}`,
        title: title.trim(),
        artist: artist || undefined,
        album: album || undefined,
        duration,
        artworkURL,
        format: asString(raw.format),
        audioQuality: asString(raw.audioQuality),
        audioModes,
        atmos,
    };
}
function asString(value) {
    return typeof value === "string" && value.trim().length > 0
        ? value.trim()
        : undefined;
}
function asPositiveNumber(value) {
    return typeof value === "number" && Number.isFinite(value) && value > 0
        ? value
        : undefined;
}
function isRecord(value) {
    return typeof value === "object" && value !== null;
}
