import type {CadDraftDuplicateCommitResult} from './cadDraftDuplicateContracts';
import {useLayoutEffect,useRef,useState} from 'react';
import type {CadModelComponent} from '../modeling/cadModelingContracts';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftEditModalText,cadDraftParseModalValue} from './cadDraftModalInput';
import {cadDraftTransformMatrix,cadDraftTransformStep} from './cadDraftTransform';

export type CadDraftDuplicatePlan={sourceIds:readonly string[];copies:readonly CadModelComponent[]};
export type CadDraftDuplicateSnapshot={
 projectId:string|null;components:readonly CadModelComponent[];names:Readonly<Record<string,string>>;
 selectedIds:readonly string[];tool:string;canEdit:boolean;busy:boolean;sourceBound:boolean;
 historyContext?:{scopeId:string;entryId:string|null;navigationVersion:number;ready:boolean};
};
export type {CadDraftDuplicateCommitResult} from './cadDraftDuplicateContracts';
export type CadDraftDuplicateOptions<Plan extends CadDraftDuplicatePlan>={
 snapshot:CadDraftDuplicateSnapshot;gridStep:number;zoom?:number;
 preparePlan:()=>Plan|null;translatePlan:(plan:Plan,delta:CadSketchPoint)=>readonly CadModelComponent[]|null;
 commit:(plan:Plan,delta:CadSketchPoint,publishGuard:()=>boolean)=>Promise<CadDraftDuplicateCommitResult>;
 canBeginIdle?:()=>boolean;runAccepted?:(action:()=>Promise<CadDraftDuplicateCommitResult>)=>Promise<CadDraftDuplicateCommitResult>;focus?:()=>void;
};
type State<Plan>={plan:Plan;bound:CadDraftDuplicateSnapshot;axis:'x'|'y'|null;value:string;delta:CadSketchPoint;
 candidates:readonly CadModelComponent[]|null;pointer:CadSketchPoint;offset:CadSketchPoint;error:'coordinate'|'native'|'unsupported'|null;pending:boolean;snap:boolean};
const full=(s:CadDraftDuplicateSnapshot)=>JSON.stringify([s.projectId,s.components,s.names,s.selectedIds,s.tool,s.sourceBound,s.historyContext?[s.historyContext.scopeId,s.historyContext.entryId,s.historyContext.navigationVersion]:null]);
const scope=(s:CadDraftDuplicateSnapshot)=>JSON.stringify([s.projectId,s.tool,s.sourceBound,s.historyContext?.scopeId]);
/** Object-mode duplicate preview. The injected commit owns native-before-history publication.
 * Its publishGuard must be checked immediately before publishing the native result. */
export function useCadDraftDuplicate<Plan extends CadDraftDuplicatePlan>(options:CadDraftDuplicateOptions<Plan>){
 const latest=useRef(options);latest.current=options;
 const activeRef=useRef<State<Plan>|null>(null),generation=useRef(0),alive=useRef(true);
 const [state,setState]=useState<State<Plan>|null>(null);
 function write(next:State<Plan>|null){activeRef.current=next;setState(next);}
 function abort(){generation.current++;write(null);}
 function authorized(active:State<Plan>,exact=true){const now=latest.current.snapshot;return alive.current&&now.canEdit&&!now.sourceBound&&scope(now)===scope(active.bound)&&(!exact||full(now)===full(active.bound));}
 useLayoutEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;activeRef.current=null;};},[]);
 // Do not mistake the native owner's accepted-props publication for an external edit.
 // During flight the commit guard enforces full identity, while scope/access always invalidate.
 useLayoutEffect(()=>{const active=activeRef.current;if(active&&(!authorized(active,!active.pending)||!active.pending&&options.snapshot.busy))abort();});
 function recalculate(next:State<Plan>){
  const parsed=cadDraftParseModalValue(next.value,'length');
  if(parsed.kind!=='empty'&&parsed.kind!=='valid'){write({...next,candidates:null,error:'coordinate'});return;}
  try{
   const matrix=cadDraftTransformMatrix('translate',{start:[0,0],current:next.offset,pivot:[0,0],zoom:latest.current.zoom??1,axis:next.axis,numeric:parsed.kind==='valid'?parsed.value:undefined,snap:next.snap,gridStep:latest.current.gridStep});
   const delta:CadSketchPoint=[matrix.elements[12]!,matrix.elements[13]!];
   if(!delta.every(Number.isFinite))throw Error('invalid delta');
   const candidates=latest.current.translatePlan(next.plan,delta);if(!candidates?.length)throw Error('unsupported translation');
   write({...next,delta,candidates,error:null});
  }catch{write({...next,candidates:null,error:'unsupported'});}
 }
 function canInput(active:State<Plan>|null):active is State<Plan>{return !!active&&!active.pending&&!latest.current.snapshot.busy&&(!latest.current.snapshot.historyContext||latest.current.snapshot.historyContext!.ready)&&authorized(active);}
 function begin(pointer:CadSketchPoint=[0,0]){
  const now=latest.current.snapshot;
  if(activeRef.current||!now.canEdit||now.busy||now.sourceBound||now.tool==='vertex'||now.tool==='measure'||!now.selectedIds.length||now.historyContext&&!now.historyContext.ready||latest.current.canBeginIdle?.()===false)return false;
  const plan=latest.current.preparePlan();if(!plan||!plan.copies.length||plan.sourceIds.length!==now.selectedIds.length||!plan.sourceIds.every(id=>now.selectedIds.includes(id)))return false;
  generation.current++;recalculate({plan,bound:structuredClone(now),axis:null,value:'',delta:[0,0],candidates:null,pointer:[...pointer],offset:[0,0],error:null,pending:false,snap:false});latest.current.focus?.();return true;
 }
 function updateLiteral(value:string){const active=activeRef.current;if(canInput(active))recalculate({...active,value});}
 function pointerMove(point:CadSketchPoint,modifiers:{shiftKey?:boolean;ctrlKey?:boolean}={}){
  const active=activeRef.current;if(!canInput(active)||!point.every(Number.isFinite))return;
  const step=cadDraftTransformStep('translate',{start:active.pointer,previous:active.pointer,current:point,pivot:[0,0],zoom:latest.current.zoom??1,fine:!!modifiers.shiftKey,offset:active.offset,value:0});
  recalculate({...active,pointer:[...point],offset:step.offset,snap:!!modifiers.ctrlKey});
 }
 async function submit(zero:boolean){
  const active=activeRef.current;if(!canInput(active)||!zero&&!active.candidates)return false;
  const ticket=generation.current,delta:CadSketchPoint=zero?[0,0]:[...active.delta];
  let submitted={...active,pending:true};
  if(zero){
   try{const candidates=latest.current.translatePlan(active.plan,[0,0]);if(!candidates?.length)return false;submitted={...submitted,value:'',axis:null,offset:[0,0],delta:[0,0],snap:false,candidates,error:null};}catch{return false;}
  }
  write(submitted);
  const publishGuard=()=>{try{return generation.current===ticket&&activeRef.current?.plan===active.plan&&authorized(active);}catch{return false;}};
  try{
   const action=()=>latest.current.commit(active.plan,delta,publishGuard);
   const outcome=await(latest.current.runAccepted?latest.current.runAccepted(action):action());
   const accepted=outcome===true||Array.isArray(outcome)&&outcome.length>0;
   if(ticket!==generation.current||!alive.current)return false;
   if(accepted){write(null);latest.current.focus?.();return true;}
   if(typeof outcome==='object'&&outcome!==null&&'outcome' in outcome&&outcome.outcome==='rejected'&&authorized(active))write({...submitted,pending:false,error:'native'});else abort();
  }catch{if(ticket===generation.current&&alive.current)abort();}
  return false;
 }
 function keyDown(event:{key:string;ctrlKey?:boolean;metaKey?:boolean;altKey?:boolean;shiftKey?:boolean;preventDefault:()=>void;stopPropagation:()=>void}){
  const active=activeRef.current;if(!active)return false;event.preventDefault();event.stopPropagation();
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){if(!active.pending)abort();return true;}
  if(!canInput(active))return true;
  if(event.key==='Escape'){void submit(true);return true;}if(event.key==='Enter'){void submit(false);return true;}
  if(event.key==='Control'){recalculate({...active,snap:!!event.ctrlKey});return true;}
  if(event.ctrlKey||event.metaKey||event.altKey)return true;
  if(['x','y'].includes(event.key.toLowerCase())){const axis=event.key.toLowerCase() as 'x'|'y';recalculate({...active,axis:active.axis===axis?null:axis});return true;}
  const value=cadDraftEditModalText(active.value,event.key);if(value!==null)recalculate({...active,value});return true;
 }
 function keyUp(event:{key:string;ctrlKey?:boolean;preventDefault:()=>void;stopPropagation:()=>void}){
  const active=activeRef.current;if(!active||event.key!=='Control')return false;event.preventDefault();event.stopPropagation();if(canInput(active))recalculate({...active,snap:!!event.ctrlKey});return true;
 }
 return {active:!!state,plan:state?.plan,candidates:state?.candidates??null,delta:state?.delta??[0,0] as CadSketchPoint,
 axis:state?.axis??null,value:state?.value??'',error:state?.error??null,pending:state?.pending??false,
 canFinish:!!state?.candidates&&!state.pending&&!options.snapshot.busy&&(!options.snapshot.historyContext||options.snapshot.historyContext.ready),begin,updateLiteral,pointerMove,keyDown,keyUp,
 confirm:()=>submit(false),cancelTranslation:()=>submit(true),abort};
}
