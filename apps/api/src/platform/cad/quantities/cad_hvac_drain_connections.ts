import {readDuctLine} from "./cad_hvac_duct_surface.js";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";

type Point=[number,number,number];
const tolerance=0.00002;
const point=(value:unknown):value is Point=>Array.isArray(value)&&value.length===3&&value.every(Number.isFinite);
const distance=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const only=<Value>(items:Value[])=>items.length===1?items[0]:undefined;
export const drainConnectionText=(text:string|undefined)=>/^(?:冷凝水就近接入地漏)[。.]?$/u.test(text?.trim()??"");

export function projectCadHvacDrainConnections(input:{
  sourceSha256:string;scale:number;geometry:HvacSourceSelection;ledger:HvacSourceSelection;texts:HvacSourceSelection;
  layers:{pipe:string;terminations:string};
}){
  const {sourceSha256,scale,geometry,ledger,texts,layers}=input;
  if(!Number.isFinite(scale)||scale<=0||geometry.rows.length>3000)return [];
  const amounts=new Map(ledger.rows.map(row=>[row.entityId,row]));
  if(amounts.size!==ledger.rows.length)return [];
  const records=geometry.rows.flatMap(row=>{
    const native=amounts.get(row.entityId);
    if(!native||!row.ownerHandle||native.handle!==row.handle||native.entityType!==row.entityType||native.layer!==row.layer||native.normalizedUnit!=="m")return [];
    const proof=nativePrimitiveVisibility(native,sourceSha256);
    if(proof?.status!=="source_visible"||proof.visibleSourcePrimitiveContributions!=="1")return [];
    return [{row,geometry:JSON.parse(row.geometryJson??"null")}];
  });
  if(new Set(records.map(({row})=>row.handle)).size!==records.length)return [];
  const circles=records.filter(({row,geometry})=>row.layer===layers.terminations&&row.entityType==="CIRCLE"&&
    geometry?.type==="CIRCLE"&&point(geometry.center)&&Number.isFinite(geometry.radius)&&geometry.radius*scale>tolerance);
  const lines=records.filter(({row})=>row.layer===layers.pipe&&row.entityType==="LINE").flatMap(({row})=>{
    const ends=readDuctLine(row);
    return ends?[{row,ends}]:[];
  });
  const leaders=records.flatMap(({row,geometry})=>{
    if(row.layer!==layers.terminations||row.entityType!=="LWPOLYLINE"||geometry?.type!=="LWPOLYLINE"||
      geometry.closed!==false||geometry.extrusion!==undefined||!Number.isFinite(geometry.elevation)||
      !Array.isArray(geometry.points)||geometry.points.length!==3||!geometry.points.every((vertex:{x:number;y:number;bulge:number})=>
        vertex&&Number.isFinite(vertex.x)&&Number.isFinite(vertex.y)&&vertex.bulge===0))return [];
    const points=geometry.points.map((vertex:{x:number;y:number})=>[vertex.x,vertex.y,geometry.elevation]) as [Point,Point,Point];
    return [{row,points}];
  });
  const candidates=texts.rows.filter(row=>row.layer===layers.terminations&&drainConnectionText(row.plainText)).flatMap(label=>{
    const parsed=[label.insertX,label.insertY,label.insertZ,label.height].map(value=>value?.trim()?Number(value):NaN);
    if(!parsed.every(Number.isFinite)||!(parsed[3]!>0)||!(Math.abs(Number(label.rotation))<=0.00001))return [];
    const [x,y,z,height]=parsed as [number,number,number,number];
    const hit=only(leaders.flatMap(({row,points})=>[points,[...points].reverse() as typeof points].flatMap(([start,bend,tip])=>{
      if(Math.abs(start[1]-bend[1])*scale>tolerance||Math.abs(z-start[2])*scale>tolerance||
        x<Math.min(start[0],bend[0])||x>Math.max(start[0],bend[0])||y<start[1]||y-start[1]>height||
        Math.abs(tip[1]-bend[1])*scale<=tolerance)return [];
      const circle=only(circles.filter(circle=>circle.row.ownerHandle===row.ownerHandle&&distance(circle.geometry.center,tip)*scale<=tolerance));
      if(!circle)return [];
      const pipe=only(lines.filter(line=>line.row.ownerHandle===row.ownerHandle&&line.ends.some(endpoint=>
        Math.abs(endpoint[2]-tip[2])*scale<=tolerance&&Math.abs(distance(endpoint,tip)-circle.geometry.radius)*scale<=tolerance)));
      return pipe?[{label:label.handle!,leader:row.handle!,circle:circle.row.handle!,pipe:pipe.row.handle!}]:[];
    })));
    return hit?[hit]:[];
  });
  return candidates.filter(item=>candidates.filter(other=>other.circle===item.circle||other.label===item.label||other.leader===item.leader||other.pipe===item.pipe).length===1);
}
