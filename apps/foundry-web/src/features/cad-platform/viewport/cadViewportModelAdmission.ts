import type {CadViewportQueryOptions,CadViewportQueryProgress} from './cadViewportQueryWork';

export interface CadViewportAdmissionState {
 state:'empty'|'preparing'|'committed'|'failed'|'cancelled';
 started:number;
 settled:number;
 request:number;
 generation:number;
 progress?:CadViewportQueryProgress;
}
const aborted=()=>new DOMException('3D display preparation was cancelled.','AbortError');
/** Request identity is distinct from model identity. An obsolete candidate can
 * release itself, but can never clear a later request or accepted display. */
export function createCadViewportModelAdmission<Model,Prepared>(port:{
 read:()=>{model:Model|null;owner:string|undefined};
 prepare:(model:Model,options:CadViewportQueryOptions)=>Prepared|Promise<Prepared>;
 configure:(prepared:Prepared)=>void;
 commit:(prepared:Prepared)=>boolean;
 discard:(prepared:Prepared)=>void;
 clear:()=>boolean;
 committed:(model:Model|null,previous:Model|null,ownerChanged:boolean)=>void;
 intent?:()=>void;
 error:(cause:unknown)=>void;
 cleanupError?:(cause:unknown)=>void;
 status?:(state:CadViewportAdmissionState)=>void;
}){
 type Work={model:Model;owner:string|undefined;id:number;controller:AbortController};
 let accepted:Model|null=null,owner=port.read().owner,pending:Work|null=null,disposed=false;
 let stopped:{model:Model;owner:string|undefined}|null=null;
 let state:CadViewportAdmissionState={state:'empty',started:0,settled:0,request:0,generation:0};
 const notify=()=>{if(!disposed)port.status?.({...state});};
 const report=(cause:unknown)=>{if(!disposed)port.error(cause);};
 const announce=(model:Model|null,previous:Model|null,ownerChanged:boolean)=>{try{port.committed(model,previous,ownerChanged);}catch(cause){report(cause);}};
 const discard=(prepared:Prepared)=>{try{port.discard(prepared);}catch(cause){port.cleanupError?.(cause);}};
 const isCurrent=(work:Work)=>{const next=port.read();return !disposed&&pending===work&&!work.controller.signal.aborted&&next.model===work.model&&next.owner===work.owner;};
 const stop=()=>{const work=pending;pending=null;work?.controller.abort(aborted());};
 const complete=(work:Work,prepared:Prepared)=>{
  let consumed=false;
  try{
   if(!isCurrent(work))return;
   port.configure(prepared);if(!isCurrent(work))return;
   const previous=accepted,changed=port.commit(prepared);consumed=true;
   if(disposed)return;
   accepted=work.model;if(changed)state.generation++;
   if(pending===work)pending=null;
   stopped=null;state={...state,state:'committed',request:work.id,progress:undefined};
   // Publication already succeeded. A notification error must not discard the
   // live owner or misreport its model as a failed construction.
   announce(accepted,previous,false);
  }finally{if(!consumed)discard(prepared);}
 };
 const failed=(work:Work,cause:unknown)=>{
  if(!isCurrent(work))return;
  pending=null;stopped={model:work.model,owner:work.owner};state={...state,state:'failed',request:work.id,progress:undefined};report(cause);
 };
 const settled=()=>{state.settled++;notify();};
 const update=(force=false)=>{
  if(disposed)return;
  const next=port.read();
  if(next.owner!==owner){
   stop();port.intent?.();const previous=accepted;owner=next.owner;accepted=null;stopped=null;
   if(port.clear())state.generation++;state={...state,state:'empty',progress:undefined};announce(null,previous,true);
  }
  if(next.model===accepted){stop();stopped=null;state={...state,state:accepted!==null?'committed':'empty',progress:undefined};notify();return;}
  if(next.model===null){
   stop();port.intent?.();const previous=accepted;if(port.clear())state.generation++;accepted=null;stopped=null;state={...state,state:'empty',progress:undefined};announce(null,previous,false);notify();return;
  }
  if(pending?.model===next.model&&pending.owner===next.owner)return;
  if(!force&&stopped?.model===next.model&&stopped.owner===next.owner)return;
  stop();port.intent?.();stopped=null;
  const work:Work={model:next.model,owner:next.owner,id:++state.started,controller:new AbortController()};pending=work;state={...state,state:'preparing',request:work.id,progress:undefined};notify();
  const options:CadViewportQueryOptions={signal:work.controller.signal,assertCurrent:()=>{if(!isCurrent(work))throw work.controller.signal.aborted?work.controller.signal.reason:aborted();},onProgress:progress=>{if(isCurrent(work)){state={...state,progress};notify();}}};
  try{
   const result=port.prepare(work.model,options);
   if(result&&typeof (result as Promise<Prepared>).then==='function'){
    Promise.resolve(result).then(prepared=>complete(work,prepared)).catch(cause=>failed(work,cause)).finally(settled);
   }else{
    try{complete(work,result as Prepared);}catch(cause){failed(work,cause);}finally{settled();}
   }
  }catch(cause){failed(work,cause);settled();}
 };
 return {
  update:()=>update(),
  retry:()=>update(true),
  model:()=>accepted,
  active:()=>pending!==null,
  state:()=>({...state}),
  cancel(){if(!pending)return;stopped={model:pending.model,owner:pending.owner};stop();state={...state,state:'cancelled',progress:undefined};notify();},
  validate(){
   const next=port.read();
   if(next.owner!==owner||pending&&!isCurrent(pending)||!pending&&next.model!==accepted&&!(stopped?.model===next.model&&stopped.owner===next.owner))update();
  },
  dispose(){if(disposed)return;disposed=true;stop();},
 };
}
