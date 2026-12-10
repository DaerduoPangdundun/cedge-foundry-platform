import {z} from 'zod';
import type {PlatformExecutionKernelPersistence} from '../../executions/platform_execution_kernel.js';
import type {ModelAuthorityCredentialReference} from '../../identity/credentials/platform_model_authority_credential.js';
import {McpOAuthError} from './platform_mcp_oauth_contract.js';
const id=z.string().min(1).max(512).refine(value=>value===value.trim()&&!/[\u0000-\u001f\u007f]/.test(value));
const scopeFields=z.object({projectId:id.optional(),resourceId:id.optional(),resourceType:id.optional()}).strict();
export const mcpStoredResultScopeSchema=scopeFields.refine(value=>Boolean(value.resourceId)===Boolean(value.resourceType)&&(!value.resourceId||Boolean(value.projectId)));
export const mcpResultScopeSchema=scopeFields.extend({projectId:id}).refine(value=>Boolean(value.resourceId)===Boolean(value.resourceType));
export type McpOAuthResultScope=z.infer<typeof mcpResultScopeSchema>;
export type McpOAuthStoredResultScope=z.infer<typeof mcpStoredResultScopeSchema>;
const bindingSchema=z.object({version:z.literal(1),resultId:id,sha256:z.string().regex(/^[a-f0-9]{64}$/),scope:mcpStoredResultScopeSchema,
 credential:z.object({kind:z.literal('mcp_oauth'),organizationId:id,spaceId:id,actor:id,credentialId:id,fingerprint:z.string().regex(/^[a-f0-9]{64}$/),issuer:id,namespace:id,clientId:id,expiresAt:z.string().datetime()}).strict()}).strict();
export class McpOAuthResultScopeStore {
 constructor(private readonly kernel:PlatformExecutionKernelPersistence,private readonly namespace:string){}
 async remember(reference:ModelAuthorityCredentialReference,resultId:string,sha256:string,scope:McpOAuthStoredResultScope){
  const body=bindingSchema.parse({version:1,resultId,sha256,scope,credential:reference}),tenant={organizationId:reference.organizationId,spaceId:reference.spaceId};
  const executionId='mcp/oauth/result-scope/'+resultId,kindId='mcp.oauth.result-scope';
  const prior=await this.read(reference,resultId);
  if(prior){if(JSON.stringify(prior)!==JSON.stringify(body))throw new McpOAuthError('access_denied','The MCP result binding changed.',403);return;}
  if(!await this.kernel.getKind(this.namespace,kindId,tenant))await this.kernel.registerKind({...tenant,namespace:this.namespace,kindId,displayName:'MCP result credential binding',scope:'platform',lifecycle:'run',allowedStatuses:['bound'],terminalStatuses:['bound'],defaultMaxAttempts:1});
  const now=new Date().toISOString(),saved=await this.kernel.compareAndSetExecution!({...tenant,namespace:this.namespace,executionId,kindId,status:'bound',attempt:1,maxAttempts:1,queuedAt:now,startedAt:now,changedAt:now,finishedAt:now,changedBy:reference.actor,body},null);
  if(!saved)throw new McpOAuthError('access_denied','The MCP result binding could not be persisted.',403);
 }
 async read(reference:ModelAuthorityCredentialReference,resultId:string){
  id.parse(resultId);const row=await this.kernel.getExecution(this.namespace,'mcp/oauth/result-scope/'+resultId,{organizationId:reference.organizationId,spaceId:reference.spaceId});
  if(!row)return null;
  const value=bindingSchema.parse(row.body);
  if(row.namespace!==this.namespace||row.kindId!=='mcp.oauth.result-scope'||row.status!=='bound'||value.resultId!==resultId
   ||row.organizationId!==reference.organizationId||row.spaceId!==reference.spaceId||JSON.stringify(value.credential)!==JSON.stringify(reference))throw new McpOAuthError('access_denied','The result belongs to a different MCP credential.',403);
  return value;
 }
}
