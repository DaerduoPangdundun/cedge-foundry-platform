import {uploadCadMcpFile,CadMcpUploadError} from '../native/cadMcpUpload';
import type { CadProjectDrawing } from "../modeling/cadModelingApi";

export class CadDraftProjectFileError extends Error {
  constructor(readonly resourceId: string, readonly fileName: string) {
    super("The drawing was uploaded, but its file metadata could not be verified. Refresh project files before uploading again.");
    this.name = "CadDraftProjectFileError";
  }
}

/** A new authored file, using the ordinary project-resource write boundary.
 * Never overwrites an imported drawing or manufactures native source evidence.
 * The server's file identity and digest must match the actual uploaded bytes
 * before the file can be opened in the source viewer or used for quantities.
 */
export async function saveCadDraftProjectFile(projectId: string, fileName: string, dxf: string, signal?: AbortSignal): Promise<CadProjectDrawing> {
  if (!projectId.trim() || !/^[^/\\\u0000-\u001f]{1,180}\.dxf$/iu.test(fileName)) throw new Error("Choose a valid project and DXF file name.");
  const bytes = new TextEncoder().encode(dxf);
  if (!bytes.length) throw new Error("Authored drawings must contain at least 1 byte.");
  try {return await uploadCadMcpFile(projectId,{name:fileName,type:'application/dxf',size:bytes.byteLength,arrayBuffer:async()=>bytes.slice().buffer},{signal});}
  catch(error){if(error instanceof CadMcpUploadError&&error.commitMayHaveSucceeded&&error.resourceId)throw new CadDraftProjectFileError(error.resourceId,fileName);throw error;}
}
