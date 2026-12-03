import type { QobuzProvider, QobuzStream, QobuzTrack, Quality } from "../types.js";

export interface BlendedConfig {
  upstream?: QobuzProvider;
  tidal: QobuzProvider;
  studio: QobuzProvider;
  legacy: QobuzProvider;
}

/**
 * Low-latency blended multi-source provider for `/`:
 * - Optional private `upstream` addon (if configured via `UPSTREAM_ADDON_URL`),
 *   Tidal Hi-Res/Atmos (zero-stall when offline), and Studio NetEase (exact
 *   duration hydration + binary FLAC STREAMINFO probing) run IN PARALLEL.
 * - Real verified original formats (Dolby Atmos / 24-bit Hi-Res / 16-bit FLAC)
 *   always rank first, with automatic fallback to legacy providers if empty.
 */
export class BlendedProvider implements QobuzProvider {
  constructor(private readonly sources: BlendedConfig) {}

  async search(
    query: string,
    quality: Quality,
    atmos: string,
  ): Promise<QobuzTrack[]> {
    const upstreamP = this.sources.upstream
      ? safeSearch(this.sources.upstream, "upstream", query, quality, atmos)
      : Promise.resolve<QobuzTrack[]>([]);
    const tidalP = safeSearch(this.sources.tidal, "tidal", query, quality, atmos);
    const studioP = safeSearch(this.sources.studio, "gdstudio", query, quality, atmos);

    const [upstreamTracks, tidalTracks, studioTracks] = await Promise.all([
      upstreamP,
      tidalP,
      studioP,
    ]);
    const primary = [...upstreamTracks, ...tidalTracks, ...studioTracks];
    if (primary.length > 0) return primary;

    return await safeSearch(this.sources.legacy, "legacy", query, quality, atmos);
  }

  async getStream(
    trackId: string,
    quality: Quality,
    atmos: string,
  ): Promise<QobuzStream | null> {
    const sep = trackId.indexOf(":");
    if (sep <= 0) return null;
    const prefix = trackId.slice(0, sep);
    const upstreamId = trackId.slice(sep + 1);
    if (prefix === "upstream" && this.sources.upstream)
      return this.sources.upstream.getStream(upstreamId, quality, atmos);
    if (prefix === "tidal")
      return this.sources.tidal.getStream(upstreamId, quality, atmos);
    if (prefix === "gdstudio")
      return this.sources.studio.getStream(upstreamId, quality, atmos);
    if (prefix === "legacy")
      return this.sources.legacy.getStream(upstreamId, quality, atmos);
    return null;
  }
}

async function safeSearch(
  provider: QobuzProvider,
  prefix: string,
  query: string,
  quality: Quality,
  atmos: string,
): Promise<QobuzTrack[]> {
  try {
    const tracks = await provider.search(query, quality, atmos);
    return tracks.map((t) => ({ ...t, upstreamId: `${prefix}:${t.upstreamId}` }));
  } catch {
    return [];
  }
}
