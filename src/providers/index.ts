import type { Config } from "../config.js";
import type { QobuzProvider } from "../types.js";
import type { TtlCache } from "../cache.js";
import { StubQobuzProvider } from "./stub.js";
import { HttpQobuzProvider } from "./http.js";
import { QobuzDlProvider } from "./qobuzdl.js";
import { LastBabeProvider } from "./lastbabe.js";
import { RacingProvider } from "./racing.js";
import { MonochromeProvider } from "./monochrome.js";
import { RemoteAddonProvider } from "./remote-addon.js";
import { InstableProvider } from "./instable.js";
import { GdStudioProvider } from "./gdstudio.js";
import { TidalHifiProvider } from "./tidal.js";
import { UpstreamAddonProvider } from "./upstream-addon.js";
import { BlendedProvider } from "./blended.js";

export type IsolatedSource =
  | "qobuzdl"
  | "lastbabe"
  | "monochrome"
  | "deezer"
  | "eljohnzc"
  | "instable"
  | "gdstudio"
  | "tidal"
  | "upstream";

export function createProvider(
  config: Config,
  dashStore?: TtlCache<string>,
): QobuzProvider {
  if (config.provider === "tidal")
    return new TidalHifiProvider(config, { dashStore });
  if (config.provider === "gdstudio") return new GdStudioProvider(config);
  if (config.provider === "qobuzdl") return new QobuzDlProvider(config);
  if (config.provider === "multi") {
    const upstream =
      config.upstreamAddonUrls.length > 0
        ? new UpstreamAddonProvider(config)
        : undefined;
    return new BlendedProvider({
      upstream,
      tidal: new TidalHifiProvider(config, { dashStore }),
      studio: new GdStudioProvider(config),
      legacy: new RacingProvider([
        { name: "qobuzdl", provider: new QobuzDlProvider(config) },
        { name: "monochrome", provider: new MonochromeProvider(config) },
      ]),
    });
  }
  if (config.provider === "http") return new HttpQobuzProvider(config);
  return new StubQobuzProvider();
}

export function createSourceProvider(
  config: Config,
  source: IsolatedSource,
  dashStore?: TtlCache<string>,
): QobuzProvider {
  if (source === "upstream") return new UpstreamAddonProvider(config);
  if (source === "tidal")
    return new TidalHifiProvider(config, { dashStore });
  if (source === "gdstudio") return new GdStudioProvider(config);
  if (source === "qobuzdl")
    return new QobuzDlProvider({
      ...config,
      apiBaseUrl: config.apiBaseUrl ?? "https://qobuz-dll.foreyou.workers.dev",
    });
  if (source === "monochrome") return new MonochromeProvider(config);
  if (source === "deezer") return new RemoteAddonProvider(config);
  if (source === "eljohnzc")
    return new RemoteAddonProvider(config, config.eljohnzcBaseUrl);
  if (source === "instable") return new InstableProvider(config);
  return new LastBabeProvider(config);
}
