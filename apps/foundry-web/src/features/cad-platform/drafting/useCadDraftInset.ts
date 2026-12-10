import {useLayoutEffect,useRef,useState} from 'react';
import type {CadModelComponent} from '../modeling/cadModelingContracts';
import type {CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftParseModalValue,cadDraftEditModalText} from './cadDraftModalInput';
import {cadDraftPath} from './cadDraftGeometry';
import {cadDraftInset,cadDraftInsetNormal,cadDraftCanInset} from './cadDraftInset';
type State={owner:string;ticket:number;source:CadModelComponent;normal:CadSketchPoint;radial?:{center:CadSketchPoint};raw:CadSketchPoint;distance:number;applied:number;value:string;candidate?:CadModelComponent;error?:'geometry'|'native';pending?:boolean};
export function useCadDraftInset(config:{owner:string;source?:CadModelComponent;enabled:boolean;available:boolean;gridStep:number;canBegin:()=>boolean;onPreview:(candidate:CadModelComponent|null)=>void;commit:(candidate:CadModelComponent,guard:()=>boolean)=>Promise<boolean>}){
 const latest=useRef(config);latest.current=config;
 const [state,setState]=useState<State>(),active=useRef<State>(),generation=useRef(0),alive=useRef(true);
 const current=(s:State)=>alive.current&&latest.current.enabled&&latest.current.owner===s.owner&&generation.current===s.ticket;
 const write=(s:State|undefined)=>{active.current=s;setState(s);};
 useLayoutEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;};},[]);
 useLayoutEffect(()=>{if(active.current&&!current(active.current)){generation.current++;write(undefined);}});
 const view=state&&current(state)?state:undefined;
 useLayoutEffect(()=>{config.onPreview(view?.candidate??null);},[view?.candidate,!!view]);
 function clear(){generation.current++;write(undefined);latest.current.onPreview(null);}
 function begin(start?:CadSketchPoint){const c=latest.current,source=c.source;if(active.current||!c.enabled||!c.available||!c.canBegin()||!source||!cadDraftCanInset(source))return;const path=cadDraftPath(source)!,p=start??(path.circle?[path.circle.center[0]+path.circle.radius,path.circle.center[1]] as CadSketchPoint:path.outline[0]!);try{const radial=path.circle&&Math.hypot(p[0]-path.circle.center[0],p[1]-path.circle.center[1])>1e-9?{center:[...path.circle.center] as CadSketchPoint}:undefined;write({owner:c.owner,ticket:++generation.current,source:structuredClone(source),normal:path.circle&&!radial?[-1,0]:cadDraftInsetNormal(source,p),radial,raw:[...p],distance:0,applied:0,value:''});}catch{return;}}
 function update(s:State,snap=false){
  const literal=s.value.trim()?cadDraftParseModalValue(s.value,'length'):undefined,step=latest.current.gridStep;
  const distance=literal?literal.kind==='valid'?literal.value:NaN:snap&&Number.isFinite(step)&&step>0?Math.round(s.distance/step)*step:s.distance;
  try{const candidate=cadDraftInset(s.source,distance);write({...s,applied:distance,candidate,error:undefined});}catch{write({...s,applied:distance,candidate:undefined,error:distance===0&&!s.value.trim()?undefined:'geometry'});}
 }
 function setValue(value:string){const s=active.current;if(s&&current(s)&&!s.pending&&latest.current.available)update({...s,value});}
 function move(point:CadSketchPoint,fine:boolean,snap:boolean){const s=active.current;if(!s||!current(s)||s.pending||!latest.current.available||!point.every(Number.isFinite))return;let delta=(point[0]-s.raw[0])*s.normal[0]+(point[1]-s.raw[1])*s.normal[1];if(s.radial){delta=Math.hypot(s.raw[0]-s.radial.center[0],s.raw[1]-s.radial.center[1])-Math.hypot(point[0]-s.radial.center[0],point[1]-s.radial.center[1]);const roundoff=Number.EPSILON*32*Math.max(1,...s.raw.map(Math.abs),...point.map(Math.abs),...s.radial.center.map(Math.abs));if(Math.abs(delta)<=roundoff)delta=0;}const distance=s.distance+delta*(fine?.1:1);update({...s,raw:[...point],distance},snap);}
 function cancel(){if(!active.current?.pending)clear();}
 async function confirm(){const s=active.current;if(!s?.candidate||!current(s)||s.pending||!latest.current.available)return;write({...s,pending:true});try{const accepted=await latest.current.commit(structuredClone(s.candidate),()=>current(s));if(!current(s))return;if(accepted)clear();else write({...s,error:'native',pending:false});}catch{if(current(s))write({...s,error:'native',pending:false});}}
 function key(key:string){const s=active.current;if(!s||!current(s)||s.pending)return;if(key==='Escape'){cancel();return;}if(key==='Enter'||key===' '){void confirm();return;}const value=cadDraftEditModalText(s.value,key);if(value!==null)setValue(value);}
 return {view,begin,move,setValue,key,cancel,confirm,canConfirm:!!view?.candidate&&!view.pending&&config.available};
}
