import type {CadViewportBufferMesh} from '../viewport/cadViewportDisplayModel';
import {cadBufferMeshGeometry} from '../viewport/cadViewportMeshGeometry';
import {cadValidateSourceMeshPrecision} from './cadSourceMeshPrecision';
import {cadValidateSourceRingDisplay} from './cadSourceRingTopology';
import {cadSourceMeshEdges} from './cadSourceMeshEdges';
import type {CadSourceRingTopology} from './cadSourceRingDisplay';
type XYZ=readonly[number,number,number];
export type CadSourceMutableBounds=[number,number,number,number,number,number];
/** Called only after source admission/reservation and flat primitive validation.
 * M3/F3 never construct XYZ or triangle tuple arrays. Ring's bounded topology
 * validator retains its existing temporary double tuples. Flat walker copies remain. */
export function cadMaterializeSourceMesh(id:string,coords:readonly number[],triangles:readonly number[],origin:XYZ,scale:number,bounds:CadSourceMutableBounds,options:{filledFace?:boolean;ring?:CadSourceRingTopology}={}):CadViewportBufferMesh{
 if(triangles.length%3!==0)throw Error('Invalid source mesh triangle index.');
 const at=(index:number,axis:number)=>(coords[index*3+axis]-origin[axis])*scale;
 const positions=new Float32Array(coords.length);
 for(let i=0;i<coords.length;i++){
  const axis=i%3,value=at(Math.floor(i/3),axis);
  if(!Number.isFinite(value)||!Number.isFinite(Math.fround(value)))throw Error('The 3D source coordinates exceed supported precision.');
  bounds[axis]=Math.min(bounds[axis],value);bounds[axis+3]=Math.max(bounds[axis+3],value);positions[i]=value;
 }
 if(options.ring){
  const vertices=Array.from({length:coords.length/3},(_,index)=>[at(index,0),at(index,1),at(index,2)] as [number,number,number]),center=options.ring.center.map((v,axis)=>(v-origin[axis])*scale) as [number,number,number];
  cadValidateSourceRingDisplay(coords,vertices,options.ring,center,triangles);
 }
 cadValidateSourceMeshPrecision(coords,triangles,at,options.filledFace);
 let uint32=false;for(const index of triangles){if(!Number.isSafeInteger(index)||index<0||index>=coords.length/3)throw Error('Invalid source mesh triangle index.');if(index>=65535)uint32=true;}
 const indices=uint32?new Uint32Array(triangles.length):new Uint16Array(triangles.length);
 for(let i=0;i<triangles.length;i++)indices[i]=triangles[i];
 const mesh={id,positions,indices},geometry=cadBufferMeshGeometry(mesh);
 try{
  const normals=geometry.getAttribute('normal').array;
  if(!(normals instanceof Float32Array))throw Error('The source mesh cannot retain its transferable display geometry.');
  return {...mesh,normals,edgeIndices:cadSourceMeshEdges(positions,indices)};
 }finally{geometry.dispose();}
}
