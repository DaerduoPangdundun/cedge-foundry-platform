import {createHash} from "node:crypto";
import {z} from "zod";
import {BuildingModelError,modelSourceDimensionsSchema,type NativeModelSourceSelection} from "./contract.js";

const sha=z.string().regex(/^[a-f0-9]{64}$/u);
const selection=z.object({entityId:z.string().min(1).max(256),handle:z.string().min(1).max(256),fingerprint:sha,
  expectedSnapshotId:z.string().min(1).max(256).optional(),dimensions:modelSourceDimensionsSchema.optional()}).strict();
const sourceRequest=z.object({sourceToken:z.string().min(1).max(256),sourceSha256:sha,
  selections:z.array(selection).min(1).max(100),confirmedScaleToMeters:z.number().finite().positive().min(1e-9).max(1000),
  kind:z.enum(['wall','profile_extrusion','circle_extrusion']),base:z.number().finite().min(-100000).max(100000),
  height:z.number().finite().min(0.001).max(100000),thickness:z.number().finite().min(0.001).max(100000).optional()}).strict();
export const buildingModelSourceInputSchema=sourceRequest;
export type BuildingModelSourceRequest=z.infer<typeof sourceRequest>;
export type ModelSourceSelection=z.infer<typeof selection>;
export const MODEL_SOURCE_FIELDS=["entityId","handle","containerType","containerName","entityType","layer","geometryJson","fingerprint"];
const record=(value:unknown):Record<string,unknown>|undefined=>value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:undefined;
const failure=(message:string,status=409):never=>{throw new BuildingModelError("cad_model_source_changed",message,status);};

export function buildingModelSourceRequest(value:unknown):BuildingModelSourceRequest {
  const parsed=sourceRequest.safeParse(value);
  if(!parsed.success)throw new BuildingModelError("cad_model_source_invalid","Source modeling requires an exact source SHA, selected entity identities/fingerprints, confirmed scale and explicit dimensions.");
  const input=parsed.data;
  if(input.kind==='wall'&&input.thickness===undefined||input.kind!=='wall'&&(input.thickness!==undefined||input.selections.some(item=>item.dimensions?.thickness!==undefined)))
    throw new BuildingModelError('cad_model_source_invalid','Wall axes require thickness; source profiles use height only.');
  if(new Set(input.selections.map(item=>item.entityId)).size!==input.selections.length
    ||new Set(input.selections.map(item=>item.handle)).size!==input.selections.length)
    throw new BuildingModelError("cad_model_source_invalid","Duplicate source entity selections are not permitted.");
  return input;
}

/** Consume only records obtained from the existing registered-source runtime.
 * This module binds identity and completeness; coordinate conversion is native C++.
 */
export async function resolveBuildingModelSource(input:BuildingModelSourceRequest,options:{sourceSha256:string;
  readEntity(selection:ModelSourceSelection):Promise<unknown>;
  assertCurrent(kernelSha256?:string):Promise<void>},signal?:AbortSignal) {
  if(input.sourceSha256!==options.sourceSha256)return failure("Selected CAD source SHA does not match its registered bytes.");
  await options.assertCurrent();signal?.throwIfAborted();
  const entities:NativeModelSourceSelection["entities"]=[],snapshots:Array<{entityId:string;handle:string;fingerprint:string;snapshotId:string}>=[];
  let kernelSha256:string|undefined;
  for(const chosen of input.selections){
    signal?.throwIfAborted();const result=record(await options.readEntity(chosen)),page=record(result?.page),metadata=record(result?.cadNativeMetadata);
    if(result?.ok===false){
      const diagnostics=result.diagnostics;
      if(Array.isArray(diagnostics)&&diagnostics.length===1){
        const diagnostic=record(diagnostics[0]);
        if(diagnostic?.code==='cad.preview.failed'&&diagnostic.message==='CAD execution queue is full; retry later.')
          throw new BuildingModelError('cad_model_busy','CAD parsing is busy; retry after current work completes.',429);
      }
      throw new BuildingModelError('cad_model_source_unavailable','The CAD source entity read did not complete.',503);
    }
    if(result?.ok!==true||!page||!metadata||metadata.table!=="entities"||metadata.schemaVersion!=="cad-native-preview-metadata.v1"
      ||metadata.sourceSha256!==input.sourceSha256||page.sourceSha256!==input.sourceSha256||typeof metadata.kernelSha256!=="string"
      ||!/^[a-f0-9]{64}$/u.test(metadata.kernelSha256)||typeof page.snapshotId!=="string"||!/^[a-f0-9]{64}$/u.test(page.snapshotId)
      ||page.snapshotId!==metadata.snapshotId||chosen.expectedSnapshotId!==undefined&&chosen.expectedSnapshotId!==page.snapshotId)
      return failure("CAD entity source/runtime snapshot is unavailable or changed.");
    if(kernelSha256!==undefined&&kernelSha256!==metadata.kernelSha256)return failure("CAD parser changed between selected entity reads.");
    kernelSha256=metadata.kernelSha256;
    if(result.rowCount!==1||page.offset!==0||page.returnedRows!==1||page.totalRows!==1||page.nextOffset!==null||!Array.isArray(result.rows)||result.rows.length!==1)
      return failure("Source selection must resolve to exactly one complete entity, without truncation or ambiguous matches.");
    if(!Array.isArray(result.fields)||!Array.isArray(result.rows[0]))return failure("CAD entity schema is unavailable.");
    const names=result.fields.map(field=>record(field)?.name);
    if(names.some(name=>typeof name!=="string")||new Set(names).size!==names.length||result.rows[0].length!==names.length
      ||MODEL_SOURCE_FIELDS.some(name=>!names.includes(name)))return failure("CAD entity schema does not preserve all required source fields.");
    const values=result.rows[0] as unknown[];
    const row=Object.fromEntries(names.map((name,index)=>[String(name),values[index]]));
    if(row.entityId!==chosen.entityId||row.handle!==chosen.handle||row.fingerprint!==chosen.fingerprint)
      return failure("CAD entity identity or geometry fingerprint changed.");
    const expectedType=input.kind==='wall'?'LINE':input.kind==='circle_extrusion'?'CIRCLE':'LWPOLYLINE';
    if(row.containerType!=="layout"||row.containerName!=="Model"||row.entityType!==expectedType)
      throw new BuildingModelError("cad_model_source_unsupported",`Only original model-space ${expectedType} entities are supported for this source model kind.`,422);
    if(typeof row.geometryJson!=="string"||row.geometryJson.length>65536||typeof row.layer!=="string")return failure("CAD source geometry payload is unavailable.");
    // Parse for a transport discriminator only. No coordinate calculation or geometry repair occurs here.
    let geometry:Record<string,unknown>|undefined;try{geometry=record(JSON.parse(row.geometryJson));}catch{return failure("CAD source geometry payload is invalid.");}
    if(geometry?.type!==row.entityType)return failure("CAD entity geometry discriminator conflicts with its source entity type.");
    const {dimensions,...sourceIdentity}=chosen;
    entities.push({entityId:chosen.entityId,handle:chosen.handle,fingerprint:chosen.fingerprint,containerType:row.containerType,containerName:row.containerName,
      entityType:expectedType,layer:row.layer,geometryJson:row.geometryJson,...(dimensions?{dimensions}:{})});
    snapshots.push({...sourceIdentity,snapshotId:page.snapshotId});
  }
  await options.assertCurrent(kernelSha256);signal?.throwIfAborted();
  const native:NativeModelSourceSelection={sourceSha256:input.sourceSha256,scaleToMeters:input.confirmedScaleToMeters,kind:input.kind,
    base:input.base,height:input.height,thickness:input.thickness,entities};
  const sourceBindingDigest=createHash("sha256").update(JSON.stringify({native,kernelSha256,snapshots})).digest("hex");
  return {native,kernelSha256:kernelSha256!,provenance:{sourceSha256:input.sourceSha256,kernelSha256,snapshots,sourceBindingDigest,
    scaleToMeters:input.confirmedScaleToMeters,scaleAuthority:"explicit_user_confirmation",baseSemantics:"metre_offset_added_to_scaled_source_Z",
    automaticUnitCalibration:false,engineeringValidated:false}};
}
