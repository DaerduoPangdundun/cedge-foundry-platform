import {useLayoutEffect,useRef,useState} from 'react';
import type {CadModelComponent} from '../modeling/cadModelingContracts';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import type {CadDraftKnife,CadDraftKnifePath} from './cadDraftKnife';
import type {CadDraftDuplicateCommitResult} from './cadDraftDuplicateContracts';
import {CadDraftPathHistory} from './cadDraftPathHistory';
type State={owner:string;ticket:number;path:CadSketchPoint[];inputReset?:number;pointer?:CadSketchPoint;candidate?:CadDraftKnife;loading?:boolean;pending?:boolean;inputPending?:boolean;editing?:{index:number;original:CadSketchPoint[]};failure?:'compute'|'rejected'|'unknown'};
export type CadDraftKnifeCanvas={path:CadDraftKnifePath;pointer?:CadSketchPoint;candidate?:CadDraftKnife;busy:boolean;canConfirm:boolean;canUndoHistory:boolean;canRedoHistory:boolean;onUndoHistory:()=>void;onRedoHistory:()=>void;editingIndex?:number;onEditBegin:(index:number)=>void;onEditMove:(p:CadSketchPoint)=>void;onEditEnd:()=>void;onEditCancel:()=>void;onAdd:(p:CadSketchPoint)=>void;onMove:(p:CadSketchPoint)=>void;onStop:()=>void;onUndo:()=>void;onConfirm:()=>void;onCancel:()=>void};
export function useCadDraftKnife(config:{owner:string;enabled:boolean;available:boolean;source?:CadModelComponent;componentCount:number;commit:(path:CadDraftKnifePath,guard:()=>boolean)=>Promise<CadDraftDuplicateCommitResult>}){
 const latest=useRef(config);latest.current=config;
 const [state,setState]=useState<State>(),active=useRef<State>(),generation=useRef(0),calculation=useRef(0),alive=useRef(true);
 const history=useRef(new CadDraftPathHistory());
 const write=(value:State|undefined)=>{active.current=value;setState(value);};
 const current=(value:State)=>alive.current&&latest.current.enabled&&latest.current.owner===value.owner&&generation.current===value.ticket;
 function cancel(){if(active.current?.pending)return;if(active.current?.editing){cancelEdit();return;}generation.current++;calculation.current++;history.current.reset();write(undefined);}
 useLayoutEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;calculation.current++;history.current.reset();};},[]);
 useLayoutEffect(()=>{if(active.current&&!current(active.current)){generation.current++;calculation.current++;history.current.reset();write(undefined);}});
 function begin(){if(!latest.current.enabled||!latest.current.available||!latest.current.source||active.current)return;history.current.reset();write({owner:latest.current.owner,ticket:++generation.current,path:[]});}
 async function compute(snapshot:State){
  const source=latest.current.source,ticket=++calculation.current;if(!source||!current(snapshot))return;
  if(snapshot.path.length<2){write({...snapshot,candidate:undefined,loading:false,failure:undefined});return;}
  write({...snapshot,candidate:undefined,loading:true,failure:undefined});
  try{const {cadDraftKnife}=await import('./cadDraftKnife');if(!current(snapshot)||ticket!==calculation.current)return;const candidate=cadDraftKnife(structuredClone(source),snapshot.path);if(current(snapshot)&&ticket===calculation.current)write({...active.current!,candidate,loading:false,failure:undefined});}
  catch{if(current(snapshot)&&ticket===calculation.current)write({...active.current!,candidate:undefined,loading:false,failure:'compute'});}
 }
 function add(point:CadSketchPoint){
  const value=active.current;if(!value||!current(value)||value.pending||value.editing||!latest.current.available||value.path.length>=32||point.length!==2||point.some(v=>!Number.isFinite(v)||Math.abs(v)>100000))return;
  const last=value.path.at(-1);if(last&&Math.hypot(last[0]-point[0],last[1]-point[1])<.001)return;
  const path=[...value.path,[...point] as CadSketchPoint];history.current.push(path);void compute({...value,path,pointer:undefined,inputPending:false});
 }
 const validPoint=(point:CadSketchPoint)=>point.length===2&&point.every(v=>Number.isFinite(v)&&Math.abs(v)<=100000);
 function setInputPending(inputPending:boolean){const value=active.current;if(value&&current(value)&&!value.pending&&!value.editing&&value.inputPending!==inputPending)write({...value,inputPending});}
 function update(index:number,point:CadSketchPoint){const value=active.current;if(!value||!current(value)||value.pending||value.editing||!latest.current.available||!Number.isInteger(index)||!value.path[index]||!validPoint(point))return;const path=value.path.map((p,i)=>i===index?[...point] as CadSketchPoint:[...p] as CadSketchPoint);history.current.push(path);void compute({...value,path,pointer:undefined,inputPending:false});}
 function beginEdit(index:number){const value=active.current;if(!value||!current(value)||value.pending||value.editing||!latest.current.available||!Number.isInteger(index)||!value.path[index])return;calculation.current++;write({...value,editing:{index,original:value.path.map(p=>[...p])},candidate:undefined,loading:false,failure:undefined,pointer:undefined,inputPending:false});}
 function moveEdit(point:CadSketchPoint){const value=active.current;if(value?.editing&&current(value)&&!value.pending&&latest.current.available&&validPoint(point))write({...value,path:value.path.map((p,i)=>i===value.editing!.index?[...point]:p)});}
 function endEdit(){const value=active.current;if(value?.editing&&current(value)&&!value.pending){history.current.push(value.path);void compute({...value,editing:undefined});}}
 function cancelEdit(){const value=active.current;if(value?.editing&&current(value)&&!value.pending)void compute({...value,path:value.editing.original,editing:undefined});}
 function move(point:CadSketchPoint){const value=active.current;if(value&&current(value)&&!value.pending&&!value.editing&&validPoint(point))write({...value,pointer:[...point]});}
 function stop(){const value=active.current;if(value?.editing){cancelEdit();return;}if(value&&current(value)&&!value.pending)write({...value,pointer:undefined});}
 function undo(){const value=active.current;if(value?.editing){cancelEdit();return;}if(value&&current(value)&&!value.pending&&latest.current.available&&value.path.length){const path=value.path.slice(0,-1);history.current.push(path);void compute({...value,path,pointer:undefined,inputPending:false,inputReset:(value.inputReset??0)+1});}}
 function navigate(redo:boolean){const value=active.current;if(!value||!current(value)||value.pending||!latest.current.available)return;if(value.editing){if(!redo)cancelEdit();return;}const path=redo?history.current.redo():history.current.undo();if(path)void compute({...value,path,editing:undefined,pointer:undefined,inputPending:false,inputReset:(value.inputReset??0)+1});}
 const undoHistory=()=>navigate(false),redoHistory=()=>navigate(true);
 async function confirm(){
  const value=active.current,candidate=value?.candidate;if(!value||!candidate||!current(value)||value.pending||value.editing||value.inputPending||value.loading||!latest.current.available||latest.current.componentCount+candidate.regions.length-1>100)return;
  write({...value,pending:true,failure:undefined});
  try{const result=await latest.current.commit(candidate.path,()=>current(value));if(!current(value))return;
   if(result===true||Array.isArray(result)&&result.length){generation.current++;calculation.current++;history.current.reset();write(undefined);return;}
   if(typeof result==='object'&&result!==null&&'outcome' in result&&result.outcome==='rejected')write({...value,failure:'rejected'});else write({...value,candidate:undefined,failure:'unknown'});
  }catch{if(current(value))write({...value,candidate:undefined,failure:'unknown'});}
 }
 const view=state&&current(state)?state:undefined;
 const canConfirm=!!view?.candidate&&!view.pending&&!view.editing&&!view.inputPending&&!view.loading&&config.available&&config.componentCount+view.candidate.regions.length-1<=100;
 const canUndoHistory=!!view&&!view.pending&&config.available&&(!!view.editing||history.current.canUndo),canRedoHistory=!!view&&!view.pending&&!view.editing&&config.available&&history.current.canRedo;
 return {view,begin,add,update,setInputPending,undo,undoHistory,redoHistory,cancel,confirm,canvas:view?{path:view.path,pointer:view.pointer,candidate:view.inputPending?undefined:view.candidate,busy:!!view.pending||!config.available,canConfirm,canUndoHistory,canRedoHistory,onUndoHistory:undoHistory,onRedoHistory:redoHistory,editingIndex:view.editing?.index,onEditBegin:beginEdit,onEditMove:moveEdit,onEditEnd:endEdit,onEditCancel:cancelEdit,onAdd:add,onMove:move,onStop:stop,onUndo:undo,onConfirm:()=>void confirm(),onCancel:cancel} satisfies CadDraftKnifeCanvas:undefined};
}
