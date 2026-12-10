import {withProjectReadConnection} from "../projects/access/platform_project_read_connection.js";
import {createHash} from "node:crypto";
import type {PlatformProjectService} from "../projects/platform_project_contract.js";
import type {PlatformAuthService} from "../identity/platform_auth.js";
import type {PlatformOperationContext} from "../operations/platform_operation_registry.js";
import {resolvePlatformOperationProjectAuthority,type PlatformOperationProjectAuthorityOptions} from "../operations/platform_operation_project_authority.js";
import {readPlatformModelAccessContext, copyPlatformModelAccessContext} from "../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../identity/access/platform_principal_authority.js";
import {resolveProjectFileSnapshot,readProjectFileSnapshotHead,ProjectFileSnapshotHeadChangedError,type ProjectFileSnapshot} from "../projects/files/platform_file_snapshot.js";
import {projectCadUnitPolicyLease} from "../projects/model/platform_project_cad_units.js";
import type {CadEnginePort, CadReadPins, CadSourcePin, CadSourceSelection} from "./cad_contract.js";
import {cadTimingSpan} from "./cad_timing.js";
import {createCadSourceBufferAdmission} from './cad_source_buffer_admission.js';
import {withCadSourceSession} from "./transport/platform_cad_source_session.js";
export class CadError extends Error {
  readonly publicMessage: string;
  constructor(readonly code: string, message: string, readonly status = 403) {super(message); this.publicMessage = message;}
}
export function cadDenied(message = "CAD source or its current permissions are unavailable.", status = 403): never {throw new CadError("cad_source_unavailable", message, status);}
export const cadDigest = (value: unknown): string => {
  const canonical = (item: unknown): unknown => Array.isArray(item) ? item.map(canonical) : item && typeof item === "object"
    ? Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [key, canonical(value)])) : item;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
};
export interface CadSourceServices {projects(): PlatformProjectService | undefined; auth(): PlatformAuthService | undefined; engine: CadEnginePort}
export const CAD_SOURCE_MAX_BYTES = 200 * 1024 * 1024;
export async function cadSourceAuthority(services: CadSourceServices, context: PlatformOperationContext, pins: CadReadPins = {}, selection?: CadSourceSelection,
  authorityOptions:Pick<PlatformOperationProjectAuthorityOptions,"mode"|"allowedPrincipalSources">={}) {
  return resolveCadSourceAuthority(services,context,pins,selection,authorityOptions);
}
async function resolveCadSourceAuthority(services:CadSourceServices,context:PlatformOperationContext,pins:CadReadPins,selection:CadSourceSelection|undefined,
  authorityOptions:Pick<PlatformOperationProjectAuthorityOptions,"mode"|"allowedPrincipalSources">) {
  return cadTimingSpan("source.authority",async()=>{
  context.signal?.throwIfAborted();
  const original = readPlatformModelAccessContext(context.access);
  if (!original || original.actorId !== context.actor || original.organizationId !== context.organizationId || original.spaceId !== context.spaceId) return cadDenied();
  const current = await cadTimingSpan("source.principal",()=>original.resolvePrincipal(context.actor, context));
  if (!current || current.id !== context.actor || !context.access.principal) return cadDenied();
  const access = {...context.access, principal: intersectPlatformPrincipal(current, context.access.principal)};
  copyPlatformModelAccessContext(context.access, access);
  const authority = await cadTimingSpan("source.projectAcl",()=>resolvePlatformOperationProjectAuthority(services, {...context, access},
    {...authorityOptions,requireResource: true, requireActiveResource: true, resourceTypes: ["upload-files"]}));
  // Project authority already transfers the sealed original model capability.
  // Rebinding its returned access would attempt to replace immutable provenance.
  const projects = services.projects(); if (!projects) return cadDenied("CAD project file service is unavailable.", 503);
  // Independent reads under the already checked project ACL. Keep identity after
  // both reads, and retain every closing credential/catalog/unit fence below.
  const {snapshot, units} = await withProjectReadConnection(projects, context, async () => {
    const [snapshot, units] = await Promise.all([
      cadTimingSpan("source.fileSnapshot",()=>resolveProjectFileSnapshot(projects, context.access.projectId!, context.access.resourceId!, authority.projectAccess).catch(error=>{
          if(error instanceof ProjectFileSnapshotHeadChangedError)return cadDenied("CAD source changed during source revalidation.",409);
          throw error;
        })),
      cadTimingSpan("source.unitPolicy",()=>projectCadUnitPolicyLease(projects, context.access.projectId!, authority.projectAccess)),
    ]);
    return {snapshot, units};
  });
  context.signal?.throwIfAborted();
  const identity = await cadTimingSpan("source.nativeIdentity",()=>services.engine.identity(context.signal));
  context.signal?.throwIfAborted();
  const engine = {provider: identity.provider, revision: identity.revision};
  if (!/^[a-z][a-z0-9.-]{0,127}$/u.test(engine.provider) || !/^[a-f0-9]{64}$/u.test(engine.revision)) return cadDenied("CAD runtime identity is unavailable.", 503);
  if (pins.expectedCatalogSha256 && pins.expectedCatalogSha256 !== snapshot.catalogSha256
    || pins.expectedUnitPolicySha256 && pins.expectedUnitPolicySha256 !== units.identity
    || pins.expectedEngineRevision && pins.expectedEngineRevision !== engine.revision) return cadDenied("CAD source, project units or runtime changed; refresh its exact source pins.", 409);
  const files = snapshot.catalog.filter(file => /\.(dwg|dxf|pdf)$/iu.test(file.fileName));
  const file = selection && files.find(file => file.fileId === selection.fileId && file.sha256 === selection.sourceSha256);
  if (selection && !file) return cadDenied("CAD file is outside the exact current uploaded-file source.", 404);
  const pin: CadSourcePin | undefined = file ? {organizationId: context.organizationId, spaceId: context.spaceId, projectId: snapshot.projectId,
    resourceId: snapshot.resourceId, resourceType: "upload-files", fileId: file.fileId, fileName: file.fileName, sourceSha256: file.sha256,
    sizeBytes: file.sizeBytes, catalogSha256: snapshot.catalogSha256, unitPolicySha256: units.identity, engine} : undefined;
  const fingerprint = cadDigest({authority: authority.fingerprint, catalogSha256: snapshot.catalogSha256, units: units.identity, engine});
  // Health and file-catalog IO may await remote/storage work: do not return the earlier authority unchecked.
  const finalPrincipal = await cadTimingSpan("source.principal",()=>original.resolvePrincipal(context.actor, context));
  if (!finalPrincipal || cadDigest(intersectPlatformPrincipal(finalPrincipal, context.access.principal)) !== cadDigest(access.principal))
    return cadDenied("CAD original credential changed during source resolution.", 409);
  const finalAccess = {...context.access, principal: intersectPlatformPrincipal(finalPrincipal, context.access.principal)};
  copyPlatformModelAccessContext(context.access, finalAccess);
  const finalAuthority = await cadTimingSpan("source.projectAcl",()=>resolvePlatformOperationProjectAuthority(services, {...context, access: finalAccess},
    {...authorityOptions,requireResource: true, requireActiveResource: true, resourceTypes: ["upload-files"]}));
  if (finalAuthority.fingerprint !== authority.fingerprint) return cadDenied("CAD resource authority changed during source resolution.", 409);
  await withProjectReadConnection(projects, context, async () => {
    const finalSnapshot = await cadTimingSpan("source.fileSnapshot",()=>resolveProjectFileSnapshot(projects, snapshot.projectId, snapshot.resourceId, finalAuthority.projectAccess,
      {branchName:snapshot.branchName,transactionId:snapshot.transactionId,expectedBranchHead:snapshot.branchHead}).catch(error=>{
        if(error instanceof ProjectFileSnapshotHeadChangedError)return cadDenied("CAD source changed during runtime identity verification.",409);
        throw error;
      }));
    if (finalSnapshot.catalogSha256 !== snapshot.catalogSha256) return cadDenied("CAD source changed during runtime identity verification.", 409);
    await cadTimingSpan("source.unitPolicyCurrent",()=>units.assertCurrent()); context.signal?.throwIfAborted();
  });
  const assertCurrent = async (): Promise<void> => {
    await revalidateCadSourceAuthority(services,context,pins,authorityOptions,
      {snapshot,unitIdentity:units.identity,fingerprint});
  };
  return {authority, snapshot, units, engine, files, file, pin, fingerprint, assertCurrent};
  });
}
/** Revalidate one established source at an IO boundary without reopening its lease. */
async function revalidateCadSourceAuthority(services:CadSourceServices,context:PlatformOperationContext,pins:CadReadPins,
  authorityOptions:Pick<PlatformOperationProjectAuthorityOptions,"mode"|"allowedPrincipalSources">,
  expected:{snapshot:ProjectFileSnapshot;unitIdentity:string;fingerprint:string}):Promise<void> {
  return cadTimingSpan("source.authority",async()=>{
    context.signal?.throwIfAborted();
    const original=readPlatformModelAccessContext(context.access);
    if(!original||original.actorId!==context.actor||original.organizationId!==context.organizationId||original.spaceId!==context.spaceId)return cadDenied();
    const current=await cadTimingSpan("source.principal",()=>original.resolvePrincipal(context.actor,context));
    if(!current||current.id!==context.actor||!context.access.principal)return cadDenied();
    const access={...context.access,principal:intersectPlatformPrincipal(current,context.access.principal)};
    copyPlatformModelAccessContext(context.access,access);
    const authority=await cadTimingSpan("source.projectAcl",()=>resolvePlatformOperationProjectAuthority(services,{...context,access},
      {...authorityOptions,requireResource:true,requireActiveResource:true,resourceTypes:["upload-files"]}));
    const projects=services.projects();if(!projects)return cadDenied("CAD project file service is unavailable.",503);
    await withProjectReadConnection(projects, context, async () => {
      await readProjectFileSnapshotHead(projects,expected.snapshot.projectId,expected.snapshot.resourceId,authority.projectAccess,
        expected.snapshot.branchName,expected.snapshot.branchHead).catch(error=>{
          if(error instanceof ProjectFileSnapshotHeadChangedError)return cadDenied("CAD source changed during source revalidation.",409);
          throw error;
        });
    });
    context.signal?.throwIfAborted();
    const identity=await cadTimingSpan("source.nativeIdentity",()=>services.engine.identity(context.signal));
    context.signal?.throwIfAborted();
    const engine={provider:identity.provider,revision:identity.revision};
    if(!/^[a-z][a-z0-9.-]{0,127}$/u.test(engine.provider)||!/^[a-f0-9]{64}$/u.test(engine.revision))return cadDenied("CAD runtime identity is unavailable.",503);
    const finalPrincipal=await cadTimingSpan("source.principal",()=>original.resolvePrincipal(context.actor,context));
    if(!finalPrincipal||cadDigest(intersectPlatformPrincipal(finalPrincipal,context.access.principal))!==cadDigest(access.principal))
      return cadDenied("CAD original credential changed during source resolution.",409);
    const finalAccess={...context.access,principal:intersectPlatformPrincipal(finalPrincipal,context.access.principal)};
    copyPlatformModelAccessContext(context.access,finalAccess);
    const finalAuthority=await cadTimingSpan("source.projectAcl",()=>resolvePlatformOperationProjectAuthority(services,{...context,access:finalAccess},
      {...authorityOptions,requireResource:true,requireActiveResource:true,resourceTypes:["upload-files"]}));
    if(finalAuthority.fingerprint!==authority.fingerprint)return cadDenied("CAD resource authority changed during source resolution.",409);
    await withProjectReadConnection(projects, context, async () => {
      const snapshot=await cadTimingSpan("source.fileSnapshot",()=>resolveProjectFileSnapshot(projects,expected.snapshot.projectId,expected.snapshot.resourceId,finalAuthority.projectAccess,
        {branchName:expected.snapshot.branchName,transactionId:expected.snapshot.transactionId,expectedBranchHead:expected.snapshot.branchHead}).catch(error=>{
          if(error instanceof ProjectFileSnapshotHeadChangedError)return cadDenied("CAD source changed during source revalidation.",409);
          throw error;
        }));
      if(snapshot.catalogSha256!==expected.snapshot.catalogSha256)return cadDenied("CAD source changed during runtime identity verification.",409);
      const units=await cadTimingSpan("source.unitPolicyCurrent",()=>projectCadUnitPolicyLease(projects,snapshot.projectId,finalAuthority.projectAccess,expected.unitIdentity));
      context.signal?.throwIfAborted();
      if(pins.expectedCatalogSha256&&pins.expectedCatalogSha256!==snapshot.catalogSha256
        ||pins.expectedUnitPolicySha256&&pins.expectedUnitPolicySha256!==units.identity
        ||pins.expectedEngineRevision&&pins.expectedEngineRevision!==engine.revision
        ||cadDigest({authority:finalAuthority.fingerprint,catalogSha256:snapshot.catalogSha256,units:units.identity,engine})!==expected.fingerprint)
        return cadDenied("CAD source or original permissions changed during execution.",409);
    });
  });
}

/** Verify the immutable stream before use, materializing bytes only for callers that need them. */
async function loadCadSource(source: Awaited<ReturnType<typeof cadSourceAuthority>>, signal: AbortSignal | undefined, materialize: boolean) {
  const {file, snapshot} = source;
  if (!file || file.sizeBytes < 1 || file.sizeBytes > CAD_SOURCE_MAX_BYTES) return cadDenied("CAD source exceeds the 200 MiB project-file parser budget.", 413);
  signal?.throwIfAborted(); await source.assertCurrent();
  const stream = await snapshot.service.streamResourceFileAtTransaction!(snapshot.projectId, snapshot.resourceId, snapshot.transactionId, file.fileId, snapshot.projectAccess);
  if (stream.file.fileId !== file.fileId || stream.file.sha256 !== file.sha256 || stream.file.sizeBytes !== file.sizeBytes) return cadDenied("CAD immutable source manifest changed.", 409);
  const bytes = materialize ? Buffer.alloc(file.sizeBytes) : undefined;
  const hash = createHash("sha256"); let length = 0;
  const iterator = stream.contentStream[Symbol.asyncIterator]();
  try {while (true) {
    const next = await cadStreamNext(iterator, signal); if (next.done) break;
    const chunk = next.value; signal?.throwIfAborted();
    if (!Buffer.isBuffer(chunk) || length + chunk.length > file.sizeBytes) return cadDenied("CAD source exceeded its sealed size.", 409);
    hash.update(chunk);
    if (bytes) chunk.copy(bytes, length);
    length += chunk.length;
  }} finally {const closing = iterator.return?.(); if (signal?.aborted) void closing?.catch(() => undefined); else await closing;}
  signal?.throwIfAborted();
  if (length !== file.sizeBytes || hash.digest("hex") !== file.sha256) return cadDenied("CAD source failed complete EOF integrity verification.", 409);
  await source.assertCurrent(); return bytes;
}

export async function cadStreamNext<T>(iterator: AsyncIterator<T>, signal?: AbortSignal): Promise<IteratorResult<T>> {
  signal?.throwIfAborted(); if (!signal) return iterator.next();
  let stop!: () => void;
  const aborted = new Promise<never>((_resolve, reject) => {stop = () => reject(signal.reason ?? new Error("CAD source read aborted")); signal.addEventListener("abort", stop, {once: true});});
  try {return await Promise.race([iterator.next(), aborted]);} finally {signal.removeEventListener("abort", stop);}
}
const admitSourceBuffer=createCadSourceBufferAdmission({maxActive:2,maxBytes:2*CAD_SOURCE_MAX_BYTES,maxQueued:8,waitMs:30_000,
  capacityError:()=>new CadError('cad_capacity','CAD source buffer capacity is busy; retry after current work completes.',503)});
/** Global source-buffer admission precedes allocation, and spans actual parser use, not merely reading bytes. */
export async function withCadSourceBytes<T>(source: Awaited<ReturnType<typeof cadSourceAuthority>>, signal: AbortSignal | undefined, work: (bytes: Buffer) => Promise<T>): Promise<T> {
  const size = source.file?.sizeBytes ?? 0;
  if (!Number.isSafeInteger(size) || size < 1 || size > CAD_SOURCE_MAX_BYTES) return cadDenied("CAD source exceeds the 200 MiB project-file parser budget.", 413);
  const release=await admitSourceBuffer(size,signal);
  try {
    const bytes=(await cadTimingSpan("source.bytes",()=>loadCadSource(source,signal,true)))!;
    return await withCadSourceSession(()=>work(bytes));
  } finally {release();}
}

export async function verifyCadSourceBytes(source: Awaited<ReturnType<typeof cadSourceAuthority>>, signal: AbortSignal | undefined): Promise<void> {
  const size = source.file?.sizeBytes ?? 0;
  if (!Number.isSafeInteger(size) || size < 1 || size > CAD_SOURCE_MAX_BYTES) return cadDenied("CAD source exceeds the 200 MiB project-file parser budget.", 413);
  const release = await admitSourceBuffer(size, signal);
  try {await cadTimingSpan("source.bytes", () => loadCadSource(source, signal, false));} finally {release();}
}
