import {useEffect,useState} from "react";
import {ApiError} from "../../../shared/api";
import {loadCadLiveSnapshot,streamCadLiveSnapshot} from "./cadLiveModelingApi";
import {assertCadLiveSnapshot} from "./cadLiveSnapshotValidation";
import type {CadLiveSnapshot,CadLiveModel,CadLiveEvent} from "./cadLiveModelingContracts";

export interface CadLiveState {
  session:CadLiveSnapshot["session"]|null;events:CadLiveEvent[];model:CadLiveModel|null;modelId:string;modelSha256:string;
  connection:"connecting"|"live"|"reconnecting"|"unavailable";error:string;
}
const initial=():CadLiveState=>({session:null,events:[],model:null,modelId:"",modelSha256:"",connection:"connecting",error:""});
export function useCadLiveModel(projectId:string|null,id:string){
  const [state,setState]=useState<CadLiveState>(initial),[retry,setRetry]=useState(0);
  useEffect(()=>{
    setState(initial());if(!projectId)return;
    const cancelled=new AbortController(),signal=cancelled.signal;
    let sequence:number|undefined,modelSequence:number|undefined,modelSha="",failures=0,snapshotRequired=true;
    const pause=(ms:number)=>new Promise<void>(resolve=>{
      const finish=()=>{clearTimeout(timer);signal.removeEventListener("abort",finish);resolve();};
      const timer=setTimeout(finish,ms);signal.addEventListener("abort",finish,{once:true});
    });
    const accept=async(value:CadLiveSnapshot)=>{
      if(signal.aborted)return;
      assertCadLiveSnapshot(value,projectId,id);
      if(sequence!==undefined&&value.session.sequence<sequence)return;
      sequence=value.session.sequence;
      setState(old=>{
        const bySequence=new Map([...old.events,...value.events].map(event=>[event.sequence,event]));
        return {...old,session:value.session,events:[...bySequence.values()].sort((a,b)=>a.sequence-b.sequence).slice(-100),connection:"live",error:""};
      });
      if(value.model){
        modelSha=value.modelSha256!;modelSequence=value.session.modelSequence??value.session.sequence;
        setState(old=>({...old,model:value.model!,modelId:value.session.modelId??"",modelSha256:modelSha}));
      }else if(value.modelSha256&&value.modelSha256!==modelSha){
        snapshotRequired=true;
        const snapshot=await loadCadLiveSnapshot(projectId,id,modelSequence,signal);
        if(!snapshot.model)throw new Error("The current live CAD model is not available yet.");
        await accept(snapshot);snapshotRequired=false;
      }else if(value.modelSha256&&value.modelSha256===modelSha){
        modelSequence=value.session.modelSequence??modelSequence;
        setState(old=>({...old,modelId:value.session.modelId??old.modelId}));
      }
    };
    const run=async()=>{
      while(!signal.aborted){
        try{
          if(snapshotRequired){await accept(await loadCadLiveSnapshot(projectId,id,modelSequence,signal));snapshotRequired=false;}
          if(signal.aborted)return;
          failures=0;
          await streamCadLiveSnapshot(projectId,id,sequence,signal,accept,()=>{
            if(!signal.aborted)setState(old=>({...old,connection:"live",error:""}));
          });
        }catch(error){
          if(signal.aborted)return;
          if(error instanceof ApiError&&[400,401,403,404,409,410].includes(error.status)){
            setState(old=>({...old,model:null,modelId:"",modelSha256:"",connection:"unavailable",error:String(error.status)}));return;
          }
          failures++;
          setState(old=>({...old,connection:"reconnecting",error:"connection"}));
        }
        await pause(Math.min(5000,1000*Math.max(failures,1)));
      }
    };
    void run();return()=>cancelled.abort();
  },[projectId,id,retry]);
  return {...state,retry:()=>setRetry(value=>value+1)};
}
