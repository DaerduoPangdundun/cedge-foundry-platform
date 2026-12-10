import * as THREE from 'three';
import {createCadViewportDisplayBundle} from './cadViewportDisplayBundle';
import type {CadViewportModel} from './cadViewportDisplayModel';
import type {CadViewportQueryOptions} from './cadViewportQueryWork';
import {cadDefaultBounds} from './cadViewportCamera';
import type {CadViewportLightUniforms} from './cadViewportLightLinkShader';
export {cadMeshGeometry} from './cadViewportMeshGeometry';
export {cadDisposeGroup} from './cadViewportResources';
export type {CadViewportModel} from './cadViewportDisplayModel';
export type {CadViewportTarget} from './cadViewportDisplayBundle';

type Bundle=ReturnType<typeof createCadViewportDisplayBundle>;
const presentationKeys=['setHidden','setLocalIds','select','selectFaces','wire','meshEdges','surfaceStyle','previewTransform','previewTransforms','previewObjectTransforms','allIds','bounds','visibleBounds','selectedBounds','selectedOrbitCenter'] as const;
export type CadViewportPreparedPresentation=Pick<Bundle,typeof presentationKeys[number]>;
declare const preparedBrand:unique symbol;
/** Only the creating viewport can commit/dispose this detached, single-use owner. */
export interface CadViewportPreparedModel {
 readonly [preparedBrand]:true;
 readonly model:CadViewportModel|null;
 readonly presentation:CadViewportPreparedPresentation;
}
const delegatedKeys=['select','selectFaces','setLocalIds','allIds','localIds','isolate','setHidden','wire','meshEdges','surfaceStyle','displayRevision','bounds','visibleBounds','clippingBounds','selectedBounds','selectedOrbitCenter','meshTargets','renderTargets','depthTargets','borrowDuplicateParts','availableIds','boxIds','boxIdsAsync','pickAsync','pickSurfaceAsync','pickLines','pickPoints','targets','selected','isolated','selectedIds','previewTransform','previewTransforms','previewObjectTransforms','visibleIds'] as const;
type Delegated=Pick<Bundle,typeof delegatedKeys[number]>;

/** Transaction facade. A candidate never mutates or cancels the committed owner. */
export function createCadViewportMeshes(scene:THREE.Scene, lightUniforms?:CadViewportLightUniforms, floatTextureLinear=false){
 const newBundle=()=>createCadViewportDisplayBundle(lightUniforms,floatTextureLinear);
 let current=newBundle(),committedModel:CadViewportModel|null=null,generation=0,disposed=false,publishing=false,disposePending=false,finalized=false,physicalDisposedComplete=false;
 current.attach(scene)();
 const retirementErrors:unknown[]=[],lifetime=new AbortController();
 type Record={bundle:Bundle;model:CadViewportModel|null;state:'ready'|'committed'|'disposed';assertCurrent:()=>void};
 const records=new WeakMap<CadViewportPreparedModel,Record>(),ready=new Set<CadViewportPreparedModel>();
 const assertLive=()=>{if(disposed)throw Error('CAD viewport display owner is disposed.');};
 const assertPublication=()=>{assertLive();if(publishing)throw Error('CAD model publication cannot be reentered.');};
 const retire=(bundle:Bundle)=>{try{bundle.dispose();}catch(cause){retirementErrors.push(cause);}retirementErrors.push(...bundle.takeRetirementErrors());};
 const makePrepared=(bundle:Bundle,model:CadViewportModel|null,assertCurrent:()=>void=()=>{}):CadViewportPreparedModel=>{
  const record:Record={bundle,model,state:'ready',assertCurrent};
  const presentation=Object.fromEntries(presentationKeys.map(key=>[key,(...args:unknown[])=>{assertLive();if(record.state!=='ready')throw Error('CAD prepared model is no longer available.');try{record.assertCurrent();return Reflect.apply(bundle[key],bundle,args);}catch(cause){disposePrepared(prepared);throw cause;}}])) as CadViewportPreparedPresentation;
  const prepared=Object.freeze({model,presentation:Object.freeze(presentation)}) as CadViewportPreparedModel;records.set(prepared,record);ready.add(prepared);return prepared;
 };
 const lookup=(prepared:CadViewportPreparedModel)=>{const record=records.get(prepared);if(!record)throw Error('CAD prepared model belongs to another viewport.');return record;};
 const disposePrepared=(prepared:CadViewportPreparedModel)=>{const record=lookup(prepared);if(record.state!=='ready')return;record.state='disposed';ready.delete(prepared);retire(record.bundle);};
 const commitModel=(prepared:CadViewportPreparedModel):boolean=>{
  assertPublication();const record=lookup(prepared);if(record.state!=='ready')throw Error('CAD prepared model was already consumed.');
  if(record.model===committedModel){disposePrepared(prepared);return false;}
  try{record.assertCurrent();record.bundle.assertPreparedCurrent();}catch(cause){disposePrepared(prepared);throw cause;}
  const previous=current;
  // No listeners run inside attach's pure root swap. Every external callback
  // below sees the new committed owner; nested publication is explicitly denied.
  let notify:()=>void;
  try{record.bundle.assertPreparedCurrent();notify=record.bundle.attach(scene,previous.roots());}catch(cause){disposePrepared(prepared);throw cause;}
  record.state='committed';ready.delete(prepared);current=record.bundle;committedModel=record.model;generation++;
  publishing=true;
  try{try{notify();}catch(cause){retirementErrors.push(cause);}retirementErrors.push(...current.takeRetirementErrors());retire(previous);}
  finally{publishing=false;if(disposePending)finishDispose();}
  return true;
 };
 const finishDispose=()=>{if(finalized)return;finalized=true;try{for(const prepared of ready)disposePrepared(prepared);retire(current);}finally{committedModel=null;physicalDisposedComplete=true;}};
 const prepareModel=(model:CadViewportModel|null):CadViewportPreparedModel=>{assertLive();const candidate=newBundle();try{candidate.setModel(model);candidate.assertPreparedCurrent();return makePrepared(candidate,model);}catch(cause){retire(candidate);throw cause;}};
 // Fully retired owners preserve legacy empty reads without touching the old
 // bundle. During deferred physical retirement all reads still fail closed.
 const emptyReads:{[K in typeof delegatedKeys[number]]?:(...args:unknown[])=>unknown}={
  allIds:()=>[],localIds:()=>null,bounds:cadDefaultBounds,visibleBounds:()=>null,clippingBounds:cadDefaultBounds,selectedBounds:()=>null,selectedOrbitCenter:()=>null,
  meshTargets:()=>[],renderTargets:()=>[],depthTargets:()=>[],borrowDuplicateParts:()=>[],availableIds:()=>[],boxIds:()=>[],boxIdsAsync:()=>Promise.resolve([]),pickAsync:()=>Promise.resolve(undefined),pickSurfaceAsync:()=>Promise.resolve(undefined),
  pickLines:()=>undefined,pickPoints:()=>undefined,targets:()=>[],selected:()=>'',isolated:()=>'',selectedIds:()=>[],visibleIds:()=>[],
 };
 const delegated=Object.fromEntries(delegatedKeys.map(key=>[key,(...args:unknown[])=>{
  if(key==='boxIdsAsync'||key==='pickAsync'||key==='pickSurfaceAsync'){const options=args[key==='pickAsync'?3:2] as CadViewportQueryOptions|undefined;if(options?.signal?.aborted)return Promise.reject(options.signal.reason);}
  if(key==='depthTargets'&&disposed)return [];
  const empty=emptyReads[key];if(physicalDisposedComplete&&empty)return empty(...args);
  assertLive();return Reflect.apply(current[key],current,args);
 }])) as Delegated;
 return {
  ...delegated,
  prepareModel,
  setModel(model:CadViewportModel|null){assertPublication();if(model===committedModel)return false;return commitModel(prepareModel(model));},
  async prepareModelAsync(model:CadViewportModel|null,options:CadViewportQueryOptions={}):Promise<CadViewportPreparedModel>{
   if(options.signal?.aborted)throw options.signal.reason;assertLive();const candidate=newBundle(),controller=new AbortController(),signals=[options.signal,lifetime.signal];
   const aborted=()=>{const source=signals.find(signal=>signal?.aborted);if(source)controller.abort(source.reason);};
   for(const signal of signals)signal?.addEventListener('abort',aborted,{once:true});aborted();
   const nested={...options,signal:controller.signal,assertCurrent:()=>{if(controller.signal.aborted)throw controller.signal.reason;assertLive();options.assertCurrent?.();}};
   try{await candidate.buildModelAsync(model,nested);nested.assertCurrent();return makePrepared(candidate,model,()=>{if(options.signal?.aborted)throw options.signal.reason;options.assertCurrent?.();});}catch(cause){retire(candidate);throw cause;}
   finally{for(const signal of signals)signal?.removeEventListener('abort',aborted);}
  },
  commitModel,
  disposePrepared,
  getCommittedModel:()=>disposed?null:committedModel,
  isDisposed:()=>disposed,
  getCommittedGeneration:()=>generation,
  takeRetirementErrors:()=>[...retirementErrors.splice(0),...current.takeRetirementErrors()],
  dispose(){if(disposed)return;disposed=true;lifetime.abort();if(publishing){disposePending=true;return;}finishDispose();},
 };
}
