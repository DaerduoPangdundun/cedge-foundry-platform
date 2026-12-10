import {cadMaterialPixels} from '../materials/cadMaterialImages';
import {cadLoadMaterialKernel} from '../materials/cadMaterialKernel';
import {CadPathTraceError} from '../lighting/cadPathTraceTypes';
import {cadFitDisplacementGrids,cadPlanDisplacementGrid} from './cadDisplacementGrid';
import {cadBuildDisplacedMesh,type CadDisplacementRequest} from './cadDisplacementMesh';

export async function cadBuildDisplacement({jobs,finishes,frame,budget}:CadDisplacementRequest) {
  const ids=new Set<string>();
  for(const job of jobs) {
    if(job.finish)ids.add(job.finish);
    for(const material of Object.values(job.faces??{}))ids.add(material);
  }
  const referenced=finishes.filter(finish=>ids.has(finish.id));
  const byId=new Map(referenced.map(finish=>[finish.id,finish]));
  const desired=jobs.map(job=>cadPlanDisplacementGrid(job,byId,frame));
  const fitted=cadFitDisplacementGrids(desired,budget);
  if(!fitted)throw new CadPathTraceError('limit');
  const [kernel,decoded]=await Promise.all([cadLoadMaterialKernel(),Promise.all(referenced.map(async finish=>{
    const images=await Promise.all(finish.images.map(image=>cadMaterialPixels(image)));
    return [finish.id,{...finish,images}] as const;
  }))]);
  const materials=new Map(decoded);
  const meshes=jobs.map((job,index)=>cadBuildDisplacedMesh(job,materials,kernel,fitted.grids[index]!));
  return {meshes,reduced:fitted.reduced};
}
