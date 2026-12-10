import {createSourceUnitRecovery,currentUnitRecoverySubject,type SourceUnitRequest,type UnitRecoveryRecord} from './cadSourceUnitRecovery';
import {createPlatformMcpClient} from '../../../shared/platform-mcp';
import type {CadProjectDrawing} from '../modeling/cadModelingContracts';
const operations={inspect:'platform.cad.units.inspect.v1',confirm:'platform.cad.units.confirm.v1',status:'platform.cad.units.confirm.status.v1'};
type Pins={expectedCatalogSha256:string;expectedUnitPolicySha256:string;expectedEngineRevision:string};
type Request=SourceUnitRequest;
export type SourceUnitInspection={kind:'cad_units_inspection';source:Record<string,unknown>;projectUpdatedAt:string;unitPolicySha256:string;canConfirm:boolean;unknownSource:boolean;native:Record<string,string>;metadataSnapshotId:string;currentOverride:{sourceSha256:string;unitsCode:number;reason:string}|null};
const object=(x:unknown):Record<string,unknown>=>{if(!x||typeof x!=='object'||Array.isArray(x))throw Error('Invalid source-unit response');return x as Record<string,unknown>;};
const sha=(x:unknown):string=>{if(typeof x!=='string'||!/^[a-f0-9]{64}$/.test(x))throw Error('Invalid source-unit digest');return x;};
const time=(x:unknown):string=>{if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)||new Date(x).toISOString()!==x)throw Error('Invalid source-unit project version');return x;};
const units=(x:unknown):number=>{if(typeof x!=='number'||!Number.isInteger(x)||x<1||x>24)throw Error('Choose an explicit source unit');return x;};
const rationale=(x:unknown):string=>{if(typeof x!=='string'||!x.trim()||x.trim().length>2000)throw Error('An explicit source-unit rationale is required');return x.trim();};
const pins=(x:unknown):Pins=>{const r=object(x);return {expectedCatalogSha256:sha(r.catalogSha256),expectedUnitPolicySha256:sha(r.unitPolicySha256),expectedEngineRevision:sha(object(r.engine).revision)};};
/** Private browser client. One explicit write; any lost/invalid acknowledgement requires read-only recovery. */
export function createCadSourceUnitClient(projectId:string,file:CadProjectDrawing,invalidate:()=>void,options:{storage?:Storage}={}){
 const selected=structuredClone(file),journal=createSourceUnitRecovery(projectId,file,options.storage),client=createPlatformMcpClient(projectId,{resourceId:selected.resourceId,resourceType:'upload-files'});
 let closed=false,flight=false,supported=false,owned=new WeakMap<SourceUnitInspection,{snapshot:string;pins:Pins;subject:string}>(),pending:Request|undefined,pendingRecord:UnitRecoveryRecord|undefined;
 const live=(signal?:AbortSignal)=>{if(closed)throw Error('Source-unit client is closed');signal?.throwIfAborted();};
 const available=(signal?:AbortSignal)=>{live(signal);if(flight)throw Error('A source-unit request is already running');};
 async function loadPending(signal?:AbortSignal){
  const subject=await currentUnitRecoverySubject(signal);live(signal);
  if(pendingRecord&&pendingRecord.subjectSha256!==subject){owned=new WeakMap();throw Error('Original source-unit confirmation session changed');}
  const saved=await journal.load(subject);live(signal);
  if(saved&&!pending){pending=structuredClone(saved.request);pendingRecord=saved;owned=new WeakMap();invalidate();}
  return subject;
 }
 async function settle(raw:unknown,request:Request,saved:UnitRecoveryRecord,signal?:AbortSignal){
  live(signal);const subject=await currentUnitRecoverySubject(signal);live(signal);if(subject!==saved.subjectSha256)throw Error('Original source-unit confirmation session changed');
  const result=receipt(raw,request);await journal.clear(saved);live(signal);pending=undefined;pendingRecord=undefined;return result;
 }
 function source(raw:unknown,expected:Pins){const s=object(raw);if(s.projectId!==projectId||s.resourceId!==selected.resourceId||s.resourceType!=='upload-files'||s.fileId!==selected.fileId||s.fileName!==selected.name||s.sourceSha256!==selected.sha256||Object.entries(pins(s)).some(([key,value])=>expected[key as keyof Pins]!==value))throw Error('Source-unit response belongs to another source or policy');return s;}
 function receipt(raw:unknown,request:Request){
  const result=object(raw),command=object(result.command),current=object(result.current),declaration=object(result.declaration);
  source(result.source,request);
  if(result.kind!=='cad_units_command_receipt'||command.provider!=='platform.cad.units.command.v1'||command.action!=='confirm'||command.status!=='completed'||typeof command.receiptId!=='string'||!/^cad-unit-command\/[a-f0-9]{64}$/.test(command.receiptId)||time(command.occurredAt)!==time(result.policyRevision)||result.policyBeforeSha256!==request.expectedUnitPolicySha256||result.unknownSourceVerified!==true||result.engineeringScaleVerified!==false||result.professionalObjectIdentityConfirmed!==false||declaration.sourceSha256!==selected.sha256||declaration.unitsCode!==request.unitsCode||declaration.reason!==request.reason)throw Error('Source-unit receipt does not match the explicit request');
  const after=sha(result.policyAfterSha256),now=sha(current.unitPolicySha256);time(current.projectUpdatedAt);if(typeof current.policyMatches!=='boolean'||current.policyMatches!==(after===now))throw Error('Source-unit receipt current policy is inconsistent');
  return structuredClone(result);
 }
 return {
  async restore(signal?:AbortSignal){available(signal);flight=true;try{await loadPending(signal);return pending?structuredClone(pending):undefined;}finally{flight=false;}},
  async inspect(signal?:AbortSignal):Promise<SourceUnitInspection>{
   available(signal);if(pending)throw Error('Recover the unresolved source-unit confirmation first');flight=true;
   try{
    const subject=await loadPending(signal);if(pending)throw Error('Recover the unresolved source-unit confirmation first');
    if(!supported){const tools=await client.listTools({signal});live(signal);if(!Object.values(operations).every(name=>tools.some(tool=>tool.name===name)))throw Error('This MCP service does not support source-unit confirmation');supported=true;}
    const catalog=object(await client.call('platform.cad.files.list.v1',{}, {signal}));live(signal);const accepted=pins(catalog),value=object(catalog.value);
    if(!Array.isArray(value.files)||!value.files.some(item=>{const f=object(item);return f.fileId===selected.fileId&&f.sha256===selected.sha256&&f.fileName===selected.name;}))throw Error('Selected source is absent from the current MCP catalog');
    const result=object(await client.call(operations.inspect,{...accepted,fileId:selected.fileId,sourceSha256:selected.sha256},{signal}));live(signal);source(result.source,accepted);time(result.projectUpdatedAt);
    const native=object(result.native);if(result.kind!=='cad_units_inspection'||result.unitPolicySha256!==accepted.expectedUnitPolicySha256||typeof result.canConfirm!=='boolean'||typeof result.unknownSource!=='boolean'||result.unknownSource!==(native.nativeInsUnits==='0'&&native.unitsCode==='0')||typeof result.metadataSnapshotId!=='string'||!result.metadataSnapshotId||native.sha256!==selected.sha256||native.drawingId!=='cad-drawing:'+selected.sha256.slice(0,32)||!['true','false'].includes(String(native.unitConflictDetected))||['drawingId','sha256','unitsCode','nativeInsUnits','unitSource','inferredScaleToMeters','declaredScaleToMeters','unitConflictDetected','unitConflictReason','scaleInferenceEvidenceJson'].some(key=>typeof native[key]!=='string'))throw Error('Invalid native source-unit inspection');
    if(result.currentOverride!==null){const override=object(result.currentOverride);if(override.sourceSha256!==selected.sha256)throw Error('Unit declaration belongs to another source');units(override.unitsCode);rationale(override.reason);}
    const endingSubject=await currentUnitRecoverySubject(signal);live(signal);if(endingSubject!==subject)throw Error('Source-unit inspection session changed');
    const snapshot=structuredClone(result) as SourceUnitInspection;owned.set(snapshot,{snapshot:JSON.stringify(snapshot),pins:accepted,subject});return snapshot;
   }finally{flight=false;}
  },
  async confirm(inspection:SourceUnitInspection,code:unknown,reason:unknown,signal?:AbortSignal){
   available(signal);if(pending)throw Error('Recover the unresolved source-unit confirmation first');
   const accepted=owned.get(inspection);if(!accepted||JSON.stringify(inspection)!==accepted.snapshot||inspection.canConfirm!==true||!inspection.unknownSource||inspection.native.unitConflictDetected!=='false')throw Error('Inspect the current authorized unknown source before confirming units');
   const request:Request={...accepted.pins,fileId:selected.fileId,sourceSha256:selected.sha256,expectedUpdatedAt:inspection.projectUpdatedAt,unitsCode:units(code),reason:rationale(reason),idempotencyKey:'cad-units-'+crypto.randomUUID()};
   flight=true;
   try{
    const subject=await currentUnitRecoverySubject(signal);live(signal);if(subject!==accepted.subject){owned=new WeakMap();throw Error('Source-unit inspection session changed');}
    const reserved=await journal.reserve(subject,request);live(signal);pending=structuredClone(reserved.record.request);pendingRecord=reserved.record;owned=new WeakMap();invalidate();live(signal);
    if(!reserved.created)throw Error('Recover the unresolved source-unit confirmation first');
    const raw=await client.call(operations.confirm,structuredClone(request),{signal});return await settle(raw,request,reserved.record,signal);
   }finally{flight=false;}
  },
  async recover(signal?:AbortSignal){
   available(signal);flight=true;
   try{
    const subject=await loadPending(signal);if(!pending||!pendingRecord)throw Error('There is no unresolved source-unit confirmation');
    const original=structuredClone(pending),saved=structuredClone(pendingRecord);if(subject!==saved.subjectSha256)throw Error('Original source-unit confirmation session changed');
    const raw=await client.call(operations.status,structuredClone(original),{signal});return await settle(raw,original,saved,signal);
   }finally{flight=false;}
  },
  pending:()=>pending?structuredClone(pending):undefined,
  dispose:()=>{closed=true;owned=new WeakMap();return client.dispose();}
 };
}
