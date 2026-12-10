import { apiDelete, apiPost } from "../../../shared/api";
import { freeApplicationTextDownload, FREE_APPLICATION_TEXT_EXPORT_TTL_MS,
  type FreeApplicationTextDownloadStarted, type FreeApplicationTextExportLease } from "#shared/applications";
export { freeApplicationTextDownload, FREE_APPLICATION_MAX_EXPORT_BYTES,
  type FreeApplicationTextMimeType, type FreeApplicationTextDownloadRequest, type FreeApplicationTextDownloadStarted } from "#shared/applications";
/** Host-only link: its URL and dismissal capability never enter a frame response. */
export type FreeApplicationPendingTextDownload = { fileName: string; bytes: number; url: string; dismiss: () => void };
export const FREE_APPLICATION_DOWNLOAD_REVOKE_DELAY_MS = FREE_APPLICATION_TEXT_EXPORT_TTL_MS;
type ExportScope = { projectId: string; resourceId: string; version: number };

/** Same-origin authenticated attachments, released on replacement, expiry or frame disposal. */
export function createFreeApplicationTextExporter(scope: ExportScope, onChange?: (download: FreeApplicationPendingTextDownload | null) => void) {
  const path = `/api/free-apps/${encodeURIComponent(scope.resourceId)}/text-exports`;
  const query = new URLSearchParams({ projectId: scope.projectId, version: String(scope.version) });
  let pending: { url: string; timer: number } | null = null;
  let disposed = false, revision = 0;
  function revoke(url: string) { void apiDelete(url).catch(() => undefined); } // The server also expires every lease.
  function release(url: string, notify = true) {
    if (pending?.url !== url) return;
    window.clearTimeout(pending.timer); pending = null; revoke(url);
    if (notify) onChange?.(null);
  }
  return {
    async download(value: unknown): Promise<FreeApplicationTextDownloadStarted> {
      if (disposed) throw new Error("Application frame was closed.");
      const { request, bytes } = freeApplicationTextDownload(value);
      const requestedRevision = ++revision;
      const lease = await apiPost<FreeApplicationTextExportLease>(`${path}?${query}`, request);
      if (!lease || typeof lease.exportId !== "string" || !/^[a-f0-9-]{36}$/u.test(lease.exportId)) throw new Error("Invalid application export response.");
      const url = `${path}/${lease.exportId}?${query}`;
      const remaining = Date.parse(lease.expiresAt) - Date.now();
      if (disposed || revision !== requestedRevision) { revoke(url); throw new Error("Application export was replaced or its frame was closed."); }
      if (lease.fileName !== request.fileName || lease.bytes !== bytes.byteLength || !Number.isFinite(remaining) || remaining <= 0) {
        revoke(url); throw new Error("Application export is unavailable or expired.");
      }
      if (pending) release(pending.url, false);
      pending = { url, timer: window.setTimeout(() => release(url), Math.min(remaining, FREE_APPLICATION_DOWNLOAD_REVOKE_DELAY_MS)) };
      let anchor: HTMLAnchorElement | undefined;
      let clicked = false;
      try {
        anchor = document.createElement("a");
        anchor.href = url; anchor.download = request.fileName; anchor.rel = "noopener"; anchor.hidden = true;
        document.body.appendChild(anchor); anchor.click(); clicked = true;
      } finally {
        anchor?.remove();
        if (!clicked) release(url);
      }
      if (!disposed && pending?.url === url) {
        onChange?.({ url, fileName: request.fileName, bytes: bytes.byteLength, dismiss: () => release(url) });
      }
      // Browsers can still cancel or prompt; this confirms initiation, never a saved file.
      return { started: true, fileName: request.fileName, bytes: bytes.byteLength };
    },
    dispose() {
      disposed = true; revision += 1;
      if (pending) release(pending.url);
    },
    clear() {if (pending) release(pending.url);}
  };
}
