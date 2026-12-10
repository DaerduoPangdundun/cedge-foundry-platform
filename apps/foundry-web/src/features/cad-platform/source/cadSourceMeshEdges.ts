import {Triangle,Vector3,MathUtils} from 'three';
import {CAD_SOURCE_DISPLAY_BUFFER_BYTES} from './cadSourceDisplayBudget';

export const CAD_SOURCE_EDGE_SCRATCH_BYTES=10*CAD_SOURCE_DISPLAY_BUFFER_BYTES;
export const CAD_SOURCE_EDGE_MAX_WORK=200_000_000;
export const CAD_SOURCE_EDGE_MAX_PROBE=256;
export interface CadSourceMeshEdgeLimits {readonly maxScratchBytes?:number;readonly maxWork?:number;readonly maxProbeLength?:number}
const invalid=():never=>{throw Error('Invalid source mesh edge inputs.');};
const exceeded=(kind:string):never=>{throw Error(`The source mesh edges exceed their ${kind} limit.`);};
function limit(value:number|undefined,maximum:number,zero=false):number{
 if(value===undefined)return maximum;
 if(!Number.isSafeInteger(value)||value<(zero?0:1)||value>maximum)return invalid();return value;
}
function capacity(count:number):number{let value=2;while(value<count*2)value*=2;return value;}
function whole(array:Float32Array|Uint16Array|Uint32Array):void{
 const buffer=array.buffer;
 if(!(buffer instanceof ArrayBuffer)||array.byteOffset!==0||array.byteLength!==buffer.byteLength||(buffer as ArrayBuffer&{resizable?:boolean}).resizable===true)return invalid();
 // A real empty buffer is legal; a detached empty view is not.
 try{new DataView(buffer,0,0);}catch{return invalid();}
}
/** Exact presentation parity with Three EdgesGeometry(surface,24). Quantized
 * welding does not change source positions or authorize geometric/quantity use.
 * Scratch uses typed tables/flags only, no per-edge JS object or string keys. */
export function cadSourceMeshEdges(positions:Float32Array,indices:Uint16Array|Uint32Array,limits?:CadSourceMeshEdgeLimits):Uint16Array|Uint32Array{
 if(!(positions instanceof Float32Array)||!(indices instanceof Uint16Array||indices instanceof Uint32Array)||positions.length%3||indices.length%3)return invalid();
 whole(positions);whole(indices);
 if(positions.byteLength+indices.length*4>CAD_SOURCE_DISPLAY_BUFFER_BYTES)return exceeded('source buffer');
 const maxScratch=limit(limits?.maxScratchBytes,CAD_SOURCE_EDGE_SCRATCH_BYTES,true),maxWork=limit(limits?.maxWork,CAD_SOURCE_EDGE_MAX_WORK),maxProbe=limit(limits?.maxProbeLength,CAD_SOURCE_EDGE_MAX_PROBE);
 const vertices=positions.length/3,count=indices.length;
 for(let i=0;i<positions.length;i++)if(!Number.isFinite(positions[i]))return invalid();
 for(let i=0;i<count;i++){const index=indices[i]!;if(!Number.isSafeInteger(index)||index>=vertices||indices instanceof Uint16Array&&index===65535)return invalid();}
 const Output=indices instanceof Uint32Array?Uint32Array:Uint16Array;
 if(!count)return new Output(0);
 const vertexCapacity=capacity(vertices),edgeCapacity=capacity(count);
 const scratchBytes=vertexCapacity*4+vertices*4+edgeCapacity*4+count+count*8+count*2*Output.BYTES_PER_ELEMENT+8;
 if(!Number.isSafeInteger(scratchBytes)||scratchBytes>maxScratch)return exceeded('scratch budget');
 const weldTable=new Uint32Array(vertexCapacity),welds=new Uint32Array(vertices),edgeTable=new Uint32Array(edgeCapacity),flags=new Uint8Array(count),normals=new Float64Array(count);
 const bits=new DataView(new ArrayBuffer(8));let work=0,creases=0,boundaries=0;
 const tick=()=>{if(++work>maxWork)return exceeded('work');};
 const mix=(value:number)=>{value=Math.imul(value^(value>>>16),0x7feb352d);value=Math.imul(value^(value>>>15),0x846ca68b);return (value^(value>>>16))>>>0;};
 const numberHash=(value:number)=>{bits.setFloat64(0,value===0?0:value,false);return mix(bits.getUint32(0,false)^mix(bits.getUint32(4,false)));};
 for(let index=0;index<vertices;index++){
  const offset=index*3,x=Math.round(positions[offset]!*1e4),y=Math.round(positions[offset+1]!*1e4),z=Math.round(positions[offset+2]!*1e4);
  let slot=mix(numberHash(x)^Math.imul(numberHash(y),0x9e3779b1)^Math.imul(numberHash(z),0x85ebca77))&(vertexCapacity-1),found=false;
  for(let probe=0;probe<maxProbe;probe++){
   tick();const entry=weldTable[slot]!;
   if(!entry){weldTable[slot]=index+1;welds[index]=index;found=true;break;}
   const p=(entry-1)*3;
   if(Math.round(positions[p]!*1e4)===x&&Math.round(positions[p+1]!*1e4)===y&&Math.round(positions[p+2]!*1e4)===z){welds[index]=entry-1;found=true;break;}
   slot=(slot+1)&(vertexCapacity-1);
  }
  if(!found)return exceeded('probe');
 }
 const next=(ordinal:number)=>ordinal%3===2?ordinal-2:ordinal+1;
 const lookup=(a:number,b:number):number=>{
  let slot=mix(Math.imul(a,0x9e3779b1)^Math.imul(b,0x85ebca77))&(edgeCapacity-1);
  for(let probe=0;probe<maxProbe;probe++){
   tick();const entry=edgeTable[slot]!;if(!entry)return slot;const ordinal=entry-1;
   if(welds[indices[ordinal]!]===a&&welds[indices[next(ordinal)]!]===b)return slot;
   slot=(slot+1)&(edgeCapacity-1);
  }
  return exceeded('probe');
 };
 const triangle=new Triangle(),normal=new Vector3(),threshold=Math.cos(MathUtils.DEG2RAD*24);
 for(let i=0;i<count;i+=3){
  const a=indices[i]!,b=indices[i+1]!,c=indices[i+2]!;
  triangle.a.fromArray(positions,a*3);triangle.b.fromArray(positions,b*3);triangle.c.fromArray(positions,c*3);triangle.getNormal(normal);
  // Three skips the complete triangle if any two rounded vertex hashes match.
  if(welds[a]===welds[b]||welds[b]===welds[c]||welds[c]===welds[a])continue;
  normals[i]=normal.x;normals[i+1]=normal.y;normals[i+2]=normal.z;
  for(let edge=0;edge<3;edge++){
   const ordinal=i+edge,start=welds[indices[ordinal]!]!,end=welds[indices[next(ordinal)]!]!,reverseSlot=lookup(end,start),reverseEntry=edgeTable[reverseSlot]!;
   if(reverseEntry&&flags[reverseEntry-1]===1){
    const reverse=reverseEntry-1,base=reverse-reverse%3;
    if(normal.x*normals[base]!+normal.y*normals[base+1]!+normal.z*normals[base+2]!<=threshold){flags[ordinal]=2;creases++;}
    flags[reverse]=0;boundaries--;
   }else{
    const slot=lookup(start,end);
    // A key remains occupied after matching: Three's null tombstone never revives.
    if(!edgeTable[slot]){edgeTable[slot]=ordinal+1;flags[ordinal]=1;boundaries++;}
   }
  }
 }
 const output=new Output((creases+boundaries)*2);let offset=0;
 // Paired creases appear immediately in input order, then unmatched keys in
 // first-insertion order. An ordinal identifies each key's insertion position.
 for(let pass=2;pass>=1;pass--)for(let ordinal=0;ordinal<count;ordinal++)if(flags[ordinal]===pass){output[offset++]=indices[ordinal]!;output[offset++]=indices[next(ordinal)]!;}
 return output;
}
