<p align="center">
  <img src="assets/banner.png" alt="BitChord Hi-Res Max & Lossless Extension" width="100%">
</p>

<p align="center">
  A <strong>100% self-hosted, 100% free cloud</strong> audio addon for <strong>BitChord</strong> and <strong>Echo Music</strong> — delivering <strong>Full Hi-Res Max (up to 24-bit / 192 kHz FLAC)</strong>, <strong>16-bit Lossless CD FLAC</strong>, <strong>Dolby Atmos</strong>, and <strong>MP3 320 / 192 / 128 / 64 kbps</strong> on <strong>every device</strong> (no PC required, works 24/7 on Vercel Edge or Cloudflare Workers).
</p>

> [!CAUTION]
> **SoundCloud Support Permanently Discontinued (`v1.6.0`):** An unmaintainable error was discovered in the SoundCloud integration that makes SoundCloud unusable going forward. Because it can no longer be maintained reliably, **SoundCloud (`/` fallback and `/sc`) has been permanently removed and will no longer be available**. Please use only the single main addon URL below.

---

## What You Get (1:1 Out of the Box)

- **Always Highest Quality First (`default: "max"`):** Automatically selects the highest resolution available on every track — from **24-bit / 192 kHz Hi-Res FLAC** down through **96 kHz / 48 kHz / 44.1 kHz**, **16-bit Lossless FLAC**, **320 kbps**, **192 kbps**, **128 kbps**, and **64–96 kbps**.
- **Honest Original Format Reporting (No Fake Badges):** Never stamps fake `"Hi-Res Lossless"`, `"Lossless"`, or `"Dolby Atmos"` onto tracks that aren't. Reads the real first 42 bytes (`Range: bytes=0-41`, `fLaC STREAMINFO`) of `.flac` files to report exact bit depth (`16-bit` / `24-bit`) and sample rate (`44.1` / `48` / `96` / `192 kHz`), reserving `"Hi-Res FLAC"` strictly for true `≥24-bit / >48 kHz` masters and preserving real Dolby Atmos metadata only when genuinely present.
- **Instant BitChord Android Auto-Upgrade & Max-Res Offline Downloads:**
  - Hydrates **exact track durations** so BitChord Android's strict `±2s` length check (`strictLength`) auto-upgrades songs automatically when you press Play.
  - Explicitly sets `"checkValidLossless": 0` (works on **any device** — USB/wired DACs, phone speakers, and standard SBC/AAC/aptX Bluetooth headphones).
  - Explicitly sets `"allowDownloads": 1` (downloads offline at maximum track quality).
- **Dolby Atmos & Tidal Hi-Res Ready:** Respects BitChord's native **Dolby Atmos** setting (strict stereo when OFF; real official `ec-3`/`ac-4` Dolby Atmos only when ON and genuinely available on the track) and integrates **Tidal `hifi-api`** (BTS + DASH 24-bit/192 kHz + Dolby Atmos on `/` and `/t`) with zero cold-start delay.
- **Edge-Cached Low Latency:** Runs directly on **Vercel Edge Runtime** (or **Cloudflare Workers**) with Edge CDN caching (`Vercel-CDN-Cache-Control`), parallel top-1 stream pre-warming, and **zero processes on your PC**.

---

## Quick Setup (Deploy Your Own Private Instance in 30 Seconds)

Every user deploys **their own private copy** to their own free Vercel (or Cloudflare) account — 1:1 identical, with your own private URL.

### Option A: Deploy to Vercel Edge *(Recommended — 1 Click, Free Hobby Plan)*

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/RaulKong878/bitchord-lossless-extension&project-name=bitchord-lossless-extension&repository-name=bitchord-lossless-extension&env=QOBUZ_ID_SECRET&envDescription=Random%2032-byte%20secret%20used%20to%20sign%20track%20IDs.%20Generate%20with%20openssl%20rand%20-hex%2032&envLink=https://github.com/RaulKong878/bitchord-lossless-extension%23configuration)

1. Click **Deploy with Vercel** above and sign in with GitHub.
2. When prompted for **`QOBUZ_ID_SECRET`**, paste any random 32+ character string (e.g. generated with `openssl rand -hex 32`).
3. Click **Deploy** — Vercel builds and deploys your **Edge Function** automatically in ~15 seconds.
4. Copy **your** production URL from the Vercel dashboard (e.g. `https://your-project-name.vercel.app`). Do **not** append `/manifest.json`, `/search`, or `/stream`.

### Option B: Deploy to Cloudflare Workers *(Free Tier — 100k req/day)*

[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/RaulKong878/bitchord-lossless-extension)

Optionally set `QOBUZ_ID_SECRET` in your Worker's environment variables, then copy your `https://bitchord-lossless-extension.<your-subdomain>.workers.dev` URL.

---

## Connect to BitChord (Android & Desktop)

> [!TIP]
> **Need BitChord for Android or PC (Windows & Linux)?**
> - **Android**: Official Android app — [kushagrasinghx/BitChord](https://github.com/kushagrasinghx/BitChord/releases).
> - **Windows & Linux Desktop**: Check out **[BitChord Desktop Revived](https://github.com/Bntagaaa/BitChord-Desktop-Revived)** by [@Bntagaaa](https://github.com/Bntagaaa) — a community-maintained desktop revival for Windows and Linux featuring a refined Apple Music-style UI, Spotify Canvas & synced lyrics, equalizer & Automix, Discord Rich Presence, Last.fm/ListenBrainz scrobbling, and native media controls. Many people don't realize there's an actively maintained Windows & Linux desktop revival — check it out and show it some love!

1. Open **BitChord** → **Settings → Sources → Add an Addon**.
2. Add your **Main Source (Hi-Res Max + Lossless + Dolby Atmos)**:
   - **Name**: `BitChord Hi-Res Max`
   - **Server URL**: `https://your-project-name.vercel.app`
3. **Recommended BitChord Settings (for instant mobile auto-upgrade & max downloads):**
   - Move your addon **above YouTube Music** in **Settings → Sources**.
   - In **Settings → Audio Quality**, set **Wi-Fi** and **Mobile Data** to **Lossless** (so BitChord queries lossless addons on both Wi-Fi and cellular).
   - Enable **Direct Source Stream** if you want songs to start directly in Hi-Res FLAC from the first note.
   - In **Settings → Downloads**, set download quality to **Lossless** to save tracks at maximum resolution.

---

## Quality Tiers (Ordered Highest → Lowest)

BitChord automatically picks the first option (`max`) by default, or you can pick any tier manually inside **Settings → Sources → Quality**:

| Value | Label | Behavior |
| :---: | :--- | :--- |
| `max` *(default)* | **Max Auto (Hi-Res 24-bit/192kHz → Lossless → Best)** | Always delivers the highest bit depth & sample rate available on the track |
| `atmos` | **Dolby Atmos + Hi-Res Max (Auto Fallback)** | Prefers Dolby Atmos mix when available, then falls back through Hi-Res FLAC → Lossless → 320 |
| `hires` | **Hi-Res Lossless (24-bit / up to 192 kHz FLAC)** | Targets 24-bit Hi-Res FLAC with automatic fallback |
| `lossless` | **Lossless CD (16-bit / 44.1 kHz FLAC)** | Targets 16-bit CD-quality FLAC |
| `high` | **High (320 kbps MP3 / AAC)** | Fast 320 kbps streaming (ideal for mobile data / Bluetooth) |
| `medium` | **Medium (192 kbps MP3)** | Balanced bandwidth & quality |
| `low` | **Low (128 kbps MP3)** | Low data usage |
| `lowest` | **Minimum (64–96 kbps)** | Ultra-low data usage |

The server strictly honors BitChord's built-in **Dolby Atmos** toggle (`?atmos=auto` when enabled on a Dolby-capable device; strict stereo `atmos=off` whenever omitted or disabled) — never applying fake spatial effects or fake Atmos badges to stereo tracks.

---

## Configuration (Environment Variables)

```dotenv
# Required
QOBUZ_ID_SECRET=                   # generate with: openssl rand -hex 32

# Optional (defaults shown)
QOBUZ_PROVIDER=multi               # multi | tidal | gdstudio | qobuzdl | http | stub
UPSTREAM_ADDON_URL=                # optional private BitChord-compatible addon URL(s) to chain first
GDSTUDIO_BASE_URL=https://music-api.gdstudio.xyz
GDSTUDIO_SOURCE=netease
TIDAL_HIFI_BASE_URL=               # optional comma-separated Tidal hifi-api URL(s)
LOSSLESS_SOURCES_URL=https://raw.githubusercontent.com/kipavy/spotube-plugin-lossless-sources/main/sources.json
QOBUZ_UPSTREAM_BASE_URL=https://qobuz-dll.foreyou.workers.dev
LASTBABE_BASE_URL=https://lastbabe.velixir.run
MONOCHROME_BASE_URL=https://tracks.monochrome.st
DEEZER_BASE_URL=https://dzr.tabs-vs-spaces.wtf
ELJOHNZC_BASE_URL=https://eljohnzc-addon.de.deplexo.com/4433c7caff7fd070309e
INSTABLE_BASE_URL=https://instable.arcod.xyz
```

### Provider Routing

| Route Prefix | Provider | Target Quality |
| :---: | :--- | :--- |
| `/` *(root)* | Blended Multi (Optional Private Upstream + Tidal Hi-Res/Atmos + NetEase FLAC) | 24-bit/192kHz Hi-Res FLAC → Atmos → 16-bit FLAC → 320/192/128/64 kbps |
| `/t` | Tidal Hi-Res & Dolby Atmos (`hifi-api`, BTS + DASH) | 24-bit/192kHz Hi-Res FLAC / Dolby Atmos / Lossless |
| `/g` | GDStudio NetEase (isolated, exact durations + FLAC header probe) | 24-bit FLAC / 16-bit FLAC / MP3 320 / 192 / 128 |
| `/sc` | ~~SoundCloud~~ *(Permanently discontinued — HTTP 410)* | Removed due to unmaintainable error |
| `/a` | Qobuz-DL | Lossless |
| `/b` | LastBabe | Lossless |
| `/c` | Monochrome | FLAC |
| `/d` | Deezer | High / Low |
| `/e` | Eljohnzc | Lossless |
| `/f` | Instable | Lossless |

Each route exposes standard BitChord / Echo Music addon endpoints:
- `GET /manifest.json`
- `GET /search?q=<query>&title=<title>&artist=<artist>&quality=<quality>&atmos=<auto|on|off>`
- `GET /stream/:id?quality=<quality>&atmos=<auto|on|off>`
- `GET /health`

---

## Local Development

Requires Node.js 20 or higher.

```bash
# Install dependencies
npm install

# Run test suite (20 tests) and build
npm test
npm run build

# Start local dev server
npm run dev
```

Example requests:

```bash
# Addon manifest
curl http://localhost:3000/manifest.json

# Search Hi-Res / Lossless
curl "http://localhost:3000/search?q=miles+davis+so+what&quality=max&atmos=auto"

# Stream metadata
curl -i "http://localhost:3000/stream/<track_id>?quality=max&atmos=auto"
```

---

## Legal & Disclaimer

- **No Media Stored:** This server operates strictly as a real-time metadata resolver and stream redirector. No audio files or streams are stored on this server.
- **Host Responsibility:** Users deploying and hosting this software are solely responsible for compliance with applicable local laws, regulations, and third-party terms of service.
- **Availability:** Upstream third-party community endpoints may change or experience downtime without notice.
- **Disclaimer:** Independent open-source project not affiliated with BitChord, Echo Music, Tidal, Qobuz, Deezer, or NetEase.

## Credits

- Based on [EchoMusicApp/lossless-extension](https://github.com/EchoMusicApp/lossless-extension) (original providers by [Silly Kat](https://github.com/KATx-dev)).
- Enhanced for **BitChord** with Vercel Edge Runtime, Cloudflare Workers support, NetEase exact-duration hydration, real FLAC `STREAMINFO` probing, and Tidal Hi-Res / Dolby Atmos (`hifi-api`) by [@RaulKong878](https://github.com/RaulKong878).

## License

Licensed under the [GNU General Public License v3.0](LICENSE).
