import {Client,StreamableHTTPClientTransport} from '@modelcontextprotocol/client';
import type { McpToolSurfaceResponse } from "#shared/mcp";
import { apiGet,apiFetch,apiSessionSignal,ApiError,API_AUTH_REQUIRED_EVENT,retryAfterMilliseconds,abortableDelay } from "./api";

/** Same platform identity and authorization as the native workspace. */
export function platformMcpEndpoint(origin: string, projectId?: string): string {
  const base = new URL(origin);
  if (base.protocol !== "http:" && base.protocol !== "https:") throw new Error("Unsupported deployment URL");
  const endpoint = new URL("/api/mcp", base.origin);
  if (projectId) endpoint.searchParams.set("projectId", projectId);
  return endpoint.href;
}

export function loadPlatformMcpTools(projectId: string, signal?: AbortSignal): Promise<McpToolSurfaceResponse> {
  return apiGet<McpToolSurfaceResponse>(`/api/mcp/tool-surface?${new URLSearchParams({ projectId })}`, { signal });
}

export type PlatformMcpResource={resourceId:string;resourceType:'upload-files'};
export type PlatformMcpCallOptions=Partial<PlatformMcpResource>&{signal?:AbortSignal};
export type PlatformMcpToolDefinition={name:string;inputSchema:Record<string,unknown>;[key:string]:unknown};
export type PlatformMcpToolResult={content?:Array<{type:string;text?:string;[key:string]:unknown}>;structuredContent?:unknown;isError?:boolean;[key:string]:unknown};
type PlatformMcpClientOptions={protocol?:'modern'|'legacy'};
export class PlatformMcpError extends Error{
  constructor(message:string,readonly kind:'protocol'|'rpc'|'tool',readonly details?:unknown){super(message);this.name='PlatformMcpError';}
}
const mcpRecord=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
const responseLimit=16*1024*1024;

function resourceContext(resource?:Partial<PlatformMcpResource>):PlatformMcpResource|undefined{
  if(!resource)return;
  if(!resource.resourceId?.trim()||resource.resourceType!=='upload-files')throw new PlatformMcpError('An exact upload-files resource context is required.','protocol');
  return {resourceId:resource.resourceId,resourceType:'upload-files'};
}

/** Official SDK owns discovery, envelope encoding, SSE decoding and cancellation. No business-call replay. */
function createMcpConnection(projectId:string,resource:PlatformMcpResource|undefined,protocol:PlatformMcpClientOptions['protocol']){
  const origin=window.location.origin,path='/api/mcp?'+new URLSearchParams({projectId,...resource});
  const lifetime=new AbortController();
  const active = AbortSignal.any([lifetime.signal, apiSessionSignal()]);
  let disposed=false,connecting:Promise<void>|undefined;
  const client=new Client({name:'foundry-browser-mcp',version:'2.0.0'},{versionNegotiation:{mode:protocol==='legacy'?'legacy':{pin:'2026-07-28'}},listMaxPages:64});
  const transport=new StreamableHTTPClientTransport(new URL(path,origin),{
    reconnectionOptions:{maxRetries:0,initialReconnectionDelay:1000,maxReconnectionDelay:1000,reconnectionDelayGrowFactor:1},
    fetch:async(input,init)=>{
      const target=new URL(input instanceof Request?input.url:String(input),origin);
      if(target.origin!==origin||target.pathname!=='/api/mcp'||target.username||target.password)throw new PlatformMcpError('MCP must use the current deployment endpoint.','protocol');
      const signal=AbortSignal.any([active,...(init?.signal?[init.signal]:[])]);
      signal.throwIfAborted();
      const response=await apiFetch(target.pathname+target.search,{...init,signal,redirect:'error'});
      if(!response.ok){
        let body:unknown;try{const reader=response.body?.getReader();if(reader){const decoder=new TextDecoder();let text='',bytes=0;try{while(true){const chunk=await reader.read();if(chunk.done)break;bytes+=chunk.value.byteLength;if(bytes>65536)break;text+=decoder.decode(chunk.value,{stream:true});}text+=decoder.decode();try{body=JSON.parse(text);}catch{body=text;}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}}}catch{/* Keep errors bounded and preserve their HTTP status. */}
        signal.throwIfAborted();
        if(response.status===401)window.dispatchEvent(new CustomEvent(API_AUTH_REQUIRED_EVENT,{detail:{path,status:401,body}}));
        throw new ApiError('MCP HTTP '+response.status,response.status,body,retryAfterMilliseconds(response.headers.get('retry-after')));
      }
      if(Number(response.headers.get('content-length'))>responseLimit){await response.body?.cancel();throw new PlatformMcpError('MCP response exceeds the byte limit.','protocol');}
      if(!response.body)return response;
      let bytes=0;
      const body=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({transform(chunk,controller){bytes+=chunk.byteLength;if(bytes>responseLimit)throw new PlatformMcpError('MCP response exceeds the byte limit.','protocol');controller.enqueue(chunk);}}),{signal});
      return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
    }
  });
  function combined(signal?:AbortSignal){return signal?AbortSignal.any([active,signal]):active;}
  function protocolFailure(error:unknown):never{
    active.throwIfAborted();
    if(error instanceof ApiError||error instanceof PlatformMcpError||error instanceof DOMException&&error.name==='AbortError')throw error;
    const failure=error as {code?:unknown;message?:unknown;data?:unknown};
    if(typeof failure?.code==='number')throw new PlatformMcpError(typeof failure.message==='string'?failure.message:'MCP RPC failed.','rpc',{code:failure.code,message:failure.message,...(failure.data!==undefined?{data:failure.data}:{})});
    throw new PlatformMcpError(error instanceof Error?error.message:'MCP transport failed.','protocol');
  }
  async function initialize(signal?:AbortSignal){
    if(disposed)throw new PlatformMcpError('MCP client is closed.','protocol');signal?.throwIfAborted();
    connecting??=client.connect(transport).catch(error=>protocolFailure(error));
    if(!signal)await connecting;else await new Promise<void>((resolve,reject)=>{const abort=()=>reject(signal.reason??new DOMException('Aborted','AbortError'));signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();connecting!.then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));});
    combined(signal).throwIfAborted();
  }
  return {initialize,
    async list(cursor:string|undefined,signal?:AbortSignal){await initialize(signal);try{return await client.request({method:'tools/list',params:cursor===undefined?{}:{cursor}},{signal:combined(signal),timeout:300000});}catch(error){return protocolFailure(error);}},
    async readResource(uri:string,signal?:AbortSignal){await initialize(signal);try{return await client.request({method:'resources/read',params:{uri}},{signal:combined(signal),timeout:300000});}catch(error){return protocolFailure(error);}},
    async call(name:string,input:Record<string,unknown>,signal?:AbortSignal){
      await initialize(signal);let result:PlatformMcpToolResult;
      const requestSignal=combined(signal);
      // A throttled immutable read may resume on the same session. Upload chunks
      // already recover through status. Never replay a business write or commit.
      const readable=name==='platform.files.bytes.read.v1'||name==='platform.files.catalog.v1'||name==='platform.files.inspect.v1'||name==='platform.files.upload.status.v1';
      for(let attempt=0;;attempt++){
        try{result=await client.callTool({name,arguments:input},{signal:requestSignal,timeout:300000}) as PlatformMcpToolResult;break}
        catch(error){
          requestSignal.throwIfAborted();
          if(!readable||attempt>=2||!(error instanceof ApiError)||error.status!==429||
             error.retryAfterMs===undefined||error.retryAfterMs>120000)return protocolFailure(error);
          await abortableDelay(Math.max(error.retryAfterMs,500),requestSignal);
        }
      }
      if(result.isError===true||mcpRecord(result.structuredContent)&&result.structuredContent.ok===false){const content=Array.isArray(result.content)?result.content:[];const message=content.filter(mcpRecord).filter(item=>item.type==='text'&&typeof item.text==='string').map(item=>item.text).join('\n');throw new PlatformMcpError(message||'MCP tool execution failed.','tool',result);}
      return result;
    },
    async dispose(){if(disposed)return;disposed=true;lifetime.abort();await client.close().catch(()=>{});}
  };
}

/** Modern SDK connections retain the existing same-origin identity, CSRF and exact resource boundary. */
export function createPlatformMcpClient(projectId:string,defaultResource?:PlatformMcpResource,configuration:PlatformMcpClientOptions={}){
  if(!projectId.trim())throw new PlatformMcpError('A project is required for MCP.','protocol');
  const connections=new Map<string,ReturnType<typeof createMcpConnection>>();let closed=false;
  const owner = apiSessionSignal();
  const fixedDefault=resourceContext(defaultResource);
  function scoped(options?:PlatformMcpCallOptions){owner.throwIfAborted();if(closed)throw new PlatformMcpError('MCP client is closed.','protocol');const resource=resourceContext(options&&('resourceId' in options||'resourceType' in options)?options:fixedDefault),key=JSON.stringify(resource??null);let connection=connections.get(key);if(!connection){connection=createMcpConnection(projectId,resource,configuration.protocol);connections.set(key,connection);}return connection;}
  async function callToolResult(name:string,input:Record<string,unknown>={},options?:PlatformMcpCallOptions){return scoped(options).call(name,input,options?.signal);}
  async function callTool<T=unknown>(name:string,input:Record<string,unknown>={},options?:PlatformMcpCallOptions):Promise<T>{const result=await callToolResult(name,input,options);if(result.structuredContent===undefined)throw new PlatformMcpError('MCP tool did not return structured content.','protocol',result);return result.structuredContent as T;}
  async function listTools(options?:PlatformMcpCallOptions):Promise<PlatformMcpToolDefinition[]>{
    const connection=scoped(options),tools:PlatformMcpToolDefinition[]=[],names=new Set<string>(),cursors=new Set<string>();let cursor:string|undefined,totalBytes=0;
    for(let page=0;page<64;page++){
      const result=await connection.list(cursor,options?.signal);
      if(!mcpRecord(result)||!Array.isArray(result.tools)||result.tools.length>1000)throw new PlatformMcpError('MCP tools/list returned an invalid page.','protocol');
      totalBytes+=new TextEncoder().encode(JSON.stringify(result)).byteLength;
      if(totalBytes>16*1024*1024)throw new PlatformMcpError('MCP tools/list exceeds the cumulative byte limit.','protocol');
      for(const tool of result.tools){
        if(!mcpRecord(tool)||typeof tool.name!=='string'||!tool.name.trim()||tool.name.length>256||!mcpRecord(tool.inputSchema)||tool.inputSchema.type!=='object'
          ||tool.inputSchema.properties!==undefined&&!mcpRecord(tool.inputSchema.properties)
          ||tool.inputSchema.required!==undefined&&(!Array.isArray(tool.inputSchema.required)||!tool.inputSchema.required.every((key:unknown)=>typeof key==='string')||new Set(tool.inputSchema.required).size!==tool.inputSchema.required.length)
          ||tool.description!==undefined&&typeof tool.description!=='string'||tool.title!==undefined&&typeof tool.title!=='string')throw new PlatformMcpError('MCP tools/list returned an invalid tool schema.','protocol');
        if(names.has(tool.name))throw new PlatformMcpError('MCP tools/list repeated a tool name.','protocol');
        names.add(tool.name);tools.push(tool as PlatformMcpToolDefinition);
        if(tools.length>20000)throw new PlatformMcpError('MCP tools/list exceeds the tool limit.','protocol');
      }
      if(result.nextCursor===undefined)return tools;
      if(typeof result.nextCursor!=='string'||!result.nextCursor.trim()||result.nextCursor.length>8192||cursors.has(result.nextCursor))throw new PlatformMcpError('MCP tools/list returned an invalid or repeated cursor.','protocol');
      cursor=result.nextCursor;cursors.add(cursor);
    }
    throw new PlatformMcpError('MCP tools/list exceeds the page limit.','protocol');
  }
  return {initialize:(signal?:AbortSignal)=>scoped().initialize(signal),callToolResult,callTool,listTools,
    readResource:(uri:string,options?:PlatformMcpCallOptions)=>scoped(options).readResource(uri,options?.signal),
    async call<T=unknown>(name:string,input:Record<string,unknown>={},options?:PlatformMcpCallOptions):Promise<T>{const result=await callTool<unknown>(name,input,options);if(!mcpRecord(result)||result.ok!==true||!mcpRecord(result.result)||!('data' in result.result))throw new PlatformMcpError('MCP tool did not return a verified result.data payload.','protocol',result);return result.result.data as T;},
    async dispose(){if(closed)return;closed=true;await Promise.allSettled([...connections.values()].map(connection=>connection.dispose()));connections.clear();}
  };
}
export type PlatformMcpClient=ReturnType<typeof createPlatformMcpClient>;
