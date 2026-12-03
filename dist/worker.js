import { createApp } from "./router.js";
let cachedKey = "";
let cachedApp;
function envCacheKey(env) {
    return [
        env.QOBUZ_ID_SECRET,
        env.QOBUZ_PROVIDER,
        env.GDSTUDIO_BASE_URL,
        env.GDSTUDIO_SOURCE,
        env.TIDAL_HIFI_BASE_URL,
        env.HIFI_API_BASE_URL,
        env.UPSTREAM_ADDON_URL,
        env.LOSSLESS_SOURCES_URL,
        env.QOBUZ_UPSTREAM_BASE_URL,
        env.MONOCHROME_BASE_URL,
    ].join("\u0000");
}
export default {
    async fetch(request, env = {}) {
        const key = envCacheKey(env);
        if (!cachedApp || key !== cachedKey) {
            cachedKey = key;
            cachedApp = createApp(env);
        }
        return cachedApp.fetch(request);
    },
};
