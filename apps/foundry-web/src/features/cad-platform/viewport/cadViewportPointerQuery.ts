export interface CadViewportPointerDiagnostic {
 readonly request:number;readonly kind:'start'|'cancel'|'complete';readonly at:number;readonly elapsedMs:number;
 readonly reason?:string;readonly contextIndices?:readonly number[];readonly rectIndices?:readonly number[];
}
/** Owns one pending pointer intent. Geometry and committed selection remain caller-owned. */
export function createCadViewportPointerQuery<T>(port: {
  canvas: HTMLCanvasElement;
  context: () => readonly unknown[];
  error?: (cause: unknown) => void;
  diagnostic?:(event:CadViewportPointerDiagnostic)=>void;
}) {
  type Pending = {
    controller: AbortController;
    request:number;started:number;
    context: readonly unknown[];
    rect: readonly number[];
    cursor: string;
    priority: string;
    busy: string | null;
  };
  let pending: Pending | null = null, disposed = false,sequence=0;
  const {canvas} = port;
  const rectangle = () => {const r=canvas.getBoundingClientRect();return [r.left,r.top,r.width,r.height];};
  const same = (a:readonly unknown[],b:readonly unknown[]) => a.length===b.length&&a.every((value,index)=>Object.is(value,b[index]));
  const mismatch=(work:Pending):{reason:string;contextIndices?:number[];rectIndices?:number[]}|undefined=>{
    const current=port.context();
    if(!same(work.context,current)){const contextIndices:number[]=[];if(port.diagnostic)for(let i=0;i<Math.max(work.context.length,current.length);i++)if(!Object.is(work.context[i],current[i]))contextIndices.push(i);return {reason:'context-change',contextIndices};}
    const rect=rectangle();if(!same(work.rect,rect)){const rectIndices:number[]=[];if(port.diagnostic)for(let i=0;i<Math.max(work.rect.length,rect.length);i++)if(!Object.is(work.rect[i],rect[i]))rectIndices.push(i);return {reason:'rect-change',rectIndices};}
    return undefined;
  };
  const diagnose=(work:Pending,kind:CadViewportPointerDiagnostic['kind'],detail:{reason?:string;contextIndices?:readonly number[];rectIndices?:readonly number[]}={})=>{if(!port.diagnostic)return;const at=performance.now();try{port.diagnostic({request:work.request,kind,at,elapsedMs:Math.max(0,at-work.started),...detail});}catch{/* Diagnostics cannot change selection lifetime. */}};
  const release = (work:Pending,abort:boolean,detail:{reason?:string;contextIndices?:readonly number[];rectIndices?:readonly number[]}={}) => {
    if(pending!==work)return;
    pending=null;
    if(abort)work.controller.abort();
    diagnose(work,abort?'cancel':'complete',detail);
    canvas.removeAttribute('data-pointer-selection');
    if(canvas.getAttribute('aria-busy')==='true'){
      if(work.busy===null)canvas.removeAttribute('aria-busy');else canvas.setAttribute('aria-busy',work.busy);
    }
    if(canvas.style.getPropertyValue('cursor')==='progress'&&!canvas.style.getPropertyPriority('cursor')){
      if(work.cursor)canvas.style.setProperty('cursor',work.cursor,work.priority);else canvas.style.removeProperty('cursor');
    }
  };
  const cancel = (reason='external-clear') => {if(pending)release(pending,true,{reason});};
  const quiet = (cause:unknown) => cause instanceof Error&&[
    'AbortError','CadViewportTriangleIndexInvalidatedError','CadViewportMeshBoxQueryInvalidatedError','CadViewportMeshPickingInvalidatedError',
    'CadViewportLineIndexInvalidatedError','CadViewportPointIndexInvalidatedError','CadViewportCollectionBoxQueryInvalidatedError',
  ].includes(cause.name);
  return {
    active:()=>pending!==null,
    cancel,
    validate(){if(pending){const changed=mismatch(pending);if(changed)release(pending,true,changed);}},
    start(query:(signal:AbortSignal)=>Promise<T>,publish:(value:T)=>void){
      cancel('superseded');if(disposed)return;
      const work:Pending={controller:new AbortController(),request:++sequence,started:performance.now(),context:[...port.context()],rect:rectangle(),cursor:canvas.style.getPropertyValue('cursor'),priority:canvas.style.getPropertyPriority('cursor'),busy:canvas.getAttribute('aria-busy')};
      pending=work;canvas.style.cursor='progress';canvas.setAttribute('aria-busy','true');canvas.setAttribute('data-pointer-selection','selecting');
      diagnose(work,'start');
      const failed=(cause:unknown)=>{
        if(pending!==work||work.controller.signal.aborted)return;
        const changed=mismatch(work);if(changed){release(work,true,changed);return;}
        release(work,true,{reason:quiet(cause)?'query-invalidated-or-aborted':'query-error'});if(!quiet(cause))port.error?.(cause);
      };
      try{
        Promise.resolve(query(work.controller.signal)).then(value=>{
          if(pending!==work||work.controller.signal.aborted)return;
          const changed=mismatch(work);if(changed){release(work,true,changed);return;}
          release(work,false);publish(value);
        },failed).catch(cause=>{
          if(pending===work)failed(cause);
          else if(!work.controller.signal.aborted)port.error?.(cause);
        });
      }catch(cause){failed(cause);}
    },
    dispose(){disposed=true;cancel('dispose');},
  };
}
