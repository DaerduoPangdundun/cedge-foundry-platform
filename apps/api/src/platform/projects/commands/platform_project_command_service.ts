import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformPrincipal} from "#shared/identity";
import type {PlatformStorageOptions} from "../../../core/persistence/platform_storage.js";
import type {PlatformPersistenceService} from "../../../core/persistence/platform_persistence_service.js";
import {PlatformPersistenceConflictError} from "../../../core/persistence/platform_persistence_helpers.js";
import {createPlatformPersistenceCommitGuard} from "../../../core/persistence/platform_execution_batch_commit.js";
import {createNativeOperationCredentialAuthority, type NativeOperationCredentialAdmission} from "../../operations/platform_operation_native_credential.js";
import {bindExternalModelCredentialResolver} from '../../identity/credentials/platform_external_model_credential.js';
import {platformOperationAuthorityDigest as hash} from "../../operations/platform_operation_project_authority.js";
import {capturePlatformModelAuthorityCredential, platformModelAccessHasAdditionalAuthority, readPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {projectManageAccessElevation,projectAccessAuditEvidence} from "../access/platform_project_access_elevation.js";
import {PlatformProjectError} from "../model/platform_project_errors.js";
import {applyProjectUpdate} from "../model/platform_project_model.js";
import {assertProjectLifecycleOperation} from "../lifecycle/platform_project_lifecycle.js";
import {assertMarketplaceProjectMutationAllowed} from "../resources/platform_project_marketplace_lock.js";
import {assertResourceProjectReadPermission, projectNamespace, projectTenant, readManageableProjectForUpdate} from "../model/platform_projects_helpers.js";
import type {ProjectCommandAction, ProjectCommandInput, ProjectCommandReceipt, ProjectCommandPorts} from "./platform_project_command_contract.js";

interface StoredCommand {version:1;action:ProjectCommandAction;input:ProjectCommandInput;result:ProjectCommandReceipt;admission:NativeOperationCredentialAdmission}
const provider="platform.projects.command.v1" as const, kindId="project.command";
const fail=(message="Project command authority is unavailable",status=403):never=>{throw new PlatformProjectError(message,status);};
export function validateProjectCommandInput(action:ProjectCommandAction,input:ProjectCommandInput):void {
  if (!["metadata.update","archive","restore"].includes(action) || !input || typeof input!=="object" || Array.isArray(input)) fail("Invalid project command",400);
  const keys=action==="metadata.update"?["idempotencyKey","expectedUpdatedAt","name","description"]:["idempotencyKey","expectedUpdatedAt"];
  if (Object.keys(input).some(key=>!keys.includes(key)) || typeof input.idempotencyKey!=="string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(input.idempotencyKey)
    || typeof input.expectedUpdatedAt!=="string" || !Number.isFinite(Date.parse(input.expectedUpdatedAt))) fail("Invalid project command fields",400);
  if (action==="metadata.update" && (input.name===undefined && input.description===undefined
    || input.name!==undefined && (typeof input.name!=="string" || !input.name.trim() || input.name.length>256)
    || input.description!==undefined && input.description!==null && (typeof input.description!=="string" || input.description.length>10000))) fail("Invalid project metadata",400);
}
/** Request-owned synchronous commands; the existing execution kernel is an immutable receipt ledger, not a queue. */
export function createProjectCommandPorts(appRoot:string,storage:PlatformStorageOptions,persistence:PlatformPersistenceService|undefined):ProjectCommandPorts {
  if (!persistence?.supportsExecutionProjectBatch || !persistence.executions?.compareAndSetExecution) return {};
  async function call(projectId:string,action:ProjectCommandAction,raw:ProjectCommandInput,access:PlatformObjectSetAccessRequest,readOnly:boolean):Promise<ProjectCommandReceipt> {
    validateProjectCommandInput(action,raw);
    access={...access,...(access.principal?{principal:structuredClone(access.principal)}:{})};
    const input=structuredClone(raw), namespace=projectNamespace(storage), tenant=projectTenant(access), kernel=persistence?.executions;
    if (!kernel || !persistence) return fail("Native atomic project command persistence is unavailable",503);
    const model=readPlatformModelAccessContext(access);
    if (!model || platformModelAccessHasAdditionalAuthority(access) || access.projectId!==projectId || access.resourceId || access.resourceType
      || !["verified_session","api_key","mcp_oauth"].includes(access.principal?.source ?? "") || !readOnly && access.mode!=="use") return fail();
    const current=async()=>{
      const captured=await capturePlatformModelAuthorityCredential(access);
      if (!captured || captured.expiresAt && Date.parse(captured.expiresAt)<=Date.now()) return fail();
      const fresh=await model.resolvePrincipal(model.actorId,tenant);
      if (!fresh || fresh.id!==model.actorId || captured.expiresAt && Date.parse(captured.expiresAt)<=Date.now()) return fail();
      return {...captured,principal:intersectPlatformPrincipal(captured.principal,fresh)};
    };
    const original=await current();
    const originalAuthority={resolveModelAuthorityCredential:async (reference:typeof original.reference)=>{
      const fresh=await current();if(hash(fresh.reference)!==hash(reference))return fail();return fresh;
    }};
    if(original.reference.kind==='mcp_oauth')bindExternalModelCredentialResolver(originalAuthority,original.reference.issuer!,original.reference.namespace!,originalAuthority.resolveModelAuthorityCredential);
    const credentials=createNativeOperationCredentialAuthority({appRoot,namespace,auth:()=>originalAuthority});
    const executionId=`project-command/${hash({tenant,namespace,projectId,key:input.idempotencyKey})}`;
    const binding=(body:Pick<StoredCommand,"action"|"input"|"result">)=>({domain:"project-command",operation:body.action,projectId,request:{action:body.action,input:body.input,result:body.result}});
    let floor:PlatformPrincipal=original.principal;
    const authorize=async(admission?:NativeOperationCredentialAdmission)=>{
      const effective=admission ? await (await credentials.resolve(admission,binding(savedBody!))).resolvePrincipal(model.actorId,tenant) : (await current()).principal;
      if (!effective) return fail();
      const principal=intersectPlatformPrincipal(effective,floor);
      if(hash(principal)!==hash(intersectPlatformPrincipal(original.principal,floor)))return fail("Project command permissions changed during this request");
      const options={...tenant,actor:model.actorId,actorGroups:principal.groups ?? [],actorPermissions:principal.permissions ?? [],actorMarkingIds:principal.markingIds ?? [],
        ...(principal.permissions?.includes("project.manage")?projectManageAccessElevation(model.actorId):{})};
      const result=readOnly && !principal.permissions?.includes("project.manage") ? await assertResourceProjectReadPermission(appRoot,projectId,model.actorId,principal.groups ?? [],storage,persistence,options)
        : await readManageableProjectForUpdate(appRoot,projectId,model.actorId,principal.groups ?? [],Boolean(principal.permissions?.includes("project.manage")),storage,persistence,options);
      const last=await current();
      if (hash(intersectPlatformPrincipal(last.principal,principal))!==hash(principal) || admission && admission.expiresAt<=Date.now()) return fail("Project command permissions changed");
      return {result,options,principal};
    };
    let savedBody:StoredCommand|undefined;
    await authorize();
    const existing=await kernel.getExecution<StoredCommand>(namespace,executionId,tenant);
    if (existing) {
      savedBody=existing.body;
      if (existing.kindId!==kindId || existing.projectId!==projectId || existing.currentAttempt!==1 || existing.maxAttempts!==1 || existing.status!=="completed" || savedBody?.version!==1
        ) return fail("Invalid project command receipt",409);
      const restored=await credentials.resolve(savedBody.admission,binding(savedBody));floor=restored.principal;
      await authorize(savedBody.admission);
      if(savedBody.action!==action || hash(savedBody.input)!==hash(input))return fail("Project command key was used for a different request",409);
      return structuredClone(savedBody.result);
    }
    if (readOnly) return fail("Project command receipt was not found",404);
    const authorized=await authorize();
    const writable=authorized.result;
    if (!writable || !("project" in writable)) return fail();
    const before=writable.project;
    if (before.updatedAt!==input.expectedUpdatedAt) return fail("Project head changed",409);
    assertMarketplaceProjectMutationAllowed(before,authorized.options,projectId);
    if(action==="metadata.update")assertProjectLifecycleOperation(before,"write");
    else if(before.status!==(action==="archive"?"active":"archived"))return fail("Project lifecycle changed",409);
    const project=applyProjectUpdate(before,{...authorized.options,expectedUpdatedAt:input.expectedUpdatedAt,
      ...(action==="metadata.update"?{...(input.name!==undefined?{name:input.name}:{}),...(input.description!==undefined?{description:input.description}:{})}:{status:action==="archive"?"archived":"active"})});
    const result:ProjectCommandReceipt={command:{provider,action,receiptId:executionId,status:"completed",occurredAt:project.updatedAt},
      project:{projectId,name:project.name,...(project.description?{description:project.description}:{}),status:project.status,updatedAt:project.updatedAt}};
    savedBody={version:1,action,input,result,admission:await credentials.capture(access,binding({action,input,result}))};floor=savedBody.admission.ceiling;
    await kernel.registerKind({...tenant,namespace,kindId,displayName:"Project native command receipt",scope:"project",lifecycle:"task",allowedStatuses:["completed"],terminalStatuses:["completed"],defaultMaxAttempts:1});
    const guard=createPlatformPersistenceCommitGuard(async()=>{
      const latest=await authorize(savedBody!.admission);
      if (!latest.result || !("project" in latest.result))return fail();
      assertMarketplaceProjectMutationAllowed(latest.result.project,latest.options,projectId);
    });
    const authorization=projectAccessAuditEvidence(authorized.options,"project.manage",{projectId});
    try {
      await persistence.writeBatch([
        {kind:"execution.compare-and-set",expectedRevision:null,execution:{...tenant,namespace,executionId,kindId,projectId,status:"completed",attempt:1,maxAttempts:1,queuedAt:project.updatedAt,startedAt:project.updatedAt,finishedAt:project.updatedAt,changedAt:project.updatedAt,changedBy:model.actorId,body:savedBody}},
        {kind:"project.upsert",...tenant,namespace,project,expectedUpdatedAt:writable.expectedUpdatedAt,...(writable.expectedUpdatedAt?{expectedProject:before}:{})},
        {kind:"event.append",event:{...tenant,namespace,area:"projects",eventType:"project.updated",recordId:projectId,payload:{event:"project.updated",projectId,name:project.name,status:project.status,
          receiptId:executionId,action,requestSha256:hash(input),updatedAt:project.updatedAt,updatedBy:model.actorId,...(authorization?{authorization}:{})}}}
      ],{guard});
    }catch(error){
      if(error instanceof PlatformPersistenceConflictError){
        // A competing identical command may already have committed. Only exact, signed lookup can recover it.
        const committed=await kernel.getExecution<StoredCommand>(namespace,executionId,tenant);
        if(committed)return call(projectId,action,input,access,readOnly);
        return fail("Project changed before atomic command",409);
      }throw error;
    }
    await authorize(savedBody.admission);
    return structuredClone(result);
  }
  return {executeCommand:(projectId,action,input,access)=>call(projectId,action,input,access,false),readCommandReceipt:(projectId,action,input,access)=>call(projectId,action,input,access,true)};
}
