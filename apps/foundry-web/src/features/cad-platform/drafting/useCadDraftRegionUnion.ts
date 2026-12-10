import {useLayoutEffect,useRef,useState} from 'react';
import type {CadModelComponent} from '../modeling/cadModelingContracts';
import type {CadDraftRegionUnion} from './cadDraftRegionUnion';
import type {CadDraftDuplicateCommitResult} from './cadDraftDuplicateContracts';
type State={owner:string;ticket:number;loading?:boolean;pending?:boolean;candidate?:CadDraftRegionUnion;failure?:'compute'|'rejected'|'unknown'};
export function useCadDraftRegionUnion(config:{owner:string;enabled:boolean;available:boolean;components:readonly CadModelComponent[];componentCount:number;commit:(guard:()=>boolean)=>Promise<CadDraftDuplicateCommitResult>}){
 const latest=useRef(config);latest.current=config;const [state,setState]=useState<State>(),active=useRef<State>(),generation=useRef(0),alive=useRef(true);
 const write=(value:State|undefined)=>{active.current=value;setState(value);};
 const current=(value:State)=>alive.current&&latest.current.enabled&&latest.current.owner===value.owner&&generation.current===value.ticket;
 function cancel(){generation.current++;write(undefined);}
 useLayoutEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;};},[]);
 useLayoutEffect(()=>{if(active.current&&!current(active.current))cancel();});
 async function request(){
  const now=latest.current;if(!now.enabled||!now.available||active.current?.loading||active.current?.pending)return;
  const snapshot:State={owner:now.owner,ticket:++generation.current,loading:true},components=structuredClone(now.components);write(snapshot);
  try{const {cadDraftRegionUnion}=await import('./cadDraftRegionUnion');if(!current(snapshot))return;const candidate=cadDraftRegionUnion(components);if(current(snapshot))write({...snapshot,loading:false,candidate});}
  catch{if(current(snapshot))write({...snapshot,loading:false,failure:'compute'});}
 }
 async function confirm(){
  const snapshot=active.current,candidate=snapshot?.candidate,now=latest.current;
  if(!snapshot||!candidate||!current(snapshot)||!now.available||snapshot.pending||candidate.regions.some(region=>region.holes.length||!region.component)||now.componentCount-now.components.length+candidate.regions.length>100)return;
  write({...snapshot,pending:true,failure:undefined});
  try{const result=await now.commit(()=>current(snapshot));if(!current(snapshot))return;if(result===true||Array.isArray(result)&&result.length){cancel();return;}
   if(typeof result==='object'&&result!==null&&'outcome' in result&&result.outcome==='rejected')write({...snapshot,failure:'rejected'});else write({...snapshot,candidate:undefined,failure:'unknown'});
  }catch{if(current(snapshot))write({...snapshot,candidate:undefined,failure:'unknown'});}
 }
 return {view:state&&current(state)?state:undefined,request,confirm,cancel};
}
