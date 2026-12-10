import type {CadProjectDrawing} from './cadModelingContracts';

/** File IDs are scoped to a resource, rather than unique across a project. */
export function cadProjectDrawingIdentity(file:Pick<CadProjectDrawing,'resourceId'|'fileId'>):string {
  return JSON.stringify([file.resourceId,file.fileId]);
}
