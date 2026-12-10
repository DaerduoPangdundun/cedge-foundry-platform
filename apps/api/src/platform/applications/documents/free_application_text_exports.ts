import { randomUUID } from "node:crypto";
import { FREE_APPLICATION_TEXT_EXPORT_TTL_MS, type FreeApplicationTextDownloadRequest, type FreeApplicationTextExportLease } from "#shared/applications";
import { HttpRouteError } from "../../../http/route_helpers.js";

export type FreeApplicationTextExportScope = {
  organizationId: string; spaceId: string; actor: string; projectId: string; resourceId: string; version: number;
};
type Entry = { scope: string; expiresAt: number; request: FreeApplicationTextDownloadRequest; content: Buffer; timer: ReturnType<typeof setTimeout> };
const MAX_BYTES = 32 * 1024 * 1024, MAX_ENTRIES = 128, MAX_PER_SCOPE = 4;

/** Bounded process-local delivery buffer, not project code storage or a public download capability. */
export function createFreeApplicationTextExportStore(now: () => number = Date.now) {
  const entries = new Map<string, Entry>();
  let bytes = 0;
  function remove(id: string) { const entry = entries.get(id); if (entry) { clearTimeout(entry.timer); bytes -= entry.content.length; entries.delete(id); } }
  function purge() { for (const [id, entry] of entries) if (entry.expiresAt <= now()) remove(id); }
  function key(scope: FreeApplicationTextExportScope) {
    return JSON.stringify([scope.organizationId, scope.spaceId, scope.actor, scope.projectId, scope.resourceId, scope.version]);
  }
  return {
    create(scope: FreeApplicationTextExportScope, request: FreeApplicationTextDownloadRequest, content: Uint8Array): FreeApplicationTextExportLease {
      purge();
      const scopeKey = key(scope);
      if ([...entries.values()].filter(entry => entry.scope === scopeKey).length >= MAX_PER_SCOPE
        || entries.size >= MAX_ENTRIES || bytes + content.byteLength > MAX_BYTES) {
        throw new HttpRouteError("too many pending application exports; dismiss a download or retry after expiry", 429);
      }
      const exportId = randomUUID(), expiresAt = now() + FREE_APPLICATION_TEXT_EXPORT_TTL_MS;
      const buffer = Buffer.from(content);
      // Expired data is released even when there are no subsequent requests.
      const timer = setTimeout(() => { if (entries.get(exportId)?.expiresAt === expiresAt) remove(exportId); }, FREE_APPLICATION_TEXT_EXPORT_TTL_MS);
      timer.unref();
      entries.set(exportId, { scope: scopeKey, expiresAt, request: { ...request, content: "" }, content: buffer, timer }); bytes += buffer.length;
      return { exportId, fileName: request.fileName, bytes: buffer.length, expiresAt: new Date(expiresAt).toISOString() };
    },
    get(scope: FreeApplicationTextExportScope, id: string): Entry {
      purge();
      const entry = entries.get(id);
      if (!entry || entry.scope !== key(scope)) throw new HttpRouteError("application export is unavailable or expired", 404);
      return entry;
    },
    revoke(scope: FreeApplicationTextExportScope, id: string) { this.get(scope, id); remove(id); }
  };
}
