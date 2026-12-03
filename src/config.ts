export interface Config {
  host: string;
  port: number;
  requestTimeoutMs: number;
  upstreamRetries: number;
  cacheTtlMs: number;
  idSecret: string;
  provider: "stub" | "http" | "qobuzdl" | "gdstudio" | "tidal" | "multi";
  apiBaseUrl?: string;
  searchPath?: string;
  streamPath?: string;
  apiToken?: string;
  gdStudioBaseUrl?: string;
  gdStudioSource?: string;
  upstreamAddonUrls: string[];
  tidalBaseUrls: string[];
  sourcesListUrl?: string;
  lastBabeBaseUrl?: string;
  monochromeBaseUrl?: string;
  deezerBaseUrl?: string;
  eljohnzcBaseUrl?: string;
  instableBaseUrl?: string;
}

type EnvMap = Record<string, string | undefined>;

const positiveInt = (env: EnvMap, name: string, fallback: number): number => {
  const value = Number(env[name] ?? fallback);
  if (!Number.isInteger(value) || value <= 0)
    throw new Error(`${name} must be a positive integer`);
  return value;
};

export function loadConfig(
  env: EnvMap = typeof process !== "undefined" && process.env ? process.env : {},
): Config {
  const provider = (env.QOBUZ_PROVIDER ?? "multi").toLowerCase();
  if (
    provider !== "stub" &&
    provider !== "http" &&
    provider !== "qobuzdl" &&
    provider !== "gdstudio" &&
    provider !== "tidal" &&
    provider !== "multi"
  )
    throw new Error(
      "QOBUZ_PROVIDER must be stub, http, qobuzdl, gdstudio, tidal, or multi",
    );
  const apiBaseUrl =
    env.QOBUZ_API_BASE_URL ??
    env.QOBUZ_UPSTREAM_BASE_URL ??
    "https://qobuz-dll.foreyou.workers.dev";
  if (
    provider === "http" &&
    (!apiBaseUrl || !/^https:\/\//i.test(apiBaseUrl))
  ) {
    throw new Error(
      "QOBUZ_API_BASE_URL must be an HTTPS URL when QOBUZ_PROVIDER=http",
    );
  }
  const upstreamAddonUrls = (env.UPSTREAM_ADDON_URL ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/manifest\.json$/i, "").replace(/\/+$/, ""))
    .filter((s) => /^https:\/\//i.test(s));
  const tidalBaseUrls = (env.TIDAL_HIFI_BASE_URL ?? env.HIFI_API_BASE_URL ?? "")
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter((s) => /^https?:\/\//i.test(s));
  return {
    host: env.HOST ?? "0.0.0.0",
    port: positiveInt(
      env,
      "PORT",
      Number(env.X_ZOHO_CATALYST_LISTEN_PORT) ||
        Number(env.SERVER_PORT) ||
        3000,
    ),
    requestTimeoutMs: positiveInt(env, "REQUEST_TIMEOUT_MS", 6000),
    upstreamRetries: positiveInt(env, "UPSTREAM_RETRIES", 1),
    cacheTtlMs: positiveInt(env, "CACHE_TTL_SECONDS", 300) * 1000,
    idSecret: env.QOBUZ_ID_SECRET ?? "qobuz-EchoMusic-id-secret-v1",
    provider,
    apiBaseUrl,
    searchPath: env.QOBUZ_SEARCH_PATH,
    streamPath: env.QOBUZ_STREAM_PATH,
    apiToken: env.QOBUZ_API_TOKEN,
    gdStudioBaseUrl:
      env.GDSTUDIO_BASE_URL ?? "https://music-api.gdstudio.xyz",
    gdStudioSource: (env.GDSTUDIO_SOURCE ?? "netease").trim().toLowerCase(),
    upstreamAddonUrls,
    tidalBaseUrls,
    sourcesListUrl:
      env.LOSSLESS_SOURCES_URL ??
      "https://raw.githubusercontent.com/kipavy/spotube-plugin-lossless-sources/main/sources.json",
    lastBabeBaseUrl:
      env.LASTBABE_BASE_URL ?? "https://lastbabe.velixir.run",
    monochromeBaseUrl:
      env.MONOCHROME_BASE_URL ?? "https://tracks.monochrome.st",
    deezerBaseUrl:
      env.DEEZER_BASE_URL ?? "https://dzr.tabs-vs-spaces.wtf",
    eljohnzcBaseUrl:
      env.ELJOHNZC_BASE_URL ??
      "https://eljohnzc-addon.de.deplexo.com/4433c7caff7fd070309e",
    instableBaseUrl:
      env.INSTABLE_BASE_URL ?? "https://instable.arcod.xyz",
  };
}
