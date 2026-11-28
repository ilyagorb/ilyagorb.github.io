// Local static dev server with HTTP Range support (required by PMTiles in tiles/).
// Usage: node tools/serve.mjs [port]

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const HOST = process.env.HOST || "127.0.0.1";
const START_PORT = Number(process.env.PORT || process.argv[2] || 3000);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".geojson": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".pbf": "application/x-protobuf",
  ".pmtiles": "application/vnd.pmtiles",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
};

function safePath(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split("?")[0].split("#")[0]);
  } catch {
    return null;
  }
  const rel = normalize(decoded).replace(/^([/\\])+/, "");
  const full = resolve(join(ROOT, rel));
  if (full !== ROOT && !full.startsWith(ROOT + sep)) return null;
  return full;
}

const server = createServer(async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }

  let filePath = safePath(req.url || "/");
  if (!filePath) {
    res.writeHead(400).end("Bad request");
    return;
  }

  let info;
  try {
    info = await stat(filePath);
    if (info.isDirectory()) {
      filePath = join(filePath, "index.html");
      info = await stat(filePath);
    }
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
    return;
  }

  const size = info.size;
  const type = MIME[extname(filePath).toLowerCase()] || "application/octet-stream";
  const etag = `"${size.toString(16)}-${Math.trunc(info.mtimeMs).toString(16)}"`;
  const baseHeaders = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
    ETag: etag,
  };

  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (m[1] === "" && m[2] === "")) {
      res.writeHead(416, { ...baseHeaders, "Content-Range": `bytes */${size}` }).end();
      return;
    }
    let start = m[1] === "" ? Math.max(0, size - Number(m[2])) : Number(m[1]);
    let end = m[1] === "" ? size - 1 : m[2] === "" ? size - 1 : Math.min(size - 1, Number(m[2]));
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= size) {
      res.writeHead(416, { ...baseHeaders, "Content-Range": `bytes */${size}` }).end();
      return;
    }
    res.writeHead(206, {
      ...baseHeaders,
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": end - start + 1,
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  if (req.headers["if-none-match"] === etag) {
    res.writeHead(304, baseHeaders).end();
    return;
  }

  res.writeHead(200, { ...baseHeaders, "Content-Length": size });
  if (req.method === "HEAD") {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
});

const CANDIDATES = [...new Set([START_PORT, 3000, 4173, 5500, 8787, 9090, 0])];

function listen(idx = 0) {
  const port = CANDIDATES[idx];
  server.once("error", (err) => {
    if ((err.code === "EACCES" || err.code === "EADDRINUSE") && idx + 1 < CANDIDATES.length) {
      listen(idx + 1);
      return;
    }
    throw err;
  });
  server.listen(port, HOST, () => {
    console.log(`Serving ${ROOT} at http://${HOST}:${server.address().port}/`);
  });
}

listen();
