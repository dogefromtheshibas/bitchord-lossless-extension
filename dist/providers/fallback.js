/**
 * Tries providers in priority order, returning as soon as a live provider
 * yields tracks instead of stalling on offline fallback hosts.
 */
export class PriorityProvider {
    sources;
    constructor(sources) {
        this.sources = sources;
    }
    async search(query, quality, atmos) {
        let lastError;
        let hadEmptySuccess = false;
        for (const source of this.sources) {
            try {
                const tracks = await source.provider.search(query, quality, atmos);
                if (tracks.length > 0) {
                    return tracks.map((track) => ({
                        ...track,
                        upstreamId: `${source.name}:${track.upstreamId}`,
                    }));
                }
                hadEmptySuccess = true;
            }
            catch (error) {
                lastError = error;
            }
        }
        if (hadEmptySuccess)
            return [];
        throw lastError ?? new Error("all audio providers failed");
    }
    async getStream(trackId, quality, atmos) {
        const separator = trackId.indexOf(":");
        if (separator <= 0)
            return null;
        const sourceName = trackId.slice(0, separator);
        const upstreamId = trackId.slice(separator + 1);
        const source = this.sources.find((candidate) => candidate.name === sourceName);
        return source ? source.provider.getStream(upstreamId, quality, atmos) : null;
    }
}
