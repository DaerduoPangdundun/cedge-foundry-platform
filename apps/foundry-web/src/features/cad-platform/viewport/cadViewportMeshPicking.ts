import {cadViewportOwnedBoundsMayIntersect} from './cadViewportGeometryBounds';
import * as THREE from 'three';
import {cadVisitViewportTriangleRayCandidates} from './cadViewportTriangleIndex';
import {cadCreateViewportQueryWork,type CadViewportQueryOptions} from './cadViewportQueryWork';
export class CadViewportMeshPickingInvalidatedError extends Error {constructor(){super('CAD mesh picking changed before its query completed.');this.name='CadViewportMeshPickingInvalidatedError';}}
export class CadViewportMeshPickingUnsupportedError extends Error {constructor(){super('CAD pointer picking supports static mesh geometry without morph, skin or custom raycast deformation.');this.name='CadViewportMeshPickingUnsupportedError';}}
type Attribute=THREE.BufferAttribute|THREE.InterleavedBufferAttribute;
const array=(a:Attribute)=>'isInterleavedBufferAttribute'in a?a.data.array:a.array;
const version=(a:Attribute)=>'isInterleavedBufferAttribute'in a?a.data.version:a.version;
export interface CadViewportMeshPickingOptions extends CadViewportQueryOptions {
 readonly distanceRange?:readonly [number,number];
 readonly visibleOnly?:boolean;
 readonly includeLogicalMesh?:boolean;
}
interface Range {start:number;end:number;material:THREE.Material;side:number;visible:boolean;materialIndex:number;order:number;raw?:{start:number;count:number;materialIndex?:number};rawStart?:number;rawCount?:number}
/** Closest static CAD mesh hit. Uses the shared triangle BVH ray domain and the
 * installed Three exact implementation on a constant three-index scratch mesh.
 * No source sphere/bounds scan, camera clip or unbounded raycast is performed.
 * Ray near0/farInfinity and source material/group/ordinal ties match legacy Input. */
export async function cadPickViewportMeshAsync(mesh:THREE.Mesh,sourceRay:THREE.Ray,options:CadViewportMeshPickingOptions={}):Promise<THREE.Intersection<THREE.Mesh>|undefined>{
 if(options.signal?.aborted)throw options.signal.reason;
 const near=options.distanceRange?.[0]??0,far=options.distanceRange?.[1]??Infinity,visibleOnly=options.visibleOnly===true;
 if(!Number.isFinite(near)||near<0||Number.isNaN(far)||far<near)throw new RangeError('Invalid mesh query distance range.');
 if(!mesh||![sourceRay?.origin?.x,sourceRay?.origin?.y,sourceRay?.origin?.z,sourceRay?.direction?.x,sourceRay?.direction?.y,sourceRay?.direction?.z].every(Number.isFinite)||!Number.isFinite(sourceRay.direction.lengthSq())||sourceRay.direction.lengthSq()===0)return;
 const geometry=mesh.geometry,material=mesh.material,position=geometry.getAttribute('position'),index=geometry.getIndex();if(!position||position.itemSize<3||!material)return;
 if((mesh as THREE.Mesh&{isSkinnedMesh?:boolean}).isSkinnedMesh||geometry.morphAttributes.position?.length||mesh.raycast!==THREE.Mesh.prototype.raycast||mesh.getVertexPosition!==THREE.Mesh.prototype.getVertexPosition)throw new CadViewportMeshPickingUnsupportedError();
 mesh.updateWorldMatrix(true,false);const world=mesh.matrixWorld.clone(),determinant=world.determinant();if(!world.elements.every(Number.isFinite)||!Number.isFinite(determinant)||determinant===0)return;
 const ray=new THREE.Ray().copy(sourceRay),raycaster=new THREE.Raycaster(ray.origin.clone(),ray.direction.clone(),near,far);
 if(!options.includeLogicalMesh&&!mesh.layers.test(raycaster.layers))return;
 const rawStart=geometry.drawRange.start,rawCount=geometry.drawRange.count,count=index?.count??position.count,groups=geometry.groups,groupCount=groups.length,materials=Array.isArray(material)?material:undefined,materialCount=materials?.length??0,singleSide=materials?undefined:(material as THREE.Material).side;
 if(!Number.isSafeInteger(rawStart)||rawStart<0||!(rawCount>=0)||rawCount!==Infinity&&!Number.isFinite(rawCount))return;
 const channels=(['position','normal','uv','uv1'] as const).map(name=>{const a=geometry.getAttribute(name);return{name,a,array:a?array(a):null,version:a?version(a):0,count:a?.count??0,length:a?array(a).length:0,itemSize:a?.itemSize??0,normalized:a?.normalized??false,stride:a&&'isInterleavedBufferAttribute'in a?a.data.stride:0,offset:a&&'isInterleavedBufferAttribute'in a?a.offset:0};});
 const indexArray=index?.array,indexVersion=index?.version,indexCount=index?.count,indexNormalized=index?.normalized,lifetime=new AbortController();let active:Range|undefined;
 const invalid=()=>new CadViewportMeshPickingInvalidatedError();
 const check=()=>{
  mesh.updateWorldMatrix(true,false);if(mesh.geometry!==geometry||mesh.material!==material||!mesh.matrixWorld.equals(world)||!sourceRay.origin.equals(ray.origin)||!sourceRay.direction.equals(ray.direction)||!Object.is(geometry.drawRange.start,rawStart)||!Object.is(geometry.drawRange.count,rawCount)||geometry.groups!==groups||groups.length!==groupCount||materials&&materials.length!==materialCount||geometry.getIndex()!==index||index?.array!==indexArray||index?.version!==indexVersion||index?.count!==indexCount||index?.normalized!==indexNormalized)throw invalid();
  for(const s of channels){const a=geometry.getAttribute(s.name);if(a!==s.a||a&&(array(a)!==s.array||version(a)!==s.version||a.count!==s.count||array(a).length!==s.length||a.itemSize!==s.itemSize||a.normalized!==s.normalized||('isInterleavedBufferAttribute'in a?a.data.stride:0)!==s.stride||('isInterleavedBufferAttribute'in a?a.offset:0)!==s.offset))throw invalid();}
  if(!materials&&(material as THREE.Material).side!==singleSide)throw invalid();
  if(active&&(active.material.side!==active.side||active.raw&&(active.raw.start!==active.rawStart||active.raw.count!==active.rawCount||active.raw.materialIndex!==active.materialIndex)))throw invalid();
 };
 const disposed=()=>lifetime.abort(invalid());geometry.addEventListener('dispose',disposed);
 const work=cadCreateViewportQueryWork(options,check,[lifetime.signal],'mesh'),ranges:Range[]=[];let scratch:THREE.BufferGeometry|undefined,best:THREE.Intersection<THREE.Mesh>|undefined,bestOrder=Infinity,bestOrdinal=Infinity;
  const validateRange=(r:Range)=>{if(r.material.side!==r.side||visibleOnly&&r.material.visible!==r.visible||r.raw&&(groups[r.order]!==r.raw||r.raw.start!==r.rawStart||r.raw.count!==r.rawCount||r.raw.materialIndex!==r.materialIndex||materials![r.materialIndex]!==r.material))throw invalid();};
 try{
  work.check();if(materials){if(groupCount>64)await work.pause({phase:'query',stage:'collect',processed:0,total:groupCount});for(let order=0;order<groupCount;order++){work.check();const g=groups[order],mat=materials[g.materialIndex??0];if(!mat||!Number.isSafeInteger(g.start)||g.start<0||!(g.count>=0)||g.count!==Infinity&&!Number.isFinite(g.count))throw new CadViewportMeshPickingUnsupportedError();ranges.push({start:Math.max(g.start,rawStart),end:Math.min(count,g.start+g.count,rawStart+rawCount),material:mat,side:mat.side,visible:mat.visible,materialIndex:g.materialIndex??0,order,raw:g,rawStart:g.start,rawCount:g.count});if(work.due(32))await work.pause({phase:'query',stage:'collect',processed:order+1,total:groupCount});}}
  else{const single=material as THREE.Material;ranges.push({start:Math.max(0,rawStart),end:Math.min(count,rawStart+rawCount),material:single,side:single.side,visible:single.visible,materialIndex:0,order:0});}
  if(!ranges.length)return;
  // Only completed owned bounds can prove a miss. Seal all metadata after any
  // yielded group collection; unknown/stale certificates retain the old path.
  work.check();for(const range of ranges)validateRange(range);
  if(cadViewportOwnedBoundsMayIntersect(geometry,world,ray)===false){work.check();for(const range of ranges)validateRange(range);return;}
  scratch=new THREE.BufferGeometry();for(const s of channels)if(s.a)scratch.setAttribute(s.name,s.a);
  const scratchIndex=new THREE.BufferAttribute(new Uint32Array(3),1);scratch.setIndex(scratchIndex);scratch.setDrawRange(0,3);scratch.boundingSphere=new THREE.Sphere(new THREE.Vector3(),Infinity);
  const exact=new THREE.Mesh(scratch,ranges[0].material);exact.matrixAutoUpdate=false;exact.matrixWorld.copy(world);const hits:THREE.Intersection<THREE.Mesh>[]=[];
  for(let order=0;order<ranges.length;order++){
   active=ranges[order];work.check();const range=active;exact.material=range.material;
   if((!visibleOnly||range.visible)&&range.start<range.end)await cadVisitViewportTriangleRayCandidates(mesh,ray,ordinal=>{
    work.check();const a=index?index.getX(ordinal):ordinal,b=index?index.getX(ordinal+1):ordinal+1,c=index?index.getX(ordinal+2):ordinal+2;if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||!Number.isSafeInteger(c)||a<0||b<0||c<0||a>=position.count||b>=position.count||c>=position.count)return;
    scratchIndex.setX(0,a);scratchIndex.setX(1,b);scratchIndex.setX(2,c);hits.length=0;
    // Always exactly one triangle: full source attributes are borrowed, but no
    // full-source bounding sphere or native index stream is raycast here.
    exact.raycast(raycaster,hits);const hit=hits[0];if(!hit||!Number.isFinite(hit.distance)||hit.distance<0)return;
    if(!best||hit.distance<best.distance||hit.distance===best.distance&&(range.order<bestOrder||range.order===bestOrder&&ordinal<bestOrdinal)){hit.object=mesh;hit.faceIndex=Math.floor(ordinal/3);if(hit.face)hit.face.materialIndex=range.materialIndex;best=hit;bestOrder=range.order;bestOrdinal=ordinal;}
   },{...options,assertCurrent:work.check,range:{start:range.start,end:range.end}});
   work.check();if(work.due(32))await work.pause({phase:'query',stage:'traverse',processed:order+1,total:ranges.length});
  }
  active=undefined;for(let order=0;order<ranges.length;order++){validateRange(ranges[order]);if(work.due(32))await work.pause({phase:'query',stage:'output',processed:order+1,total:ranges.length});}
  work.check();
  // Final atomic metadata seal, with no await after validation. Canonical CAD has
  // one material (O1); arbitrary multi-group helper inputs pay an O(groups)
  // synchronous metadata-only tail. No source vertex/index stream is scanned.
  for(const range of ranges)validateRange(range);
  return best;
 }catch(cause){work.check();throw cause;}
 finally{geometry.removeEventListener('dispose',disposed);scratch?.dispose();}
}
