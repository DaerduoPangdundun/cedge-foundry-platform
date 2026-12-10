import type {CadPreviewArtifact} from '../../../shared/cad-preview/contracts';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadSourceDisplayBinding} from './cadSourceDisplayContracts';
import {cadIsSourceOpacityWorkerContext,type CadSourceOpacityWorkerContext} from './cadSourceOpacityTransport';
import type {CadSourceOpacityRequest} from './cadSourceDisplayWorker';
/** Explicit pinned source identity used by read-only display and editable-copy admission. */
export type CadSourceDrawingIdentity={preview:CadPreviewArtifact;binding:CadSourceDisplayBinding;resultId:string;projectId:string;file:CadProjectDrawing;sourceOpacity?:CadSourceOpacityWorkerContext;sourceOpacityRequest?:CadSourceOpacityRequest};
const sha256 = (value: string) => /^[a-f0-9]{64}$/.test(value);

export function cadSourceOpacityInputsValid({sourceOpacity,sourceOpacityRequest,binding}:CadSourceDrawingIdentity):boolean {
  if(sourceOpacityRequest!==undefined)return sourceOpacity===undefined&&sourceOpacityRequest!==null
    &&typeof sourceOpacityRequest==='object'&&!Array.isArray(sourceOpacityRequest)
    &&typeof sourceOpacityRequest.proofIndexSha256==='string'&&sha256(sourceOpacityRequest.proofIndexSha256)
    &&typeof sourceOpacityRequest.modelContainerName==='string'&&sourceOpacityRequest.modelContainerName.length>0;
  return sourceOpacity===undefined||cadIsSourceOpacityWorkerContext(sourceOpacity,binding);
}

/** Readiness alone cannot authorize a different file, parser task, payload or native unit policy. */
export function cadSourceDrawingMatches(props:CadSourceDrawingIdentity): boolean {
  const {preview,binding,resultId,projectId,file}=props;
  return !!binding && !!file && !!preview && binding.kind === "cad-source-display-binding.v1"
    && !!projectId && binding.projectId === projectId && binding.resourceType === "upload-files"
    && binding.resourceId === file.resourceId && binding.fileId === file.fileId && binding.fileName === file.name
    && binding.sourceSha256 === file.sha256 && sha256(binding.sourceSha256)
    && binding.jobId === resultId && !!resultId && binding.payloadSha256 === preview.payloadSha256 && sha256(binding.payloadSha256)
    && sha256(binding.catalogSha256) && sha256(binding.unitPolicySha256) && !!binding.engineRevision && !!binding.metadataSnapshotId
    && Number.isSafeInteger(binding.unitsCode) && !!binding.unitSource && Number.isFinite(binding.scaleToMetres) && binding.scaleToMetres > 0
    && preview.drawingId === file.fileId && preview.fileName === file.name && preview.drawingSourceSha256 === file.sha256
    && preview.version === "cad-scene.v2" && preview.encoding === "gzip+base64" && typeof preview.data === "string" && !!preview.data
    && cadSourceOpacityInputsValid(props);
}

