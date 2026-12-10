import {assertAdmittedSourceOpacityMatches,type AdmittedSourceOpacity} from '../../../shared/cad-preview/cadSourceOpacityMetadata';
import type {CadPreviewArtifact} from '../../../shared/cad-preview/contracts';
import type {CadSpatialScene} from '../../../shared/cad-preview/CadSpatialScene';
import type {CadSourceDisplayBinding} from './cadSourceDisplayContracts';
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const digest=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
/** Consistency checks on a local binding, not a substitute for the caller's current auth lease. */
export function cadAdmitSourceDisplayScene(scene:unknown,preview:CadPreviewArtifact,binding:CadSourceDisplayBinding,metadata?:AdmittedSourceOpacity,projectCatalogSha256?:string):asserts scene is CadSpatialScene&{sha256:string;drawingId:string}{
 if(record(scene)&&Object.hasOwn(scene,'sourceDisplay')){if(!metadata)throw Error('CAD source display requires explicit opacity capability admission.');assertAdmittedSourceOpacityMatches(metadata,scene.sourceDisplay);if(metadata.sourceSha256!==binding.sourceSha256||(projectCatalogSha256??metadata.catalogSha256)!==binding.catalogSha256)throw Error('CAD source opacity binding changed.');}
 else if(metadata)throw Error('CAD source opacity metadata has no matching extension.');
 const coverage=preview.kind==='cad_scene'?preview.complete===true:preview.kind==='cad_partial_scene'&&preview.complete===false&&preview.displayOnly===true&&preview.quantityEligible===false&&preview.partialReasonCode==='incomplete_source_geometry'&&digest(preview.partialReasonSha256);
 if(!coverage||binding.kind!=='cad-source-display-binding.v1'||binding.resourceType!=='upload-files'
  ||![binding.projectId,binding.resourceId,binding.fileId,binding.fileName,binding.jobId,binding.metadataSnapshotId].every(v=>typeof v==='string'&&v.length>0)
  ||![binding.sourceSha256,binding.catalogSha256,binding.unitPolicySha256,binding.engineRevision,binding.payloadSha256].every(digest)
  ||!Number.isInteger(binding.unitsCode)||binding.unitsCode<1||binding.unitsCode>24||!['insunits','project_default','project_source_override'].includes(binding.unitSource)
  ||!Number.isFinite(binding.scaleToMetres)||binding.scaleToMetres<=0
  ||preview.version!=='cad-scene.v2'||preview.drawingId!==binding.fileId||preview.fileName!==binding.fileName||preview.drawingSourceSha256!==binding.sourceSha256||preview.payloadSha256!==binding.payloadSha256
  ||!record(scene)||scene.version!=='cad-scene.v2'||scene.sha256!==binding.sourceSha256||scene.drawingId!==`cad-drawing:${binding.sourceSha256.slice(0,32)}`
  ||!Array.isArray(scene.layers)||!Array.isArray(scene.model)||!Array.isArray(scene.blocks)
  ||scene.model.length!==preview.modelEntityCount||scene.layers.length!==preview.layerCount||scene.blocks.length!==preview.blockCount
  ||scene.model.length+scene.blocks.reduce((count:number,block:unknown)=>count+(Array.isArray(block)&&Array.isArray(block[3])?block[3].length:NaN),0)!==preview.reachableEntityCount)
  throw Error('The 3D drawing source, unit binding or coverage changed.');
}
