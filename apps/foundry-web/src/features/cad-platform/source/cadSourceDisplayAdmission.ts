import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
import type {CadSourceDisplayAvailability} from './cadSourceDisplayContracts';

export interface CadSourceDisplayAdmissionContext {
 readonly projectId:string;
 readonly file:CadProjectDrawing;
 readonly pins:{expectedCatalogSha256:string;expectedUnitPolicySha256:string;expectedEngineRevision:string};
 readonly jobId:string;
 readonly payloadSha256:string;
 readonly jobSource:unknown;
}
type RecordValue=Record<string,unknown>;
const fail=():never=>{throw Error('Native CAD source display unit binding changed or is invalid.');};
function record(value:unknown):RecordValue {if(!value||typeof value!=='object'||Array.isArray(value))return fail();return value as RecordValue;}
const text=(value:unknown,maximum=512):value is string=>typeof value==='string'&&value.length>0&&value.length<=maximum&&value===value.trim()&&!/[\u0000-\u001f\u007f]/u.test(value);
const hash=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/u.test(value);
const reason=(value:unknown):value is string=>typeof value==='string'&&value.length>0&&value.length<=2000&&value.trim()===value;
const date=(value:unknown):value is string=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
function code(value:unknown,allowUnknown=false):number {
 if(typeof value!=='string'||!/^(?:0|[1-9]\d?)$/u.test(value))return fail();
 const number=Number(value);if(number<(allowUnknown?0:1)||number>24)return fail();return number;
}
function scale(value:unknown):number|null {
 if(value==='')return null;
 if(typeof value!=='string'||value.length>128||!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(value)||!Number.isFinite(Number(value))||Number(value)<=0)return fail();
 return Number(value);
}
function sameSource(value:unknown,context:CadSourceDisplayAdmissionContext,original?:RecordValue):RecordValue {
 const source=record(value),engine=record(source.engine),{projectId,file,pins}=context;
 if(source.projectId!==projectId||source.resourceId!==file.resourceId||source.resourceType!=='upload-files'||source.fileId!==file.fileId||source.fileName!==file.name||source.sourceSha256!==file.sha256
  ||source.catalogSha256!==pins.expectedCatalogSha256||source.unitPolicySha256!==pins.expectedUnitPolicySha256||engine.revision!==pins.expectedEngineRevision
  ||!text(source.organizationId)||!text(source.spaceId)||!text(engine.provider)||!Number.isSafeInteger(source.sizeBytes)||Number(source.sizeBytes)<0
  ||original&&['organizationId','spaceId','sizeBytes'].some(key=>source[key]!==original[key])
  ||original&&engine.provider!==record(original.engine).provider)return fail();
 return source;
}

/** Decode one canonical pinned inspection. Integrity evidence only, never an authority credential. */
export function readCadSourceDisplayAdmission(value:unknown,context:CadSourceDisplayAdmissionContext):CadSourceDisplayAvailability {
 const {projectId,file,pins,jobId,payloadSha256}=context;
 if(!text(projectId)||!text(file.resourceId)||!text(file.fileId)||!text(file.name,4096)||!hash(file.sha256)||!hash(payloadSha256)||!text(jobId)
  ||!Object.values(pins).every(hash))return fail();
 const original=sameSource(context.jobSource,context),inspection=record(value);
 sameSource(inspection.source,context,original);
 if(inspection.kind!=='cad_units_inspection'||inspection.unitPolicySha256!==pins.expectedUnitPolicySha256||!date(inspection.projectUpdatedAt)
  ||typeof inspection.canConfirm!=='boolean'||typeof inspection.unknownSource!=='boolean'||!text(inspection.metadataSnapshotId)
  ||!/^[A-Za-z0-9_.:-]{1,512}$/u.test(inspection.metadataSnapshotId))return fail();
 const native=record(inspection.native);
 if(['drawingId','sha256','unitsCode','nativeInsUnits','unitSource','inferredScaleToMeters','declaredScaleToMeters','unitConflictDetected','unitConflictReason','scaleInferenceEvidenceJson'].some(key=>typeof native[key]!=='string')
  ||native.sha256!==file.sha256||native.drawingId!==`cad-drawing:${file.sha256.slice(0,32)}`||!['true','false'].includes(String(native.unitConflictDetected)))return fail();
 const sourceCode=code(native.unitsCode,true);
 if(native.nativeInsUnits!==''&&code(native.nativeInsUnits,true)!==sourceCode
  ||inspection.unknownSource!==(native.nativeInsUnits==='0'&&native.unitsCode==='0'))return fail();
 if(typeof native.scaleInferenceEvidenceJson!=='string'||!native.scaleInferenceEvidenceJson||native.scaleInferenceEvidenceJson.length>131072)return fail();
 let parsed:unknown;try{parsed=JSON.parse(native.scaleInferenceEvidenceJson);}catch{return fail();}
 const evidence=record(parsed),effective=scale(native.inferredScaleToMeters),declared=scale(native.declaredScaleToMeters);
 // Despite its historical column name, this field is the native resolved factor.
 // The explicit evidence marker prevents treating heuristic candidates as unit authority.
 if(evidence.sourceDrawingSha256!==file.sha256||evidence.declaredUnitsCode!==sourceCode||evidence.heuristicApplied!==false
  ||evidence.resolvedScaleToMeters!==effective||evidence.declaredScaleToMeters!==declared)return fail();
 const policy=evidence.projectUnitPolicy===undefined?undefined:record(evidence.projectUnitPolicy);
 if(policy&&(policy.kind!=='project-cad-unit-policy.v1'||policy.sourceDrawingSha256!==file.sha256||policy.projectId!==projectId
  ||!date(policy.revision)||policy.confirmedAt!==policy.revision||!text(policy.confirmedBy)||!reason(policy.reason)
  ||policy.engineeringScaleVerified!==false||policy.evidenceAuthority!=='supplied_project_unit_confirmation'
  ||typeof policy.applied!=='boolean'||typeof policy.overridesDeclaredSource!=='boolean'))return fail();
 const override=inspection.currentOverride===null?undefined:record(inspection.currentOverride);
 if(override&&(override.sourceSha256!==file.sha256||!Number.isSafeInteger(override.unitsCode)||Number(override.unitsCode)<1||Number(override.unitsCode)>24||!reason(override.reason)))return fail();
 let effectiveCode=sourceCode;
 if(native.unitSource==='project_default'||native.unitSource==='project_source_override'){
  if(!policy||policy.applied!==true||!Number.isSafeInteger(policy.unitsCode)||Number(policy.unitsCode)<1||Number(policy.unitsCode)>24)return fail();
  effectiveCode=Number(policy.unitsCode);
  if(native.unitSource==='project_default'&&(sourceCode!==0||policy.mode!=='unitless_default'||override||policy.overridesDeclaredSource!==false)
   ||native.unitSource==='project_source_override'&&(policy.mode!=='source_override'||!override||override.unitsCode!==effectiveCode||override.reason!==policy.reason)
   ||policy.overridesDeclaredSource!==(native.unitSource==='project_source_override'&&declared!==null&&declared!==effective))return fail();
 }else if(native.unitSource==='insunits'||native.unitSource==='unknown'){
  if(override||policy&&(policy.applied!==false||policy.mode!=='source_declaration_retained'||policy.unitsCode!==null||policy.overridesDeclaredSource!==false))return fail();
  if(native.unitSource==='insunits'&&(sourceCode===0||declared===null||effective!==declared)
   ||native.unitSource==='unknown'&&(sourceCode!==0||effective!==null||declared!==null))return fail();
 }else return fail();
 if(native.unitConflictDetected==='true')return {kind:'unavailable',reason:'unit_conflict'};
 if(native.unitSource==='unknown')return {kind:'unavailable',reason:'unknown_units'};
 if(effective===null||effectiveCode<1)return fail();
 return {kind:'ready',binding:{kind:'cad-source-display-binding.v1',projectId,resourceId:file.resourceId,resourceType:'upload-files',fileId:file.fileId,fileName:file.name,
  sourceSha256:file.sha256,catalogSha256:pins.expectedCatalogSha256,unitPolicySha256:pins.expectedUnitPolicySha256,engineRevision:pins.expectedEngineRevision,
  jobId,payloadSha256,metadataSnapshotId:inspection.metadataSnapshotId,unitsCode:effectiveCode,unitSource:String(native.unitSource),scaleToMetres:effective}};
}
