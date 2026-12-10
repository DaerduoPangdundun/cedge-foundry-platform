import type {PlatformOperationContribution, PlatformOperationContext} from '../../operations/platform_operation_registry.js';
import {PlatformOperationError} from '../../operations/platform_operation_registry.js';
import {resolvePlatformOperationProjectAuthority} from '../../operations/platform_operation_project_authority.js';
import {PLATFORM_PERMISSION_PROJECT_CREATE} from '../../identity/platform_auth.js';
import {PROJECT_OPERATION_OWNER, type ProjectOperationServices} from './project_operation_contract.js';

export const PROJECT_CREATE_OPERATION = 'platform.projects.create.v1';

export function projectCreateOperation(services: ProjectOperationServices): PlatformOperationContribution {
  const authorize = async (context: PlatformOperationContext) => {
    if (context.access.projectId || context.access.resourceId || context.access.resourceType) {
      throw new PlatformOperationError('project_create_scope_invalid', 'Create a project from the account scope.', 400);
    }
    return resolvePlatformOperationProjectAuthority(services, context, {
      allowTenant:true, requiredPermissions:[PLATFORM_PERMISSION_PROJECT_CREATE],
      allowedPrincipalSources:['verified_session','api_key','mcp_oauth']
    });
  };
  const text = {type:'string',minLength:1,maxLength:512};
  return {
    definition:{operationId:'platform.projects.create',apiName:PROJECT_CREATE_OPERATION,version:'1.0.0',owner:PROJECT_OPERATION_OWNER,
      title:'Create my project',description:'Create an active project owned by the current account. Supply a unique idempotencyKey for this intended project and reuse it unchanged on retry. Returns the real project ID. Existing project permissions continue to apply.',
      scope:'tenant',projectAccess:'write',effect:'execute',execution:'sync',resultAccess:'custom',requiredPermissions:[PLATFORM_PERMISSION_PROJECT_CREATE],
      nativeCommand:{provider:PROJECT_CREATE_OPERATION,action:'create',statuses:['completed']},
      allowedPrincipalSources:['verified_session','api_key','mcp_oauth'],surfaces:['http','mcp'],
      inputSchema:{type:'object',additionalProperties:false,required:['name','idempotencyKey'],properties:{
        name:{type:'string',minLength:1,maxLength:256},description:{type:'string',maxLength:10000},
        idempotencyKey:{type:'string',pattern:'^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$'}
      }},
      outputSchema:{type:'object',additionalProperties:false,required:['command','project'],properties:{
        command:{type:'object',additionalProperties:false,required:['provider','action','receiptId','status','occurredAt'],properties:{
          provider:{const:PROJECT_CREATE_OPERATION},action:{const:'create'},receiptId:{type:'string',maxLength:128},status:{const:'completed'},occurredAt:{type:'string',format:'date-time'}
        }},project:{type:'object',additionalProperties:false,
        required:['projectId','name','status','createdAt','updatedAt'],properties:{projectId:text,name:text,description:{type:'string',maxLength:10000},status:{enum:['active','archived']},createdAt:{type:'string',format:'date-time'},updatedAt:{type:'string',format:'date-time'}}}}}},
    isReady:()=>Boolean(services.auth()?.resolveObjectSecurityPrincipal && services.projects()?.createProject),
    authorize:async (_input,context)=>{await authorize(context);},
    execute:async (input,context)=>{
      const authority=await authorize(context);
      const response=await services.projects()!.createProject({
        ...authority.projectAccess,name:input.name as string,description:input.description as string|undefined,idempotencyKey:input.idempotencyKey as string
      });
      const project=response.project;
      if(!project) throw new PlatformOperationError('project_create_failed','Project creation returned no project.',503);
      return {command:{provider:PROJECT_CREATE_OPERATION,action:'create',receiptId:project.projectId,status:'completed',occurredAt:project.createdAt},
        project:{projectId:project.projectId,name:project.name,status:project.status,createdAt:project.createdAt,updatedAt:project.updatedAt,
        ...(project.description?{description:project.description}:{})}};
    },
    authorizeResult:async (_input,data,context)=>{
      await authorize(context);
      const projectId=(data as {project:{projectId:string}}).project.projectId;
      const authority=await resolvePlatformOperationProjectAuthority(services,{...context,access:{...context.access,projectId}},
        {allowedPrincipalSources:['verified_session','api_key','mcp_oauth']});
      if(authority.project?.createdBy!==context.actor) throw new PlatformOperationError('project_create_result_forbidden','Created project ownership is unavailable.',403);
    }
  };
}
