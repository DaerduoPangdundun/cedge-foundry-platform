import {DRAWING_DOCUMENT_ENGINE_BUNDLE} from "@foundry-platform/drawing-document-engine";
import type {PlatformOperationContext} from "../operations/platform_operation_registry.js";
import {platformOperationAuthorityDigest as hash,resolvePlatformOperationProjectAuthority} from "../operations/platform_operation_project_authority.js";
import {readPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {resolveProjectFileSnapshot} from "../projects/files/platform_file_snapshot.js";
import type {DrawingDocumentServiceOptions,DrawingReadPins,DrawingFileSelection,DrawingSourceSeal} from "./drawing_document_contract.js";
import {DRAWING_SOURCE_BYTES} from "./drawing_document_contract.js";
import {readDrawingBytes} from "./drawing_document_bytes.js";
import {drawingError} from "./drawing_document_error.js";
export {drawingError} from "./drawing_document_error.js";

export const drawingEngineRevision=(options:DrawingDocumentServiceOptions)=>hash({bundle:DRAWING_DOCUMENT_ENGINE_BUNDLE,configuration:options.engineConfiguration??{}});
export async function drawingAuthority(options:DrawingDocumentServiceOptions,context:PlatformOperationContext,write=false) {
  if(write&&(context.access.mode!=="use"||context.access.principal?.source!=="verified_session"))return drawingError();
  const original=readPlatformModelAccessContext(context.access);if(!original)return drawingError("An original verified drawing credential is required.");
  const fresh=await original.resolvePrincipal(context.actor,context);if(!fresh||fresh.id!==context.actor)return drawingError();
  return resolvePlatformOperationProjectAuthority(options,{...context,access:{...context.access,principal:intersectPlatformPrincipal(fresh,context.access.principal!)}},{mode:write?"write":"read",requireResource:true,requireActiveResource:true,resourceTypes:["upload-files"],
    allowedPrincipalSources:write?["verified_session"]:["verified_session","api_key","mcp_oauth"]});
}
export async function drawingSource(options:DrawingDocumentServiceOptions,context:PlatformOperationContext,pins?:DrawingReadPins,selection?:DrawingFileSelection,branchName?:string) {
  const authority=await drawingAuthority(options,context),projects=options.projects();if(!projects)return drawingError("Project file services are unavailable.",503);
  const selectedBranch=pins?.branchName??branchName??"master";if(typeof selectedBranch!=="string"||!selectedBranch||selectedBranch.length>256)return drawingError("Invalid drawing branch selection.",400);
  const snapshot=await resolveProjectFileSnapshot(projects,context.access.projectId!,context.access.resourceId!,authority.projectAccess,{branchName:selectedBranch});
  const actual:DrawingReadPins={expectedCatalogSha256:snapshot.catalogSha256,engineRevision:drawingEngineRevision(options),branchName:snapshot.branchName,transactionId:snapshot.transactionId};
  if(pins&&hash({expectedCatalogSha256:pins.expectedCatalogSha256,engineRevision:pins.engineRevision,branchName:pins.branchName,transactionId:pins.transactionId})!==hash(actual))return drawingError("The drawing file catalog, transaction or engine revision changed.",409);
  const file=selection?snapshot.catalog.find(file=>file.fileId===selection.fileId&&file.sha256===selection.sourceSha256):undefined;
  if(selection&&(!file||!file.fileName.toLowerCase().endsWith(".pdf")||file.sizeBytes<1||file.sizeBytes>DRAWING_SOURCE_BYTES))return drawingError("A selected PDF within 32 MiB is required.",404);
  const seal:DrawingSourceSeal|undefined=file?{...actual,fileId:file.fileId,sourceSha256:file.sha256,organizationId:context.organizationId,spaceId:context.spaceId,projectId:snapshot.projectId,
    resourceId:snapshot.resourceId,resourceType:"upload-files",sizeBytes:file.sizeBytes}:undefined;
  async function revalidate() {
    context.signal?.throwIfAborted();const current=await drawingAuthority(options,context);
    const after=await resolveProjectFileSnapshot(projects!,snapshot.projectId,snapshot.resourceId,current.projectAccess,{branchName:snapshot.branchName});
    if(current.fingerprint!==authority.fingerprint||after.catalogSha256!==snapshot.catalogSha256||after.transactionId!==snapshot.transactionId||drawingEngineRevision(options)!==actual.engineRevision)return drawingError("Drawing source or permissions changed during execution.",409);
  }
  return {authority,snapshot,pins:actual,file,seal,revalidate,
    async loadContent(signal?:AbortSignal) {
      if(!file)return drawingError();await revalidate();signal?.throwIfAborted();
      const read=await projects!.streamResourceFileAtTransaction!(snapshot.projectId,snapshot.resourceId,snapshot.transactionId,file.fileId,snapshot.projectAccess);
      if(read.file.fileId!==file.fileId||read.file.sha256!==file.sha256||read.file.sizeBytes!==file.sizeBytes)return drawingError("Drawing immutable manifest changed.",409);
      const bytes=await readDrawingBytes(read.contentStream,file,{offset:0,limit:file.sizeBytes,maximum:DRAWING_SOURCE_BYTES},signal);
      await revalidate();signal?.throwIfAborted();return bytes;
    }};
}
