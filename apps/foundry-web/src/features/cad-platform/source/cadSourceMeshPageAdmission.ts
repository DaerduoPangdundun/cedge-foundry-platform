import type {CadPreviewArtifact} from '../../../shared/cad-preview/contracts';
import type {CadSourceDisplayBinding} from './cadSourceDisplayContracts';
import type {CadSourceDisplayResult} from './cadBuildSourceDisplay';
import {cadIsSourceDisplayResultEnvelope} from './cadSourceDisplayEnvelope';
import {CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES} from './cadSourceDisplayTransport';
import {CAD_SOURCE_MAX_PAGED_MESHES,CAD_SOURCE_MESH_PAGES_VERSION,cadSourceMeshCatalogId,cadSourceMeshByteAccounting,type CadSourceMeshCatalogManifest} from './cadSourceMeshPageContracts';

const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const integer=(value:unknown):value is number=>Number.isSafeInteger(value)&&Number(value)>=0;
const digest=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const fail=():never=>{throw Error('The source mesh catalog or group does not match its admitted display.');};
const vector=(value:unknown,length:number):value is number[]=>Array.isArray(value)&&value.length===length&&value.every(v=>typeof v==='number'&&Number.isFinite(v));
const fields=['positionBytes','triangleIndexBytes','normalBytes','edgeIndexBytes','typedBufferBytes','positionIndexBytes'] as const;
/** Metadata/pin and per-occurrence byte accounting, not source or ACL admission. */
export function assertCadSourceMeshCatalog(value:unknown,preview:CadPreviewArtifact,binding:CadSourceDisplayBinding,positionIndexByteBudget:number):asserts value is CadSourceMeshCatalogManifest{
 const partial=preview.kind==='cad_partial_scene';
 if(!record(value)||!Number.isSafeInteger(positionIndexByteBudget)||positionIndexByteBudget<=0||positionIndexByteBudget>CAD_SOURCE_DISPLAY_POSITION_INDEX_BYTES
  ||preview.version!=='cad-scene.v2'||preview.drawingSourceSha256!==binding.sourceSha256||preview.payloadSha256!==binding.payloadSha256||preview.drawingId!==binding.fileId||preview.fileName!==binding.fileName
  ||!digest(binding.sourceSha256)||!digest(binding.payloadSha256)||!digest(binding.unitPolicySha256))return fail();
 if(partial?preview.complete!==false||preview.displayOnly!==true||preview.quantityEligible!==false||preview.partialReasonCode!=='incomplete_source_geometry'||!digest(preview.partialReasonSha256):preview.kind!=='cad_scene'||preview.complete!==true)return fail();
 const bounds=value.boundsMetres;
 if(value.version!==CAD_SOURCE_MESH_PAGES_VERSION||value.id!==cadSourceMeshCatalogId(binding,positionIndexByteBudget)||value.sourceSha256!==binding.sourceSha256||value.payloadSha256!==binding.payloadSha256||value.unitPolicySha256!==binding.unitPolicySha256||value.positionIndexByteBudget!==positionIndexByteBudget||value.bufferAccounting!=='per_occurrence_no_aliases'||value.sourcePartial!==partial
  ||!integer(value.totalMeshes)||value.totalMeshes<2||value.totalMeshes>CAD_SOURCE_MAX_PAGED_MESHES||!integer(value.totalPositionIndexBytes)||value.totalPositionIndexBytes<=positionIndexByteBudget||!integer(value.totalTypedBufferBytes)
  ||!vector(value.originMetres,3)||!vector(bounds,6)||[0,1,2].some(axis=>bounds[axis]!>bounds[axis+3]!)||!Array.isArray(value.groups)||value.groups.length<2||value.groups.length>value.totalMeshes)return fail();
 let meshes=0,bytes=0,typed=0;
 for(let index=0;index<value.groups.length;index++){
  const group=value.groups[index];if(!record(group)||group.index!==index||!integer(group.meshCount)||!group.meshCount||!fields.every(field=>integer(group[field])))return fail();
  const p=Number(group.positionBytes),j=Number(group.triangleIndexBytes),n=Number(group.normalBytes),e=Number(group.edgeIndexBytes),c=Number(group.positionIndexBytes),t=Number(group.typedBufferBytes);
  if(!p||p%12||!j||j%6||n!==p||e%4||e>2*j||c<=p||(c-p)%12||j>c-p||2*j<c-p||c>positionIndexByteBudget||t!==p+j+n+e||t>3*c)return fail();
  meshes+=group.meshCount;bytes+=c;typed+=t;
 }
 if(!Number.isSafeInteger(meshes)||!Number.isSafeInteger(bytes)||!Number.isSafeInteger(typed)||meshes!==value.totalMeshes||bytes!==value.totalPositionIndexBytes||typed!==value.totalTypedBufferBytes)return fail();
}
/** Validate resident metadata/shape and exact byte totals without a vertex walk.
 * Full geometry remains validated by Worker producer and public viewport gates. */
export function assertCadSourceMeshPage(value:unknown,manifest:CadSourceMeshCatalogManifest,groupIndex:number):asserts value is CadSourceDisplayResult{
 if(!Number.isSafeInteger(groupIndex)||groupIndex<0||groupIndex>=manifest.groups.length||!cadIsSourceDisplayResultEnvelope(value))return fail();
 const residency=value.residency,group=manifest.groups[groupIndex],model=value.model;
 if(!residency||residency.catalogId!==manifest.id||residency.groupIndex!==groupIndex||residency.groupCount!==manifest.groups.length||residency.totalMeshes!==manifest.totalMeshes||residency.sourcePartial!==manifest.sourcePartial||residency.positionIndexByteBudget!==manifest.positionIndexByteBudget
  ||!model||value.summary.meshes!==group.meshCount||value.summary.representedLeaves!==group.meshCount||value.summary.lineParts!==0||(value.summary.pointParts??0)!==0||value.summary.unsupportedLeaves!==0||value.summary.hiddenLeaves!==0||Object.keys(value.summary.unsupportedTags).length!==0||value.summary.partial!==(manifest.sourcePartial||manifest.groups.length>1)
  ||value.originMetres.some((v,i)=>v!==manifest.originMetres[i])||model.geometry.boundsMetres.some((v,i)=>v!==manifest.boundsMetres[i]))return fail();
 const total={positionBytes:0,triangleIndexBytes:0,normalBytes:0,edgeIndexBytes:0,typedBufferBytes:0,positionIndexBytes:0};
 for(const mesh of model.bufferMeshes??[]){const accounting=cadSourceMeshByteAccounting(mesh);for(const field of fields)total[field]+=accounting[field];}
 if(fields.some(field=>!Number.isSafeInteger(total[field])||total[field]!==group[field]))return fail();
}
