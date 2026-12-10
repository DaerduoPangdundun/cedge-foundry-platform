import {cadBuildDisplacement} from './cadBuildDisplacement';
import type {CadDisplacementRequest,CadDisplacementReply} from './cadDisplacementMesh';

self.onmessage = async (event:MessageEvent<CadDisplacementRequest>) => {
  const respond=(value:CadDisplacementReply,transfer:Transferable[] = []) => self.postMessage(value,{transfer});
  try {
    const result=await cadBuildDisplacement(event.data);
    respond(result,result.meshes.flatMap(mesh=>[mesh.positions.buffer,mesh.normals.buffer,mesh.indices.buffer]));
  } catch {
    respond({failed:true});
  }
};
