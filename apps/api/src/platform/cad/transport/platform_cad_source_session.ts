import {AsyncLocalStorage} from "node:async_hooks";
import {createBoundedHttpResponseReader} from "#shared/http-response";
import {cadConnectorSettings} from "./platform_cad_connection.js";

type Connection=ReturnType<typeof cadConnectorSettings>;
export type RegisteredCadSource={sourceToken:string;sourceSha256:string};
type Session={closed:boolean;connections:Map<string,Promise<Connection>>;
  registrations:Map<string,Promise<RegisteredCadSource>>;pendingUploads:Set<Promise<RegisteredCadSource>>};
const scope=new AsyncLocalStorage<Session>();
const sessionHeader="x-cad-source-session";
const sessionPath="cad/source-sessions";
const reader=createBoundedHttpResponseReader();

export const cadCurrentSourceSession=()=>scope.getStore();

export function cadSourceSessionConnection(connection:Connection):Promise<Connection>{
  const session=scope.getStore();
  if(!session)return Promise.resolve(connection);
  if(session.closed)throw Error("CAD source session is closed");
  const existing=session.connections.get(connection.endpoint);
  if(existing)return existing;
  const opened=(async()=>{
    const signal=AbortSignal.timeout(15000);
    const response=await fetch(new URL(sessionPath,connection.endpoint),{
      method:"POST",headers:connection.headers,redirect:"error",signal});
    if(response.status===404||response.status===405){
      await response.body?.cancel().catch(()=>undefined);
      return connection;
    }
    const result=await reader.json(response,4096,"CAD source session",{signal}) as {ok?:boolean;sourceSessionId?:string};
    if(response.status!==201||result.ok!==true||!result.sourceSessionId||!/^[a-f0-9-]{36}$/u.test(result.sourceSessionId))
      throw Error("CAD source session could not be opened");
    return {...connection,headers:{...connection.headers,[sessionHeader]:result.sourceSessionId}};
  })();
  session.connections.set(connection.endpoint,opened);
  return opened;
}

async function closeConnection(connection:Connection){
  if(!connection.headers[sessionHeader])return;
  for(let attempt=0;attempt<2;attempt++){
    try{
      const response=await fetch(new URL(sessionPath,connection.endpoint),{
        method:"DELETE",headers:connection.headers,redirect:"error",signal:AbortSignal.timeout(5000)});
      await response.body?.cancel().catch(()=>undefined);
      if(response.status===204)return;
    }catch{}
  }
  console.warn("CAD source session cleanup did not complete. The connector will expire idle temporary sources.");
}

export function withCadSourceSession<T>(work:()=>Promise<T>):Promise<T>{
  if(scope.getStore())return work();
  const session:Session={closed:false,connections:new Map(),registrations:new Map(),pendingUploads:new Set()};
  return scope.run(session,async()=>{
    try{return await work();}
    finally{
      session.closed=true;
      await Promise.allSettled(session.pendingUploads);
      const connections=await Promise.allSettled(session.connections.values());
      await Promise.all(connections.flatMap(result=>result.status==="fulfilled"?[closeConnection(result.value)]:[]));
    }
  });
}
