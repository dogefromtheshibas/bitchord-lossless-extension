import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { createApp, parseQuality } from "./router.js";

const { config, fetch: fetchHandler } = createApp(process.env);

export async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const protoHeader = req.headers["x-forwarded-proto"];
  const proto =
    (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader)
      ?.split(",")[0]
      ?.trim() || "http";
  const hostHeader = req.headers["x-forwarded-host"] ?? req.headers.host;
  const host =
    (Array.isArray(hostHeader) ? hostHeader[0] : hostHeader)
      ?.split(",")[0]
      ?.trim() || `localhost:${config.port}`;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === "string") headers.set(key, value);
    else if (Array.isArray(value)) headers.set(key, value.join(", "));
  }

  const request = new Request(`${proto}://${host}${req.url ?? "/"}`, {
    method: req.method ?? "GET",
    headers,
  });

  const response = await fetchHandler(request);
  const outHeaders: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    outHeaders[key] = value;
  });
  res.writeHead(response.status, outHeaders);
  if (req.method === "HEAD" || response.body === null) {
    res.end();
    return;
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  res.end(buffer);
}

const app = createServer((req, res) => {
  void handler(req, res);
});

if (process.env.VERCEL !== "1") {
  app.listen(config.port, config.host, () => {
    console.log(
      JSON.stringify({
        level: "info",
        msg: "BitChord Hi-Res & Lossless addon listening",
        host: config.host,
        port: config.port,
        provider: config.provider,
      }),
    );
  });
  app.on("error", (error) => {
    console.error(error);
    process.exit(1);
  });
}

export { app, parseQuality };
export default handler;
