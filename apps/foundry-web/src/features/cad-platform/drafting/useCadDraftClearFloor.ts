import {useLayoutEffect,useRef,useState} from 'react';
import type {CadModelComponent} from '../modeling/cadModelingContracts';
import {cadSketchClosure} from '../modeling/cadSketchGeometry';
import type {CadDraftClearFloor} from './cadDraftClearFloor';
import type {CadDraftDuplicateCommitResult} from './cadDraftDuplicateContracts';
type State={owner:string;ticket:number;loading:boolean;pending:boolean;candidate?:CadDraftClearFloor;selectedRegions?:number[];failure?:'compute'|'rejected'|'unknown'};
function selectedCandidate(state:State):CadDraftClearFloor|undefined{
 const candidate=state.candidate;if(!candidate)return;
 const regions=candidate.regions.filter((_,index)=>state.selectedRegions?.includes(index));
 if(regions.length===candidate.regions.length)return candidate;
 const areaM2=regions.reduce((total,region)=>total+cadSketchClosure(region.points).areaM2!-region.holes.reduce((sum,hole)=>sum+cadSketchClosure(hole).areaM2!,0),0);
 return {...candidate,regions,areaM2};
}
export function useCadDraftClearFloor(options:{owner:string;enabled:boolean;available:boolean;components:readonly CadModelComponent[];componentCount:number;commit:(candidate:CadDraftClearFloor,height:number,guard:()=>boolean,annotationOffset?:number)=>Promise<CadDraftDuplicateCommitResult>}){
 const latest=useRef(options);latest.current=options;
 const [state,setState]=useState<State>(),active=useRef<State|undefined>(undefined),generation=useRef(0),alive=useRef(true);
 const write=(value:State|undefined)=>{active.current=value;setState(value);};
 const authorized=(snapshot:State)=>alive.current&&latest.current.enabled&&latest.current.owner===snapshot.owner&&generation.current===snapshot.ticket;
 function cancel(){generation.current++;write(undefined);}
 useLayoutEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;active.current=undefined;};},[]);
 useLayoutEffect(()=>{if(active.current&&!authorized(active.current))cancel();});
 async function request(){
  const now=latest.current;if(!now.enabled||!now.available||active.current?.loading||active.current?.pending)return;
  const snapshot:State={owner:now.owner,ticket:++generation.current,loading:true,pending:false};write(snapshot);
  const components=structuredClone(now.components);
  try{const {cadDraftClearFloor}=await import('./cadDraftClearFloor');if(!authorized(snapshot))return;const candidate=cadDraftClearFloor(components);if(authorized(snapshot))write({...snapshot,loading:false,candidate,selectedRegions:candidate.regions.map((_,index)=>index)});}
  catch{if(authorized(snapshot))write({...snapshot,loading:false,failure:'compute'});}
 }
 function selectRegion(index:number,selected:boolean){
  const snapshot=active.current;
  if(!snapshot?.candidate||snapshot.ticket!==state?.ticket||snapshot.owner!==state.owner||!authorized(snapshot)||!latest.current.available||snapshot.loading||snapshot.pending||!Number.isInteger(index)||index<0||index>=snapshot.candidate.regions.length)return;
  const selectedRegions=new Set(snapshot.selectedRegions);if(selected)selectedRegions.add(index);else selectedRegions.delete(index);
  write({...snapshot,selectedRegions:[...selectedRegions].sort((a,b)=>a-b),failure:undefined});
 }
 async function confirm(height:number,annotationOffset?:number){
  const snapshot=active.current,now=latest.current,candidate=snapshot&&selectedCandidate(snapshot);
  if(!snapshot||!candidate||!authorized(snapshot)||!now.available||snapshot.pending||!Number.isFinite(height)||height<.001||height>100000||Math.abs(candidate.elevation-height)>100000||!candidate.regions.length||candidate.regions.some(region=>region.holes.length)||candidate.regions.length+now.componentCount>100)return;
  if(annotationOffset!==undefined&&(!Number.isFinite(annotationOffset)||annotationOffset<.001||annotationOffset>10000))return;
  write({...snapshot,pending:true,failure:undefined});
  try{
   const guard=()=>authorized(snapshot),result=await (annotationOffset===undefined?now.commit(candidate,height,guard):now.commit(candidate,height,guard,annotationOffset));if(!authorized(snapshot))return;
   if(result===true||Array.isArray(result)&&result.length){cancel();return;}
   if(typeof result==='object'&&result!==null&&'outcome' in result&&result.outcome==='rejected')write({...snapshot,pending:false,failure:'rejected'});
   else write({...snapshot,pending:false,candidate:undefined,failure:'unknown'});
  }catch{if(authorized(snapshot))write({...snapshot,pending:false,candidate:undefined,failure:'unknown'});}
 }
 return {view:state&&authorized(state)?{...state,regionOptions:state.candidate?.regions,candidate:selectedCandidate(state)}:undefined,request,cancel,confirm,selectRegion};
}
