import {createHash} from "node:crypto";
import type {PlatformObjectSetAccessRequest,PlatformObjectProviderRegistryResponse} from "../../../core/runtime/platform_runtime_services.js";
import type {PlatformObjectReadExecutionOptions} from "../../../core/runtime/services/platform_runtime_object_services.js";
import type {PlatformObjectTileSnapshotWitness} from "./platform_object_tile_witness.js";
import type {PlatformMapObjectTileReadRequest} from "#shared/map-object-tiles";
import type {PlatformTenantScope} from "../../tenancy/platform_tenant_scope.js";
import type {PlatformObjectIndexPersistence,PlatformObjectSetIndexRecord,PlatformObjectIndexObjectListOptions} from "../index/platform_object_index_persistence.js";
import {requireObjectIndexSecurityPlan} from "../index/platform_object_index_security_plan.js";
import {assertPlatformObjectSetTileScope,assertPlatformObjectTileBindingsSearchable,platformMapObjectTileProviderResponse,
  readPlatformObjectSetTileFromMartin,PlatformObjectTileError,validatePlatformObjectTileCoordinate,platformObjectTileBindingIds} from "./platform_object_tiles.js";

interface TileReadDependencies {
  store:Pick<PlatformObjectIndexPersistence,"getObjectSet"|"getObjectSetTileCoverage">;
  namespace:string;tenant:PlatformTenantScope;
  registry():PlatformObjectProviderRegistryResponse|undefined;
  securityDigest(objectTypeId:string):string|undefined;
  security?(objectTypeId:string):PlatformObjectIndexObjectListOptions["security"]|undefined;
  authorizeBinarySnapshot?(record:PlatformObjectSetIndexRecord):Promise<void>;
  projectBinarySnapshot?(content:Uint8Array,record:PlatformObjectSetIndexRecord):Promise<Uint8Array>;
}
const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value&&typeof value==="object"
  ?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,item])=>[key,canonical(item)])):value;
const digest=(record:PlatformObjectSetIndexRecord)=>createHash("sha256").update(JSON.stringify(canonical(record))).digest("hex");
function selection(request:{objectSetId:string;objectSetGeneratedAt?:string;bindingIds:string[]}) {
  if(typeof request.objectSetId!=="string"||!request.objectSetId.trim()||request.objectSetId.length>512
    ||request.objectSetGeneratedAt!==undefined&&(typeof request.objectSetGeneratedAt!=="string"||!request.objectSetGeneratedAt.trim()||request.objectSetGeneratedAt.length>128))
    throw new PlatformObjectTileError("Invalid ObjectSet snapshot selection",400);
  return {objectSetId:request.objectSetId,objectSetGeneratedAt:request.objectSetGeneratedAt,bindingIds:platformObjectTileBindingIds([...request.bindingIds])};
}
async function selectedSnapshot(deps:TileReadDependencies,request:{objectSetId:string;objectSetGeneratedAt?:string;bindingIds:string[]},access?:PlatformObjectSetAccessRequest,options:PlatformObjectReadExecutionOptions={}) {
  options.signal?.throwIfAborted();await options.authorize?.();options.signal?.throwIfAborted();
  const objectSet=await deps.store.getObjectSet(deps.namespace,request.objectSetId,deps.tenant);
  if(!objectSet||!objectSet.objectTypeId?.trim()||request.objectSetGeneratedAt!==undefined&&request.objectSetGeneratedAt!==objectSet.generatedAt)return null;
  if(objectSet.request.securityContextDigest!==deps.securityDigest(objectSet.objectTypeId))return null;
  assertPlatformObjectSetTileScope(objectSet,access);
  assertPlatformObjectTileBindingsSearchable(objectSet.objectTypeId,request.bindingIds,deps.registry());
  const initial=digest(objectSet);
  const revalidate=async()=>{
    options.signal?.throwIfAborted();await options.authorize?.();options.signal?.throwIfAborted();
    const current=await deps.store.getObjectSet(deps.namespace,request.objectSetId,deps.tenant);
    if(!current||digest(current)!==initial||current.request.securityContextDigest!==deps.securityDigest(current.objectTypeId!))
      throw new PlatformObjectTileError("Object tile snapshot or current authority changed during the read",409);
    assertPlatformObjectSetTileScope(current,access);
    assertPlatformObjectTileBindingsSearchable(current.objectTypeId!,request.bindingIds,deps.registry());
  };
  return {objectSet,revalidate};
}
/** Exact native persisted selection, not client metadata and not a materializer. */
export async function readNativeObjectTileSnapshotWitness(deps:TileReadDependencies,request:{objectSetId:string;objectSetGeneratedAt:string;bindingIds:string[]},
 access?:PlatformObjectSetAccessRequest,options:PlatformObjectReadExecutionOptions={}):Promise<Omit<PlatformObjectTileSnapshotWitness,"membershipSha256"|"membershipTotal">|null>{
 if(typeof request.objectSetGeneratedAt!=="string"||!request.objectSetGeneratedAt.trim())throw new PlatformObjectTileError("An exact existing ObjectSet snapshot version is required",400);
 const selected=await selectedSnapshot(deps,selection(request),access,{...options});if(!selected)return null;
 const record=structuredClone(selected.objectSet);
 await selected.revalidate();
 return Object.freeze({objectSetId:record.objectSetId,generatedAt:record.generatedAt,objectTypeId:record.objectTypeId!,query:record.request,
  lineage:record.lineage,lineageVersion:record.lineageVersion,total:record.total,totalMode:record.objectIdsTotalMode??"exact",recordSha256:digest(record),revalidate:selected.revalidate});
}
/** Native snapshot/coverage reads only. The write/materialize path stays explicit in its original owner. */
export async function readNativeObjectTileProvider(deps:TileReadDependencies,request:{objectSetId:string;objectSetGeneratedAt?:string;bindingIds:string[]},
  access?:PlatformObjectSetAccessRequest,options:PlatformObjectReadExecutionOptions={}) {
  request=selection(request);options={...options};
  if(!deps.store.getObjectSetTileCoverage)throw new PlatformObjectTileError("Native Object Tile coverage persistence is unavailable",503);
  const selected=await selectedSnapshot(deps,request,access,options);if(!selected)return null;
  const coverage=await deps.store.getObjectSetTileCoverage(deps.namespace,request.objectSetId,request.bindingIds,deps.tenant,
    requireObjectIndexSecurityPlan(deps.security?.(selected.objectSet.objectTypeId!)));
  if(!coverage)throw new PlatformObjectTileError("Materialized ObjectSet tile coverage was not found",404);
  await selected.revalidate();
  return platformMapObjectTileProviderResponse(selected.objectSet,request.bindingIds,coverage,access);
}
export async function readNativeObjectTile(deps:TileReadDependencies,request:PlatformMapObjectTileReadRequest,access?:PlatformObjectSetAccessRequest,options:PlatformObjectReadExecutionOptions={}) {
  request={...selection(request),z:request.z,x:request.x,y:request.y};options={...options};
  validatePlatformObjectTileCoordinate(request.z,request.x,request.y);
  const selected=await selectedSnapshot(deps,request,access,options);if(!selected)return null;
  if(!deps.authorizeBinarySnapshot)throw new PlatformObjectTileError("Native binary tile source authorization is unavailable",503);
  const authorize=async()=>{await selected.revalidate();await deps.authorizeBinarySnapshot!(selected.objectSet);await selected.revalidate();};
  const tile=await readPlatformObjectSetTileFromMartin(request,deps.namespace,deps.tenant,selected.objectSet,{signal:options.signal,authorize});
  if(!deps.projectBinarySnapshot)throw new PlatformObjectTileError("Native tile field projection is unavailable",503);
  const content=await deps.projectBinarySnapshot(tile.content,selected.objectSet);await authorize();
  return {...tile,content,...(content!==tile.content?{etag:`\"${createHash("sha256").update(content).digest("hex")}\"`}:{})};
}
