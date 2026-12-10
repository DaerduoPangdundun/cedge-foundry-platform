import type {IncomingMessage} from 'node:http';
import {z} from 'zod';
import type {PlatformMcpProtocolContext} from '../../platform/mcp/platform_mcp_protocol.js';
import type {McpRouteContext} from './mcp_context.js';
import {platformMcpOperationSurface,summarizeMcpToolSurfaces} from '../../platform/mcp/platform_mcp_projection.js';
import {isCoreMcpOperation} from '../../platform/mcp/platform_mcp_catalog_priority.js';
import {hasMcpFullAccountRequest,reauthorizeMcpOAuthRequest,authorizeMcpOAuthCatalogEntry,resolveMcpOAuthResultScope} from '../mcp_oauth_access.js';
import {routeObjectSetAccessRequest} from '../access/route_object_set_principal.js';
import {requireRouteSessionUser} from '../route_auth.js';
import {bindToolRouteModelAccess} from '../capabilities/tool_model_access.js';
import {HttpRouteError} from '../../http/route_helpers.js';
import {mcpResultScopeSchema,type McpOAuthResultScope} from '../../platform/mcp/oauth/platform_mcp_oauth_result_scope.js';
import type {PlatformMcpTasksExchange} from '../../platform/mcp/tasks/platform_mcp_tasks_protocol.js';
import type {PlatformOperationDefinition} from '#shared/platform-operations';
import {validateMcpSchema} from '../../platform/mcp/platform_mcp_schema_validation.js';

const envelope=z.object({scope:mcpResultScopeSchema,input:z.record(z.string(),z.unknown())}).strict();
const denied=():never=>{throw new HttpRouteError('The selected MCP project, resource or original credential is unavailable',403);};
const fields=['projectId','resourceId','resourceType'] as const;

function accountOperationScopeSchema(definition: PlatformOperationDefinition) {
 const resourceRequired=definition.resourceRequired||Boolean(definition.resourceTypes?.length);
 return {type:'object',additionalProperties:false,required:['projectId',...(resourceRequired?['resourceId','resourceType']:[])],properties:{
  projectId:{type:'string',minLength:1,maxLength:512},
  resourceId:{type:'string',minLength:1,maxLength:512,description:'ID of an authorized project resource. Discover available resources with platform.projects.resources.list.v1.'},
  resourceType:{type:'string',minLength:1,maxLength:512,...(definition.resourceTypes?{enum:definition.resourceTypes}:{})}
 },dependentRequired:{resourceId:['resourceType'],resourceType:['resourceId']}};
}

/** A public selector is unwrapped into an independent current route; it never changes connection state. */
export function createMcpAccountScopeContext(request:IncomingMessage,url:URL,services:McpRouteContext,
 base:PlatformMcpProtocolContext,rebuild:(url:URL)=>Promise<PlatformMcpProtocolContext>):PlatformMcpProtocolContext {
 function scopedUrl(scope:McpOAuthResultScope){
  const selected=new URL(url);for(const key of fields)selected.searchParams.delete(key);
  for(const key of fields)if(scope[key]!==undefined)selected.searchParams.set(key,scope[key]!);
  return selected;
 }
 async function definitions(accept?: (definition: PlatformOperationDefinition) => boolean){
  await reauthorizeMcpOAuthRequest(request);
  const access=await routeObjectSetAccessRequest(request,url,'read',services),registry=services.tools?.operations;
  const entries=registry?.listAccountProjectDefinitions(access,'mcp')??[],allowed=[];
  for(const entry of entries)if((!accept||accept(entry.definition))&&
      await authorizeMcpOAuthCatalogEntry(request,entry.definition.apiName,entry.definition))allowed.push(entry);
  await reauthorizeMcpOAuthRequest(request);return{access,entries:allowed};
 }
 async function select(name:string,input:Record<string,unknown>,signal?:AbortSignal){
  signal?.throwIfAborted();
  if(services.tools?.operations?.describe(name)?.scope!=='project')return undefined;
  const {entries}=await definitions(definition => definition.apiName === name),entry=entries[0];if(!entry)return denied();
  const scopeSchema=accountOperationScopeSchema(entry.definition),parsed=envelope.safeParse(input);
  if(!parsed.success||!validateMcpSchema(scopeSchema,parsed.data.scope).valid)
   throw Object.assign(new Error(`Invalid MCP operation scope. Required scope fields are ${scopeSchema.required.join(', ')}. Discover available resources with platform.projects.resources.list.v1.`),{code:-32602});
  const selected=parsed.data;
  const context=await rebuild(scopedUrl(selected.scope));signal?.throwIfAborted();
  return{context,input:selected.input};
 }
 const context:PlatformMcpProtocolContext={...base,selectOperationScope:select,mcp:{...base.mcp,toolSurface:async options=>{
  const ordinary=await base.mcp.toolSurface(options),{access,entries}=await definitions(options?.coreToolsOnly
    ? definition => isCoreMcpOperation(definition.apiName) : undefined);
  const tools=entries.map(entry=>{
   const projected=platformMcpOperationSurface(entry,access),{projectBinding:_binding,...tool}=projected,definition=entry.definition;
   const scopeSchema=accountOperationScopeSchema(definition);
   return{...tool,description:tool.description+' Supply scope for this call only; input contains the original business arguments.',schema:{...tool.schema,inputSchema:{type:'object',additionalProperties:false,required:['scope','input'],properties:{scope:scopeSchema,input:definition.inputSchema}}}};
  });
  const names=new Set(tools.map(tool=>tool.name)),merged=[...ordinary.tools.filter(tool=>!names.has(tool.name)),...tools];
  await reauthorizeMcpOAuthRequest(request);return{...ordinary,tools:merged,summary:summarizeMcpToolSurfaces(merged)};
 }}};
 if(base.resources)context.resources={...base.resources,selectResultScope:async(uri,signal)=>{
  signal?.throwIfAborted();if(typeof uri!=='string'||uri.length>8192)return denied();
  const parsed=new URL(uri),actor=base.resources!.actor;
  const prefix='foundry://tool-results/'+[actor.organizationId,actor.spaceId,actor.userId].map(encodeURIComponent).join('/')+'/';
  if(!uri.startsWith(prefix)||parsed.protocol!=='foundry:'||parsed.hostname!=='tool-results'||parsed.username||parsed.password||parsed.port||parsed.hash)return denied();
  if(!parsed.searchParams.size)return undefined;
  for(const key of parsed.searchParams.keys())if(!fields.includes(key as typeof fields[number])||parsed.searchParams.getAll(key).length!==1)return denied();
  const selected=mcpResultScopeSchema.parse(Object.fromEntries(parsed.searchParams)),resultId=decodeURIComponent(parsed.pathname.split('/')[4]??'');
  if(!resultId||/[\s/\\]/.test(resultId))return denied();
  const original=await resolveMcpOAuthResultScope(request,resultId);
  if(fields.some(key=>original.scope[key]!==selected[key]))return denied();
  const scoped=await rebuild(scopedUrl(mcpResultScopeSchema.parse(original.scope)));signal?.throwIfAborted();if(!scoped.resources)return denied();return scoped.resources;
 }};
 if(services.mcpTasks&&hasMcpFullAccountRequest(request)){
  async function taskExchange(taskId:string,signal?:AbortSignal){
   const session=await requireRouteSessionUser(request,services.auth),access=await routeObjectSetAccessRequest(request,url,'use',services);
   bindToolRouteModelAccess(request,services.auth,session,access,()=>reauthorizeMcpOAuthRequest(request));
   const scope=await services.mcpTasks!.scopeForTask(taskId,access),selected=await rebuild(scopedUrl(scope));
   signal?.throwIfAborted();if(!selected.standardTasks)return denied();return selected.standardTasks;
  }
  const tasks:PlatformMcpTasksExchange={
   isAvailable:async()=>{const {entries}=await definitions(definition=>Boolean(definition.job?.completion));return entries.length>0;},
   supportsTool:async name=>{const {entries}=await definitions(definition=>definition.apiName===name&&Boolean(definition.job?.completion));return entries.length>0;},
   create:async(params,options)=>{const selected=await select(params.name,params.arguments??{},options?.signal);if(!selected?.context.standardTasks)return denied();return selected.context.standardTasks.create({name:params.name,arguments:selected.input},options);},
   get:async(params,options)=>(await taskExchange(params.taskId,options?.signal)).get(params,options),
   cancel:async(params,options)=>(await taskExchange(params.taskId,options?.signal)).cancel(params,options),
   update:async(params,options)=>(await taskExchange(params.taskId,options?.signal)).update(params,options),
   completionOutputSchema:async(taskId,options)=>(await taskExchange(taskId,options?.signal)).completionOutputSchema(taskId,options)
  };
  context.standardTasks=tasks;
 }
 return context;
}
