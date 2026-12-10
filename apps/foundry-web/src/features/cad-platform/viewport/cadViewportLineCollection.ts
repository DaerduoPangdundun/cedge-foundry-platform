import {cadCaptureViewportArrayIdentity,cadCreateViewportConstructionScope,cadRunViewportConstruction,cadRunViewportConstructionAsync} from './cadViewportConstruction';
import * as THREE from 'three';
import type {CadViewportLineSegments} from './cadViewportDisplayModel';
import {cadCreateViewportLineConstruction} from './cadViewportLines';
import {cadCreateViewportLinePicker,cadPickViewportLineCandidates,type CadViewportLinePointer} from './cadViewportLinePicking';
import {cadVisitViewportLineBoxCandidatesAsync,cadVisitViewportLineBoxCandidates,cadVisitViewportLineCandidates} from './cadViewportLineIndex';
import {cadCreateViewportBoxGeometry,cadNormalizeViewportBoxRect,type CadViewportBoxRect} from './cadViewportBoxGeometry';
import {cadCreateViewportLineMarkers,CAD_VIEWPORT_LINE_MARKER_BLOCK_ENDPOINTS,type CadViewportLineMarkerSource,type CadViewportLineMarkerBatch} from './cadViewportLineMarkers';
import {cadRetireViewportConstructionGroups} from './cadViewportConstructionRetirement';

import {cadCreateViewportQueryWork,type CadViewportQueryOptions} from './cadViewportQueryWork';
import {cadCreateViewportTaskYield} from './cadViewportTaskYield';
const collectionInvalidated=()=>{const error=new Error('CAD collection changed during box selection.');error.name='CadViewportCollectionBoxQueryInvalidatedError';return error;};
const sameFilter=(a:ReadonlySet<string>|null,b:ReadonlySet<string>|null)=>{if(a===b)return true;if(a===null||b===null||a.size!==b.size)return false;for(const id of a)if(!b.has(id))return false;return true;};
export const CAD_VIEWPORT_LINE_BATCH_MIN_PARTS=64;
export const CAD_VIEWPORT_LINE_BATCH_ENDPOINTS=65_536;
interface Range {start:number;count:number;target:THREE.LineSegments;order:number}
type Filter=string|ReadonlySet<string>|null;
interface Batch {line:THREE.LineSegments;pick:THREE.LineSegments;parts:Map<string,Range>;ranges:Range[];index?:THREE.BufferAttribute;identityIndex?:boolean;active:number}

/** Render ownership is separate from exact logical identities used by selection and bounds.
 * Position/color views share their batch storage; no second endpoint copy is retained.
 * The caller validates the complete candidate and calls this owner's dispose, including detached targets.
 */
function* cadPopulateViewportLinesSteps(group:THREE.Group,parts:readonly CadViewportLineSegments[],pinMetadata=false){
 const scope=cadCreateViewportConstructionScope();let chunk=0;const pins=pinMetadata?[cadCaptureViewportArrayIdentity(()=>[parts])]:[];
 try{
 const lifetime=new AbortController();let queryState=new AbortController();
 const invalidateQueries=()=>{queryState.abort(collectionInvalidated());queryState=new AbortController();};
 const targets:THREE.LineSegments[]=[],batched=parts.length>=CAD_VIEWPORT_LINE_BATCH_MIN_PARTS;
 const markerSources:CadViewportLineMarkerSource[]=[],markerByTarget=new Map<THREE.LineSegments,{source:CadViewportLineMarkerSource;blocks:THREE.Box3[]}>();
 const logical=batched?scope.object(new THREE.Group()):group,render=scope.object(new THREE.Group()),batches:Batch[]=[];
 if(batched){
  group.add(render);
  const material=scope.material(new THREE.LineBasicMaterial({color:0xffffff,vertexColors:true,depthTest:true}));
  let first=0;
  while(first<parts.length){
   let last=first,endpointCount=0;
   // Keep whole endpoint pairs and whole source parts together. One oversized part owns a batch.
   while(last<parts.length&&(last===first||endpointCount+parts[last].vertices.length<=CAD_VIEWPORT_LINE_BATCH_ENDPOINTS)){endpointCount+=parts[last++].vertices.length;if(++chunk%1024===0)yield 1024;}
   const positions=new Float32Array(endpointCount*3),colors=new Float32Array(endpointCount*3),ranges=new Map<string,Range>(),orderedRanges:Range[]=[];
   let cursor=0;
   for(let i=first;i<last;i++){
    if(++chunk%1024===0)yield 1024;
    const part=parts[i];if(pinMetadata)pins.push(cadCaptureViewportArrayIdentity(()=>[part.vertices]));const color=new THREE.Color(part.color??0x858585),start=cursor,count=part.vertices.length;
    for(const point of part.vertices){positions.set(point,cursor*3);color.toArray(colors,cursor*3);cursor++;if(++chunk%1024===0)yield 1024;}
    const geometry=scope.geometry(new THREE.BufferGeometry());
    geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(positions.buffer,start*12,count*3),3));
    geometry.setAttribute('color',new THREE.BufferAttribute(new Float32Array(colors.buffer,start*12,count*3),3));
    const target=scope.object(new THREE.LineSegments(geometry,material));target.userData.componentId=part.id;logical.add(target);targets.push(target);
    const range={start,count,target,order:targets.length-1};ranges.set(part.id,range);orderedRanges.push(range);
   }
   const geometry=scope.geometry(new THREE.BufferGeometry());geometry.setAttribute('position',new THREE.BufferAttribute(positions,3));geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
   const line=scope.object(new THREE.LineSegments(geometry,material)),pickGeometry=scope.geometry(new THREE.BufferGeometry());pickGeometry.setAttribute('position',geometry.getAttribute('position'));const pick=scope.object(new THREE.LineSegments(pickGeometry,material));render.add(line);batches.push({line,pick,parts:ranges,ranges:orderedRanges,active:endpointCount});
   const markerBatch:CadViewportLineMarkerBatch={position:geometry.getAttribute('position')};
   for(const range of orderedRanges){const blocks:THREE.Box3[]=[],source:CadViewportLineMarkerSource={id:String(range.target.userData.componentId),batch:markerBatch,start:range.start,count:range.count,bounds:new THREE.Box3(),blocks};markerSources.push(source);markerByTarget.set(range.target,{source,blocks});if(++chunk%1024===0)yield 1024;}
   first=last;
  }
 }else for(const part of parts){if(pinMetadata)pins.push(cadCaptureViewportArrayIdentity(()=>[part.vertices]));const target=yield* cadCreateViewportLineConstruction(part);scope.geometry(target.geometry);for(const material of Array.isArray(target.material)?target.material:[target.material])scope.material(material);scope.object(target);logical.add(target);targets.push(target);if(++chunk%1024===0)yield 1024;}
 const byId=new Map<string,THREE.LineSegments>();for(const target of targets){byId.set(String(target.userData.componentId),target);if(++chunk%1024===0)yield 1024;}
 let currentFilter:ReadonlySet<string>|null=null,filterInput:Filter=null,currentPreview=false,currentPreviewId='',disposed=false,revision=0,cachedRevision=-1,cachedBounds:THREE.Box3|null=null;const cachedWorld=new THREE.Matrix4();
 const visible=(target:THREE.LineSegments)=>currentFilter===null||currentFilter.has(String(target.userData.componentId));
 const boundsPoint=new THREE.Vector3();
 for(const target of targets){const attribute=target.geometry.getAttribute('position'),marker=markerByTarget.get(target),box=marker?.source.bounds??new THREE.Box3();for(let i=0;i<attribute.count;i++){box.expandByPoint(boundsPoint.fromBufferAttribute(attribute,i));if(marker&&attribute.count>CAD_VIEWPORT_LINE_MARKER_BLOCK_ENDPOINTS){const index=Math.floor(i/CAD_VIEWPORT_LINE_MARKER_BLOCK_ENDPOINTS);if(!marker.blocks[index])marker.blocks[index]=new THREE.Box3();marker.blocks[index].expandByPoint(boundsPoint);}if(++chunk%1024===0)yield 1024;}target.geometry.boundingBox=box;if(++chunk%1024===0)yield 1024;}
 const markers=batched?cadCreateViewportLineMarkers(group,markerSources):null;
 // Hidden logical targets stay out of the per-frame scene walk. Their owner supplies parent
 // world transforms explicitly; refreshing every target is necessary only if that world changes.
 const syncWorld=()=>{
  if(!batched)return;
  group.updateWorldMatrix(true,false);
  if(logical.matrixWorld.equals(group.matrixWorld))return;
  logical.matrixWorld.copy(group.matrixWorld);
  render.updateMatrixWorld(true);
  for(const target of targets)target.updateMatrixWorld(true);
 };
 const reset=(target:THREE.LineSegments)=>{
  target.matrixAutoUpdate=true;target.position.set(0,0,0);target.rotation.set(0,0,0);target.scale.set(1,1,1);target.updateMatrix();target.updateMatrixWorld(true);
 };
 const result={targets,
  /** Actual base draws, excluding logical batch proxies and selection markers. */
  baseDepthTargets():readonly THREE.LineSegments[]{
   if(disposed||!group.visible)return [];
   syncWorld();
   const drawn=batched&&!currentPreview
    ?(render.visible?batches.filter(batch=>batch.active>0&&batch.line.visible).map(batch=>batch.line):[])
    :(logical.visible?targets.filter(target=>target.visible):[]);
   for(const target of drawn)target.updateWorldMatrix(true,false);
   return drawn;
  },
  /** Stage selection; present atomically combines the latest visibility/preview. */
  setSelection(ids:readonly string[],activeId:string,enabled:boolean,refreshObjects=false){markers?.setSelection(ids,activeId,enabled,refreshObjects);},
  syncWorld(){if(!disposed)syncWorld();},
  pick(camera:THREE.Camera,ray:THREE.Ray,pointer:CadViewportLinePointer,radius=4){
   if(disposed)return;syncWorld();
   return cadPickViewportLineCandidates(camera,ray,pointer,(projection,check)=>{
    if(!batched||currentPreview){for(let order=0;order<targets.length;order++){const target=targets[order];if(visible(target))cadVisitViewportLineCandidates(target,projection,pointer,radius,endpoint=>check(target,endpoint,order));}return;}
    for(const batch of batches){if(!batch.active)continue;batch.pick.matrixWorld.copy(batch.line.matrixWorld);cadVisitViewportLineCandidates(batch.pick,projection,pointer,radius,endpoint=>{
     let low=0,high=batch.ranges.length-1;while(low<high){const mid=(low+high)>>>1;if(endpoint>=batch.ranges[mid].start+batch.ranges[mid].count)low=mid+1;else high=mid;}
     const range=batch.ranges[low];if(range&&visible(range.target))check(range.target,endpoint-range.start,range.order);
    });}
   },radius);
  },
  /** Closest selection stays atomic across cooperative original-ordinal candidates. */
  async pickAsync(camera:THREE.Camera,ray:THREE.Ray,pointer:CadViewportLinePointer,options:CadViewportQueryOptions={}){
   const state=queryState,mask=currentFilter,preview=currentPreview,region={left:pointer.x,top:pointer.y,right:pointer.x,bottom:pointer.y,width:pointer.width,height:pointer.height};
   group.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);
   const world=group.matrixWorld.clone(),view=camera.matrixWorld.clone(),projectionMatrix=camera.projectionMatrix.clone();
   const snapshot=new THREE.Camera().copy(camera,false);snapshot.matrixAutoUpdate=false;snapshot.matrix.copy(view);snapshot.matrixWorld.copy(view);snapshot.matrixWorldInverse.copy(camera.matrixWorldInverse);snapshot.projectionMatrix.copy(projectionMatrix);
   const picker=cadCreateViewportLinePicker(snapshot,ray.clone(),{...pointer}),projection=picker.projection;
   const check=()=>{if(disposed||state!==queryState)throw collectionInvalidated();group.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);if(!group.matrixWorld.equals(world)||!camera.matrixWorld.equals(view)||!camera.projectionMatrix.equals(projectionMatrix))throw collectionInvalidated();};
   const yieldControl=options.yield??cadCreateViewportTaskYield(),signals=[lifetime.signal,state.signal];
   const work=cadCreateViewportQueryWork({...options,yield:yieldControl},check,signals,'line'),scheduling=cadCreateViewportQueryWork({...options,yield:yieldControl,onProgress:undefined},check,signals,'line');
   const nested={...options,yield:()=>scheduling.pause({phase:'query',stage:'traverse',processed:0,total:0}),assertCurrent:work.check};
   work.check();if(!cadNormalizeViewportBoxRect(region)||!targets.length||mask?.size===0)return;
   try{
    // Cold indexes own the first scheduling opportunity. Tiny/warm queries need
    // only the collection elapsed/operation boundary, not one pause per object.
    if(!batched||preview){
     for(let order=0;order<targets.length;order++){
      work.check();const target=targets[order],id=String(target.userData.componentId);
      if(mask===null||mask.has(id)){
       target.updateWorldMatrix(true,false);const targetWorld=target.matrixWorld.clone(),geometry=target.geometry;
       const targetCurrent=()=>{work.check();target.updateWorldMatrix(true,false);if(target.geometry!==geometry||!target.matrixWorld.equals(targetWorld))throw collectionInvalidated();};
       await cadVisitViewportLineBoxCandidatesAsync(target,projection,region,4,endpoint=>{targetCurrent();picker.visit(target,endpoint,order);},{...nested,assertCurrent:targetCurrent});targetCurrent();
      }
      if(work.due(32))await work.pause({phase:'query',stage:'traverse',processed:order+1,total:targets.length});
     }
    }else for(let batchIndex=0;batchIndex<batches.length;batchIndex++){
     work.check();const batch=batches[batchIndex];
     if(batch.active){
      // Never sync every detached target before a cold index has yielded.
      batch.line.updateWorldMatrix(true,false);const batchWorld=batch.line.matrixWorld.clone(),geometry=batch.pick.geometry;batch.pick.matrixWorld.copy(batchWorld);
      const batchCurrent=()=>{work.check();batch.line.updateWorldMatrix(true,false);if(batch.pick.geometry!==geometry||!batch.line.matrixWorld.equals(batchWorld))throw collectionInvalidated();};
      await cadVisitViewportLineBoxCandidatesAsync(batch.pick,projection,region,4,endpoint=>{
       batchCurrent();let low=0,high=batch.ranges.length-1;while(low<high){const mid=(low+high)>>>1;if(endpoint>=batch.ranges[mid].start+batch.ranges[mid].count)low=mid+1;else high=mid;}
       const range=batch.ranges[low];if(!range||mask!==null&&!mask.has(String(range.target.userData.componentId)))return;
       // Only the current candidate needs the logical object's world matrix.
       // In normal batched display all logical locals are identity.
       if(range.target.matrixAutoUpdate)range.target.updateMatrix();range.target.matrixWorld.multiplyMatrices(world,range.target.matrix);
       picker.visit(range.target,endpoint-range.start,range.order);
      },{...nested,assertCurrent:batchCurrent});batchCurrent();
     }
     if(work.due(32))await work.pause({phase:'query',stage:'traverse',processed:batchIndex+1,total:batches.length});
    }
    work.check();return picker.result();
   }catch(cause){work.check();throw cause;}
  },
  /** Through-selection of exact clipped segments, in original source order. */
  boxIds(camera:THREE.Camera,rect:CadViewportBoxRect):readonly string[]{
   const region=cadNormalizeViewportBoxRect(rect);if(disposed||!region)return [];
   if(batched)syncWorld();else group.updateWorldMatrix(true,true);
   camera.updateWorldMatrix(true,false);const projection=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),a=new THREE.Vector3(),b=new THREE.Vector3(),hits=new Map<string,number>();
   if(!batched||currentPreview){
    for(let order=0;order<targets.length;order++){
     const target=targets[order],id=String(target.userData.componentId);if(!visible(target))continue;
     const exact=cadCreateViewportBoxGeometry(camera,target.matrixWorld,region),position=target.geometry.getAttribute('position');
     cadVisitViewportLineBoxCandidates(target,projection,region,0,endpoint=>{if(hits.has(id))return;a.fromBufferAttribute(position,endpoint);b.fromBufferAttribute(position,endpoint+1);if(exact.segment(a,b))hits.set(id,order);});
    }
   }else for(const batch of batches){
    if(!batch.active)continue;batch.pick.matrixWorld.copy(batch.line.matrixWorld);
    const exact=cadCreateViewportBoxGeometry(camera,batch.pick.matrixWorld,region),position=batch.pick.geometry.getAttribute('position');
    cadVisitViewportLineBoxCandidates(batch.pick,projection,region,0,endpoint=>{
     let low=0,high=batch.ranges.length-1;while(low<high){const mid=(low+high)>>>1;if(endpoint>=batch.ranges[mid].start+batch.ranges[mid].count)low=mid+1;else high=mid;}
     const range=batch.ranges[low];if(!range||!visible(range.target))return;const id=String(range.target.userData.componentId);if(hits.has(id))return;
     a.fromBufferAttribute(position,endpoint);b.fromBufferAttribute(position,endpoint+1);if(exact.segment(a,b))hits.set(id,range.order);
    });
   }
   return [...hits].sort((a,b)=>a[1]-b[1]).map(([id])=>id);
  },
  /** Cooperative region query over original batch ordinals; no render-index remapping. */
  async boxIdsAsync(camera:THREE.Camera,rect:CadViewportBoxRect,options:CadViewportQueryOptions={}):Promise<readonly string[]>{
   const region=cadNormalizeViewportBoxRect(rect),state=queryState,mask=currentFilter,preview=currentPreview;
   group.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);
   const world=group.matrixWorld.clone(),view=camera.matrixWorld.clone(),projectionMatrix=camera.projectionMatrix.clone();
   const snapshot=new THREE.Camera().copy(camera,false);snapshot.matrixAutoUpdate=false;snapshot.matrix.copy(view);snapshot.matrixWorld.copy(view);snapshot.matrixWorldInverse.copy(camera.matrixWorldInverse);snapshot.projectionMatrix.copy(projectionMatrix);
   const projection=new THREE.Matrix4().multiplyMatrices(projectionMatrix,snapshot.matrixWorldInverse),a=new THREE.Vector3(),b=new THREE.Vector3(),hits=new Set<string>();
   const check=()=>{if(disposed||state!==queryState)throw collectionInvalidated();group.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);if(!group.matrixWorld.equals(world)||!camera.matrixWorld.equals(view)||!camera.projectionMatrix.equals(projectionMatrix))throw collectionInvalidated();};
   const yieldControl=options.yield??cadCreateViewportTaskYield(),signals=[lifetime.signal,state.signal];
   const work=cadCreateViewportQueryWork({...options,yield:yieldControl},check,signals,'line');
   // Nested indexes must also wake on collection membership/disposal while their
   // injected scheduler is parked. This wrapper races exactly one real task.
   const scheduling=cadCreateViewportQueryWork({...options,yield:yieldControl,onProgress:undefined},check,signals,'line');
   const nested={...options,yield:()=>scheduling.pause({phase:'query',stage:'traverse',processed:0,total:0}),assertCurrent:work.check};
   work.check();if(!region||!targets.length||mask?.size===0)return [];
   try{
   await work.pause({phase:'query',stage:'init',processed:0,total:targets.length});
   if(!batched||preview){
    for(let order=0;order<targets.length;order++){
     work.check();const target=targets[order],id=String(target.userData.componentId);
     if(mask===null||mask.has(id)){
      target.updateWorldMatrix(true,false);const targetWorld=target.matrixWorld.clone(),geometry=target.geometry,position=geometry.getAttribute('position'),exact=cadCreateViewportBoxGeometry(snapshot,targetWorld,region);
      const targetCurrent=()=>{work.check();target.updateWorldMatrix(true,false);if(target.geometry!==geometry||!target.matrixWorld.equals(targetWorld))throw collectionInvalidated();};
      await cadVisitViewportLineBoxCandidatesAsync(target,projection,region,0,endpoint=>{targetCurrent();a.fromBufferAttribute(position,endpoint);b.fromBufferAttribute(position,endpoint+1);if(exact.segment(a,b)){hits.add(id);return true;}},{...nested,assertCurrent:targetCurrent});targetCurrent();
     }
     if(work.due(32))await work.pause({phase:'query',stage:'traverse',processed:order+1,total:targets.length});
    }
   }else for(let batchIndex=0;batchIndex<batches.length;batchIndex++){
    work.check();const batch=batches[batchIndex];
    if(batch.active){
     // Do not call syncWorld(): it refreshes every detached logical target.
     batch.line.updateWorldMatrix(true,false);const batchWorld=batch.line.matrixWorld.clone(),geometry=batch.pick.geometry,position=geometry.getAttribute('position');batch.pick.matrixWorld.copy(batchWorld);
     const exact=cadCreateViewportBoxGeometry(snapshot,batchWorld,region),remaining=new Set<string>();
     for(let order=0;order<batch.ranges.length;order++){work.check();const id=String(batch.ranges[order].target.userData.componentId);if((mask===null||mask.has(id))&&!hits.has(id))remaining.add(id);if(work.due())await work.pause({phase:'query',stage:'collect',processed:order+1,total:batch.ranges.length});}
     const batchCurrent=()=>{work.check();batch.line.updateWorldMatrix(true,false);if(batch.pick.geometry!==geometry||!batch.line.matrixWorld.equals(batchWorld))throw collectionInvalidated();};
     if(remaining.size)await cadVisitViewportLineBoxCandidatesAsync(batch.pick,projection,region,0,endpoint=>{
      batchCurrent();let low=0,high=batch.ranges.length-1;while(low<high){const mid=(low+high)>>>1;if(endpoint>=batch.ranges[mid].start+batch.ranges[mid].count)low=mid+1;else high=mid;}
      const range=batch.ranges[low];if(!range)return;const id=String(range.target.userData.componentId);if(!remaining.has(id))return;
      a.fromBufferAttribute(position,endpoint);b.fromBufferAttribute(position,endpoint+1);if(exact.segment(a,b)){hits.add(id);remaining.delete(id);}
      return remaining.size===0;
     },{...nested,assertCurrent:batchCurrent});batchCurrent();
    }
    if(work.due(32))await work.pause({phase:'query',stage:'traverse',processed:batchIndex+1,total:batches.length});
   }
   const ordered:string[]=[];
   for(let order=0;order<targets.length;order++){work.check();const id=String(targets[order].userData.componentId);if(hits.has(id))ordered.push(id);if(work.due())await work.pause({phase:'query',stage:'output',processed:order+1,total:targets.length});}
   work.check();return ordered;
   }catch(cause){work.check();throw cause;}
  },
  indexBytes:()=>disposed?0:batches.reduce((sum,b)=>sum+(b.index?.array.byteLength??0),0)+(markers?.indexBytes()??0),
  bounds(requested?:readonly string[]){
   if(disposed)return null;if(batched)syncWorld();else group.updateWorldMatrix(true,true);
   const add=(box:THREE.Box3,target:THREE.LineSegments)=>{if(visible(target))box.union(target.geometry.boundingBox!.clone().applyMatrix4(target.matrixWorld));};
   if(requested){const box=new THREE.Box3();for(const id of new Set(requested)){const target=byId.get(id);if(target)add(box,target);}return box.isEmpty()?null:box;}
   if(cachedRevision!==revision||!cachedWorld.equals(group.matrixWorld)){const box=new THREE.Box3();for(const target of targets)add(box,target);cachedBounds=box.isEmpty()?null:box;cachedRevision=revision;cachedWorld.copy(group.matrixWorld);}return cachedBounds?.clone()??null;
  },
  present(nextFilter:Filter,previewId:string,previewMatrix:THREE.Matrix4|null){
   // Source lines are read-only in the UI. Keep the low-level preview API truthful as well:
   // temporarily render logical objects instead of drawing the accepted batch underneath them.
   if(disposed)return;
   const preview=Boolean(previewMatrix&&byId.has(previewId)),nextPreviewId=preview?previewId:'',filterChanged=filterInput!==nextFilter,previewChanged=currentPreview!==preview||currentPreviewId!==nextPreviewId||preview&&!byId.get(nextPreviewId)!.matrix.equals(previewMatrix!);
   const normalized=typeof nextFilter==='string'?(nextFilter?new Set([nextFilter]):null):nextFilter;
   if(previewChanged||!sameFilter(currentFilter,normalized))invalidateQueries();
   if(filterChanged){filterInput=nextFilter;currentFilter=typeof nextFilter==='string'?(nextFilter?new Set([nextFilter]):null):nextFilter;revision++;}
   if(batched){render.visible=!preview;logical.visible=preview;logical.matrixWorldAutoUpdate=preview;if(preview){if(logical.parent!==group)group.add(logical);}else logical.removeFromParent();}
   syncWorld();
   if(filterChanged)for(const target of targets)target.visible=visible(target);
   if(currentPreviewId&&currentPreviewId!==nextPreviewId)reset(byId.get(currentPreviewId)!);
   if(nextPreviewId&&previewChanged){const target=byId.get(nextPreviewId)!;target.matrixAutoUpdate=false;target.matrix.copy(previewMatrix!);target.updateMatrixWorld(true);}
   if(previewChanged)revision++;currentPreview=preview;currentPreviewId=nextPreviewId;
   if(filterChanged)for(const batch of batches){
    const total=batch.line.geometry.getAttribute('position').count,active=batch.ranges.filter(range=>visible(range.target)),single=currentFilter!==null&&active.length===1?active[0]:undefined;
    batch.active=active.reduce((sum,range)=>sum+range.count,0);batch.line.visible=batch.active>0;
    if(!batch.index&&(currentFilter===null||active.length<=1)){batch.line.geometry.setDrawRange(single?.start??0,currentFilter===null?Infinity:(single?.count??0));continue;}
    if(!batch.index){batch.index=new THREE.BufferAttribute(total>=65536?new Uint32Array(total):new Uint16Array(total),1);batch.line.geometry.setIndex(batch.index);}
    const out=batch.index.array as Uint16Array|Uint32Array;
    if(currentFilter===null||single){if(!batch.identityIndex){for(let i=0;i<total;i++)out[i]=i;batch.index.needsUpdate=true;batch.identityIndex=true;}batch.line.geometry.setDrawRange(single?.start??0,single?.count??total);}
    else{let cursor=0;for(const range of active)for(let i=0;i<range.count;i++)out[cursor++]=range.start+i;batch.index.needsUpdate=true;batch.identityIndex=false;batch.line.geometry.setDrawRange(0,cursor);}
   }
   markers?.present(currentFilter,nextPreviewId,previewMatrix);
  },
  dispose(){
   if(disposed)return;disposed=true;lifetime.abort(collectionInvalidated());queryState.abort(collectionInvalidated());
   const markerErrors=markers?.dispose()??[];
   const retirementErrors=[...markerErrors,...cadRetireViewportConstructionGroups([group,...(batched?[logical,render]:[])],batches.map(batch=>batch.pick.geometry))];for(const batch of batches){batch.pick.geometry.deleteAttribute('position');batch.line.geometry.setIndex(null);batch.index=undefined;}
   if(batched)logical.removeFromParent();
   targets.length=0;byId.clear();batches.length=0;markerSources.length=0;markerByTarget.clear();currentFilter=null;filterInput=null;cachedBounds=null;currentPreviewId='';currentPreview=false;if(retirementErrors.length)throw new AggregateError(retirementErrors,'CAD line collection retirement failed.');
  }
 };
 yield 2048;for(const pin of pins)pin();scope.commit();return result;
 }finally{scope.dispose();}
}

export function cadPopulateViewportLines(group:THREE.Group,parts:readonly CadViewportLineSegments[]){return cadRunViewportConstruction(cadPopulateViewportLinesSteps(group,parts));}
export function cadPopulateViewportLinesAsync(group:THREE.Group,parts:readonly CadViewportLineSegments[],options:CadViewportQueryOptions={}){return cadRunViewportConstructionAsync(cadPopulateViewportLinesSteps(group,parts,true),options);}
