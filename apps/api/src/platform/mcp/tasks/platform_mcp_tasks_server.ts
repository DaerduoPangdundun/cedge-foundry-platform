import {Server,isJSONRPCRequest,ProtocolError,type Implementation,type ServerOptions,type Transport,type JSONRPCRequest,type MessageExtraInfo} from "@modelcontextprotocol/server";
import {PLATFORM_MCP_TASKS_PROTOCOL_VERSION,PlatformMcpTasksProtocolError,assertMcpTaskRouting,requireMcpTasksCapability,
  parseMcpTaskMethod,parseMcpTaskToolCall,parseMcpTaskCreation,parseMcpTaskStatus,mcpTaskWireSchemas,
  type PlatformMcpTasksExchange} from "./platform_mcp_tasks_protocol.js";

export interface PlatformMcpTasksServerOptions {era:"legacy"|"modern";exchange?:PlatformMcpTasksExchange;request?:Request;signal:AbortSignal}
/** Public Transport callback seam: same official transport, no private codec imports or result-discriminator rewrites. */
export class PlatformMcpTasksServer extends Server {
  constructor(info:Implementation,options:ServerOptions,private readonly tasks:PlatformMcpTasksServerOptions){
    super(info,options);
    if(tasks.era!=="modern"||!tasks.exchange)return;
    this.setRequestHandler("tasks/get",{params:mcpTaskWireSchemas.get.shape.params,result:mcpTaskWireSchemas.getResult},async(params,extra)=>{
      const signal=AbortSignal.any([tasks.signal,extra.mcpReq.signal]);
      return this.adapt(async()=>parseMcpTaskStatus(await tasks.exchange!.get(params,{signal}),tasks.exchange!,params.taskId,{signal}));
    });
    this.setRequestHandler("tasks/cancel",{params:mcpTaskWireSchemas.cancel.shape.params,result:mcpTaskWireSchemas.cancelResult},async(params,extra)=>{
      const signal=AbortSignal.any([tasks.signal,extra.mcpReq.signal]);return this.adapt(()=>tasks.exchange!.cancel(params,{signal}));
    });
    // The official modern Server lifts inputResponses out of params into the public mcpReq context.
    // intercept() still validates the complete wire request before that lift; never default a missing response map.
    this.setRequestHandler("tasks/update",{params:mcpTaskWireSchemas.update.shape.params.omit({inputResponses:true}),result:mcpTaskWireSchemas.updateResult},async(params,extra)=>{
      return this.adapt(async()=>{
        const request=extra?.mcpReq;if(!request||request.method!=="tasks/update")throw new PlatformMcpTasksProtocolError(-32602,"Tasks update context is unavailable");
        const signal=AbortSignal.any([tasks.signal,request.signal]);
        const parsed=mcpTaskWireSchemas.update.shape.params.safeParse({...params,inputResponses:request.inputResponses});
        if(!parsed.success)throw new PlatformMcpTasksProtocolError(-32602,"Invalid Tasks update input responses");
        return tasks.exchange!.update(parsed.data,{signal});
      });
    });
  }
  override async connect(transport:Transport):Promise<void>{
    await super.connect(transport);
    if(this.tasks.era!=="modern"||!this.tasks.exchange)return;
    const next=transport.onmessage;
    transport.onmessage=(message,extra)=>{
      if(!isJSONRPCRequest(message)){next?.(message,extra);return;}
      void this.intercept(transport,message,extra).then(handled=>{if(!handled)next?.(message,extra);},error=>{
        const failure=this.failure(error);
        void transport.send({jsonrpc:"2.0",id:message.id,error:{code:failure.code,message:failure.message,...(failure.data?{data:failure.data}:{})}},
          {relatedRequestId:message.id}).catch(error=>transport.onerror?.(error instanceof Error?error:new Error("Task response transport failed")));
      });
    };
  }
  private async intercept(transport:Transport,message:JSONRPCRequest,extra?:MessageExtraInfo):Promise<boolean>{
    const exchange=this.tasks.exchange!;
    const signal=AbortSignal.any([this.tasks.signal,...(extra?.request?[extra.request.signal]:[])]);
    signal.throwIfAborted();
    if(this.getNegotiatedProtocolVersion()!==PLATFORM_MCP_TASKS_PROTOCOL_VERSION)throw new PlatformMcpTasksProtocolError(-32600,"Tasks require the modern MCP protocol");
    if(["tasks/get","tasks/cancel","tasks/update"].includes(message.method)){
      requireMcpTasksCapability(message.params);
      const parsed=parseMcpTaskMethod(message);
      assertMcpTaskRouting((extra?.request??this.tasks.request)?.headers,message.method,parsed.params.taskId);
      return false;
    }
    if(message.method!=="tools/call"||typeof message.params?.name!=="string"||!await exchange.supportsTool(message.params.name,{signal}))return false;
    const params=parseMcpTaskToolCall(message);
    requireMcpTasksCapability(message.params);
    assertMcpTaskRouting((extra?.request??this.tasks.request)?.headers,message.method,params.name);
    signal.throwIfAborted();
    const result=parseMcpTaskCreation(await exchange.create(params,{signal}));
    signal.throwIfAborted();
    await transport.send({jsonrpc:"2.0",id:message.id,result},{relatedRequestId:message.id});return true;
  }
  private failure(error:unknown):PlatformMcpTasksProtocolError {
    if(error instanceof PlatformMcpTasksProtocolError)return error;
    const code=(error as {code?:unknown}|null)?.code;
    if(code===-32602)return new PlatformMcpTasksProtocolError(-32602,"Task or its current authority is unavailable");
    return new PlatformMcpTasksProtocolError(-32603,"MCP task operation failed");
  }
  private async adapt<T>(run:()=>Promise<T>):Promise<T>{
    try{return await run();}catch(error){const failure=this.failure(error);throw new ProtocolError(failure.code,failure.message,failure.data);}
  }
}
