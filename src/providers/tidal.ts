import type { Config } from "../config.js";
import type { QobuzProvider, QobuzStream, QobuzTrack, Quality } from "../types.js";
import { TtlCache } from "../cache.js";
import { base64ToUtf8 } from "../crypto.js";

type RecordValue = Record<string, unknown>;
type FetchFn = typeof fetch;

const SOURCES_TTL_MS = 60 * 60 * 1000; // 1 hour
const DOWN_TTL_MS = 2 * 60 * 1000; // 2 minutes

/**
 * Tidal Hi-Res Lossless (24-bit / up to 192 kHz) & Lossless (16-bit / 44.1 kHz)
 * provider over hifi-api compatible endpoints.
 *
 * Uses configured `TIDAL_HIFI_BASE_URL` hosts first, then auto-discovers live
 * healthy `hifi-api` hosts from `LOSSLESS_SOURCES_URL` (`sources.json`).
 * When no healthy Tidal host is currently online, returns `[]` immediately
 * without stalling fallback providers.
 */
export class TidalHifiProvider implements QobuzProvider {
  private readonly fetchFn: FetchFn;
  private readonly dashStore: TtlCache<string>;
  private readonly downHosts = new Map<string, number>();
  private discoveredHosts: string[] = [];
  private discoveredAt = 0;

  constructor(
    private readonly config: Config,
    options?: { fetchFn?: FetchFn; dashStore?: TtlCache<string> },
  ) {
    this.fetchFn = options?.fetchFn ?? fetch;
    this.dashStore = options?.dashStore ?? new TtlCache<string>(15 * 60 * 1000);
  }

  getDashManifest(token: string): string | undefined {
    return this.dashStore.get(token);
  }

  async search(
    query: string,
    _quality: Quality,
    _atmos: string,
  ): Promise<QobuzTrack[]> {
    const hosts = await this.activeHosts();
    for (const base of hosts) {
      const payload = await this.fetchJson(
        `${base}/search/?s=${encodeURIComponent(query)}&limit=20`,
      );
      if (!payload) {
        this.markDown(base);
        continue;
      }
      const data = isRecord(payload) && isRecord(payload.data) ? payload.data : undefined;
      const items = data && Array.isArray(data.items) ? data.items : undefined;
      if (!items) {
        this.markDown(base);
        continue;
      }
      const tracks = items
        .filter(isRecord)
        .map(toTidalTrack)
        .filter((t): t is QobuzTrack => t !== null);
      if (tracks.length > 0) return tracks;
    }
    return [];
  }

  async getStream(
    trackId: string,
    quality: Quality,
    atmos: string,
  ): Promise<QobuzStream | null> {
    if (!/^[A-Za-z0-9_-]+$/.test(trackId)) return null;
    const hosts = await this.activeHosts();
    const tiers = tidalQualityLadder(quality, atmos);
    for (const base of hosts) {
      let hostDown = false;
      for (const tier of tiers) {
        const res = await this.fetchTrack(base, trackId, tier);
        if (res === "down") {
          this.markDown(base);
          hostDown = true;
          break;
        }
        if (res) return res;
      }
      if (hostDown) continue;
    }
    return null;
  }

  private async activeHosts(): Promise<string[]> {
    const configured = this.config.tidalBaseUrls ?? [];
    const discovered = this.loadDiscoveredHostsNonBlocking();
    const now = Date.now();
    const all = [...new Set([...configured, ...discovered])];
    return all.filter((host) => {
      const until = this.downHosts.get(host);
      if (until && until > now) return false;
      if (until) this.downHosts.delete(host);
      return true;
    });
  }

  private loadDiscoveredHostsNonBlocking(): string[] {
    const listUrl = this.config.sourcesListUrl;
    if (!listUrl) return [];
    const now = Date.now();
    if (this.discoveredAt === 0 || now - this.discoveredAt >= SOURCES_TTL_MS) {
      this.discoveredAt = now;
      // Fire-and-forget refresh so cold searches NEVER wait 900ms on GitHub when 0 Tidal hosts are up.
      void this.fetchJson(listUrl, 1500).then((payload) => {
        if (!isRecord(payload) || !Array.isArray(payload.sources)) return;
        const found: string[] = [];
        for (const entry of payload.sources) {
          if (!isRecord(entry) || entry.type !== "hifi-api") continue;
          if (typeof entry.base !== "string") continue;
          const clean = entry.base.trim().replace(/\/+$/, "");
          if (/^https:\/\//i.test(clean) && !found.includes(clean)) {
            found.push(clean);
          }
        }
        this.discoveredHosts = found;
      });
    }
    return this.discoveredHosts;
  }

  private markDown(base: string): void {
    this.downHosts.set(base, Date.now() + DOWN_TTL_MS);
  }

  private async fetchJson(url: string, timeoutOverride?: number): Promise<unknown | null> {
    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      timeoutOverride ?? this.config.requestTimeoutMs,
    );
    try {
      const response = await this.fetchFn(url, {
        headers: { accept: "application/json" },
        signal: controller.signal,
      });
      if (!response.ok) return null;
      return await response.json();
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  private async fetchTrack(
    base: string,
    trackId: string,
    tier: string,
  ): Promise<QobuzStream | null | "down"> {
    const url = `${base}/track/?id=${encodeURIComponent(trackId)}&quality=${encodeURIComponent(tier)}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.requestTimeoutMs);
    try {
      const response = await this.fetchFn(url, {
        headers: { accept: "application/json" },
        signal: controller.signal,
      });
      if (
        response.status === 403 ||
        response.status === 429 ||
        response.status >= 500
      ) {
        return "down";
      }
      if (!response.ok) return null;
      const payload = (await response.json()) as unknown;
      if (!isRecord(payload) || payload.detail || !isRecord(payload.data)) {
        return null;
      }
      return this.decodeTidalData(payload.data, trackId, tier);
    } catch {
      return "down";
    } finally {
      clearTimeout(timeout);
    }
  }

  private decodeTidalData(
    data: RecordValue,
    trackId: string,
    tier: string,
  ): QobuzStream | null {
    const mime = typeof data.manifestMimeType === "string" ? data.manifestMimeType : "";
    const rawManifest = typeof data.manifest === "string" ? data.manifest : "";
    if (!rawManifest) return null;

    const sampleRate = Number(data.sampleRate) || 44100;
    const bitDepth = Number(data.bitDepth) || (tier === "HI_RES_LOSSLESS" ? 24 : 16);
    const isHiRes = bitDepth > 16 || sampleRate > 48000 || tier === "HI_RES_LOSSLESS";

    if (mime === "application/vnd.tidal.bts") {
      let decoded: unknown;
      try {
        decoded = JSON.parse(base64ToUtf8(rawManifest));
      } catch {
        return null;
      }
      if (!isRecord(decoded) || !Array.isArray(decoded.urls)) return null;
      const streamUrl = typeof decoded.urls[0] === "string" ? decoded.urls[0].trim() : "";
      if (!/^https:\/\//i.test(streamUrl)) return null;
      const codecs = typeof decoded.codecs === "string" ? decoded.codecs.toLowerCase() : "";
      const isFlac = codecs.includes("flac");
      const isAtmos =
        tier === "DOLBY_ATMOS" ||
        codecs.includes("ec-3") ||
        codecs.includes("eac3") ||
        codecs.includes("ac-4") ||
        codecs.includes("ac4");
      return {
        url: streamUrl,
        format: isFlac ? "flac" : isAtmos ? "eac3" : "aac",
        codec: isFlac ? "flac" : isAtmos ? "eac3" : "aac",
        container: isFlac ? "flac" : "mp4",
        manifest: "none",
        encrypted: false,
        audioMode: isAtmos ? "DOLBY_ATMOS" : "STEREO",
        quality: isAtmos
          ? "Tidal · Dolby Atmos"
          : isFlac
            ? isHiRes
              ? `Tidal · Hi-Res FLAC (${bitDepth}-bit/${Math.round(sampleRate / 100) / 10}kHz)`
              : "Tidal · FLAC (16-bit)"
            : tier === "LOW"
              ? "Tidal · AAC 96 kbps"
              : "Tidal · AAC 320 kbps",
        sampleRate: isFlac ? sampleRate : undefined,
        bitDepth: isFlac ? bitDepth : undefined,
        bitrate: isFlac ? undefined : isAtmos ? 768000 : tier === "LOW" ? 96000 : 320000,
      };
    }

    if (mime === "application/dash+xml") {
      let xml: string;
      try {
        xml = base64ToUtf8(rawManifest);
      } catch {
        return null;
      }
      if (!xml.includes("<MPD")) return null;
      const isAtmos =
        tier === "DOLBY_ATMOS" ||
        /ec-3|ac-4|eac3|dolby/i.test(xml);
      const token = `${trackId}_${tier}_${Date.now().toString(36)}`;
      this.dashStore.set(token, xml);
      return {
        url: `dash://${token}`,
        format: isAtmos ? "eac3" : "flac",
        codec: isAtmos ? "eac3" : "flac",
        container: "mp4",
        manifest: "dash",
        encrypted: false,
        audioMode: isAtmos ? "DOLBY_ATMOS" : "STEREO",
        quality: isAtmos
          ? "Tidal · Dolby Atmos (DASH)"
          : `Tidal · Hi-Res FLAC (${bitDepth}-bit/${Math.round(sampleRate / 100) / 10}kHz DASH)`,
        sampleRate: isAtmos ? undefined : sampleRate,
        bitDepth: isAtmos ? undefined : bitDepth,
      };
    }

    return null;
  }
}

function tidalQualityLadder(quality: Quality, atmos = "auto"): string[] {
  const normAtmos = atmos.trim().toLowerCase();
  const preferAtmos =
    quality === "ATMOS" ||
    normAtmos === "on" ||
    normAtmos === "true" ||
    normAtmos === "auto";
  const allowAtmos = normAtmos !== "off" && normAtmos !== "0" && normAtmos !== "false";

  switch (quality) {
    case "ATMOS":
      return ["DOLBY_ATMOS", "HI_RES_LOSSLESS", "LOSSLESS", "HIGH", "LOW"];
    case "MAX":
    case "HIRES":
      return allowAtmos && preferAtmos
        ? ["HI_RES_LOSSLESS", "DOLBY_ATMOS", "LOSSLESS", "HIGH", "LOW"]
        : ["HI_RES_LOSSLESS", "LOSSLESS", "HIGH", "LOW"];
    case "LOSSLESS":
      return ["LOSSLESS", "HI_RES_LOSSLESS", "HIGH", "LOW"];
    case "HIGH":
    case "MEDIUM":
      return ["HIGH", "LOSSLESS", "LOW"];
    case "LOW":
    case "LOWEST":
      return ["LOW", "HIGH"];
  }
}

function toTidalTrack(item: RecordValue): QobuzTrack | null {
  const id = item.id;
  const title = item.title;
  if (
    (typeof id !== "number" && typeof id !== "string") ||
    typeof title !== "string" ||
    !title.trim()
  ) {
    return null;
  }
  const artists: string[] = [];
  const pushArtist = (name: unknown) => {
    if (typeof name === "string" && name.trim() && !artists.includes(name.trim())) {
      artists.push(name.trim());
    }
  };
  if (isRecord(item.artist)) pushArtist(item.artist.name);
  if (Array.isArray(item.artists)) {
    for (const a of item.artists) {
      if (isRecord(a)) pushArtist(a.name);
    }
  }
  const album = isRecord(item.album) ? item.album : undefined;
  const cover = album && typeof album.cover === "string" && album.cover.trim()
    ? `https://resources.tidal.com/images/${album.cover.trim().replace(/-/g, "/")}/640x640.jpg`
    : undefined;
  const duration = typeof item.duration === "number" && item.duration > 0 ? item.duration : undefined;
  const audioQuality = typeof item.audioQuality === "string" ? item.audioQuality : "LOSSLESS";
  const audioModes = Array.isArray(item.audioModes)
    ? item.audioModes.filter((m): m is string => typeof m === "string")
    : undefined;
  const atmos = audioModes?.some((m) => m.toUpperCase().includes("ATMOS")) || undefined;
  return {
    upstreamId: String(id),
    title: title.trim(),
    artist: artists.join(", ") || undefined,
    album: album && typeof album.title === "string" ? album.title.trim() : undefined,
    duration,
    artworkURL: cover,
    format: atmos ? "eac3" : "flac",
    audioQuality,
    audioModes,
    atmos,
  };
}

function isRecord(value: unknown): value is RecordValue {
  return typeof value === "object" && value !== null;
}
