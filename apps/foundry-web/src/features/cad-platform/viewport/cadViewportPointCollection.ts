import {cadRetireViewportConstructionGroups} from './cadViewportConstructionRetirement';
import {cadCaptureViewportArrayIdentity,cadCreateViewportConstructionScope,cadRunViewportConstruction,cadRunViewportConstructionAsync} from './cadViewportConstruction';
import * as THREE from 'three';
import type {CadViewportPointSet} from './cadViewportDisplayModel';
import {cadCreateViewportPointPicker,cadPickViewportPointCandidates,type CadViewportPointPointer} from './cadViewportPointPicking';
import {cadVisitViewportPointBoxCandidatesAsync,cadVisitViewportPointBoxCandidates,cadVisitViewportPointCandidates} from './cadViewportPointIndex';
import {cadCreateViewportBoxGeometry,cadNormalizeViewportBoxRect,type CadViewportBoxRect} from './cadViewportBoxGeometry';
import {cadCreateViewportQueryWork,type CadViewportQueryOptions} from './cadViewportQueryWork';
import {cadCreateViewportTaskYield} from './cadViewportTaskYield';
const collectionInvalidated=()=>{const error=new Error('CAD collection changed during box selection.');error.name='CadViewportCollectionBoxQueryInvalidatedError';return error;};
const sameFilter=(a:ReadonlySet<string>|null,b:ReadonlySet<string>|null)=>{if(a===b)return true;if(a===null||b===null||a.size!==b.size)return false;for(const id of a)if(!b.has(id))return false;return true;};
/** Base position bytes only. Colors, persistent render/selection indices, BVH,
 * source objects and renderer/GPU storage are additional memory. */
export const CAD_VIEWPORT_POINT_POSITION_BYTES=64*1024*1024;
const coordinate=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&Number.isFinite(Math.fround(v));
type Filter=string|ReadonlySet<string>|null;
interface Range {id:string;start:number;count:number;order:number;vertices:CadViewportPointSet['vertices'];box:THREE.Box3}
/** One base and one selected-marker draw, with no per-source-point Three objects.
 * Membership only changes owned index streams, never position/color storage. */
function* cadPopulateViewportPointsSteps(group:THREE.Group,parts:readonly CadViewportPointSet[],pinMetadata=false){
 const scope=cadCreateViewportConstructionScope();let chunk=0;const pins=pinMetadata?[cadCaptureViewportArrayIdentity(()=>[parts])]:[];
 try{
 const lifetime=new AbortController();let queryState=new AbortController();
 const invalidateQueries=()=>{queryState.abort(collectionInvalidated());queryState=new AbortController();};
 const ranges:Range[]=[],byId=new Map<string,Range>(),ids:string[]=[],point=new THREE.Vector3();let count=0;
 for(let order=0;order<parts.length;order++){
  if(++chunk%1024===0)yield 1024;
  const part=parts[order];
  if(part&&pinMetadata)pins.push(cadCaptureViewportArrayIdentity(()=>[part.vertices]));
  if(!part||typeof part.id!=='string'||!part.id||byId.has(part.id)||!Array.isArray(part.vertices)||!part.vertices.length||part.color!==undefined&&(!Number.isInteger(part.color)||part.color<0||part.color>0xffffff))throw Error('Invalid CAD display point identity or color.');
  for(const value of part.vertices){if(++chunk%1024===0)yield 1024;if(!Array.isArray(value)||value.length!==3||!value.every(coordinate))throw Error('Invalid CAD display point position.');}
  const range:Range={id:part.id,start:count,count:part.vertices.length,order,vertices:part.vertices,box:new THREE.Box3()};count+=range.count;
  if(!Number.isSafeInteger(count)||count*12>CAD_VIEWPORT_POINT_POSITION_BYTES)throw Error('CAD point display exceeds its position buffer budget.');ranges.push(range);byId.set(part.id,range);ids.push(part.id);
 }
 let positions=new Float32Array(count*3);const colors=new Float32Array(count*3);
 for(const part of parts){const range=byId.get(part.id)!,color=new THREE.Color(part.color??0x858585);for(let i=0;i<range.count;i++){const offset=(range.start+i)*3;positions.set(part.vertices[i],offset);color.toArray(colors,offset);range.box.expandByPoint(point.fromArray(positions,offset));if(++chunk%1024===0)yield 1024;}}
 const geometry=scope.geometry(new THREE.BufferGeometry());let attribute=new THREE.BufferAttribute(positions,3);geometry.setAttribute('position',attribute);geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
 const material=scope.material(new THREE.PointsMaterial({size:6,sizeAttenuation:false,vertexColors:true,color:0xffffff,depthTest:true,toneMapped:false})),points=scope.object(new THREE.Points(geometry,material));points.frustumCulled=false;group.add(points);
 // Pick geometry keeps its original ordinal domain regardless of render indices/ranges.
 const pickGeometry=scope.geometry(new THREE.BufferGeometry());pickGeometry.setAttribute('position',attribute);const pickPoints=scope.object(new THREE.Points(pickGeometry,material));
 const selectedGeometry=scope.geometry(new THREE.BufferGeometry());selectedGeometry.setAttribute('position',attribute);selectedGeometry.setDrawRange(0,0);
 const selectedMaterial=scope.material(new THREE.PointsMaterial({size:8,sizeAttenuation:false,color:0xe89736,depthTest:true,depthWrite:false,toneMapped:false})),markers=scope.object(new THREE.Points(selectedGeometry,selectedMaterial));markers.frustumCulled=false;markers.renderOrder=12;markers.visible=false;group.add(markers);
 let filter:ReadonlySet<string>|null=null,filterInput:Filter=null,visibleRanges=ranges,visibleCount=count,previewId='',previewMatrix:THREE.Matrix4|null=null,disposed=false,selected:string[]=[];
 let renderIdentity=false,renderIndex:THREE.BufferAttribute|undefined,selectedIndex:THREE.BufferAttribute|undefined,revision=0,cachedRevision=-1,cachedBounds:THREE.Box3|null=null;const cachedWorld=new THREE.Matrix4();
 const visible=(range:Range)=>filter===null||filter.has(range.id);
 const indexAttribute=()=>new THREE.BufferAttribute(count>=65536?new Uint32Array(count):new Uint16Array(count),1);
 const updateRender=()=>{
  const single=filter!==null&&visibleRanges.length===1?visibleRanges[0]:undefined;
  if(!renderIndex&&(filter===null||visibleRanges.length<=1)){geometry.setDrawRange(single?.start??0,filter===null?count:(single?.count??0));return;}
  if(!renderIndex){renderIndex=indexAttribute();geometry.setIndex(renderIndex);}const out=renderIndex.array as Uint16Array|Uint32Array;
  if(filter===null||single){if(!renderIdentity){for(let i=0;i<count;i++)out[i]=i;renderIndex.needsUpdate=true;renderIdentity=true;}geometry.setDrawRange(single?.start??0,single?.count??count);}
  else{let cursor=0;for(const range of visibleRanges)for(let i=0;i<range.count;i++)out[cursor++]=range.start+i;renderIndex.needsUpdate=true;renderIdentity=false;geometry.setDrawRange(0,cursor);}
 };

 const updateMarkers=()=>{
  let length=0;for(const id of selected){const range=byId.get(id);if(range&&visible(range))length+=range.count;}
  if(length&&!selectedIndex){selectedIndex=indexAttribute();selectedGeometry.setIndex(selectedIndex);}
  if(selectedIndex){
   const out=selectedIndex.array as Uint16Array|Uint32Array;let cursor=0;
   for(const id of selected){const range=byId.get(id);if(range&&visible(range))for(let i=0;i<range.count;i++)out[cursor++]=range.start+i;}
   selectedIndex.needsUpdate=true;
  }
  markers.visible=length>0;selectedGeometry.setDrawRange(0,length);
 };
 const rewrite=(range:Range,matrix:THREE.Matrix4|null)=>{
  for(const value of range.vertices){point.fromArray(value);if(matrix)point.applyMatrix4(matrix);if(!coordinate(point.x)||!coordinate(point.y)||!coordinate(point.z))throw Error('CAD point preview exceeds supported precision.');}
  range.box.makeEmpty();for(let i=0;i<range.count;i++){point.fromArray(range.vertices[i]);if(matrix)point.applyMatrix4(matrix);const offset=(range.start+i)*3;point.toArray(positions,offset);range.box.expandByPoint(point.fromArray(positions,offset));}attribute.needsUpdate=true;revision++;
 };
 const sync=()=>group.updateWorldMatrix(true,false),boxFor=(range:Range)=>range.box.clone().applyMatrix4(group.matrixWorld);
 const result={ids:ids as readonly string[],has:(id:string)=>!disposed&&byId.has(id),
  /** One physical base point draw, never the selected-marker draw. */
  baseDepthTargets():readonly THREE.Points[]{
   if(disposed||!group.visible||!points.visible||!visibleCount)return [];
   points.updateWorldMatrix(true,false);
   return [points];
  },
  indexBytes:()=>disposed?0:(renderIndex?.array.byteLength??0)+(selectedIndex?.array.byteLength??0),
  pick(camera:THREE.Camera,ray:THREE.Ray,pointer:CadViewportPointPointer){
   if(disposed||!visibleCount)return;sync();camera.updateWorldMatrix(true,false);pickPoints.matrixWorld.copy(group.matrixWorld);const projection=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
   return cadPickViewportPointCandidates(camera,ray,pointer,visit=>{
    const exact=(range:Range,index:number)=>{point.fromArray(positions,index*3).applyMatrix4(group.matrixWorld);visit(range.id,index-range.start,range.order,point.x,point.y,point.z);};
    if(count<=64){for(const range of visibleRanges)for(let i=0;i<range.count;i++)exact(range,range.start+i);return;}
    cadVisitViewportPointCandidates(pickPoints,projection,pointer,3,index=>{let low=0,high=ranges.length-1;while(low<high){const mid=(low+high)>>>1;if(index>=ranges[mid].start+ranges[mid].count)low=mid+1;else high=mid;}const range=ranges[low];if(range&&visible(range))exact(range,index);});
   });
  },
  /** Exact closest point, with no first-ID early stop or partial publication. */
  async pickAsync(camera:THREE.Camera,ray:THREE.Ray,pointer:CadViewportPointPointer,options:CadViewportQueryOptions={}){
   const state=queryState,mask=filter,sourceRanges=ranges,region={left:pointer.x,top:pointer.y,right:pointer.x,bottom:pointer.y,width:pointer.width,height:pointer.height};
   group.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);
   const world=group.matrixWorld.clone(),view=camera.matrixWorld.clone(),projectionMatrix=camera.projectionMatrix.clone();
   const snapshot=new THREE.Camera().copy(camera,false);snapshot.matrixAutoUpdate=false;snapshot.matrix.copy(view);snapshot.matrixWorld.copy(view);snapshot.matrixWorldInverse.copy(camera.matrixWorldInverse);snapshot.projectionMatrix.copy(projectionMatrix);
   const projection=new THREE.Matrix4().multiplyMatrices(projectionMatrix,snapshot.matrixWorldInverse),picker=cadCreateViewportPointPicker(snapshot,ray.clone(),{...pointer}),queryPoint=new THREE.Vector3();
   const check=()=>{if(disposed||state!==queryState)throw collectionInvalidated();group.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);if(!group.matrixWorld.equals(world)||!camera.matrixWorld.equals(view)||!camera.projectionMatrix.equals(projectionMatrix))throw collectionInvalidated();};
   const yieldControl=options.yield??cadCreateViewportTaskYield(),signals=[lifetime.signal,state.signal];
   const work=cadCreateViewportQueryWork({...options,yield:yieldControl},check,signals,'point'),scheduling=cadCreateViewportQueryWork({...options,yield:yieldControl,onProgress:undefined},check,signals,'point');
   const nested={...options,yield:()=>scheduling.pause({phase:'query',stage:'traverse',processed:0,total:0}),assertCurrent:work.check};
   work.check();if(!cadNormalizeViewportBoxRect(region)||!visibleCount)return;
   try{
    pickPoints.matrixWorld.copy(world);
    await cadVisitViewportPointBoxCandidatesAsync(pickPoints,projection,region,3,index=>{
     work.check();let low=0,high=sourceRanges.length-1;while(low<high){const mid=(low+high)>>>1;if(index>=sourceRanges[mid].start+sourceRanges[mid].count)low=mid+1;else high=mid;}
     const range=sourceRanges[low];if(!range||mask!==null&&!mask.has(range.id))return;
     queryPoint.fromArray(positions,index*3).applyMatrix4(world);picker.visit(range.id,index-range.start,range.order,queryPoint.x,queryPoint.y,queryPoint.z);
    },nested);
    work.check();return picker.result();
   }catch(cause){work.check();throw cause;}
  },
  /** Select the visible six-CSS-pixel point squares, not only their centers. */
  boxIds(camera:THREE.Camera,rect:CadViewportBoxRect):readonly string[]{
   const region=cadNormalizeViewportBoxRect(rect);if(disposed||!visibleCount||!region)return [];
   sync();camera.updateWorldMatrix(true,false);pickPoints.matrixWorld.copy(group.matrixWorld);
   const projection=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse),exact=cadCreateViewportBoxGeometry(camera,group.matrixWorld,region),hits=new Map<string,number>();
   cadVisitViewportPointBoxCandidates(pickPoints,projection,region,3,index=>{
    let low=0,high=ranges.length-1;while(low<high){const mid=(low+high)>>>1;if(index>=ranges[mid].start+ranges[mid].count)low=mid+1;else high=mid;}
    const range=ranges[low];if(!range||!visible(range)||hits.has(range.id))return;
    point.fromArray(positions,index*3);if(exact.point(point,3))hits.set(range.id,range.order);
   });
   return [...hits].sort((a,b)=>a[1]-b[1]).map(([id])=>id);
  },
  /** Cooperative query uses the full immutable pick geometry, never the render mask index. */
  async boxIdsAsync(camera:THREE.Camera,rect:CadViewportBoxRect,options:CadViewportQueryOptions={}):Promise<readonly string[]>{
   const region=cadNormalizeViewportBoxRect(rect),state=queryState,mask=filter,sourceRanges=ranges,outputRanges=visibleRanges,visibleTotal=visibleRanges.length;
   group.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);
   const world=group.matrixWorld.clone(),view=camera.matrixWorld.clone(),projectionMatrix=camera.projectionMatrix.clone();
   const snapshot=new THREE.Camera().copy(camera,false);snapshot.matrixAutoUpdate=false;snapshot.matrix.copy(view);snapshot.matrixWorld.copy(view);snapshot.matrixWorldInverse.copy(camera.matrixWorldInverse);snapshot.projectionMatrix.copy(projectionMatrix);
   const projection=new THREE.Matrix4().multiplyMatrices(projectionMatrix,snapshot.matrixWorldInverse),exact=region?cadCreateViewportBoxGeometry(snapshot,world,region):null,queryPoint=new THREE.Vector3(),hits=new Set<string>();
   const check=()=>{if(disposed||state!==queryState)throw collectionInvalidated();group.updateWorldMatrix(true,false);camera.updateWorldMatrix(true,false);if(!group.matrixWorld.equals(world)||!camera.matrixWorld.equals(view)||!camera.projectionMatrix.equals(projectionMatrix))throw collectionInvalidated();};
   const yieldControl=options.yield??cadCreateViewportTaskYield(),signals=[lifetime.signal,state.signal];
   const work=cadCreateViewportQueryWork({...options,yield:yieldControl},check,signals,'point'),scheduling=cadCreateViewportQueryWork({...options,yield:yieldControl,onProgress:undefined},check,signals,'point');
   const nested={...options,yield:()=>scheduling.pause({phase:'query',stage:'traverse',processed:0,total:0}),assertCurrent:work.check};
   work.check();if(!region||!visibleCount||!visibleTotal||!exact)return [];
   try{
   await work.pause({phase:'query',stage:'init',processed:0,total:count});pickPoints.matrixWorld.copy(world);
   await cadVisitViewportPointBoxCandidatesAsync(pickPoints,projection,region,3,index=>{
    work.check();let low=0,high=sourceRanges.length-1;while(low<high){const mid=(low+high)>>>1;if(index>=sourceRanges[mid].start+sourceRanges[mid].count)low=mid+1;else high=mid;}
    const range=sourceRanges[low];if(!range||mask!==null&&!mask.has(range.id)||hits.has(range.id))return;
    queryPoint.fromArray(positions,index*3);if(exact.point(queryPoint,3))hits.add(range.id);
    return hits.size===visibleTotal;
   },nested);
   const ordered:string[]=[];
   for(let order=0;order<outputRanges.length;order++){work.check();const id=outputRanges[order].id;if(hits.has(id))ordered.push(id);if(work.due())await work.pause({phase:'query',stage:'output',processed:order+1,total:outputRanges.length});}
   work.check();return ordered;
   }catch(cause){work.check();throw cause;}
  },
  bounds(requested?:readonly string[]){
   if(disposed)return null;sync();if(requested){const box=new THREE.Box3();for(const id of new Set(requested)){const range=byId.get(id);if(range&&visible(range))box.union(boxFor(range));}return box.isEmpty()?null:box;}
   if(cachedRevision!==revision||!cachedWorld.equals(group.matrixWorld)){const box=new THREE.Box3();for(const range of visibleRanges)box.union(boxFor(range));cachedBounds=box.isEmpty()?null:box;cachedRevision=revision;cachedWorld.copy(group.matrixWorld);}return cachedBounds?.clone()??null;
  },
  present(nextFilter:Filter,nextPreviewId:string,nextMatrix:THREE.Matrix4|null){
   if(disposed)return;const normalized=typeof nextFilter==='string'?(nextFilter?new Set([nextFilter]):null):nextFilter,active=Boolean(nextMatrix&&byId.has(nextPreviewId)),nextId=active?nextPreviewId:'';
   const previewChanged=previewId!==nextId||Boolean(previewMatrix)!==active||active&&!previewMatrix?.equals(nextMatrix!),filterChanged=filterInput!==nextFilter;if(!previewChanged&&!filterChanged)return;
   if(previewChanged&&nextId)for(const value of byId.get(nextId)!.vertices){point.fromArray(value).applyMatrix4(nextMatrix!);if(!coordinate(point.x)||!coordinate(point.y)||!coordinate(point.z))throw Error('CAD point preview exceeds supported precision.');}
   if(previewChanged||!sameFilter(filter,normalized))invalidateQueries();
   if(previewChanged){if(previewId&&previewId!==nextId)rewrite(byId.get(previewId)!,null);if(nextId)rewrite(byId.get(nextId)!,nextMatrix);previewId=nextId;previewMatrix=active?nextMatrix!.clone():null;}
   if(filterChanged){filterInput=nextFilter;filter=normalized;visibleRanges=filter===null?ranges:ranges.filter(visible);visibleCount=visibleRanges.reduce((sum,r)=>sum+r.count,0);revision++;updateRender();updateMarkers();}
  },
  setSelection(next:readonly string[]){if(disposed)return;const valid=Array.from(new Set(next)).filter(id=>byId.has(id));if(valid.length===selected.length&&valid.every((id,i)=>id===selected[i]))return;selected=valid;updateMarkers();},
  dispose(){
   if(disposed)return;disposed=true;lifetime.abort(collectionInvalidated());queryState.abort(collectionInvalidated());const retirementErrors=cadRetireViewportConstructionGroups([group],[pickGeometry]);points.removeFromParent();markers.removeFromParent();
   for(const value of [geometry,pickGeometry,selectedGeometry]){value.deleteAttribute('position');value.deleteAttribute('color');value.setIndex(null);}positions=new Float32Array(0);attribute=new THREE.BufferAttribute(positions,3);renderIndex=undefined;selectedIndex=undefined;ranges.length=0;byId.clear();ids.length=0;selected=[];previewId='';previewMatrix=null;filter=null;filterInput=null;visibleRanges=[];cachedBounds=null;visibleCount=0;if(retirementErrors.length)throw new AggregateError(retirementErrors,'CAD point collection retirement failed.');
  }
 };
 yield 2048;for(const pin of pins)pin();scope.commit();return result;
 }finally{scope.dispose();}
}

export function cadPopulateViewportPoints(group:THREE.Group,parts:readonly CadViewportPointSet[]){return cadRunViewportConstruction(cadPopulateViewportPointsSteps(group,parts));}
export function cadPopulateViewportPointsAsync(group:THREE.Group,parts:readonly CadViewportPointSet[],options:CadViewportQueryOptions={}){return cadRunViewportConstructionAsync(cadPopulateViewportPointsSteps(group,parts,true),options);}
