/**
 * Reads the exact FLAC STREAMINFO binary header (RFC 9639, first 42 bytes)
 * using an HTTP Range request (`bytes=0-41`) so BitChord receives exact
 * hardware sample rate (Hz) and bit depth (16/24/32-bit) with ~40ms overhead.
 */

export interface FlacStreamInfo {
  sampleRate: number;
  channels: number;
  bitDepth: number;
  durationSec?: number;
}

export function parseFlacStreamInfo(bytes: Uint8Array): FlacStreamInfo | null {
  if (bytes.length < 26) return null;
  // Magic bytes "fLaC"
  if (
    bytes[0] !== 0x66 ||
    bytes[1] !== 0x4c ||
    bytes[2] !== 0x61 ||
    bytes[3] !== 0x43
  ) {
    return null;
  }
  // First metadata block must be STREAMINFO (type 0)
  const blockType = bytes[4] & 0x7f;
  if (blockType !== 0) return null;

  const sampleRate = (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >> 4);
  const channels = ((bytes[20] >> 1) & 0x07) + 1;
  const bitDepth = (((bytes[20] & 0x01) << 4) | (bytes[21] >> 4)) + 1;
  if (sampleRate < 8000 || sampleRate > 768000 || bitDepth < 8 || bitDepth > 32) {
    return null;
  }

  const highSamples = bytes[21] & 0x0f;
  const lowSamples =
    ((bytes[22] << 24) >>> 0) +
    (bytes[23] << 16) +
    (bytes[24] << 8) +
    bytes[25];
  const totalSamples = highSamples * 4294967296 + lowSamples;
  const durationSec =
    totalSamples > 0 ? Math.round(totalSamples / sampleRate) : undefined;

  return { sampleRate, channels, bitDepth, durationSec };
}

export async function probeFlacHeader(
  url: string,
  timeoutMs = 350,
  fetchFn: typeof fetch = fetch,
): Promise<FlacStreamInfo | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchFn(url, {
      headers: { Range: "bytes=0-41" },
      signal: controller.signal,
    });
    if (!response.ok && response.status !== 206) return null;
    const buf = new Uint8Array(await response.arrayBuffer());
    return parseFlacStreamInfo(buf);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
