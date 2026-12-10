import {createHash} from "node:crypto";
import type {PlatformProjectAccessOptions, PlatformProjectResourceFileRecord, PlatformProjectService, PlatformProjectResourceRecord} from "../platform_project_contract.js";
export const fileSnapshotUnavailable = (message = "File or its current source authority is unavailable.", status = 409): never => {
  throw Object.assign(new Error(message), {code: "file_unavailable", status, publicMessage: message});
};
export class ProjectFileSnapshotHeadChangedError extends Error {
  readonly code="file_unavailable";
  readonly status=409;
  readonly publicMessage="File branch changed; resolve its current snapshot again.";
  constructor(){super("File branch changed; resolve its current snapshot again.");}
}
export const publicProjectSnapshotFile = ({fileId, fileName, mimeType, sizeBytes, sha256}: PlatformProjectResourceFileRecord) => ({fileId, fileName, ...(mimeType ? {mimeType} : {}), sizeBytes, sha256});
const digest = (value: unknown): string => {
  const canonical = (item: unknown): unknown => Array.isArray(item) ? item.map(canonical) : item && typeof item === "object"
    ? Object.fromEntries(Object.entries(item).filter(([, entry]) => entry !== undefined).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, entry]) => [key, canonical(entry)])) : item;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
};
export interface ProjectFileSnapshot {
  service: PlatformProjectService;
  projectId: string; resourceId: string; projectAccess: PlatformProjectAccessOptions;
  branchName: string; branchHead: string; transactionId: string;
  catalog: ReturnType<typeof publicProjectSnapshotFile>[];
  catalogSha256: string;
}
/** Native file IO is not a grant to private App/Code payloads. Such owners must supply their own current content authorizer. */
export async function resolveProjectFileSnapshot(service: PlatformProjectService, projectId: string, resourceId: string,
  projectAccess: PlatformProjectAccessOptions, selection: {branchName?: string; transactionId?: string; catalogSha256?: string; expectedBranchHead?: string} = {},
  authorizeOwnedContent?: (resource: PlatformProjectResourceRecord, access: PlatformProjectAccessOptions) => Promise<void>): Promise<ProjectFileSnapshot> {
  if (!service.getResource || !service.listResourceFileBranches || !service.streamResourceFileAtTransaction) return fileSnapshotUnavailable("Native file snapshot streaming is unavailable.", 503);
  const resource = (await service.getResource(projectId, resourceId, projectAccess)).resource;
  if (resource.projectId !== projectId || resource.resourceId !== resourceId || resource.status !== "active") return fileSnapshotUnavailable();
  if (authorizeOwnedContent) await authorizeOwnedContent(resource, projectAccess);
  else if (resource.resourceType !== "upload-files") return fileSnapshotUnavailable("This resource requires its owning application's content policy.", 403);
  const branchName = selection.branchName ?? "master";
  const expectedHead=selection.expectedBranchHead,selectedTransaction=selection.transactionId;
  if(expectedHead!==undefined&&(typeof expectedHead!=="string"||!expectedHead||expectedHead.length>512||selectedTransaction!==expectedHead))
    return fileSnapshotUnavailable("A current-head check requires its exact previously observed transaction.");
  const readHead=()=>readProjectFileSnapshotHead(service,projectId,resourceId,projectAccess,branchName,expectedHead);
  async function readCatalog(transactionId:string){
    const files: PlatformProjectResourceFileRecord[] = []; let cursor: string | undefined; const fileCursors = new Set<string>();
    for (let page = 0; page < 11; page++) {
      const response = await service.listResourceFiles(projectId, resourceId, {...projectAccess, branchName, endTransactionId: transactionId, limit: 100, ...(cursor ? {cursor} : {})});
      files.push(...response.items); if (files.length > 1000) return fileSnapshotUnavailable("File catalog exceeds its bounded snapshot budget.", 413);
      if (!response.page.nextCursor) {cursor = undefined; break;}
      if (fileCursors.has(response.page.nextCursor)) return fileSnapshotUnavailable("File catalog pagination did not advance.");
      fileCursors.add(response.page.nextCursor); cursor = response.page.nextCursor;
    }
    if (cursor) return fileSnapshotUnavailable("File catalog exceeds its bounded snapshot budget.", 413);
    const catalog = files.map(publicProjectSnapshotFile).sort((a, b) => a.fileId.localeCompare(b.fileId));
    if (new Set(catalog.map(file => file.fileId)).size !== catalog.length || catalog.some(file => !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes < 0 || !/^[a-f0-9]{64}$/.test(file.sha256))) return fileSnapshotUnavailable();
    return catalog;
  }
  let branchHead:string,transactionId:string,catalog:ReturnType<typeof publicProjectSnapshotFile>[];
  if(expectedHead!==undefined){
    transactionId=selectedTransaction!;
    // Both are fresh authorized reads. The supplied transaction is only a
    // scheduling hint; no catalog is accepted unless the current head matches.
    [branchHead,catalog]=await Promise.all([readHead(),readCatalog(transactionId)]);
  }else{
    branchHead=await readHead();transactionId=selectedTransaction??branchHead;catalog=await readCatalog(transactionId);
  }
  const catalogSha256 = digest({projectId, resourceId, branchName, transactionId, files: catalog});
  if (selection.catalogSha256 !== undefined && selection.catalogSha256 !== catalogSha256) return fileSnapshotUnavailable("File catalog changed; resolve its current snapshot again.");
  return {service, projectId, resourceId, projectAccess, branchName, branchHead, transactionId, catalog, catalogSha256};
}

export async function readProjectFileSnapshotHead(service:PlatformProjectService,projectId:string,resourceId:string,
  projectAccess:PlatformProjectAccessOptions,branchName:string,expectedHead?:string):Promise<string>{
  if(!service.listResourceFileBranches)return fileSnapshotUnavailable("Native file snapshot streaming is unavailable.",503);
  let branch: {branchName: string; transactionId?: string} | undefined, cursor: string | undefined;
  const branchCursors = new Set<string>();
  for (let page = 0; page < 100; page++) {
    const response = await service.listResourceFileBranches!(projectId, resourceId, {...projectAccess, limit: 100, ...(cursor ? {cursor} : {})});
    branch = response.items.find(item => item.branchName === branchName); if (branch) break;
    if (!response.page.nextCursor) break;
    if (branchCursors.has(response.page.nextCursor)) return fileSnapshotUnavailable("File branch pagination did not advance.");
    branchCursors.add(response.page.nextCursor); cursor = response.page.nextCursor;
  }
  if (!branch?.transactionId) return fileSnapshotUnavailable("A committed native file branch is required.", 404);
  if(expectedHead!==undefined&&branch.transactionId!==expectedHead)throw new ProjectFileSnapshotHeadChangedError();
  return branch.transactionId;
}
