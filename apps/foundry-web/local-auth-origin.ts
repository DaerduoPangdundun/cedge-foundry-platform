import type { IncomingMessage, ServerResponse } from "node:http";

export function foundryApiProxyOptions(target: string) {
  return { target, changeOrigin: false };
}

/** Canonicalize document entry, before React or authentication runs.
 * API/asset traffic is not redirected; production domain deployments are unaffected.
 */
export function localAuthDocumentRedirect(request: Pick<IncomingMessage, "method" | "url" | "headers">): string | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (!request.headers.accept?.includes("text/html")) return null;
  const host = request.headers.host ?? "";
  if (!/^127\.0\.0\.1(?::\d{1,5})?$/.test(host)) return null;
  const target = new URL(`http://${host}`);
  const requested = new URL(request.url ?? "/", target);
  if (requested.origin !== target.origin || requested.pathname === "/api" || requested.pathname.startsWith("/api/")) return null;
  requested.hostname = "localhost";
  return requested.toString();
}

export function canonicalLocalAuthDocument(request: IncomingMessage, response: ServerResponse, next: () => void): void {
  const location = localAuthDocumentRedirect(request);
  if (!location) { next(); return; }
  response.writeHead(307, { Location: location, "Cache-Control": "no-store" });
  response.end();
}
