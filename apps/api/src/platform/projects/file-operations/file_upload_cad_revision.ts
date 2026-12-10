import {AsyncLocalStorage} from "node:async_hooks";
import {createHash} from "node:crypto";
import {CAD_DWG_REPAIR_MAX_BYTES} from "#shared/cad-drawing-repair-limits";
import {parseCadSavedRevision,type CadSavedRevision} from "../../cad/cad_saved_revision.js";
import {CAD_IMPORTED_STEP_MAX_BYTES} from "../../cad/modeling/cad_modeling_contract.js";
import type {PlatformOperationContext} from "../../operations/platform_operation_registry.js";
import {uploadError,type FileUploadInput} from "./file_upload_contract.js";

type CadUploadSource={projectId:string;fileName:string;sizeBytes:number;sha256:string;idempotencyKey:string;
  revision?:CadSavedRevision;content?:Buffer};
const cadUpload=new AsyncLocalStorage<CadUploadSource>();
const MAX_BUFFERED_CAD_UPLOAD_BYTES=8*1024*1024;

/** The authorized CAD export supplies its bytes and optional recipe to the local begin operation. */
export function withFileUploadCadSource<T>(binding:CadUploadSource,begin:()=>Promise<T>):Promise<T> {
  return cadUpload.run(binding,begin);
}

export function fileUploadCadSource(context:PlatformOperationContext,input:FileUploadInput) {
  const binding=cadUpload.getStore();
  if (!binding) return undefined;
  if (context.surface!=="mcp" || context.access.projectId!==binding.projectId || input.fileName!==binding.fileName
      || input.sizeBytes!==binding.sizeBytes || input.idempotencyKey!==binding.idempotencyKey || input.sha256!==binding.sha256) {
    return uploadError("The native CAD save identity changed",409);
  }
  const revision=binding.revision && parseCadSavedRevision(binding.revision,binding.sha256);
  if (binding.revision && !revision) return uploadError("The native CAD revision does not match the upload",409);
  const content=binding.content;
  const maxBytes=revision?.kind==="step-repair"?CAD_IMPORTED_STEP_MAX_BYTES
    :revision?.kind==="drawing-repair"&&/\.dwg$/iu.test(input.fileName)?CAD_DWG_REPAIR_MAX_BYTES:MAX_BUFFERED_CAD_UPLOAD_BYTES;
  if (content && (content.length!==binding.sizeBytes || content.length>maxBytes
      || createHash("sha256").update(content).digest("hex")!==binding.sha256)) {
    return uploadError("The native CAD bytes do not match the upload",422);
  }
  return {revision,content};
}
