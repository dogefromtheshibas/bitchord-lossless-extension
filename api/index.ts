import { createApp } from "../src/router.js";

export const config = {
  runtime: "edge",
};

const app = createApp(
  typeof process !== "undefined" && process.env ? process.env : {},
);

export default function vercelEdgeHandler(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/api/index" || url.pathname === "/api/index.ts") {
    const forwardedPath = url.searchParams.get("__path");
    if (forwardedPath !== null) {
      url.searchParams.delete("__path");
      const cleanPath = forwardedPath.startsWith("/")
        ? forwardedPath
        : `/${forwardedPath}`;
      const query = url.searchParams.toString();
      const rewritten = new Request(
        `${url.origin}${cleanPath}${query ? `?${query}` : ""}`,
        {
          method: request.method,
          headers: request.headers,
        },
      );
      return app.fetch(rewritten);
    }
  }
  return app.fetch(request);
}
