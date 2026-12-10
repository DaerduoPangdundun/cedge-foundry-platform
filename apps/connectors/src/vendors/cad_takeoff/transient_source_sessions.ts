import {randomUUID} from "node:crypto";
import type {IncomingMessage,ServerResponse} from "node:http";
import type {CadSourcePortAccess} from "./transient_upload.js";

export const CAD_SOURCE_SESSIONS_PATH="/cad/source-sessions";
const sessionHeader="x-cad-source-session";
const ownerId=(id:string)=>"http:"+id;
type Session={requests:Set<Promise<boolean>>;expiresAt:number;closed:boolean;closing?:Promise<void>};

function send(response:ServerResponse,status:number,value?:unknown){
  response.statusCode=status;
  response.setHeader("cache-control","no-store");
  if(value!==undefined)response.setHeader("content-type","application/json");
  response.end(value===undefined?undefined:JSON.stringify(value));
}

export function createCadHttpSourceSessions(releaseOwner:(owner:string)=>Promise<void>,ttl:number){
  const sessions=new Map<string,Session>();
  function close(id:string,session:Session){
    session.closed=true;
    session.expiresAt=Date.now();
    session.closing??=(async()=>{
      await Promise.allSettled([...session.requests]);
      await releaseOwner(ownerId(id));
      sessions.delete(id);
    })().catch(error=>{session.closing=undefined;throw error;});
    return session.closing;
  }
  async function expire(){
    const now=Date.now();
    await Promise.all([...sessions].filter(([,session])=>session.expiresAt<=now&&session.requests.size===0)
      .map(([id,session])=>close(id,session)));
  }
  return {
    async lifecycle(request:IncomingMessage,response:ServerResponse){
      if(request.method==="POST"){
        try{await expire();}catch{send(response,503,{ok:false,error:"cad_source_session_cleanup"});return true;}
        if(sessions.size>=64){send(response,429,{ok:false,error:"cad_source_sessions_busy"});return true;}
        const id=randomUUID();
        sessions.set(id,{requests:new Set(),expiresAt:Date.now()+ttl,closed:false});
        send(response,201,{ok:true,sourceSessionId:id});
      }else if(request.method==="DELETE"){
        const id=request.headers[sessionHeader];
        if(typeof id!=="string"||!/^[a-f0-9-]{36}$/u.test(id)){send(response,400,{ok:false,error:"cad_source_session_invalid"});return true;}
        const session=sessions.get(id);
        try{if(session)await close(id,session);send(response,204);}
        catch{send(response,503,{ok:false,error:"cad_source_session_cleanup"});}
      }else send(response,405,{ok:false,error:"method_not_allowed"});
      return true;
    },
    async run(request:IncomingMessage,response:ServerResponse,work:(access?:CadSourcePortAccess)=>Promise<boolean>){
      const id=request.headers[sessionHeader];
      if(id===undefined)return work();
      const session=typeof id==="string"?sessions.get(id):undefined;
      if(typeof id!=="string"||!session||session.closed||session.expiresAt<=Date.now()){
        send(response,410,{ok:false,error:"cad_source_session_expired"});
        return true;
      }
      session.expiresAt=Date.now()+ttl;
      const task=work({ownerId:ownerId(id),nativePreviewSession:true});
      session.requests.add(task);
      try{return await task;}
      finally{session.requests.delete(task);}
    },
    expire,
  };
}
