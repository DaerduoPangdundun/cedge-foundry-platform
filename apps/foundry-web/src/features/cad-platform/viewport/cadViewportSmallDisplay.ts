import type {CadViewportModel} from './cadViewportDisplayModel';

/** Constant-bounded admission for tiny examples. This is a scheduling decision,
 * never validation or a drawRange-based excuse to scan large source buffers. */
export function cadViewportHasSmallDisplayInput(model:CadViewportModel):boolean{
 let remaining=512;
 const spend=(count:number)=>{if(!Number.isSafeInteger(count)||count<0||count>remaining)return false;remaining-=count;return true;};
 const rows=(values:readonly unknown[])=>{
  if(!Array.isArray(values)||!spend(values.length*3))return false;
  return values.every(row=>Array.isArray(row)&&row.length===3);
 };
 const id=(value:unknown)=>typeof value==='string'&&value.length<=128;
 try{
  const collections=[model.parts,model.componentMeshes,model.bufferMeshes??[],model.lineSegments??[],model.pointSets??[]];
  if(collections.some(parts=>!Array.isArray(parts))||collections.reduce((n,parts)=>n+parts.length,0)>16)return false;
  if(model.parameters&&(model.parameters.components.length>16||!model.parameters.components.every(part=>id(part.id))))return false;
  for(const part of [...model.parts,...model.componentMeshes])if(!id(part.id)||!rows(part.vertices)||!rows(part.triangles))return false;
  for(const part of model.bufferMeshes??[]){
   if(!id(part.id)||!(part.positions instanceof Float32Array)||!(part.indices instanceof Uint16Array||part.indices instanceof Uint32Array))return false;
   if(!spend(part.positions.length)||!spend(part.indices.length)||!spend(part.normals?.length??0)||!spend(part.edgeIndices?.length??0))return false;
  }
  for(const part of [...model.lineSegments??[],...model.pointSets??[]])if(!id(part.id)||!rows(part.vertices))return false;
  return true;
 }catch{return false;}
}
