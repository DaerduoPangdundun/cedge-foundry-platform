import { createHash } from "node:crypto";
import {cadDeliveryUnavailable,isCadDeliveryUri,readCadDelivery,type CadDeliveryAccess} from "./platform_mcp_cad_delivery.js";

/** Standard MCP resources reuse the exact domain-authorized result/attachment read policy. */
export interface PlatformMcpResourceAccess {
  actor: { userId: string; organizationId: string; spaceId: string };
  scope: { projectId?: string; resourceId?: string; resourceType?: string };
  readResult(resultId: string, signal?: AbortSignal): Promise<unknown>;
  readArtifact?(resultId: string, artifactIndex: number, signal?: AbortSignal): Promise<{ content: Buffer; mediaType: string; sizeBytes: number; sha256: string }>;
  cadDelivery?: CadDeliveryAccess;
  /** Trusted server lookup restores the original saved scope; URI parameters confer no authority. */
  selectResultScope?(uri:unknown,signal?:AbortSignal):Promise<PlatformMcpResourceAccess|undefined>;
}
export const PLATFORM_MCP_RESOURCE_MAX_BYTES = 1024 * 1024;
export const PLATFORM_MCP_RESOURCE_PAGE_BYTES = 64 * 1024;
interface ResourcePage { sha256: string; offset: number }
interface ParsedResource { uri: string; resultId: string; artifactIndex?: number; page?: ResourcePage }
type PlatformMcpResourceContent = ({ uri: string; mimeType: string; text: string } | { uri: string; mimeType: string; blob: string })
  & { _meta?: Record<string, unknown> };
const invalid = () => Object.assign(new Error("Invalid Foundry resource URI or scope."), { code: -32602 });
const unavailable = () => Object.assign(new Error("Foundry resource is unavailable."), { code: -32002 });
const identifier = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 512
  && value !== "." && value !== ".." && !/[\u0000-\u0020\u007f/\\]/u.test(value);
const scopeIdentifier = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 512
  && value === value.trim() && !/[\u0000-\u001f\u007f]/u.test(value);

function prefix(access: PlatformMcpResourceAccess): string {
  const fields = [access.actor.organizationId, access.actor.spaceId, access.actor.userId];
  if (!fields.every(scopeIdentifier)) throw invalid();
  return `foundry://tool-results/${fields.map(encodeURIComponent).join("/")}/`;
}
function suffix(access: PlatformMcpResourceAccess): string {
  const params = new URLSearchParams();
  for (const field of ["projectId", "resourceId", "resourceType"] as const) if (access.scope[field] !== undefined) {
    if (!scopeIdentifier(access.scope[field])) throw invalid();
    params.set(field, access.scope[field]!);
  }
  return params.size ? `?${params}` : "";
}
export function platformMcpResultResourceUri(access: PlatformMcpResourceAccess, resultId: string, artifactIndex?: number): string {
  if (!identifier(resultId) || artifactIndex !== undefined && (!Number.isInteger(artifactIndex) || artifactIndex < 0 || artifactIndex > 1000)) throw invalid();
  return `${prefix(access)}${encodeURIComponent(resultId)}${artifactIndex === undefined ? "" : `/artifacts/${artifactIndex}`}${suffix(access)}`;
}
export function platformMcpResultPageResourceUri(access: PlatformMcpResourceAccess, resultId: string, sha256: string, offset: number, artifactIndex?: number): string {
  const base = platformMcpResultResourceUri(access, resultId, artifactIndex);
  if (!/^[a-f0-9]{64}$/u.test(sha256) || !Number.isSafeInteger(offset) || offset < 0) throw invalid();
  return `${base.split("?")[0]}/pages/${sha256}/${offset}${suffix(access)}`;
}
function parseUri(access: PlatformMcpResourceAccess, uri: unknown): ParsedResource {
  if (typeof uri !== "string" || uri.length > 8192) throw invalid();
  try {
    const parsed = new URL(uri);
    if (parsed.protocol !== "foundry:" || parsed.hostname !== "tool-results" || parsed.port || parsed.username || parsed.password || parsed.hash) throw invalid();
    const segments = parsed.pathname.slice(1).split("/");
    if (![4, 6, 7, 9].includes(segments.length)) throw invalid();
    const resultId = decodeURIComponent(segments[3]);
    const artifactIndex = segments[4] === "artifacts" && /^(0|[1-9][0-9]{0,3})$/.test(segments[5] ?? "") ? Number(segments[5]) : undefined;
    const baseLength = artifactIndex !== undefined ? 6 : 4;
    let page: ResourcePage | undefined;
    if (segments.length !== baseLength) {
      if (segments.length !== baseLength + 3 || segments[baseLength] !== "pages"
        || !/^[a-f0-9]{64}$/u.test(segments[baseLength + 1] ?? "") || !/^(0|[1-9][0-9]*)$/u.test(segments[baseLength + 2] ?? "")) throw invalid();
      page = { sha256: segments[baseLength + 1]!, offset: Number(segments[baseLength + 2]) };
    }
    const canonical = page ? platformMcpResultPageResourceUri(access, resultId, page.sha256, page.offset, artifactIndex)
      : platformMcpResultResourceUri(access, resultId, artifactIndex);
    if (canonical !== uri) throw invalid();
    return { uri, resultId, ...(artifactIndex !== undefined ? { artifactIndex } : {}), ...(page ? { page } : {}) };
  } catch { throw invalid(); }
}
function noCursor(params?: { cursor?: string }) { if (params?.cursor !== undefined) throw Object.assign(new Error("No resource page is available for this cursor."), { code: -32602 }); }

/** Completed result IDs are disclosed only by their authorized calls, never enumerated across users. */
export function listPlatformMcpResources(params?: { cursor?: string }) { noCursor(params); return { resources: [] }; }
export function listPlatformMcpResourceTemplates(access: PlatformMcpResourceAccess | undefined, params?: { cursor?: string }) {
  noCursor(params);
  if (!access) return { resourceTemplates: [] };
  return { resourceTemplates: [
    { uriTemplate: `${prefix(access)}{resultId}${suffix(access)}`, name: "Foundry operation result", mimeType: "application/json",
      description: "Read an operation result with the original actor, tenant and exact project/resource scope. Current credentials and source authority are checked again." },
    { uriTemplate: `${prefix(access)}{resultId}/pages/{sha256}/{offset}${suffix(access)}`, name: "Foundry operation result page", mimeType: "application/json",
      description: "Read the next UTF-8 JSON fragment named by a result manifest. Pages are bound to the current result SHA and recheck the original authority." },
    ...(access.readArtifact ? [{ uriTemplate: `${prefix(access)}{resultId}/artifacts/{artifactIndex}${suffix(access)}`, name: "Foundry result attachment",
      description: "Read an attachment of an authorized operation result. Large attachments return a manifest; the original result and source access are checked again." },
      { uriTemplate: `${prefix(access)}{resultId}/artifacts/{artifactIndex}/pages/{sha256}/{offset}${suffix(access)}`, name: "Foundry attachment page",
        description: "Read a manifest's binary page. The original SHA, actor, tenant, scope and current attachment authority are checked on every read." }] : [])
  ] };
}
export async function readPlatformMcpResource(access: PlatformMcpResourceAccess | undefined, params: { uri?: unknown } | undefined, signal?: AbortSignal): Promise<{ contents: PlatformMcpResourceContent[] }> {
  if (!access) throw unavailable();
  signal?.throwIfAborted();
  if (isCadDeliveryUri(params?.uri)) {
    if (!access.cadDelivery) throw cadDeliveryUnavailable();
    try {return await readCadDelivery(params.uri,access.cadDelivery,signal);}
    catch {signal?.throwIfAborted();throw cadDeliveryUnavailable();}
  }
  if(access.selectResultScope){
    const selected=await access.selectResultScope(params?.uri,signal);
    if(selected)return readPlatformMcpResource(selected,params,signal);
  }
  const parsed = parseUri(access, params?.uri);
  try {
    if (parsed.artifactIndex !== undefined) {
      if (!access.readArtifact) throw unavailable();
      const artifact = await access.readArtifact(parsed.resultId, parsed.artifactIndex, signal);
      signal?.throwIfAborted();
      if (artifact.content.byteLength !== artifact.sizeBytes || !Number.isSafeInteger(artifact.sizeBytes) || artifact.sizeBytes < 0
        || typeof artifact.mediaType !== "string" || artifact.mediaType.length > 256
        || createHash("sha256").update(artifact.content).digest("hex") !== artifact.sha256) throw unavailable();
      if (parsed.page) {
        if (parsed.page.sha256 !== artifact.sha256 || parsed.page.offset >= artifact.sizeBytes) throw unavailable();
        const end = Math.min(parsed.page.offset + PLATFORM_MCP_RESOURCE_PAGE_BYTES, artifact.sizeBytes);
        return bounded({ contents: [{ uri: parsed.uri, mimeType: artifact.mediaType,
          blob: artifact.content.subarray(parsed.page.offset, end).toString("base64"),
          _meta: { "cedge/resultPage": { sha256: artifact.sha256, offset: parsed.page.offset, byteLength: end - parsed.page.offset,
            totalBytes: artifact.sizeBytes, ...(end < artifact.sizeBytes ? { nextPageUri: platformMcpResultPageResourceUri(access, parsed.resultId, artifact.sha256, end, parsed.artifactIndex) } : {}) } } }] });
      }
      if (artifact.sizeBytes > Math.floor(PLATFORM_MCP_RESOURCE_MAX_BYTES * 3 / 4) - 4096) {
        return resultManifest(access, parsed, artifact.content, artifact.mediaType, "binary");
      }
      const response = { contents: [{ uri: parsed.uri, mimeType: artifact.mediaType, blob: artifact.content.toString("base64") }] };
      return responseBytes(response) <= PLATFORM_MCP_RESOURCE_MAX_BYTES ? response : resultManifest(access, parsed, artifact.content, artifact.mediaType, "binary");
    }
    const text = JSON.stringify(await access.readResult(parsed.resultId, signal));
    signal?.throwIfAborted();
    if (text === undefined) throw unavailable();
    if (parsed.page) {
      const bytes = Buffer.from(text, "utf8");
      if (createHash("sha256").update(bytes).digest("hex") !== parsed.page.sha256 || parsed.page.offset >= bytes.length
        || (bytes[parsed.page.offset]! & 0xc0) === 0x80) throw unavailable();
      let end = Math.min(parsed.page.offset + PLATFORM_MCP_RESOURCE_PAGE_BYTES, bytes.length);
      while (end < bytes.length && (bytes[end]! & 0xc0) === 0x80) end--;
      // Each page is a fragment of one JSON document; a page-leading U+FEFF is body data, not a new stream BOM.
      const fragment = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes.subarray(parsed.page.offset, end));
      const page = { kind: "foundry_mcp_result_page", sha256: parsed.page.sha256, offset: parsed.page.offset, byteLength: end - parsed.page.offset,
        totalBytes: bytes.length, encoding: "utf-8", text: fragment,
        ...(end < bytes.length ? { nextPageUri: platformMcpResultPageResourceUri(access, parsed.resultId, parsed.page.sha256, end) } : {}) };
      return bounded({ contents: [{ uri: parsed.uri, mimeType: "application/json", text: JSON.stringify(page) }] });
    }
    const response = { contents: [{ uri: parsed.uri, mimeType: "application/json", text }] };
    return responseBytes(response) <= PLATFORM_MCP_RESOURCE_MAX_BYTES ? response : resultManifest(access, parsed, Buffer.from(text, "utf8"), "application/json", "json-text");
  } catch { signal?.throwIfAborted(); throw unavailable(); }
}

function responseBytes(value: unknown): number { return Buffer.byteLength(JSON.stringify(value), "utf8"); }
function bounded<T>(value: T): T {
  if (responseBytes(value) > PLATFORM_MCP_RESOURCE_MAX_BYTES) throw unavailable();
  return value;
}
function resultManifest(access: PlatformMcpResourceAccess, parsed: ParsedResource, bytes: Buffer, mediaType: string, format: "json-text" | "binary") {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const manifest = { kind: "foundry_mcp_result_manifest", resultId: parsed.resultId, ...(parsed.artifactIndex !== undefined ? { artifactIndex: parsed.artifactIndex } : {}),
    sha256, totalBytes: bytes.length, mediaType, format, pageBytes: PLATFORM_MCP_RESOURCE_PAGE_BYTES, offsetUnit: "bytes",
    firstPageUri: platformMcpResultPageResourceUri(access, parsed.resultId, sha256, 0, parsed.artifactIndex),
    instructions: format === "json-text" ? "Read firstPageUri and nextPageUri in order. Concatenate page.text as UTF-8 and parse JSON only after the final page. Every page rechecks current authority."
      : "Read firstPageUri. Decode each blob and follow _meta['cedge/resultPage'].nextPageUri until absent. Every page rechecks current authority and SHA." };
  return bounded({ contents: [{ uri: parsed.uri, mimeType: "application/json", text: JSON.stringify(manifest) }] });
}
