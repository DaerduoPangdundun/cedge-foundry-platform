import {createHash} from "node:crypto";
import type {LibreDwgCatalogRecords, LibreDwgClassCatalog} from "./bridge_dwg_catalog_types.js";
import {indexedClassCatalogAdmission} from "./bridge_dwg_source_class_inventory.js";
import {isCadSurfaceSabEvidenceForInventory, type CadSurfaceSabEvidence,type CadInlineModelerSabRecord} from "./bridge_dwg_surface_sab.js";
import {cadSurfaceSourceIdentity,cadSurfaceSourceAppearance} from "./bridge_dwg_surface_source_identity.js";
import type {CadSurfaceSourceAppearance} from "./bridge_dwg_surface_appearance.js";
import {validCadSourceIndexDigest} from "./bridge_dwg_source_index.js";

export interface CadInlineModelerCatalog {
  readonly schemaVersion:"cad-dwg-inline-modeler-payloads-v1";readonly scope:"indexed_objects";
  readonly storageDomain:"inline_object";readonly eligibleSourceVersion:"AC1024";
  readonly producerDwgVersion:number;readonly sceneComplete:false;readonly quantityEligible:false;
  readonly pins:CadSurfaceSabEvidence["pins"];readonly surfaceProofSha256:string;
  readonly records:readonly Readonly<CadInlineModelerSabRecord>[];
}
export interface CadOriginalSurfacePayload {
  readonly sourceAppearance?: Readonly<CadSurfaceSourceAppearance>;
  readonly entityType:string; readonly classId:number; readonly handle:string;
  readonly ownerHandle:string; readonly layerHandle:string; readonly sourceObjectIndex:number;
  readonly sourceObjectSize:number; readonly sourceEntityMode:0|1|2|null;
  readonly acdsDataIndex:number; readonly acdsOffset:number;
  readonly acisDataBytes:number; readonly acisDataFormat:"sab";
  readonly acisDataSha256:string; readonly acisDataHex:string;
  readonly quantityEligible:false;
}
export interface CadOriginalSurfaceCatalog {
  readonly schemaVersion:"cad-dwg-original-surface-payloads-v1"|"cad-dwg-original-surface-payloads-v2";
  readonly scope:"indexed_objects"; readonly sceneComplete:false; readonly quantityEligible:false;
  readonly pins:CadSurfaceSabEvidence["pins"];
  readonly surfaceProofSha256:string; readonly acdsBytes:number;
  readonly records:readonly Readonly<CadOriginalSurfacePayload>[];
}
function fail(message:string):never {throw new Error(`DWG original surface catalog: ${message}`);}
/** Call only after the owning source spool resolves. Structural binding does not grant ACL authority.
 * v29 deliberately requires a new native consumer; older consumers must reject this version.
 */
export function createCadOriginalSurfaceCatalog(records:LibreDwgCatalogRecords, evidence:Readonly<CadSurfaceSabEvidence>, canonicalDxfSha256:string): LibreDwgClassCatalog {
  return buildCadOriginalSurfaceCatalog(records,evidence,canonicalDxfSha256,false);
}
/** v2 preserves validated source appearance. Older native readers reject it. */
export function createCadStyledOriginalSurfaceCatalog(records:LibreDwgCatalogRecords, evidence:Readonly<CadSurfaceSabEvidence>, canonicalDxfSha256:string): LibreDwgClassCatalog {
  return buildCadOriginalSurfaceCatalog(records,evidence,canonicalDxfSha256,true);
}
/** v30 preserves late AcDs diagnostics; v29 consumers must reject this new contract. */
export function createCadDiagnosedOriginalSurfaceCatalog(records:LibreDwgCatalogRecords,evidence:Readonly<CadSurfaceSabEvidence>,canonicalDxfSha256:string):LibreDwgClassCatalog {
  return buildCadOriginalSurfaceCatalog(records,evidence,canonicalDxfSha256,true,true);
}
/** v31 preserves independently typed source-storage domains. */
export function createCadStorageDiagnosedOriginalSurfaceCatalog(records:LibreDwgCatalogRecords,evidence:Readonly<CadSurfaceSabEvidence>,canonicalDxfSha256:string):LibreDwgClassCatalog {
  return buildCadOriginalSurfaceCatalog(records,evidence,canonicalDxfSha256,true,true,true);
}
function buildCadOriginalSurfaceCatalog(records:LibreDwgCatalogRecords, evidence:Readonly<CadSurfaceSabEvidence>, canonicalDxfSha256:string,appearance:boolean,diagnosed=false,storage=false): LibreDwgClassCatalog {
  const inventory=records.sourceClassInventory;
  if (!inventory || !isCadSurfaceSabEvidenceForInventory(evidence,inventory)) fail("matching internal surface/class evidence required");
  if(storage!==Array.isArray(evidence.inlineModelers))fail("explicit storage catalog required; payload origins cannot be dropped or fabricated");
  if(diagnosed!==Boolean(evidence.acdsReadEvidence))fail("explicit diagnosed catalog required; AcDs evidence cannot be dropped or fabricated");
  if (!validCadSourceIndexDigest(canonicalDxfSha256)) fail("invalid canonical DXF digest");
  indexedClassCatalogAdmission(inventory); // Preserve ledger bounds and internal completion checks.
  if (records.classes.length!==inventory.classes.length) fail("source class coverage differs");
  const classes=new Map(records.classes.map(c=>[c.classId,c]));
  if (classes.size!==records.classes.length) fail("duplicate source class");
  for (const saved of inventory.classes) {
    const cls=classes.get(saved.classId);
    if (!cls || cls.name!==saved.className || (cls.instanceCountSourceVersion===undefined ? cls.instanceCount : null)!==saved.declaredCount) fail("source class metadata differs");
  }
  const families=new Set(["EXTRUDEDSURFACE","LOFTEDSURFACE","NURBSURFACE","REVOLVEDSURFACE","SWEPTSURFACE"]);
  const previews=records.surfacePreviewEntities.filter(r=>families.has(r.entityType));
  if (previews.length!==evidence.records.length) fail("source surface coverage differs");
  const payloads=evidence.records.map((payload,i)=>{
    const preview=previews[i], identity=cadSurfaceSourceIdentity(preview);
    if (identity.handle!==payload.handle || identity.entityType!==payload.entityType || identity.classId!==payload.rawType || identity.sourceObjectIndex!==payload.index || identity.sourceSize!==payload.objectSize)
      fail("source identity or class differs");
    if (classes.get(identity.classId)?.itemClassId!==498) fail("surface class is not an entity");
    return Object.freeze({entityType:identity.entityType,classId:identity.classId,handle:identity.handle,ownerHandle:identity.ownerHandle,layerHandle:identity.layerHandle,sourceObjectIndex:identity.sourceObjectIndex,sourceObjectSize:identity.sourceSize,sourceEntityMode:identity.sourceEntityMode,acdsDataIndex:payload.acdsDataIndex,acdsOffset:payload.acdsOffset,acisDataBytes:payload.acisDataBytes,acisDataFormat:"sab" as const,acisDataSha256:payload.payloadSha256,acisDataHex:payload.acisDataHex,quantityEligible:false as const,...(appearance?{sourceAppearance:cadSurfaceSourceAppearance(preview)}:{})});
  });
  const inlineIds=new Set<string>();
  if(storage){
    if(evidence.schemaVersion!=="cad-dwg-surface-sab-binding-v3"||evidence.producerDwgVersion===undefined)fail("typed producer evidence required");
    for(const row of evidence.inlineModelers!){
      const modeler=records.modelerEntities.find(m=>m.sourceObjectIndex===row.index&&m.handle===row.handle&&m.entityType===row.entityType);
      if(!modeler||modeler.hasDsData===true||!modeler.geometryPayloadAvailable||modeler.acisDataFormat!=="sab"||modeler.acisDataBytes!==row.acisDataBytes||modeler.acisDataSha256!==row.payloadSha256||!modeler.acisDataHex)fail("inline modeler metadata or payload differs");
      const bytes=Buffer.from(modeler.acisDataHex,"hex");
      if(bytes.length!==row.acisDataBytes||createHash("sha256").update(bytes).digest("hex")!==row.payloadSha256)fail("inline modeler bytes differ");
      if(inlineIds.has(row.handle))fail("duplicate inline modeler");inlineIds.add(row.handle);
    }
  }
  if(diagnosed&&(!evidence.acdsReadEvidence!.allocatedSegmentsCovered||!evidence.acdsReadEvidence!.parsedIndicesMatched)){
    for(const modeler of records.modelerEntities)if(modeler.acisDataFormat==="sab"&&!inlineIds.has(modeler.handle))fail("modeler SAB lacks a verified storage domain");
  }
  const sourceInlineModelerPayloads:Readonly<CadInlineModelerCatalog>|undefined=storage?Object.freeze({schemaVersion:"cad-dwg-inline-modeler-payloads-v1",scope:"indexed_objects",storageDomain:"inline_object",eligibleSourceVersion:"AC1024",producerDwgVersion:evidence.producerDwgVersion!,sceneComplete:false,quantityEligible:false,pins:evidence.pins,surfaceProofSha256:evidence.surfaceProofSha256,records:evidence.inlineModelers!}):undefined;
  const sourceSurfacePayloads:Readonly<CadOriginalSurfaceCatalog>=Object.freeze({schemaVersion:appearance?"cad-dwg-original-surface-payloads-v2":"cad-dwg-original-surface-payloads-v1",scope:"indexed_objects",sceneComplete:false,quantityEligible:false,pins:evidence.pins,surfaceProofSha256:evidence.surfaceProofSha256,acdsBytes:evidence.acdsBytes,records:Object.freeze(payloads)});
  return {...records,sourceMpolygons:records.sourceMpolygons??[],sourceEntityPreviewGraphics:records.sourceEntityPreviewGraphics??[],sourceSymbolStyles:records.sourceSymbolStyles??[],schemaVersion:storage?"cad-libredwg-class-catalog-v31":diagnosed?"cad-libredwg-class-catalog-v30":"cad-libredwg-class-catalog-v29",sourceSha256:evidence.pins.sourceSha256,canonicalDxfSha256,sourceClassInventory:inventory,sourceInventoryAdmission:"partial_indexed_objects",sourceSurfacePayloads,...(sourceInlineModelerPayloads?{sourceInlineModelerPayloads}:{}),...(diagnosed?{sourceAcDsReadEvidence:Object.freeze({...evidence.acdsReadEvidence!,pins:evidence.pins,surfaceProofSha256:evidence.surfaceProofSha256})}:{})};
}
