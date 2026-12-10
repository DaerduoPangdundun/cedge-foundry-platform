import {z} from "zod";
import type {DuctFitting} from "./cad_hvac_duct_fittings.js";
import {readDuctHandle,readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";

const toleranceMeters=0.00002;
const portGapMeters=0.00025;
const maxFlanges=800;
const handle=z.string().regex(/^[0-9a-f]{1,24}$/iu);
const dimension=z.number().int().positive().max(99999);
export const cadHvacDuctFlangesSchema=z.object({
  kind:z.literal("cad-hvac-duct-flange-positions.v1"),
  pieces:z.array(z.object({flangeHandle:handle,openingHandle:handle,widthMm:dimension,heightMm:dimension}).strict()).min(1).max(maxFlanges),
}).strict();

type Line=NonNullable<ReturnType<typeof readDuctLine>>;
type Point=Line[number];
const difference=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a:Point,b:Point)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const modelLine=(row:Record<string,string>)=>row.containerName==="Model"&&row.containerType==="layout"&&row.entityType==="LINE";

function overhangsPort(flange:Line,opening:Line,scale:number){
  const span=difference(opening[1],opening[0]);
  const length=Math.hypot(...span);
  if(!(length*scale>toleranceMeters))return false;
  const direction=span.map(coord=>coord/length) as Point;
  const endpoints=flange.map(point=>{
    const offset=difference(point,opening[0]),along=dot(offset,direction);
    return {along:along*scale,lateral:offset.map((coord,index)=>(coord-along*direction[index]!)*scale) as Point};
  }).sort((a,b)=>a.along-b.along);
  const [first,last]=endpoints as [typeof endpoints[number],typeof endpoints[number]];
  const before=-first.along,after=last.along-length*scale;
  return before>toleranceMeters&&after>toleranceMeters&&before<length*scale/2&&
    Math.abs(before-after)<=toleranceMeters&&Math.hypot(...first.lateral)<=portGapMeters&&
    Math.abs(first.lateral[2])<=toleranceMeters&&Math.hypot(...difference(first.lateral,last.lateral))<=toleranceMeters;
}

export function projectCadHvacDuctFlanges(input:{
  sourceSha256:string;scaleToMeters:number;geometry:HvacSourceSelection;lengthLedger:HvacSourceSelection;
  fittings:readonly DuctFitting[];visibleLengthRows:number;layers:{flange:string;opening:string};
}){
  const {sourceSha256,scaleToMeters,geometry,lengthLedger,fittings,visibleLengthRows,layers}=input;
  if(!Number.isFinite(scaleToMeters)||!(scaleToMeters>0)||visibleLengthRows<1||visibleLengthRows>maxFlanges)return;
  const byHandle=uniqueDuctSourceRows(geometry.rows,row=>readDuctHandle(row.handle));
  const ports=[];
  for(const fitting of fittings){
    if(!fitting.openingHandles.length)continue;
    const entries=fitting.openingHandles.map(openingHandle=>{
      const row=byHandle.get(readDuctHandle(openingHandle)??-1n);
      const line=row&&modelLine(row)&&row.layer===layers.opening&&row.handle===openingHandle&&row.ownerHandle?readDuctLine(row):undefined;
      if(!row||!line)return;
      const length=Math.hypot(...difference(...line))*scaleToMeters,widthMm=Math.round(length*1000);
      if(Math.abs(length-widthMm/1000)>toleranceMeters)return;
      return {row,line,openingHandle,widthMm,heightMm:fitting.heightMm};
    });
    if(entries.some(entry=>!entry))return;
    const widths=entries.map(entry=>entry!.widthMm).sort((a,b)=>a-b);
    if(widths.join(",")!==[...fitting.widthsMm].sort((a,b)=>a-b).join(","))return;
    ports.push(...entries.map(entry=>entry!));
  }
  if(ports.length>maxFlanges||new Set(ports.map(port=>port.openingHandle)).size!==ports.length)return;
  const pieces=[];
  const seenEntities=new Set<string>(),usedPorts=new Set<string>();
  for(const ledger of lengthLedger.rows){
    if(!modelLine(ledger)||ledger.layer!==layers.flange||ledger.quantityScope!=="placed_entity"||ledger.quantityKind!=="length"||
      !ledger.entityId||seenEntities.has(ledger.entityId))return;
    seenEntities.add(ledger.entityId);
    const visibility=nativePrimitiveVisibility(ledger,sourceSha256);
    if(visibility?.status==="source_hidden")continue;
    const row=byHandle.get(readDuctHandle(ledger.handle)??-1n);
    const line=row&&modelLine(row)&&row.layer===layers.flange&&row.entityId===ledger.entityId&&row.handle===ledger.handle&&row.ownerHandle?readDuctLine(row):undefined;
    const length=Number(visibility?.sourceVisible?.normalizedValue??NaN);
    if(!row||!line||visibility?.status!=="source_visible"||visibility.visibleSourcePrimitiveContributions!=="1"||ledger.normalizedUnit!=="m"||
      !Number.isFinite(length)||length<=0||Math.abs(Math.hypot(...difference(...line))*scaleToMeters-length)>toleranceMeters)return;
    const matches=ports.filter(port=>port.row.ownerHandle===row.ownerHandle&&overhangsPort(line,port.line,scaleToMeters));
    if(matches.length!==1||usedPorts.has(matches[0]!.openingHandle))return;
    const {openingHandle,widthMm,heightMm}=matches[0]!;
    usedPorts.add(openingHandle);
    pieces.push({flangeHandle:row.handle!,openingHandle,widthMm,heightMm});
  }
  if(pieces.length!==visibleLengthRows)return;
  return cadHvacDuctFlangesSchema.parse({kind:"cad-hvac-duct-flange-positions.v1",pieces});
}
