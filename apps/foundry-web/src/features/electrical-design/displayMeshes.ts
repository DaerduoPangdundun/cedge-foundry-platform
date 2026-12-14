import limits from "#shared/electrical-limits" with {type:"json"};
import type {BufferedStepPart} from "../cad-platform/workspace/cadProjectTools";
import type {Point} from "./circuit";

export type Asset = {v:string; t:string};
export type Part = {name:string; role:string; group:string; asset:number; origin:Point; color:Point; hide:boolean};
const label = (s:unknown) => typeof s==="string" && !!s.trim() && s.length<=160;
const coordinate = (n:number) => Number.isInteger(n) && Math.abs(n)<=100_000_000;
function triplet(v:Point,valid:(n:number)=>boolean){
  return Array.isArray(v) && v.length===3 && v.every(valid);
}

// Packed little-endian int32 micrometres and zero-based uint16 triangle indices.
function bytes(s:string,stride:number) {
  if(typeof s!=="string" || !s.length || s.length>limits.fileBytes)throw Error("Mesh payload");
  const native=Uint8Array as typeof Uint8Array&{fromBase64?:(s:string)=>Uint8Array};
  let data:Uint8Array;
  if(native.fromBase64)data=native.fromBase64(s);
  else {
    const raw=atob(s);
    data=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)data[i]=raw.charCodeAt(i);
  }
  if(!data.length||data.length%stride)throw Error("Mesh stride");
  return new DataView(data.buffer,data.byteOffset,data.byteLength);
}

// Limit expanded instance memory independently of the compressed file size.
// Preserve buffers through to the viewport. No array of JS objects per triangle.
export function decodeMeshes(c:{assets:Asset[];parts:Part[]},up:"Y"|"Z"="Z"):BufferedStepPart[]{
  let encoded=0;
  const data=c.assets.map(a=>{
    encoded+=a.v.length+a.t.length;
    if(encoded>limits.fileBytes)throw Error("Mesh budget");
    return {v:bytes(a.v,12),t:bytes(a.t,6)};
  });
  let vertexCount=0,triangleCount=0;
  for(const p of c.parts){
    if(!label(p.name)||!label(p.role)||!label(p.group)||typeof p.hide!=="boolean"||
      !triplet(p.origin,coordinate)||!triplet(p.color,n=>Number.isFinite(n)&&n>=0&&n<=1)||
      !Number.isInteger(p.asset)||p.asset<0||p.asset>=data.length) throw Error("Cabinet instance");
    const a=data[p.asset];
    vertexCount+=a.v.byteLength/12;
    triangleCount+=a.t.byteLength/6;
  }
  if(vertexCount*12+triangleCount*6>limits.maxExpandedBytes)throw Error("Mesh instance budget");
  const templates=data.map(({v,t})=>{
    const count=v.byteLength/12;
    if(count<3||count>65536)throw Error("Mesh vertices");
    const indices=new Uint16Array(t.byteLength/2);
    for(let i=0;i<t.byteLength;i+=6){
      const a=t.getUint16(i,true),b=t.getUint16(i+2,true),c=t.getUint16(i+4,true);
      if(a===b||b===c||a===c||Math.max(a,b,c)>=count)throw Error("Mesh triangle");
      const k=i/2;
      indices[k]=a;indices[k+1]=b;indices[k+2]=c;
    }
    return {v,indices};
  });
  return c.parts.map((p,i)=>{
    const {v,indices}=templates[p.asset],positions=new Float32Array(v.byteLength/4);
    const [u,w,h]=p.origin;
    for(let j=0;j<v.byteLength;j+=12){
      const x=v.getInt32(j,true)+u,y=v.getInt32(j+4,true)+w,z=v.getInt32(j+8,true)+h;
      if(!coordinate(x)||!coordinate(y)||!coordinate(z))throw Error("Mesh bounds");
      // Align the study vertical with the viewport without changing measurement data.
      const k=j/4;
      positions[k]=x/1e6;
      positions[k+1]=(up==="Z"?z:y)/1e6;
      positions[k+2]=(up==="Z"?-y:z)/1e6;
    }
    const id="body-"+(i+1);
    return {name:id,color:p.color,opacity:1,mesh:{id,positions,indices},edges3d:[],markings:[]};
  });
}
