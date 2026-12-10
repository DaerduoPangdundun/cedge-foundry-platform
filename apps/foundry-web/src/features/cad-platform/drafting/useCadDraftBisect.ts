import {useLayoutEffect,useRef,useState} from 'react';
import type {CadModelComponent} from '../modeling/cadModelingContracts';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import type {CadDraftBisect,CadDraftCutLine} from './cadDraftBisect';
import type {CadDraftDuplicateCommitResult} from './cadDraftDuplicateContracts';
type State={owner:string;ticket:number;line?:CadDraftCutLine;lineSource?:'canvas'|'numeric';candidate?:CadDraftBisect;loading?:boolean;pending?:boolean;failure?:'compute'|'rejected'|'unknown'};
export type CadDraftBisectCanvas={line?:CadDraftCutLine;lineSource?:'canvas'|'numeric';candidate?:CadDraftBisect;busy:boolean;onStart:(point:CadSketchPoint)=>void;onMove:(point:CadSketchPoint)=>void;onEnd:(point:CadSketchPoint)=>void;onCancel:()=>void};
export function useCadDraftBisect(config:{owner:string;enabled:boolean;available:boolean;source?:CadModelComponent;componentCount:number;commit:(line:CadDraftCutLine,guard:()=>boolean)=>Promise<CadDraftDuplicateCommitResult>}){
 const latest=useRef(config);latest.current=config;
 const [state,setState]=useState<State>(),active=useRef<State>(),generation=useRef(0),calculation=useRef(0),alive=useRef(true);
 const write=(next:State|undefined)=>{active.current=next;setState(next);};
 const current=(value:State)=>alive.current&&latest.current.enabled&&latest.current.owner===value.owner&&generation.current===value.ticket;
 function cancel(){generation.current++;calculation.current++;write(undefined);}
 useLayoutEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;calculation.current++;};},[]);
 useLayoutEffect(()=>{if(active.current&&!current(active.current))cancel();});
 function begin(){if(!latest.current.enabled||!latest.current.available||!latest.current.source)return;calculation.current++;write({owner:latest.current.owner,ticket:++generation.current});}
 async function preview(line:CadDraftCutLine,lineSource:'canvas'|'numeric'='numeric'){
  const snapshot=active.current,source=latest.current.source;if(!snapshot||!source||!current(snapshot)||snapshot.pending)return;
  const ticket=++calculation.current;write({...snapshot,line:structuredClone(line),lineSource,candidate:undefined,loading:true,failure:undefined});
  try{const {cadDraftBisect}=await import('./cadDraftBisect');if(!current(snapshot)||ticket!==calculation.current)return;const candidate=cadDraftBisect(structuredClone(source),line);if(current(snapshot)&&ticket===calculation.current)write({...snapshot,line,lineSource,candidate});}
  catch{if(current(snapshot)&&ticket===calculation.current)write({...snapshot,line,lineSource,failure:'compute'});}
 }
 function start(point:CadSketchPoint){const value=active.current;if(value&&current(value)&&!value.pending){calculation.current++;write({...value,line:[[...point],[...point]],lineSource:'canvas',candidate:undefined,failure:undefined,loading:false});}}
 function move(point:CadSketchPoint){const value=active.current;if(value?.line&&current(value)&&!value.pending)write({...value,line:[value.line[0],[...point]],lineSource:'canvas'});}
 function end(point:CadSketchPoint){const value=active.current;if(value?.line&&current(value))void preview([value.line[0],[...point]],'canvas');}
 async function confirm(){
  const snapshot=active.current,candidate=snapshot?.candidate;if(!snapshot||!candidate||!current(snapshot)||snapshot.pending||!latest.current.available||candidate.regions.length+latest.current.componentCount-1>100)return;
  write({...snapshot,pending:true,failure:undefined});
  try{const result=await latest.current.commit(candidate.line,()=>current(snapshot));if(!current(snapshot))return;
   if(result===true||Array.isArray(result)&&result.length){cancel();return;}
   if(typeof result==='object'&&result!==null&&'outcome' in result&&result.outcome==='rejected')write({...snapshot,failure:'rejected'});
   else write({...snapshot,candidate:undefined,failure:'unknown'});
  }catch{if(current(snapshot))write({...snapshot,candidate:undefined,failure:'unknown'});}
 }
 const view=state&&current(state)?state:undefined;
 return {view,begin,preview,confirm,cancel,canvas:view?{line:view.line,candidate:view.candidate,busy:!!view.pending||!config.available,onStart:start,onMove:move,onEnd:end,onCancel:cancel} satisfies CadDraftBisectCanvas:undefined};
}
