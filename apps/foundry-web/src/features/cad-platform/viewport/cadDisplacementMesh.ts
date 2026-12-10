import * as THREE from 'three';
import type {CadFaceLayout} from '#shared/cad-model-preview';
import type {CadMaterialKernel} from '../materials/cadMaterialKernel';
import type {CadMaterialPixels} from '../materials/cadMaterialImages';
import type {CadMaterialImage} from '../materials/cadMaterialLibrary';
import type {CadDisplacementProgram} from '../materials/cadShaderProgram';
import type {CadModelMesh,CadObjectTransform} from '../modeling/cadModelingContracts';
import {cadDisplacementGridSize,cadDisplacementPoint,cadDisplacementU,cadDisplacementV,cadPlanDisplacementGrid,cadTriangulateDisplacementTransition,
  type CadDisplacementBudget,type CadDisplacementFrame,type CadDisplacementGrid} from './cadDisplacementGrid';
import {cadMeshGeometry} from './cadViewportMeshGeometry';

export type CadDisplacementFinish = {
  id:string; program:CadDisplacementProgram; images:readonly CadMaterialImage[]; repeatMetres:number;
};
export type CadDisplacementJob = {
  mesh:CadModelMesh; finish?:string; faces?:Readonly<Record<number,string>>; transform?:CadObjectTransform;
  level:number; adaptive?:boolean;
};
export type CadDisplacementSource = {jobs:readonly CadDisplacementJob[]; finishes:readonly CadDisplacementFinish[]; adaptive:boolean};
export type CadDisplacementRequest = CadDisplacementSource & {budget:CadDisplacementBudget;frame?:CadDisplacementFrame};
export type CadDisplacedMesh = {
  id:string; positions:Float32Array<ArrayBuffer>; normals:Float32Array<ArrayBuffer>; indices:Uint32Array<ArrayBuffer>;
  bounds:readonly number[]; faceLayout?:CadFaceLayout;
};
export type CadDisplacementReply = {meshes:CadDisplacedMesh[];reduced:boolean} | {failed:true};
export type CadDecodedDisplacementFinish = Omit<CadDisplacementFinish,'images'> & {images:readonly CadMaterialPixels[]};

function weldedVertices(positions:Float32Array) {
  const ids=new Uint32Array(positions.length/3), keys=new Map<string,number>();
  for(let i=0;i<ids.length;i++) {
    const p=i*3, key=`${positions[p]}:${positions[p+1]}:${positions[p+2]}`;
    let id=keys.get(key);
    if(id===undefined){id=keys.size;keys.set(key,id);}
    ids[i]=id;
  }
  return ids;
}

function seamKey(a:number,b:number,c:number,wa:number,wb:number,wc:number,steps:number) {
  if(wa===steps)return String(a);
  if(wb===steps)return String(b);
  if(wc===steps)return String(c);
  if(wa===0)return edgeKey(b,c,wc,steps);
  if(wb===0)return edgeKey(a,c,wc,steps);
  if(wc===0)return edgeKey(a,b,wb,steps);
}

function edgeKey(a:number,b:number,weightB:number,steps:number) {
  return a<=b?`${a}:${b}:${weightB}`:`${b}:${a}:${steps-weightB}`;
}

function setVector(target:Float32Array,index:number,value:THREE.Vector3) {
  target[index]=value.x; target[index+1]=value.y; target[index+2]=value.z;
}

function normalizeSeamNormals(seams:Iterable<number[]>,source:Float32Array,render:Float32Array) {
  const direction=new THREE.Vector3();
  for(const seam of seams) {
    if(seam.length<2)continue;
    const smoothGroups=new Map<string,number[]>();
    for(const vertex of seam) {
      const at=vertex*3;
      const key=`${Math.round(source[at]!*1e5)}:${Math.round(source[at+1]!*1e5)}:${Math.round(source[at+2]!*1e5)}`;
      const group=smoothGroups.get(key);
      if(group)group.push(at);
      else smoothGroups.set(key,[at]);
    }
    for(const group of smoothGroups.values()) {
      if(group.length<2)continue;
      direction.set(0,0,0);
      for(const at of group) {
        direction.x+=render[at]!;direction.y+=render[at+1]!;direction.z+=render[at+2]!;
      }
      direction.normalize();
      for(const at of group)setVector(render,at,direction);
    }
  }
}

export function cadBuildDisplacedMesh(job:CadDisplacementJob,finishes:ReadonlyMap<string,CadDecodedDisplacementFinish>,
  kernel:CadMaterialKernel, grid:CadDisplacementGrid=cadPlanDisplacementGrid(job,finishes)):CadDisplacedMesh {
  const {mesh,faces,finish}=job;
  const source=cadMeshGeometry(mesh);
  const base=source.getAttribute('position').array as Float32Array, baseNormals=source.getAttribute('normal').array as Float32Array;
  const adaptive=grid.adaptive, weld=adaptive?.weld??weldedVertices(base), vertexCount=grid.vertices;
  const positions=new Float32Array(vertexCount*3), normals=new Float32Array(vertexCount*3);
  const indices=new Uint32Array(grid.faces*3);
  const seams=new Map<string,number[]>(), materialRuns=new Map<string,Array<[number,number]>>();
  const v=new THREE.Vector3();
  let face=0, out=0, vertexBase=0;
  const boundary=mesh.faceLayout?.ends, ends:number[]=[];
  for(let triangle=0;triangle<mesh.triangles.length;triangle++) {
    if(boundary&&triangle===boundary[face])face++;
    const material=faces?.[face]??finish;
    const steps=2**Math.min(grid.level,adaptive?.levels[triangle]??grid.level), quantum=cadDisplacementGridSize/steps;
    const row=(i:number)=>i*(steps+1)-i*(i-1)/2;
    let vertexEnd=vertexBase+(steps+1)*(steps+2)/2;
    const [ia,ib,ic]=mesh.triangles[triangle]!;
    const a=ia*3,b=ib*3,c=ic*3;
    const writeVertex=(vertex:number,u:number,w:number)=>{
      const at=vertex*3, weight=cadDisplacementGridSize-u-w;
      for(let axis=0;axis<3;axis++)positions[at+axis]=(base[a+axis]!*weight+base[b+axis]!*u+base[c+axis]!*w)/cadDisplacementGridSize;
      v.set(baseNormals[a]!*weight+baseNormals[b]!*u+baseNormals[c]!*w,
        baseNormals[a+1]!*weight+baseNormals[b+1]!*u+baseNormals[c+1]!*w,
        baseNormals[a+2]!*weight+baseNormals[b+2]!*u+baseNormals[c+2]!*w).normalize();
      if(v.lengthSq()===0)v.set(0,0,1);
      setVector(normals,at,v);
      const seam=seamKey(weld[ia]!,weld[ib]!,weld[ic]!,weight,u,w,cadDisplacementGridSize);
      if(seam!==undefined) {
        const list=seams.get(seam);
        if(list)list.push(vertex);
        else seams.set(seam,[vertex]);
      }
    };
    for(let i=0;i<=steps;i++)for(let j=0;j<=steps-i;j++)writeVertex(vertexBase+row(i)+j,i*quantum,j*quantum);
    const emit=(a:number,b:number,c:number)=>{indices[out++]=a;indices[out++]=b;indices[out++]=c;};
    const edge=triangle*3;
    const edgeSteps=(slot:number)=>2**Math.min(grid.level,adaptive?.edges[edge+slot]??grid.level);
    if(adaptive&&(edgeSteps(0)>steps||edgeSteps(1)>steps||edgeSteps(2)>steps)) {
      const extra=new Map<number,number>();
      const index=(point:number)=>{
        const u=cadDisplacementU(point),w=cadDisplacementV(point);
        if(u%quantum===0&&w%quantum===0)return vertexBase+row(u/quantum)+w/quantum;
        const known=extra.get(point);
        if(known!==undefined)return known;
        const added=vertexEnd++;
        writeVertex(added,u,w);extra.set(point,added);
        return added;
      };
      const tessellate=cadTriangulateDisplacementTransition([edgeSteps(0),edgeSteps(1),edgeSteps(2)],
        (a,b,c)=>emit(index(a),index(b),index(c)));
      for(let i=0;i<steps;i++)for(let j=0;j<steps-i;j++) {
        const a=cadDisplacementPoint(i*quantum,j*quantum),b=cadDisplacementPoint((i+1)*quantum,j*quantum);
        const c=cadDisplacementPoint(i*quantum,(j+1)*quantum);
        tessellate(a,b,c);
        if(j+1<steps-i)tessellate(b,cadDisplacementPoint((i+1)*quantum,(j+1)*quantum),c);
      }
    } else {
      for(let i=0;i<steps;i++)for(let j=0;j<steps-i;j++) {
        const vertex=vertexBase+row(i)+j,next=vertexBase+row(i+1)+j;
        emit(vertex,next,vertex+1);
        if(j+1<steps-i)emit(next,next+1,vertex+1);
      }
    }
    if(material&&finishes.has(material)) {
      const runs=materialRuns.get(material)??[];
      const last=runs.at(-1);
      if(last?.[1]===vertexBase)last[1]=vertexEnd;
      else runs.push([vertexBase,vertexEnd]);
      materialRuns.set(material,runs);
    }
    vertexBase=vertexEnd;
    if(triangle+1===boundary?.[face])ends.push(out/3);
  }
  source.dispose();
  if(vertexBase!==vertexCount||out!==indices.length)throw Error('CAD displacement grid does not match its tessellation plan.');

  const offsets=new Float32Array(vertexCount*4);
  const transform=job.transform;
  const basis=transform&&new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4()
    .makeRotationFromEuler(new THREE.Euler(...transform.rotation.map(angle=>angle*Math.PI/180) as [number,number,number],'ZYX'))
    .scale(new THREE.Vector3(...transform.scale)));
  const basisTranspose=basis?.clone().transpose();
  for(const [id,runs] of materialRuns) {
    const asset=finishes.get(id)!;
    kernel.prepareDisplacement(asset.program,asset.images);
    for(const [first,end] of runs) {
      kernel.displace(positions,normals,offsets,first,end,asset.repeatMetres);
      if(asset.program.space==='object'&&basis&&basisTranspose)for(let vertex=first;vertex<end;vertex++) {
        const at=vertex*4;
        v.fromArray(offsets,at);
        if(asset.program.kind==='height')v.applyMatrix3(basisTranspose).normalize().multiplyScalar(Math.abs(offsets[at+3]!));
        v.applyMatrix3(basis);
        setVector(offsets,at,v);
      }
    }
  }
  for(let i=0;i<vertexCount;i++)for(let axis=0;axis<3;axis++) positions[3*i+axis]=positions[3*i+axis]!+offsets[4*i+axis]!;
  // Every duplicate with the same tessellation edge key receives one geometric position.
  for(const seam of seams.values()) {
    if(seam.length<2)continue;
    v.set(0,0,0);
    for(const index of seam){const at=index*3;v.x+=positions[at]!;v.y+=positions[at+1]!;v.z+=positions[at+2]!;}
    v.multiplyScalar(1/seam.length);
    for(const index of seam)setVector(positions,index*3,v);
  }

  const render=new THREE.BufferGeometry();
  render.setAttribute('position',new THREE.BufferAttribute(positions,3));
  render.setIndex(new THREE.BufferAttribute(indices,1));
  render.computeVertexNormals();
  render.computeBoundingBox();
  const shapedNormals=render.getAttribute('normal').array as Float32Array<ArrayBuffer>;
  normalizeSeamNormals(seams.values(),normals,shapedNormals);
  const {min,max}=render.boundingBox!;
  render.dispose();
  return {id:mesh.id,positions,indices,normals:shapedNormals,bounds:[...min.toArray(),...max.toArray()],
    faceLayout:mesh.faceLayout&&{stamp:mesh.faceLayout.stamp,ends}};
}
