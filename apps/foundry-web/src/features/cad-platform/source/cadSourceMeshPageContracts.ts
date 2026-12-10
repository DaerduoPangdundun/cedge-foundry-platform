import type {CadSourceDisplayBinding} from './cadSourceDisplayContracts';
import type {CadSourceDisplayResult} from './cadBuildSourceDisplay';
import type {CadViewportBufferMesh} from '../viewport/cadViewportDisplayModel';

export const CAD_SOURCE_MESH_PAGES_VERSION='cad-source-mesh-pages.v1';
export const CAD_SOURCE_MAX_PAGED_MESHES=100_000;
export interface CadSourceMeshByteAccounting {
 readonly positionBytes:number;
 readonly triangleIndexBytes:number;
 readonly normalBytes:number;
 readonly edgeIndexBytes:number;
 readonly typedBufferBytes:number;
 /** Conservative position + 32-bit triangle indices, not all resident memory. */
 readonly positionIndexBytes:number;
}
export interface CadSourceMeshGroup extends CadSourceMeshByteAccounting {
 readonly index:number;
 readonly meshCount:number;
}
export interface CadSourceMeshCatalogManifest {
 readonly version:typeof CAD_SOURCE_MESH_PAGES_VERSION;
 readonly id:string;
 readonly sourceSha256:string;
 readonly payloadSha256:string;
 readonly unitPolicySha256:string;
 readonly positionIndexByteBudget:number;
 readonly bufferAccounting:'per_occurrence_no_aliases';
 readonly totalMeshes:number;
 readonly totalPositionIndexBytes:number;
 readonly totalTypedBufferBytes:number;
 readonly sourcePartial:boolean;
 readonly originMetres:readonly[number,number,number];
 readonly boundsMetres:readonly[number,number,number,number,number,number];
 readonly groups:readonly CadSourceMeshGroup[];
}
export interface CadSourceDisplayResidency {
 readonly catalogId:string;
 readonly groupIndex:number;
 readonly groupCount:number;
 readonly totalMeshes:number;
 readonly sourcePartial:boolean;
 readonly positionIndexByteBudget:number;
}
export interface CadSourceDisplaySession {
 readonly catalog:CadSourceMeshCatalogManifest;
 loadGroup(index:number):Promise<CadSourceDisplayResult>;
 dispose():void;
}
/** Deterministic local session identity, not an access credential or new authority. */
export function cadSourceMeshCatalogId(binding:CadSourceDisplayBinding,budget:number):string{
 return JSON.stringify([CAD_SOURCE_MESH_PAGES_VERSION,binding.projectId,binding.resourceId,binding.fileId,binding.sourceSha256,binding.payloadSha256,binding.catalogSha256,binding.unitPolicySha256,binding.engineRevision,binding.jobId,binding.metadataSnapshotId,binding.scaleToMetres,budget]);
}
/** Canonical source output owns all four arrays per occurrence. No handle-based
 * or instance-based sharing is assumed; driver/objects/swap/source heap cost extra. */
export function cadSourceMeshByteAccounting(mesh:CadViewportBufferMesh):CadSourceMeshByteAccounting{
 if(!(mesh.normals instanceof Float32Array)||!(mesh.edgeIndices instanceof Uint16Array||mesh.edgeIndices instanceof Uint32Array))throw Error('Missing canonical source mesh buffers.');
 const positionBytes=mesh.positions.byteLength,triangleIndexBytes=mesh.indices.byteLength,normalBytes=mesh.normals.byteLength,edgeIndexBytes=mesh.edgeIndices.byteLength;
 return {positionBytes,triangleIndexBytes,normalBytes,edgeIndexBytes,typedBufferBytes:positionBytes+triangleIndexBytes+normalBytes+edgeIndexBytes,positionIndexBytes:positionBytes+mesh.indices.length*4};
}
