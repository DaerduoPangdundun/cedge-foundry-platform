import {
  TASKS_EXTENSION_ID_V2,CLIENT_CAPABILITIES_META_KEY_V2,TasksExtensionCapabilityV2Schema,hasTaskClientCapabilityV2,CreateTaskResultV2Schema,GetTaskResultV2Schema,CallToolResultV2Schema,
  GetTaskRequestV2Schema,CancelTaskRequestV2Schema,UpdateTaskRequestV2Schema,CancelTaskResultV2Schema,UpdateTaskResultV2Schema,
  type CreateTaskResultV2,type GetTaskResultV2,type GetTaskRequestV2,type CancelTaskRequestV2,type CancelTaskResultV2,
  type UpdateTaskRequestV2,type UpdateTaskResultV2
} from "@modelcontextprotocol/ext-tasks/core/v2";
import {CallToolRequestSchema} from "@modelcontextprotocol/core";
import {validateMcpSchema} from "../platform_mcp_schema_validation.js";

export const PLATFORM_MCP_TASKS_PROTOCOL_VERSION="2026-07-28";
export const PLATFORM_MCP_TASKS_EXTENSION=TASKS_EXTENSION_ID_V2;
export interface PlatformMcpTasksRequestOptions {signal?:AbortSignal}
export interface PlatformMcpTaskToolCall {name:string;arguments?:Record<string,unknown>}
/** Request-owned capability. The host captures real auth/access; no actor, tenant or credential comes from wire JSON. */
export interface PlatformMcpTasksExchange {
  isAvailable(options?:PlatformMcpTasksRequestOptions):Promise<boolean>;
  supportsTool(name:string,options?:PlatformMcpTasksRequestOptions):Promise<boolean>;
  create(params:PlatformMcpTaskToolCall,options?:PlatformMcpTasksRequestOptions):Promise<CreateTaskResultV2>;
  get(params:GetTaskRequestV2["params"],options?:PlatformMcpTasksRequestOptions):Promise<GetTaskResultV2>;
  cancel(params:CancelTaskRequestV2["params"],options?:PlatformMcpTasksRequestOptions):Promise<CancelTaskResultV2>;
  update(params:UpdateTaskRequestV2["params"],options?:PlatformMcpTasksRequestOptions):Promise<UpdateTaskResultV2>;
  completionOutputSchema(taskId:string,options?:PlatformMcpTasksRequestOptions):Promise<Record<string,unknown>|undefined>;
}
export class PlatformMcpTasksProtocolError extends Error {
  constructor(readonly code:number,message:string,readonly data?:Record<string,unknown>){super(message);}
}
export function mcpTasksInvalidParams():never {throw new PlatformMcpTasksProtocolError(-32602,"Invalid Tasks request");}
export function requireMcpTasksCapability(params:unknown):void {
  if(record(params)&&record(params._meta)) {
    const capabilities=params._meta[CLIENT_CAPABILITIES_META_KEY_V2];
    if(record(capabilities)&&record(capabilities.extensions)&&Object.hasOwn(capabilities.extensions,TASKS_EXTENSION_ID_V2)
      &&!TasksExtensionCapabilityV2Schema.safeParse(capabilities.extensions[TASKS_EXTENSION_ID_V2]).success)return mcpTasksInvalidParams();
  }
  if(!hasTaskClientCapabilityV2(params))throw new PlatformMcpTasksProtocolError(-32021,"Missing required client capability",
    {requiredCapabilities:{extensions:{[TASKS_EXTENSION_ID_V2]:{}}}});
}
const record=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==="object"&&!Array.isArray(value));
function params(value:unknown,keys:readonly string[]):Record<string,unknown> {
  if(!record(value)||Object.keys(value).some(key=>!keys.includes(key)&&key!=="_meta"))return mcpTasksInvalidParams();
  return value;
}
/** Keep the official request shape and reject removed 2025 task/preference fields before any native admission. */
export function parseMcpTaskToolCall(message:unknown):PlatformMcpTaskToolCall {
  if(!record(message))return mcpTasksInvalidParams();
  const value=params(message.params,["name","arguments"]),parsed=CallToolRequestSchema.safeParse(message);
  if(!parsed.success||typeof value.name!=="string"||!value.name.trim()||value.name.length>512
    ||value.arguments!==undefined&&!record(value.arguments))return mcpTasksInvalidParams();
  return {name:value.name,...(value.arguments!==undefined?{arguments:value.arguments as Record<string,unknown>}:{})};
}
export function parseMcpTaskMethod(message:unknown):GetTaskRequestV2|CancelTaskRequestV2|UpdateTaskRequestV2 {
  if(!record(message))return mcpTasksInvalidParams();
  const value=params(message.params,message.method==="tasks/update"?["taskId","inputResponses"]:["taskId"]);
  if(typeof value.taskId!=="string"||!value.taskId.trim()||value.taskId.length>512)return mcpTasksInvalidParams();
  const schema=message.method==="tasks/get"?GetTaskRequestV2Schema:message.method==="tasks/cancel"?CancelTaskRequestV2Schema:message.method==="tasks/update"?UpdateTaskRequestV2Schema:undefined;
  const parsed=schema?.safeParse(message);if(!parsed?.success)return mcpTasksInvalidParams();return parsed.data;
}
export function assertMcpTaskRouting(headers:Headers|undefined,method:string,name:string):void {
  if(!headers||headers.get("mcp-method")!==method||headers.get("mcp-name")!==name)return mcpTasksInvalidParams();
}
export function parseMcpTaskCreation(value:unknown):CreateTaskResultV2 {
  assertTaskResultBytes(value);
  const parsed=CreateTaskResultV2Schema.safeParse(value);if(!parsed.success)throw new PlatformMcpTasksProtocolError(-32603,"Invalid native task admission");return parsed.data;
}
export async function parseMcpTaskStatus(value:unknown,exchange:PlatformMcpTasksExchange,taskId:string,options:PlatformMcpTasksRequestOptions):Promise<GetTaskResultV2> {
  assertTaskResultBytes(value);
  const parsed=GetTaskResultV2Schema.safeParse(value);if(!parsed.success||parsed.data.taskId!==taskId)throw new PlatformMcpTasksProtocolError(-32603,"Invalid native task status");
  if(parsed.data.status==="completed") {
    const result=CallToolResultV2Schema.safeParse(parsed.data.result);if(!result.success||result.data.resultType!=="complete")throw new PlatformMcpTasksProtocolError(-32603,"Invalid native task completion");
    const schema=await exchange.completionOutputSchema(taskId,options);
    if(schema&&!validateMcpSchema(schema,result.data.structuredContent).valid)throw new PlatformMcpTasksProtocolError(-32603,"Native completion does not match its admitted Tool schema");
    parsed.data.result=result.data;
  }
  return parsed.data;
}
function assertTaskResultBytes(value:unknown):void {
  let bytes:number;try{bytes=Buffer.byteLength(JSON.stringify(value),"utf8");}catch{throw new PlatformMcpTasksProtocolError(-32603,"Invalid native task response");}
  if(bytes>512*1024)throw new PlatformMcpTasksProtocolError(-32603,"Native task response exceeds its bounded delivery contract");
}
export const mcpTaskWireSchemas={get:GetTaskRequestV2Schema,cancel:CancelTaskRequestV2Schema,update:UpdateTaskRequestV2Schema,
  getResult:GetTaskResultV2Schema,cancelResult:CancelTaskResultV2Schema,updateResult:UpdateTaskResultV2Schema};
