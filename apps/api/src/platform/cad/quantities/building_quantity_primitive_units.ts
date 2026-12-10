import type{NativeQuantityVisibility}from'./native_quantity_visibility.js';
import{createHash}from'node:crypto';
import{readBuildingWallUnits,type BuildingWallUnits}from'./building_quantity_walls.js';
type Row=Record<string,string>;
type Metadata={schemaVersion:string;sourceSha256:string;kernelSha256:string;snapshotId:string;table:string};
export type PrimitiveUnitBinding={units:BuildingWallUnits;sourceUnitCode:string;kernelSha256:string;policy:unknown;policySha256:string};
const fail=():never=>{throw Error('Native primitive unit metadata or normalization mismatch');};
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))return fail();return value as Record<string,unknown>;}
function metadata(value:unknown,sha:string,snapshotId:string,table:string):Metadata{const m=object(value);if(m.schemaVersion!=='cad-native-preview-metadata.v1'||m.sourceSha256!==sha||m.snapshotId!==snapshotId||m.table!==table||typeof m.kernelSha256!=='string'||!/^[a-f0-9]{64}$/u.test(m.kernelSha256))return fail();return m as unknown as Metadata;}
function canonical(value:unknown):string{const ordered=(v:unknown):unknown=>Array.isArray(v)?v.map(ordered):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,ordered(x)])):v;return JSON.stringify(ordered(value));}
function policy(value:unknown,sha:string){if(value===undefined)return null;const p=object(value);if(p.kind!=='project-cad-unit-policy.v1'||p.sourceDrawingSha256!==sha||p.engineeringScaleVerified!==false||p.evidenceAuthority!=='supplied_project_unit_confirmation'||typeof p.projectId!=='string'||typeof p.revision!=='string'||typeof p.applied!=='boolean'||typeof p.overridesDeclaredSource!=='boolean')return fail();return p;}
export function readPrimitiveUnitBinding(input:{sourceSha256:string;row:Row;unitSnapshotId:string;unitMetadata:unknown;nativeSnapshotId:string;nativeMetadata:unknown}):PrimitiveUnitBinding{
 const {sourceSha256:sha,row}=input,u=metadata(input.unitMetadata,sha,input.unitSnapshotId,'drawings'),n=metadata(input.nativeMetadata,sha,input.nativeSnapshotId,'quantity_primitives');if(u.kernelSha256!==n.kernelSha256)return fail();
 const units=readBuildingWallUnits(row,sha,input.unitSnapshotId),code=row.nativeInsUnits||row.unitsCode;
 if(!/^(?:0|[1-9]\d?)$/u.test(code||'')||Number(code)>24||row.unitsCode!==code)return fail();
 if(row.scaleInferenceEvidenceJson&&Buffer.byteLength(row.scaleInferenceEvidenceJson)>32768)return fail();
 const evidence=row.scaleInferenceEvidenceJson?object(JSON.parse(row.scaleInferenceEvidenceJson)):{},p=policy(evidence.projectUnitPolicy,sha);
 if(['project_default','project_source_override'].includes(units.unitSource)&&(!p||p.applied!==true||p.mode!==(units.unitSource==='project_default'?'unitless_default':'source_override')))return fail();
 if(units.unitSource==='insunits'&&(code==='0'||!row.declaredScaleToMeters?.trim()||Number(row.declaredScaleToMeters)!==Number(units.scaleToMeters)||p&&(p.applied!==false||p.mode!=='source_declaration_retained')))return fail();
 return{units,sourceUnitCode:code,kernelSha256:n.kernelSha256,policy:p,policySha256:createHash('sha256').update(canonical(p)).digest('hex')};
}
function finiteDecimal(value:string){if(typeof value!=='string'||value.length>128||!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(value)||!Number.isFinite(Number(value))||Number(value)<0)return fail();return Number(value);}
/** Compatibility only for the compact immutable nested rollup that omitted unitSource.
 * Never infer units from a normalized cell or replace an explicit source witness. */
export function nestedPrimitiveUnitSource(row:Row,evidence:Record<string,unknown>,binding:PrimitiveUnitBinding|undefined):string|null{
 if(row.unitSource||evidence.unitSource!==undefined)return null;
 if(!binding||row.quantityScope!=='nested_insert_definition_rollup'||row.geometrySource!=='native_recursive_nested_definition_quantity_rollup'||row.quantityKind!=='length'||row.methodVersion!=='recursive-insert-affine-geometry-v4'||evidence.methodVersion!==row.methodVersion||evidence.nativeRecursiveProjection!==true||evidence.sourceDrawingSha256!==binding.units.sourceSha256||evidence.sourceInstanceEntityId!==row.sourceInstanceEntityId||!/^cad-entity:[a-f0-9]{32}$/u.test(row.sourceInstanceEntityId||'')||!Number.isSafeInteger(evidence.minimumNestingDepth)||Number(evidence.minimumNestingDepth)<1||!Number.isSafeInteger(evidence.maximumNestingDepth)||Number(evidence.maximumNestingDepth)<Number(evidence.minimumNestingDepth)||!Number.isSafeInteger(evidence.sourcePrimitiveCount)||Number(evidence.sourcePrimitiveCount)<1||row.sourceUnitCode!==binding.sourceUnitCode||binding.units.unitConflictDetected)return fail();
 if(canonical(policy(evidence.projectUnitPolicy,binding.units.sourceSha256))!==canonical(binding.policy))return fail();
 const raw=finiteDecimal(row.sourceValue),scale=binding.units.scaleToMeters;
 if(binding.units.unitSource==='unknown'){if(scale!==null||row.normalizedValue!==''||row.normalizedUnit!=='')return fail();return 'unknown';}
 if(scale===null||!Number.isFinite(Number(scale))||Number(scale)<=0)return fail();
 if(row.normalizedValue===''){if(row.normalizedUnit!=='')return fail();return binding.units.unitSource;}
 const normalized=finiteDecimal(row.normalizedValue),expected=raw*Number(scale);
 if(row.normalizedUnit!=='m'||!Number.isFinite(expected)||raw>0&&normalized===0||Math.abs(normalized-expected)>Math.max(Number.MIN_VALUE,Math.max(Math.abs(normalized),Math.abs(expected))*Number.EPSILON*32))return fail();
 return binding.units.unitSource;
}

/** Validate native declared length conversion against bound source units; no geometry is recomputed. */
export function assertPrimitiveLengthNormalization(row:Row,evidence:Record<string,unknown>,binding:PrimitiveUnitBinding|undefined,visibility:NativeQuantityVisibility|undefined){
 if(!binding||row.quantityKind!=='length')return; // legacy providers keep existing admission
 const source=row.unitSource||evidence.unitSource;
 if(source===undefined||source==='')return; // existing compact nested fallback owns this case
 const fail=():never=>{throw Error('Native primitive unit metadata or normalization mismatch');};
 if(row.unitSource&&evidence.unitSource!==undefined&&row.unitSource!==evidence.unitSource)fail();
 if(source!==binding.units.unitSource||row.sourceUnitCode!==binding.sourceUnitCode)fail();
 const decimal=(v:unknown)=>{if(typeof v!=='string'||v.length>128||!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(v)||!Number.isFinite(Number(v))||Number(v)<0)fail();return Number(v);};
 const scale=binding.units.scaleToMeters;
 const check=(raw:unknown,normalized:unknown,ledger=false)=>{
  if(normalized===null||normalized==='')return; // preserve native nullable normalization
  if(source==='unknown'||scale===null||ledger&&row.normalizedUnit!=='m')fail();
  const r=decimal(raw),n=decimal(normalized),expected=r*Number(scale);
  if(!Number.isFinite(expected)||expected<0||r>0&&(expected===0||n===0)||Math.abs(n-expected)>Math.max(Number.MIN_VALUE,Math.max(Math.abs(n),Math.abs(expected))*Number.EPSILON*32))fail();
 };
 check(row.sourceValue,row.normalizedValue,true);
 if(visibility?.sourceVisible)check(visibility.sourceVisible.sourceValue,visibility.sourceVisible.normalizedValue);
 if(visibility?.sourceHidden)check(visibility.sourceHidden.sourceValue,visibility.sourceHidden.normalizedValue);
}
