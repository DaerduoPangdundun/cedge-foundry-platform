import type {PlatformOperationContext, PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import type {PlatformOperationTarget, PlatformOperationSdkAuthoritySnapshot} from "#shared/platform-operations";
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";
import {resolveFileOperationAuthority as resolve, fileUnavailable, type FileOperationServices} from "./file_operation_authority.js";
import {FILE_OPERATIONS, fileOperationInput, fileOperationOutput, type FileAction} from "./file_operation_contract.js";
import {readVerifiedFileWindow, decodeFileUtf8Window} from "./file_operation_read.js";
export {FILE_OPERATIONS} from "./file_operation_contract.js";
export type {FileOperationServices} from "./file_operation_authority.js";
const provider = "platform.files.snapshot.v1";

/** Native business file content; private app/code payloads retain their separate owner authorization. */
export function projectFileOperationContributions(services: FileOperationServices) {
  const owner = {kind: "platform" as const, id: "files", version: "1.0.0"};
  async function read(action: FileAction, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    const current = await resolve(services, context, input);
    const selection = {branchName: current.branchName, transactionId: current.transactionId, branchHead: current.branchHead, catalogSha256: current.catalogSha256};
    let value: unknown;
    if (action === "catalog" || action === "history") {
      let all: unknown[] = current.catalog;
      if (action === "history") {
        if (!current.service.listResourceFileTransactions) return fileUnavailable("Native file history is unavailable.", 503);
        all = []; let cursor: string | undefined;
        for (let page = 0; page < 11; page++) {
          const response = await current.service.listResourceFileTransactions(current.projectId, current.resourceId, {...current.projectAccess, limit: 100, ...(cursor ? {cursor} : {})});
          all.push(...response.items.map(({transactionId, transactionType, status, committedAt, fileCount}) => ({transactionId, transactionType, status, committedAt, fileCount})));
          if (all.length > 1000) return fileUnavailable("History exceeds its bounded snapshot budget.", 413);
          if (!response.page.nextCursor) {cursor = undefined; break;} cursor = response.page.nextCursor;
        }
        if (cursor) return fileUnavailable("History exceeds its bounded snapshot budget.", 413);
      }
      const offset = Number(input.offset ?? 0), limit = Number(input.limit ?? 100), items = all.slice(offset, offset + limit);
      value = {items, offset, total: all.length, nextOffset: offset + items.length < all.length ? offset + items.length : null};
    } else if (action === "inspect") {
      value = current.catalog.find(file => file.fileId === input.fileId);
      if (!value) return fileUnavailable("File does not belong to the selected snapshot.", 404);
    } else {
      const maxText = 48 * 1024;
      if (action === "text" && Number(input.length ?? maxText) > maxText) return fileUnavailable("Text window exceeds its byte budget.", 400);
      const result = await readVerifiedFileWindow(current, {...input, ...(action === "text" ? {length: input.length ?? maxText} : {})}, context.signal);
      let bytes: Buffer = result.bytes;
      let content: string;
      if (action === "text") {
        const mime = result.file.mimeType?.split(";")[0]?.trim().toLowerCase();
        if (mime && !mime.startsWith("text/") && !["application/json", "application/xml", "application/yaml", "application/x-yaml", "application/javascript"].includes(mime)) return fileUnavailable("Use the byte operation for this binary MIME type.", 422);
        const decoded=decodeFileUtf8Window(bytes,result.offset+bytes.length===result.file.sizeBytes);
        bytes=decoded.bytes;content=decoded.content;
      } else content = bytes.toString("base64");
      const next = result.offset + bytes.length;
      value = {file: result.file, offset: result.offset, returnedBytes: bytes.length, totalVerifiedBytes: result.totalVerifiedBytes,
        nextOffset: next < result.file.sizeBytes ? next : null, eofVerified: true, ioMode: "full_stream_verified_window", encoding: action === "text" ? "utf-8" : "base64", content};
    }
    if ((await resolve(services, context, input)).fingerprint !== current.fingerprint) return fileUnavailable("File source or authority changed during reading.");
    return {authorityFingerprint: current.fingerprint, selection, value};
  }
  async function grant(target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) {
    if (target.kind !== "project_resource" || target.resourceId !== context.access.resourceId || target.resourceType !== "upload-files") return fileUnavailable("SDK target is not an actual business file resource.", 403);
    const current = await resolve(services, context, requested?.values ?? {});
    const snapshot = {provider, revision: hash({catalog: current.catalogSha256, branchHead: current.branchHead}),
      values: {branchName: current.branchName, transactionId: current.transactionId, catalogSha256: current.catalogSha256}};
    if (requested && hash(requested) !== hash(snapshot)) return fileUnavailable("SDK file snapshot changed; issue a new binding.", 403);
    return snapshot;
  }
  const operations = (Object.keys(FILE_OPERATIONS) as FileAction[]).map((action): PlatformOperationContribution => ({
    definition: {operationId: FILE_OPERATIONS[action].replace(/\.v1$/, ""), apiName: FILE_OPERATIONS[action], owner, version: "1.0.0",
      title: `Read business file ${action}`, description: action === "chunk" || action === "text" ? "Read a bounded byte window only after the complete immutable stream reaches EOF with exact SHA and size verification. Memory is bounded; IO is linear in full file size." : "Read the authorized native business file snapshot without private application or storage internals.",
      scope: "project", resourceRequired: true, resourceTypes: ["upload-files"], projectAccess: "read", resultAccess: "custom", effect: "read", execution: "sync", requiredPermissions: [],
      allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"], surfaces: ["http", "mcp", "agent", "workflow", "application"],
      sdk: {target: "project_resource", authority: {provider}, requestPins: {branchName: "branchName", transactionId: "transactionId", catalogSha256: "catalogSha256"}},
      inputSchema: fileOperationInput(action), outputSchema: fileOperationOutput(action)},
    ...(action === "chunk" || action === "catalog" ? { ephemeralDelivery: () => true } : {}),
    isReady: () => Boolean(services.auth()?.resolveObjectSecurityPrincipal && services.projects()?.streamResourceFileAtTransaction),
    authorize: async (input, context) => {await resolve(services, context, input);},
    authorizeTarget: async (target, context) => {await grant(target, undefined, context);}, resolveSdkGrant: grant,
    execute: (input, context) => safe(() => read(action, input, context)),
    authorizeResult: (input, data, context) => safe(async () => {if (hash(await read(action, input, context)) !== hash(data)) return fileUnavailable("File bytes, version or current authority changed.");})
  }));
  return {owner, operations};
}
async function safe<T>(work: () => Promise<T>) {try {return await work();} catch (error) {
  if ((error as {code?: string}).code === "file_unavailable") throw error;
  const status = (error as {status?: number})?.status;
  return fileUnavailable("File or its current authorization is unavailable.", status && status >= 400 && status <= 599 ? status : 503);
}}
