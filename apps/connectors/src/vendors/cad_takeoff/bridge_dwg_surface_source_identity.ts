import type {LibreDwgSurfacePreviewEntityRecord, RawLibreDwgObject} from "./bridge_dwg_catalog_types.js";
import {snapshotCadSurfaceAppearance,validateCadSurfaceAppearance} from "./bridge_dwg_surface_appearance.js";

// Preserve original common-entity fields without changing legacy serialized records.
const identities = new WeakMap<object, Readonly<{
  entityType:string; classId:number; handle:string; ownerHandle:string; layerHandle:string;
  sourceObjectIndex:number; sourceSize:unknown; sourceEntityMode:unknown;
  appearance:ReturnType<typeof snapshotCadSurfaceAppearance>;
}>>();
export function retainCadSurfaceSourceIdentity<T extends Omit<LibreDwgSurfacePreviewEntityRecord,"entityType"> & {entityType:string}>(record:T, raw:RawLibreDwgObject): T {
  identities.set(record,Object.freeze({entityType:record.entityType,classId:record.classId,handle:record.handle,ownerHandle:record.ownerHandle,layerHandle:record.layerHandle,sourceObjectIndex:record.sourceObjectIndex,sourceSize:raw.size,sourceEntityMode:raw.entmode,appearance:snapshotCadSurfaceAppearance(raw)}));
  return record;
}
export function cadSurfaceSourceAppearance(record:LibreDwgSurfacePreviewEntityRecord) {
  return validateCadSurfaceAppearance(cadSurfaceSourceIdentity(record).appearance);
}
export function cadSurfaceSourceIdentity(record:LibreDwgSurfacePreviewEntityRecord) {
  const saved=identities.get(record);
  if (!saved || saved.entityType!==record.entityType || saved.classId!==record.classId || saved.handle!==record.handle || saved.ownerHandle!==record.ownerHandle || saved.layerHandle!==record.layerHandle || saved.sourceObjectIndex!==record.sourceObjectIndex)
    throw new Error("DWG surface source identity: record was copied, changed or not decoded");
  if (typeof saved.sourceSize!=="number" || !Number.isSafeInteger(saved.sourceSize) || saved.sourceSize<1)
    throw new Error("DWG surface source identity: invalid original size");
  const mode=saved.sourceEntityMode;
  if (mode!==undefined && mode!==0 && mode!==1 && mode!==2)
    throw new Error("DWG surface source identity: invalid original entmode");
  return Object.freeze({...saved,sourceSize:saved.sourceSize,sourceEntityMode:mode===undefined?null:mode as 0|1|2});
}
