import {useEffect,useRef,useState} from 'react';

export type CadDraftBoundaryPick={sourceId:string;onPick:(id:string)=>void;onCancel:()=>void};
export type CadDraftBoundaryPickerPanel={active:boolean;begin:()=>void;cancel:()=>void;selection?:{id:string;sequence:number};consume:(sequence:number)=>void};
type PickState={owner:string;attempt:number;active:boolean;selection?:{id:string;sequence:number}};

/** Picking is transient view state, bound to an accepted scene and one source wall.
 * Late clicks from a previous scene or picking attempt cannot select a boundary. */
export function useCadDraftBoundaryPicker(config:{owner:string;sourceId:string;eligibleIds:readonly string[];enabled:boolean;canBegin:boolean}){
 const [state,setState]=useState<PickState>(),sequence=useRef(0),latest=useRef(config);latest.current=config;
 const {owner,sourceId,enabled}=config,attempt=state?.attempt;
 useEffect(()=>{setState(previous=>!enabled||previous?.owner!==owner?undefined:previous);},[owner,enabled]);
 const active=enabled&&state?.owner===owner&&state.active===true;
 function current(){return latest.current.enabled&&latest.current.owner===owner;}
 function cancel(){if(current())setState(previous=>previous?.owner===owner&&previous.attempt===attempt?undefined:previous);}
 function pick(id:string){
  if(!current()||id===sourceId||!latest.current.eligibleIds.includes(id))return;
  setState(previous=>previous?.owner===owner&&previous.attempt===attempt&&previous.active?{...previous,active:false,selection:{id,sequence:previous.attempt}}:previous);
 }
 const panel:CadDraftBoundaryPickerPanel={active,
  begin:()=>{if(current()&&latest.current.canBegin)setState({owner,attempt:++sequence.current,active:true});},cancel,
  selection:enabled&&state?.owner===owner?state.selection:undefined,
  consume:value=>{if(current())setState(previous=>previous?.owner===owner&&previous.selection?.sequence===value?{...previous,selection:undefined}:previous);},
 };
 return {panel,canvas:active?{sourceId,onPick:pick,onCancel:cancel} satisfies CadDraftBoundaryPick:undefined};
}
