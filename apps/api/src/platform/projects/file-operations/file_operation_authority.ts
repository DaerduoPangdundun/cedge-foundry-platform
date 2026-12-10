import {resolveProjectFileSnapshot, publicProjectSnapshotFile} from "../files/platform_file_snapshot.js";
import type {PlatformProjectResourceFileRecord} from "../platform_project_contract.js";
import type {PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import {PlatformOperationError} from "../../operations/platform_operation_registry.js";
import {resolvePlatformOperationProjectAuthority, platformOperationAuthorityDigest as hash, type PlatformOperationAuthorityServices} from "../../operations/platform_operation_project_authority.js";
export type FileOperationServices = PlatformOperationAuthorityServices;
export const fileUnavailable = (message = "File or current authority is unavailable.", status = 409): never => {throw new PlatformOperationError("file_unavailable", message, status);};
export const publicFile = publicProjectSnapshotFile;
/** Ordinary uploaded business files include native Dataset Preview CSV/Parquet/etc. Private application payloads require their owner port. */
export async function resolveFileOperationAuthority(services: FileOperationServices, context: PlatformOperationContext, input: Readonly<Record<string, unknown>>) {
  const current = await resolvePlatformOperationProjectAuthority(services, context, {requireResource: true, requireActiveResource: true,
    resourceTypes: ["upload-files"], allowedPrincipalSources: ["verified_session", "api_key", "mcp_oauth"]});
  const service = services.projects()!, projectId = current.project!.projectId, resourceId = current.resource!.resourceId;
  let snapshot;
  try {snapshot = await resolveProjectFileSnapshot(service, projectId, resourceId, current.projectAccess, {
    ...(typeof input.branchName === "string" ? {branchName: input.branchName} : {}), ...(typeof input.transactionId === "string" ? {transactionId: input.transactionId} : {}),
    ...(typeof input.catalogSha256 === "string" ? {catalogSha256: input.catalogSha256} : {})});}
  catch (error) {if ((error as {code?: string}).code === "file_unavailable") return fileUnavailable((error as Error).message, (error as {status: number}).status); throw error;}
  const {branchName, branchHead, transactionId, catalog, catalogSha256} = snapshot;
  const fingerprint = hash({authority: current.fingerprint, resourceRevision: current.resource!.updatedAt, branchHead, catalogSha256});
  return {...current, service, projectId, resourceId, branchName, branchHead, transactionId, catalog, catalogSha256, fingerprint};
}
export type FileOperationAuthority = Awaited<ReturnType<typeof resolveFileOperationAuthority>>;
