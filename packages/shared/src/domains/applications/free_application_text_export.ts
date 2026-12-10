/** Text-only, caller-supplied exports. This contract never accepts URLs or source file paths. */
export type FreeApplicationTextMimeType = "text/csv" | "text/tab-separated-values" | "application/json" | "text/plain" | "text/markdown";
export type FreeApplicationTextDownloadRequest = { fileName: string; content: string; mimeType: FreeApplicationTextMimeType };
export type FreeApplicationTextDownloadStarted = { started: true; fileName: string; bytes: number };
export type FreeApplicationTextExportLease = { exportId: string; fileName: string; bytes: number; expiresAt: string };
export const FREE_APPLICATION_MAX_EXPORT_BYTES = 2 * 1024 * 1024;
export const FREE_APPLICATION_TEXT_EXPORT_TTL_MS = 60_000;
const EXTENSIONS: Record<FreeApplicationTextMimeType, string> = {
  "text/csv": ".csv", "text/tab-separated-values": ".tsv", "application/json": ".json", "text/plain": ".txt", "text/markdown": ".md"
};

/** The host and HTTP endpoint apply exactly the same filename, MIME and UTF-8 limits. */
export function freeApplicationTextDownload(value: unknown): { request: FreeApplicationTextDownloadRequest; bytes: Uint8Array } {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid application text export.");
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some(key => !["fileName", "content", "mimeType"].includes(key))) throw new Error("Invalid application text export fields.");
  const { fileName, content, mimeType } = input;
  if (typeof fileName !== "string" || !fileName || fileName.length > 120 || fileName !== fileName.trim()
    || /[<>:"/\\|?*\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(fileName) || /[. ]$/u.test(fileName)) {
    throw new Error("Use a text export filename without paths or control characters, up to 120 characters.");
  }
  try { encodeURIComponent(fileName); } catch { throw new Error("Text export filename must contain valid Unicode."); }
  const deviceName = fileName.split(".")[0].trimEnd();
  if (/^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9\u00b9\u00b2\u00b3]|LPT[1-9\u00b9\u00b2\u00b3])$/iu.test(deviceName)) {
    throw new Error("Text export filename is a reserved device name.");
  }
  if (typeof mimeType !== "string" || !Object.hasOwn(EXTENSIONS, mimeType)) throw new Error("Unsupported application text export type.");
  const extension = EXTENSIONS[mimeType as FreeApplicationTextMimeType];
  if (!fileName.toLowerCase().endsWith(extension) || fileName.length <= extension.length) throw new Error("Text export filename extension must match its MIME type.");
  if (typeof content !== "string") throw new Error("Text export content must be a string.");
  if (content.length > FREE_APPLICATION_MAX_EXPORT_BYTES) throw new Error("Application text export exceeds 2 MiB of UTF-8 content.");
  const bytes = new TextEncoder().encode(content);
  if (bytes.byteLength > FREE_APPLICATION_MAX_EXPORT_BYTES) throw new Error("Application text export exceeds 2 MiB of UTF-8 content.");
  return { request: { fileName, content, mimeType: mimeType as FreeApplicationTextMimeType }, bytes };
}
