import {useEffect,useMemo,useState} from 'react';
import type {CadModelFaceMaterials} from '../modeling/cadModelFaceMaterials';
import {cadFaceAssignments} from '../modeling/cadModelFaceMaterials';
import type {CadModelMaterials} from '../modeling/cadModelMaterials';
import type {CadMaterialLibrary} from '../materials/cadMaterialLibrary';
import {cadCompileDisplacementGraph} from '../materials/cadShaderProgram';
import {cadPathTraceLimits} from '../lighting/cadPathTraceTypes';
import type {CadViewportModel} from './cadViewportDisplayModel';
import {cadComponentMeshId} from './cadViewportComponentIds';
import type {CadDisplacementBudget,CadDisplacementView} from './cadDisplacementGrid';
import type {CadDisplacedMesh,CadDisplacementFinish,CadDisplacementReply,CadDisplacementRequest,CadDisplacementSource} from './cadDisplacementMesh';

export type CadViewportDisplacement =
  | {state:'preparing'|'failed'}
  | {state:'ready'; meshes:ReadonlyMap<string,CadDisplacedMesh>; reduced:boolean};

const preparing={state:'preparing'} as const;

type ViewportSource = CadDisplacementSource & {budget:CadDisplacementBudget};

export function cadViewportDisplacementSource(model:CadViewportModel|null,assignments?:CadModelMaterials,library?:CadMaterialLibrary,
  slots?:CadModelFaceMaterials):ViewportSource|undefined {
  if(!model?.componentMeshes.length||!library||!assignments&&!slots)return;
  const used=new Set(Object.values(assignments??{}).flatMap(value=>'materialId' in value?[value.materialId]:[]));
  for(const part of Object.values(slots??{}))for(const id of Object.values(part.faces))used.add(id);
  const materials=new Map<string,CadDisplacementFinish>();
  for(const id of used) {
    const material=library.materials[id], program=cadCompileDisplacementGraph(material?.graph);
    if(program&&material)materials.set(id,{id,program,repeatMetres:material.surface.repeatMetres,
      images:program.textures.map(texture=>library.images[texture.id]!)});
  }
  if(!materials.size)return;
  const components=new Map(model.parameters?.components.map(part=>[part.id,part]));
  const ids=new Set(components.keys());
  const jobs=model.componentMeshes.flatMap(mesh=>{
    const id=cadComponentMeshId(mesh.id,ids), assignment=assignments?.[id];
    const finish=assignment&&'materialId' in assignment?assignment.materialId:undefined;
    const faces=cadFaceAssignments(slots?.[id],mesh.faceLayout);
    const applied=new Set(Object.values(faces??{}));
    if(finish&&(!mesh.faceLayout||Object.keys(faces??{}).length<mesh.faceLayout.ends.length))applied.add(finish);
    const programs=[...applied].flatMap(id=>{const material=materials.get(id);return material?[material.program]:[];});
    return programs.length&&mesh.triangles.length?[{mesh,finish,faces,transform:components.get(id)?.transform,
      level:Math.max(...programs.map(program=>program.subdivisions)),adaptive:programs.some(program=>Boolean(program.dicing))}]:[];
  });
  if(!jobs.length)return;
  const jobMeshes=new Set(jobs.map(job=>job.mesh));
  let faces:number=cadPathTraceLimits.faces, vertices:number=cadPathTraceLimits.vertices;
  for(const mesh of model.componentMeshes)if(!jobMeshes.has(mesh)) {
    faces-=mesh.triangles.length;vertices-=mesh.vertices.length;
  }
  for(const mesh of model.bufferMeshes??[]) {
    faces-=mesh.indices.length/3;vertices-=mesh.positions.length/3;
  }
  return {jobs,finishes:[...materials.values()],budget:{faces,vertices},adaptive:jobs.some(job=>job.adaptive)};
}

export function useCadViewportDisplacement(source?:ViewportSource,view?:CadDisplacementView):CadViewportDisplacement|undefined {
  const request=useMemo<CadDisplacementRequest|undefined>(()=> {
    if(!source||source.adaptive&&!view)return;
    return {...source,frame:view&&{...view,quality:'viewport'}};
  },[source,view]);
  const [result,setResult]=useState<{source:ViewportSource;request:CadDisplacementRequest;value:CadViewportDisplacement}>();
  useEffect(()=>{
    if(!request){setResult(undefined);return;}
    let worker:Worker|undefined;
    let current=true;
    function publish(value:CadViewportDisplacement) {
      worker?.terminate();
      if(current&&request&&source)setResult({source,request,value});
    }
    try {
      worker=new Worker(new URL('./cadDisplacementMesh.worker.ts',import.meta.url),{type:'module'});
      worker.onmessage=(event:MessageEvent<CadDisplacementReply>)=>publish('failed' in event.data?{state:'failed'}:
        {state:'ready',meshes:new Map(event.data.meshes.map(mesh=>[mesh.id,mesh])),reduced:event.data.reduced});
      worker.onerror=()=>publish({state:'failed'});
      worker.postMessage(request);
    } catch {publish({state:'failed'});}
    return ()=>{current=false;worker?.terminate();};
  },[request,source]);
  if(!source)return;
  if(result&&result.source===source&&(result.request===request||result.value.state==='ready'))return result.value;
  return preparing;
}
