import type {CadSourceUnitCommandService} from './cad_source_unit_contract.js';
import {parseUnitInspection} from './cad_source_unit_contract.js';
import {createHash} from 'node:crypto';
import type {PlatformPrincipal} from '#shared/identity';
import {normalizeCadProjectUnitPolicy} from '#shared/projects';
import {cadSourceAuthority,withCadSourceBytes,type CadSourceServices,cadDigest} from '../cad_source.js';
import type {PlatformOperationContext} from '../../operations/platform_operation_registry.js';
import {PlatformOperationError} from '../../operations/platform_operation_registry.js';
import type {PlatformPersistenceService} from '../../../core/persistence/platform_persistence_service.js';
import {PlatformPersistenceConflictError} from '../../../core/persistence/platform_persistence_helpers.js';
import {createPlatformPersistenceCommitGuard} from '../../../core/persistence/platform_execution_batch_commit.js';
import {capturePlatformModelAuthorityCredential,readPlatformModelAccessContext,copyPlatformModelAccessContext,platformModelAccessHasAdditionalAuthority} from '../../model-resources/platform_model_access_context.js';
import {createNativeOperationCredentialAuthority,type NativeOperationCredentialAdmission} from '../../operations/platform_operation_native_credential.js';
import {intersectPlatformPrincipal} from '../../identity/access/platform_principal_authority.js';
import {readManageableProjectForUpdate,projectNamespace,projectTenant} from '../../projects/model/platform_projects_helpers.js';
import {applyProjectUpdate} from '../../projects/model/platform_project_model.js';
import {assertMarketplaceProjectMutationAllowed} from '../../projects/resources/platform_project_marketplace_lock.js';
import {parseUnitMutation,proposeSingleSourceUnitChange,type UnitMutationInput} from './cad_source_unit_proposal.js';
type Services=CadSourceServices&{appRoot:string;namespace:string;persistence:PlatformPersistenceService};
type Kind='confirm'|'withdraw';
type Stored={version:1;kind:Kind;input:UnitMutationInput;result:any;admission:NativeOperationCredentialAdmission};
const provider='platform.cad.units.command.v1',kindId='cad.units.command';
const deny=(message='Source unit command authority unavailable',status=403):never=>{throw new PlatformOperationError('cad_units_unavailable',message,status);};
const policyHash=(value:unknown)=>createHash('sha256').update(JSON.stringify(value?normalizeCadProjectUnitPolicy(value):null)).digest('hex');
const unitFields=['drawingId','sha256','unitsCode','nativeInsUnits','unitSource','inferredScaleToMeters','declaredScaleToMeters','unitConflictDetected','unitConflictReason','scaleInferenceEvidenceJson'];
/** Private implementation, built around existing source authority, native credential and atomic project batch helpers. */
export function createSourceUnitCommands(services:Services):CadSourceUnitCommandService{
 const storage={namespace:services.namespace},namespace=projectNamespace(storage),kernel=services.persistence.executions;
 async function source(context:PlatformOperationContext,input:any,unitPinned:boolean,write=false){
  return cadSourceAuthority(services,context,{expectedCatalogSha256:input.expectedCatalogSha256,expectedEngineRevision:input.expectedEngineRevision,...(unitPinned?{expectedUnitPolicySha256:input.expectedUnitPolicySha256}:{})},{fileId:input.fileId,sourceSha256:input.sourceSha256},{mode:write?'write':'read'});
 }
 async function inspect(context:PlatformOperationContext,raw:unknown){
  const input=parseUnitInspection(raw);
  const before=await source(context,input,true);if(!before.file||!/\.(dwg|dxf)$/i.test(before.file.fileName))return deny('A current DWG/DXF source is required',400);
  const response=await withCadSourceBytes(before,context.signal,content=>services.engine.query({fileName:before.file!.fileName,content,projectUnitPolicy:before.units.policy,query:{table:'drawings',offset:0,limit:1,fieldNames:unitFields},authorize:before.assertCurrent},context.signal)) as any;
  const meta=response.cadNativeMetadata,page=response.page;
  if(response.ok!==true||response.sourceSha256!==input.sourceSha256||meta?.schemaVersion!=='cad-native-preview-metadata.v1'||meta.sourceSha256!==input.sourceSha256||meta.table!=='drawings'||!/^[a-f0-9]{64}$/.test(meta.kernelSha256??'')||typeof meta.snapshotId!=='string'||!/^[A-Za-z0-9_.:-]{1,512}$/u.test(meta.snapshotId)||meta.snapshotId!==page?.snapshotId||page.sourceSha256!==input.sourceSha256||page.offset!==0||page.totalRows!==1||page.returnedRows!==1||page.nextOffset!==null||response.rows?.length!==1||!Array.isArray(response.rows[0])||response.rows[0].length!==unitFields.length||!Array.isArray(response.fields)||response.fields.length!==unitFields.length||new Set(response.fields.map((field:any)=>field.name)).size!==unitFields.length)return deny('Native source unit metadata changed',409);
  const row=Object.fromEntries(unitFields.map(name=>{const index=response.fields.findIndex((field:any)=>field.name===name),value=response.rows[0][index];if(index<0||typeof value!=='string')return deny('Missing native unit field',409);return [name,value];}));
  if(row.sha256!==input.sourceSha256||row.drawingId!=='cad-drawing:'+input.sourceSha256.slice(0,32)||!['true','false'].includes(row.unitConflictDetected))return deny('Invalid native unit source binding',409);
  const fresh=await source(context,input,true),project=fresh.authority.project!;
  return {kind:'cad_units_inspection',source:{...fresh.pin},projectUpdatedAt:project.updatedAt,unitPolicySha256:fresh.units.identity,
   canConfirm:Boolean(row.nativeInsUnits==='0'&&row.unitsCode==='0'&&row.unitConflictDetected==='false'&&['verified_session','api_key'].includes(fresh.authority.principal.source??'')&&project.status==='active'&&(fresh.authority.role==='owner'||fresh.authority.principal.permissions?.includes('project.manage'))),
   unknownSource:row.nativeInsUnits==='0'&&row.unitsCode==='0',native:row,metadataSnapshotId:page.snapshotId,
   currentOverride:fresh.units.policy?.drawingOverrides.find(item=>item.sourceSha256===input.sourceSha256)??null};
 }
 async function call(context:PlatformOperationContext,kind:Kind,raw:unknown,readOnly=false):Promise<any>{
  const input=parseUnitMutation(kind,raw),access=context.access,tenant=projectTenant(access),projectId=access.projectId;
  if(!projectId||!access.resourceId||access.resourceType!=='upload-files'||platformModelAccessHasAdditionalAuthority(access)||!['verified_session','api_key'].includes(access.principal?.source??''))return deny();
  const model=readPlatformModelAccessContext(access);if(!model||!kernel||!services.persistence.supportsExecutionProjectBatch||!readOnly&&access.mode!=='use')return deny();
  const current=async()=>{context.signal?.throwIfAborted();const captured=await capturePlatformModelAuthorityCredential(access),fresh=await model.resolvePrincipal(context.actor,tenant);if(!captured||!fresh||fresh.id!==context.actor||captured.expiresAt&&Date.parse(captured.expiresAt)<=Date.now())return deny();return {...captured,principal:intersectPlatformPrincipal(captured.principal,fresh)};};
  const original=await current();let floor:PlatformPrincipal=original.principal,saved:Stored|undefined;
  const authority={resolveModelAuthorityCredential:async(reference:typeof original.reference)=>{const fresh=await current();if(cadDigest(fresh.reference)!==cadDigest(reference))return deny('Original unit command credential differs');return fresh;}};
  const credentials=createNativeOperationCredentialAuthority({appRoot:services.appRoot,namespace,auth:()=>authority});
  const executionId='cad-unit-command/'+cadDigest({tenant,namespace,projectId,key:input.idempotencyKey});
  const binding=(record:Pick<Stored,'kind'|'input'|'result'>)=>({domain:'cad-unit-command',operation:record.kind,projectId,request:{resourceId:access.resourceId,kind:record.kind,input:record.input,result:record.result}});
  async function authorize(admission?:NativeOperationCredentialAdmission,unitPinned=false){
   const effective=admission?await(await credentials.resolve(admission,binding(saved!))).resolvePrincipal(context.actor,tenant):(await current()).principal;if(!effective)return deny();
   const principal=intersectPlatformPrincipal(effective,floor);if(cadDigest(principal)!==cadDigest(intersectPlatformPrincipal(original.principal,floor)))return deny('Unit command principal changed');
   const scoped={...context,access:{...access,principal}};copyPlatformModelAccessContext(access,scoped.access);
   const selected=await source(scoped,input,unitPinned,true);
   const writable=await readManageableProjectForUpdate(services.appRoot,projectId!,context.actor,principal.groups??[],Boolean(principal.permissions?.includes('project.manage')),storage,services.persistence,selected.authority.projectAccess);
   const last=await current();if(cadDigest(intersectPlatformPrincipal(last.principal,principal))!==cadDigest(principal)||admission&&admission.expiresAt<=Date.now())return deny('Unit command authority changed');
   return {selected,writable,access:selected.authority.projectAccess};
  }
  async function deliver(){
   const latest=await authorize(saved!.admission);const actual=saved!.result.source;
   if(actual.projectId!==projectId||actual.resourceId!==access.resourceId||actual.fileId!==input.fileId||actual.sourceSha256!==input.sourceSha256)return deny('Receipt source scope differs',409);
   return {...structuredClone(saved!.result),current:{unitPolicySha256:latest.selected.units.identity,projectUpdatedAt:latest.writable.project.updatedAt,policyMatches:latest.selected.units.identity===saved!.result.policyAfterSha256}};
  }
  await authorize();const existing=await kernel.getExecution<Stored>(namespace,executionId,tenant);
  if(existing){saved=existing.body;if(existing.kindId!==kindId||existing.projectId!==projectId||existing.status!=='completed'||existing.currentAttempt!==1||existing.maxAttempts!==1||saved?.version!==1)return deny('Invalid unit command receipt',409);
   const restored=await credentials.resolve(saved.admission,binding(saved));floor=restored.principal;await authorize(saved.admission);
   if(saved.kind!==kind||cadDigest(saved.input)!==cadDigest(input))return deny('Unit command key belongs to another request',409);return deliver();}
  if(readOnly)return deny('Unit command receipt not found',404);
  const metadata=await inspect(context,{fileId:input.fileId,sourceSha256:input.sourceSha256,expectedCatalogSha256:input.expectedCatalogSha256,expectedUnitPolicySha256:input.expectedUnitPolicySha256,expectedEngineRevision:input.expectedEngineRevision});if(!metadata.unknownSource||metadata.native.unitConflictDetected!=='false')return deny('Only native unknown source units can be confirmed by this command',409);
  const admitted=await authorize(undefined,true),before=admitted.writable.project;
  if(before.updatedAt!==input.expectedUpdatedAt)return deny('Project head changed',409);
  assertMarketplaceProjectMutationAllowed(before,admitted.access,projectId);
  const policy=proposeSingleSourceUnitChange(kind,input,{projectId,fileId:input.fileId,sourceSha256:input.sourceSha256,projectStatus:before.status as 'active'|'archived'},admitted.selected.units.policy);
  const project=applyProjectUpdate(before,{...admitted.access,expectedUpdatedAt:input.expectedUpdatedAt,cadUnitPolicy:policy});
  const result={kind:'cad_units_command_receipt',command:{provider,action:kind,receiptId:executionId,status:'completed',occurredAt:project.updatedAt},source:{...admitted.selected.pin},policyBeforeSha256:admitted.selected.units.identity,policyAfterSha256:policyHash(project.cadUnitPolicy),policyRevision:project.cadUnitPolicy!.revision,
   declaration:project.cadUnitPolicy!.drawingOverrides.find(item=>item.sourceSha256===input.sourceSha256)??null,unknownSourceVerified:true,engineeringScaleVerified:false,professionalObjectIdentityConfirmed:false};
  saved={version:1,kind,input,result,admission:await credentials.capture(access,binding({kind,input,result}))};floor=saved.admission.ceiling;
  await kernel.registerKind({...tenant,namespace,kindId,displayName:'CAD source unit command receipt',scope:'project',lifecycle:'task',allowedStatuses:['completed'],terminalStatuses:['completed'],defaultMaxAttempts:1});
  const guard=createPlatformPersistenceCommitGuard(async()=>{const latest=await authorize(saved!.admission,true);assertMarketplaceProjectMutationAllowed(latest.writable.project,latest.access,projectId);if(latest.writable.project.updatedAt!==input.expectedUpdatedAt)return deny('Project changed before unit commit',409);});
  try{await services.persistence.writeBatch([
   {kind:'execution.compare-and-set',expectedRevision:null,execution:{...tenant,namespace,executionId,kindId,projectId,status:'completed',attempt:1,maxAttempts:1,queuedAt:project.updatedAt,startedAt:project.updatedAt,finishedAt:project.updatedAt,changedAt:project.updatedAt,changedBy:context.actor,body:saved}},
   {kind:'project.upsert',...tenant,namespace,project,expectedUpdatedAt:admitted.writable.expectedUpdatedAt,...(admitted.writable.expectedUpdatedAt?{expectedProject:before}:{})},
   {kind:'event.append',event:{...tenant,namespace,area:'projects',eventType:'project.cad_units.confirmed',recordId:projectId,payload:{action:kind,sourceSha256:input.sourceSha256,receiptId:executionId,requestSha256:cadDigest(input),updatedBy:context.actor,updatedAt:project.updatedAt}}}
  ],{guard});}catch(error){if(error instanceof PlatformPersistenceConflictError){const committed=await kernel.getExecution(namespace,executionId,tenant);if(committed)return call(context,kind,input,readOnly);return deny('Project changed before atomic unit command',409);}throw error;}
  return deliver();
 }
 return {inspect,confirm:(context:PlatformOperationContext,input:unknown)=>call(context,'confirm',input),status:(context:PlatformOperationContext,input:unknown)=>call(context,'confirm',input,true)};
}
