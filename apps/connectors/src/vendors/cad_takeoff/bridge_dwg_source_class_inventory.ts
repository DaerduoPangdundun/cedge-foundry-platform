import {isCompleteCadSourceIndexReceipt, type CadSourceIndexReceipt} from "./bridge_dwg_source_index.js";
import type {LibreDwgClassRecord} from "./bridge_dwg_catalog_types.js";
import {isSurfacePreviewEntityType} from "./bridge_dwg_class_catalog_validation.js";

export interface CadSourceClassCounts {
  readonly classId: number;
  readonly className: string;
  readonly declaredCount: number | null;
  readonly indexedCount: number;
  readonly decodedCount: number;
  readonly comparison: "matches" | "declared_differs_from_indexed" | "declaration_not_stored";
}
export interface CadSourceClassInventory {
  readonly schemaVersion: "cad-dwg-source-class-inventory-v1" | "cad-dwg-source-class-inventory-v2";
  readonly domain: "indexed_objects";
  readonly objectCount: number;
  readonly pins: CadSourceIndexReceipt["pins"];
  readonly classes: readonly Readonly<CadSourceClassCounts>[];
}
type ClassInput = Pick<LibreDwgClassRecord, "classId" | "name" | "instanceCount" | "instanceCountSourceVersion">
  & Partial<Pick<LibreDwgClassRecord,"cppName"|"itemClassId">>;
const completedInventories = new WeakMap<object,unknown>();
export function isCadSourceClassInventoryForReceipt(value: unknown, receipt: unknown): value is Readonly<CadSourceClassInventory> {
  return Boolean(value && typeof value === "object" && isCompleteCadSourceIndexReceipt(receipt) && completedInventories.get(value) === receipt);
}
export const CAD_SOURCE_CLASS_LEDGER_LIMIT = 256;
export function indexedClassCatalogAdmission(inventory: Readonly<CadSourceClassInventory> | undefined) {
  if (!inventory) return {schemaVersion:"cad-libredwg-class-catalog-v26" as const};
  if(!isCompleteCadSourceIndexReceipt(completedInventories.get(inventory))) fail("partial admission requires an internal completed inventory");
  const gaps=inventory.classes.filter(row=>row.comparison==="declared_differs_from_indexed");
  if(gaps.length>CAD_SOURCE_CLASS_LEDGER_LIMIT || Buffer.byteLength(JSON.stringify(gaps),"utf8")>64*1024) fail("partial discrepancy ledger exceeds 256 classes or 64 KiB");
  return gaps.length ? {schemaVersion:"cad-libredwg-class-catalog-v28" as const,sourceClassInventory:inventory,sourceInventoryAdmission:"partial_indexed_objects" as const}
    : {schemaVersion:"cad-libredwg-class-catalog-v27" as const,sourceClassInventory:inventory};
}
function fail(message: string): never { throw new Error(`DWG source class inventory: ${message}`); }

/** Compare facts without granting class-guard exemptions or inferring absent physical geometry.
 * The caller must still complete host source/toolchain checks before publishing any artifact.
 */
export function compareCadSourceClassInventory(classes: readonly ClassInput[], completed: unknown): Readonly<CadSourceClassInventory> {
  if (!isCompleteCadSourceIndexReceipt(completed)) fail("a completed internal object/type verifier is required");
  if (!Array.isArray(classes) || classes.length > 65036) fail("invalid class collection");
  const hasUniquePolylineAlias=classes.filter(item=>item?.itemClassId===498&&
    item.name==='LWPOLYLINE'&&item.cppName==='AcDbPolyline').length===1;
  const ids = new Set<number>(),builtinTypes=new Set<number>();
  let usesBuiltinAlias=false;
  const records = classes.map(item => {
    if (!item || !Number.isSafeInteger(item.classId) || item.classId < 500 || item.classId > 65535 || ids.has(item.classId)) fail("invalid or duplicate class id");
    if (typeof item.name !== "string" || item.name.length > 512 || /[\x00-\x1f\x7f]/u.test(item.name)) fail("invalid class name");
    if (!Number.isSafeInteger(item.instanceCount) || item.instanceCount < 0) fail("invalid declared count");
    ids.add(item.classId);
    const legacy = item.instanceCountSourceVersion;
    if (legacy !== undefined && (!["AC1012", "AC1014", "AC1015"].includes(legacy) || item.instanceCount !== 0)) fail("invalid unstored declaration");
    let builtinType:number|undefined;
    if(item.itemClassId===499&&item.name==='ACDBPLACEHOLDER'&&item.cppName==='AcDbPlaceHolder')builtinType=80;
    if(item.itemClassId===499&&item.name==='LAYOUT'&&item.cppName==='AcDbLayout')builtinType=82;
    if(hasUniquePolylineAlias&&item.itemClassId===498&&item.name==='LWPOLYLINE'&&item.cppName==='AcDbPolyline')builtinType=77;
    if(builtinType!==undefined){
      if(builtinTypes.has(builtinType))fail("duplicate fixed-type class alias");
      builtinTypes.add(builtinType);
    }
    const builtinCount=builtinType===undefined?0:completed.rawTypeCounts[builtinType]??0;
    usesBuiltinAlias ||= builtinCount>0;
    const indexedCount = (completed.rawTypeCounts[item.classId] ?? 0)+builtinCount;
    if(indexedCount>completed.objectCount)fail("indexed class count exceeds source objects");
    if (!item.name && indexedCount) fail("indexed objects reference an unnamed class");
    const declaredCount = legacy === undefined ? item.instanceCount : null;
    return Object.freeze({classId:item.classId,className:item.name,declaredCount,indexedCount,decodedCount:indexedCount,
      comparison:declaredCount === null ? "declaration_not_stored" as const : declaredCount === indexedCount ? "matches" as const : "declared_differs_from_indexed" as const});
  });
  for (const type of Object.keys(completed.rawTypeCounts)) if (Number(type) >= 500 && !ids.has(Number(type))) fail("indexed raw type has no declared class");
  records.sort((a,b)=>a.classId-b.classId);
  const inventory=Object.freeze({schemaVersion:usesBuiltinAlias?"cad-dwg-source-class-inventory-v2" as const:"cad-dwg-source-class-inventory-v1" as const,domain:"indexed_objects" as const,objectCount:completed.objectCount,pins:completed.pins,classes:Object.freeze(records)});
  completedInventories.set(inventory,completed);return inventory;
}

/** Provisional until the enclosing spool's host postconditions also succeed. */
export function assertCadSourceClassCounts(classes: readonly ClassInput[], observed: ReadonlyMap<number,number>, completed: unknown): Readonly<CadSourceClassInventory> | undefined {
  const inventory=isCompleteCadSourceIndexReceipt(completed) ? compareCadSourceClassInventory(classes,completed) : undefined;
  const indexed=new Map(inventory?.classes.map(c=>[c.classId,c.indexedCount]));
  for(const cls of classes){
    const name=cls.name.toUpperCase();
    if ((!isSurfacePreviewEntityType(name)&&name!=="MPOLYGON") || cls.instanceCountSourceVersion) continue;
    const expected=indexed.get(cls.classId) ?? cls.instanceCount, actual=observed.get(cls.classId) ?? 0;
    if(expected===actual)continue;
    // Preserve the old narrow table-converter exception only without index evidence.
    if(!inventory&&name==="ACAD_TABLE"&&expected>0&&actual===0)continue;
    throw new Error(`LibreDWG ${name} source inventory mismatch: expected ${expected}, observed ${actual}`);
  }
  return inventory;
}
