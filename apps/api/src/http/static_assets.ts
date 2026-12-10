import { open, realpath } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import type { ServerResponse } from "node:http";
import { extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { sendText } from "./http.js";

export interface PlatformStaticAssetMount {
  pathname: string;
  distRoot: string;
  appName: string;
}

export const MAX_STATIC_HTML_BYTES = 4 * 1024 * 1024;

function contentType(path: string): string {
  const ext = extname(path).toLowerCase();
  if (ext === ".html") return "text/html; charset=utf-8";
  if (ext === ".txt") return "text/plain; charset=utf-8";
  if (ext === ".js") return "text/javascript; charset=utf-8";
  if (ext === ".wasm") return "application/wasm";
  if (ext === ".css") return "text/css; charset=utf-8";
  if (ext === ".svg") return "image/svg+xml";
  if (ext === ".json") return "application/json; charset=utf-8";
  if (ext === ".woff2") return "font/woff2";
  if (ext === ".woff") return "font/woff";
  if (ext === ".ttf") return "font/ttf";
  if (ext === ".eot") return "application/vnd.ms-fontobject";
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".mp4") return "video/mp4";
  if (ext === ".ico") return "image/x-icon";
  return "application/octet-stream";
}

function staticVideoRange(
  header: string | undefined,
  size: number
): { start: number; end: number } | "unsatisfiable" | undefined {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header?.trim() ?? "");
  if (!match || (!match[1] && !match[2])) return undefined;
  const [, first, last] = match;
  const start = first ? Number(first) : Math.max(0, size - Number(last));
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  return start <= end ? { start, end } : "unsatisfiable";
}

async function serveStaticFrom(
  urlPath: string,
  response: ServerResponse,
  distRoot: string,
  appName: string,
  assetMountPath = ""
): Promise<void> {
  const legalDocument = /^\/(privacy|terms)\/?$/.exec(urlPath);
  const normalized = legalDocument ? `/${legalDocument[1]}.html` : urlPath === "/" ? "/index.html" : urlPath;
  const target = resolveStaticAssetPath(distRoot, normalized);
  if (!target) {
    sendText(response, "Forbidden", 403);
    return;
  }
  try {
    const canonicalRoot = await realpath(distRoot);
    const finalTarget = await resolveExistingStaticAsset(target, join(distRoot, "index.html"));
    if (!finalTarget) {
      sendText(response, "Not Found", 404);
      return;
    }
    if (!pathInsideRoot(canonicalRoot, finalTarget)) {
      sendText(response, "Forbidden", 403);
      return;
    }
    const handle = await open(finalTarget, "r");
    try {
      const info = await handle.stat();
      if (!info.isFile()) throw new Error("Static asset is not a file");
      const type = contentType(finalTarget);
      const headers = {
        "Cache-Control": staticAssetCacheControl(finalTarget, type),
        "Content-Type": type,
        "X-Content-Type-Options": "nosniff"
      };
      if (!type.startsWith("text/html")) {
        const isVideo = type === "video/mp4";
        const assetHeaders = isVideo ? { ...headers, "Accept-Ranges": "bytes" } : headers;
        const { method, headers: requestHeaders } = response.req;
        const range = isVideo && method === "GET" && !requestHeaders["if-range"]
          ? staticVideoRange(requestHeaders.range, info.size)
          : undefined;
        if (range === "unsatisfiable") {
          response.writeHead(416, { ...assetHeaders, "Content-Range": `bytes */${info.size}`, "Content-Length": 0 });
          response.end();
          return;
        }
        response.writeHead(range ? 206 : 200, {
          ...assetHeaders,
          ...(range && { "Content-Range": `bytes ${range.start}-${range.end}/${info.size}` }),
          "Content-Length": range ? range.end - range.start + 1 : info.size
        });
        if (method === "HEAD") {
          response.end();
          return;
        }
        await pipeline(handle.createReadStream({ autoClose: false, ...range }), response);
        return;
      }
      if (info.size > MAX_STATIC_HTML_BYTES) {
        sendText(response, "Static HTML asset exceeds the allowed size.", 503);
        return;
      }
      const body = await readExactStaticAsset(handle, info.size);
      const responseBody =
        assetMountPath
          ? Buffer.from(
              body
                .toString("utf8")
                .replace(/(src|href)="\/assets\//g, `$1="${assetMountPath}/assets/`)
                .replace(/(src|href)='\/assets\//g, `$1='${assetMountPath}/assets/`),
              "utf8"
            )
          : body;
      response.writeHead(200, {
        ...headers,
        "Content-Length": responseBody.length
      });
      response.end(responseBody);
    } finally {
      await handle.close().catch(() => undefined);
    }
  } catch {
    if (response.headersSent) response.destroy();
    else sendText(response, `${appName} has not been built. Run npm run build.`, 503);
  }
}

async function resolveExistingStaticAsset(target: string, fallback: string): Promise<string | undefined> {
  try {
    return await realpath(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    if (target.includes(`${sep}assets${sep}`)) return undefined;
    return realpath(fallback);
  }
}

function staticAssetCacheControl(path: string, type: string): string {
  if (type.startsWith("text/html")) return "no-cache";
  return /-[A-Za-z0-9_-]{8,}\.[^.]+$/u.test(path)
    ? "public, max-age=31536000, immutable"
    : "no-cache";
}

function pathInsideRoot(root: string, target: string): boolean {
  const pathFromRoot = relative(root, target);
  return pathFromRoot === ""
    || (!pathFromRoot.startsWith(`..${sep}`) && pathFromRoot !== ".." && !isAbsolute(pathFromRoot));
}

async function readExactStaticAsset(
  handle: Awaited<ReturnType<typeof open>>,
  byteLength: number
): Promise<Buffer> {
  const body = Buffer.allocUnsafe(byteLength);
  let offset = 0;
  while (offset < body.length) {
    const { bytesRead } = await handle.read(body, offset, body.length - offset, offset);
    if (!bytesRead) throw new Error("Static asset ended before its declared size");
    offset += bytesRead;
  }
  return body;
}

export function resolveStaticAssetPath(distRoot: string, urlPath: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return undefined;
  }
  const root = resolve(distRoot);
  const target = resolve(root, `.${decoded}`);
  const pathFromRoot = relative(root, target);
  if (pathFromRoot === "" || (!pathFromRoot.startsWith(`..${sep}`) && pathFromRoot !== ".." && !isAbsolute(pathFromRoot))) {
    return target;
  }
  return undefined;
}

function relativeMountedPath(urlPath: string, mountPath: string): string {
  return urlPath === mountPath ? "/" : urlPath.slice(mountPath.length) || "/";
}

export function createStaticAssetHandler({ webDist, mounts = [] }: {
  webDist: string;
  mounts?: readonly PlatformStaticAssetMount[];
}): (urlPath: string, response: ServerResponse) => Promise<void> {
  return (urlPath, response) => {
    const mount = mounts.find(({ pathname }) => urlPath === pathname || urlPath.startsWith(`${pathname}/`));
    if (!mount) return serveStaticFrom(urlPath, response, webDist, "Web app");
    return serveStaticFrom(relativeMountedPath(urlPath, mount.pathname), response, mount.distRoot, mount.appName, mount.pathname);
  };
}
