import type {PlatformDocumentContentService, DocumentContentReadRequest} from "../document_content_contract.js";
import type {PlatformOperationSdkAuthoritySnapshot, PlatformOperationTarget} from "#shared/platform-operations";
import {resolvePlatformOperationProjectAuthority, type PlatformOperationAuthorityServices} from "../../operations/platform_operation_project_authority.js";
import {PlatformOperationError, type PlatformOperationContext, type PlatformOperationOwnerContribution, type PlatformOperationContribution} from "../../operations/platform_operation_registry.js";
import {copyPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import {DocumentContentError, documentContentDigest as hash} from "../document_content_source.js";
export const DOCUMENT_CONTENT_OPERATIONS = {catalog: "platform.document-content.files.list.v1", inspect: "platform.document-content.file.inspect.v1",
  read: "platform.document-content.file.read.v1", search: "platform.document-content.search.v1"} as const;
type Action = keyof typeof DOCUMENT_CONTENT_OPERATIONS;
export type DocumentContentOperationServices = PlatformOperationAuthorityServices & {documentContent(): PlatformDocumentContentService | undefined};
const provider = "platform.document-content.file-snapshot.v1", sha = {type: "string", pattern: "^[a-f0-9]{64}$"};
export function documentContentOperationContributions(services: DocumentContentOperationServices): PlatformOperationOwnerContribution {
  const owner = {kind: "platform" as const, id: "document-content", version: "1.0.0"};
  async function authority(context: PlatformOperationContext) {
    const result = await resolvePlatformOperationProjectAuthority(services, context, {requireResource: true, requireActiveResource: true, resourceTypes: ["upload-files"]});
    copyPlatformModelAccessContext(context.access, result.access);
    return {...result, scope: {...result.projectAccess, projectId: result.access.projectId, resourceId: result.access.resourceId,
      resourceType: result.access.resourceType, objectAccess: result.access, signal: context.signal}};
  }
  async function native(action: Action, input: Readonly<Record<string, unknown>>, context: PlatformOperationContext) {
    const current = await authority(context), service = services.documentContent();
    if (!service?.read) throw new PlatformOperationError("document_content_unavailable", "Native document reads are unavailable.", 503);
    const {expectedCatalogSha256: _pin, ...selection} = input;
    const result = await service.read({action, ...selection} as DocumentContentReadRequest, current.scope);
    if (input.expectedCatalogSha256 && input.expectedCatalogSha256 !== result.catalogSha256)
      throw new PlatformOperationError("document_content_changed", "Document file snapshot changed.", 409);
    if ((await authority(context)).fingerprint !== current.fingerprint)
      throw new PlatformOperationError("document_content_changed", "Document permissions changed during the read.", 409);
    return {authorityFingerprint: current.fingerprint, requestFingerprint: hash({action, input, actor: context.actor,
      organizationId: context.organizationId, spaceId: context.spaceId, projectId: context.access.projectId, resourceId: context.access.resourceId}), ...result};
  }
  async function grant(target: Readonly<PlatformOperationTarget>, requested: Readonly<PlatformOperationSdkAuthoritySnapshot> | undefined, context: PlatformOperationContext) {
    if (target.kind !== "project_resource" || target.resourceId !== context.access.resourceId || target.resourceType !== "upload-files")
      throw new PlatformOperationError("document_content_target_forbidden", "Documents require their exact native uploaded-file resource.", 403);
    const current = await native("catalog", {}, context), values = {actorId: context.actor, projectId: context.access.projectId!, resourceId: target.resourceId,
      resourceType: target.resourceType, catalogSha256: current.catalogSha256};
    const snapshot = {provider, revision: hash(values), values};
    if (requested && hash(requested) !== hash(snapshot)) throw new PlatformOperationError("document_content_changed", "Document source grant changed; issue a current grant.", 409);
    return snapshot;
  }
  return {owner, operations: (Object.keys(DOCUMENT_CONTENT_OPERATIONS) as Action[]).map((action): PlatformOperationContribution => ({
    definition: {operationId: DOCUMENT_CONTENT_OPERATIONS[action].replace(/\.v1$/u, ""), apiName: DOCUMENT_CONTENT_OPERATIONS[action], version: "1.0.0", owner,
      title: titles[action], description: descriptions[action], scope: "project", projectAccess: "read", resultAccess: "custom", effect: "read", execution: "sync",
      allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"], requiredPermissions: [], surfaces: ["http", "mcp", "agent", "workflow", "application"],
      sdk: {target: "project_resource", authority: {provider}, requestPins: {expectedCatalogSha256: "catalogSha256"}}, inputSchema: inputSchema(action),
      outputSchema: {type: "object", additionalProperties: false, required: ["authorityFingerprint", "requestFingerprint", "kind", "action", "catalogSha256", "value"],
        properties: {authorityFingerprint: sha, requestFingerprint: sha, kind: {const: "document_content_read"}, action: {const: action}, catalogSha256: sha, value: {type: "object"}}}},
    isReady: () => Boolean(services.documentContent()?.read && services.projects() && services.auth()?.resolveObjectSecurityPrincipal),
    authorize: (_input, context) => safe(async () => {await authority(context);}),
    authorizeTarget: (target, context) => safe(async () => {await grant(target, undefined, context);}),
    resolveSdkGrant: (target, requested, context) => safe(() => grant(target, requested, context)),
    execute: (input, context) => safe(() => native(action, input, context)),
    authorizeResult: (input, output, context) => safe(async () => {
      if (hash(await native(action, input, context)) !== hash(output)) throw new PlatformOperationError("document_content_changed", "Document content or source permissions changed; refresh this result.", 409);
    })}))};
}
function inputSchema(action: Action) {
  const id = {type: "string", minLength: 1, maxLength: 256};
  const properties: Record<string, unknown> = {expectedCatalogSha256: sha}; const required: string[] = [];
  if (action === "inspect" || action === "read") {properties.fileId = id; required.push("fileId");}
  if (action === "read") {
    properties.sha256 = sha; required.push("sha256"); properties.byteOffset = {type: "integer", minimum: 0};
    properties.byteLength = {type: "integer", minimum: 1, maximum: 49152}; properties.pageStart = {type: "integer", minimum: 1, maximum: 200};
    properties.pageLimit = {type: "integer", minimum: 1, maximum: 25};
  }
  if (action === "catalog" || action === "search") properties.limit = {type: "integer", minimum: 1, maximum: action === "catalog" ? 100 : 10};
  if (action === "search") {properties.query = {type: "string", minLength: 1, maxLength: 512}; required.push("query");}
  return {type: "object", additionalProperties: false, properties, required};
}
async function safe<T>(read: () => Promise<T>): Promise<T> {
  try {return await read();} catch (error) {
    if (error instanceof PlatformOperationError) throw error;
    if (error instanceof DocumentContentError) throw new PlatformOperationError(error.code, error.publicMessage, error.status);
    const status = (error as {status?: number})?.status;
    throw new PlatformOperationError("document_content_unavailable", "Document or its current source authority is unavailable.", typeof status === "number" && status >= 400 && status <= 599 ? status : 409);
  }
}
const titles: Record<Action, string> = {catalog: "List project documents", inspect: "Inspect document source", read: "Read document content", search: "Search document content"};
const descriptions: Record<Action, string> = {catalog: "List actual files in the authorized current uploaded-file resource and exact committed file snapshot.",
  inspect: "Read actual file metadata and parser support without exposing disk paths or private application payloads.",
  read: "Verify the full native file SHA before returning a bounded UTF-8 window or actual structured/PDF page text; no OCR or model is invoked.",
  search: "Search explicit bounded extracted content in at most five current source files; scanned and truncated markers disclose incomplete coverage."};
