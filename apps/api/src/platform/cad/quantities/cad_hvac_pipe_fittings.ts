import {z} from "zod";
import {readDuctHandle,readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";

const tolerance=0.00002;
const maxPieces=600;
const handle=z.string().regex(/^[0-9a-f]{1,24}$/iu);
export const cadHvacPipeFittingsSchema=z.object({
  kind:z.literal("cad-hvac-pipe-fitting-positions.v1"),
  pieces:z.array(z.object({symbolHandles:z.tuple([handle,handle,handle]),connectedPipeHandle:handle}).strict()).min(1).max(maxPieces),
}).strict();

type Row=Record<string,string>;
type Point=[number,number,number];
type Segment=[Point,Point];
const difference=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const distance=(a:Point,b:Point)=>Math.hypot(...difference(a,b));
const near=(a:Point,b:Point)=>distance(a,b)<=tolerance;
const vector=([start,end]:Segment)=>difference(end,start);
const dot=(a:Point,b:Point)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const model=(row:Row)=>row.containerType==="layout"&&row.containerName==="Model";

function taper(row:Row){
  const value=JSON.parse(row.geometryJson??"null");
  if(value?.type!=="LWPOLYLINE"||value.closed!==false||value.widthsValid!==true||value.constantWidth!==0||
    !Number.isFinite(value.elevation)||value.extrusion!==undefined||!Array.isArray(value.points)||value.points.length!==2)return;
  const [tip,base]=value.points;
  if([tip,base].some(point=>!point||!Number.isFinite(point.x)||!Number.isFinite(point.y)||point.bulge!==0)||
    tip.startWidth!==0||!(base.startWidth===0&&base.endWidth===0)||!Number.isFinite(tip.endWidth)||!(tip.endWidth>0))return;
  return {points:[[tip.x,tip.y,value.elevation],[base.x,base.y,value.elevation]] as Segment,width:tip.endWidth as number};
}

function symbol(leader:Segment,first:Segment,second:Segment,width:number){
  const planeElevation=first[0][2];
  if([...first,...second].some(point=>Math.abs(point[2]-planeElevation)>tolerance))return;
  const projected=leader.map(([x,y])=>[x,y,planeElevation]) as Segment;
  if(!near(projected[1],first[0]))return;
  const leg=vector(first),other=vector(second),tail=vector(projected);
  const length=Math.hypot(...leg),gap=difference(second[0],first[0]),separation=Math.hypot(...gap);
  const forward=dot(leg,tail)/length;
  if(!(length>tolerance&&forward>tolerance&&separation>tolerance)||separation>=width||
    Math.abs(dot(gap,leg)/length)>tolerance||Math.hypot(...difference(leg,other))>tolerance||
    Math.hypot(...difference(tail,leg.map(coord=>coord*forward/length) as Point))>tolerance)return;
  return [projected[0],first[1],second[1]] as const;
}

/** Recover the three native ports of a symbol already admitted by the fitting projection. */
export function readCadHvacFittingPorts(handles:readonly [string,string,string],geometry:{get(handle:string):Row|undefined}){
  const [body,leg,mate]=handles.map(key=>geometry.get(key));
  if(!body||!leg||!mate)return;
  const profile=taper(body),first=readDuctLine(leg),second=readDuctLine(mate);
  if(!profile||!first||!second)return;
  const [x,y]=profile.points[0];
  return [[x,y,first[0][2]],first[1],second[1]] as [Point,Point,Point];
}

export function projectCadHvacPipeFittings(input:{
  sourceSha256:string;scaleToMeters:number;geometry:HvacSourceSelection;lengthLedger:HvacSourceSelection;
  visibleLengthRows:number;layers:{pipe:string;fittings:string};
}){
  const {sourceSha256,scaleToMeters,geometry,lengthLedger,visibleLengthRows,layers}=input;
  if(!Number.isFinite(scaleToMeters)||!(scaleToMeters>0)||visibleLengthRows<3||visibleLengthRows>maxPieces*3||
    visibleLengthRows%3!==0||geometry.rows.length>maxPieces*10)return;
  const byHandle=uniqueDuctSourceRows(geometry.rows,row=>readDuctHandle(row.handle));
  const ledgerByEntity=uniqueDuctSourceRows(lengthLedger.rows,row=>row.entityId);
  const fittings=new Map<bigint,{row:Row;segment:Segment;width?:number}>();
  const pipes:Array<{row:Row;segment:Segment}>=[];
  for(const row of geometry.rows){
    const fitting=row.layer===layers.fittings;
    if(!fitting&&row.layer!==layers.pipe)continue;
    const id=readDuctHandle(row.handle),ledger=ledgerByEntity.get(row.entityId);
    if(id===undefined||!row.ownerHandle||!model(row)||byHandle.get(id)!==row||!ledger||!model(ledger)||ledger.handle!==row.handle||
      ledger.entityType!==row.entityType||ledger.layer!==row.layer||ledger.quantityScope!=="placed_entity"||ledger.quantityKind!=="length"){
      if(fitting)return;
      continue;
    }
    const visibility=nativePrimitiveVisibility(ledger,sourceSha256);
    if(visibility?.status==="source_hidden")continue;
    const profile=fitting&&row.entityType==="LWPOLYLINE"?taper(row):undefined;
    const line=profile?.points??readDuctLine(row);
    const length=Number(visibility?.sourceVisible?.normalizedValue??NaN);
    if(!line||visibility?.status!=="source_visible"||visibility.visibleSourcePrimitiveContributions!=="1"||ledger.normalizedUnit!=="m"||
      !Number.isFinite(length)||length<=0||Math.abs(distance(...line)*scaleToMeters-length)>tolerance){
      if(fitting)return;
      continue;
    }
    const segment=line.map(point=>point.map(coord=>coord*scaleToMeters)) as Segment;
    if(fitting)fittings.set(id,{row,segment,...(profile?{width:profile.width*scaleToMeters}:{})});
    else pipes.push({row,segment});
  }
  if(fittings.size!==visibleLengthRows)return;
  const consumed=new Set<bigint>();
  const placements:Array<NonNullable<ReturnType<typeof symbol>>>=[];
  const pieces=[];
  for(const [id,leader] of fittings){
    if(leader.width===undefined)continue;
    const first=fittings.get(id+1n),second=fittings.get(id+2n);
    if(!first||!second||first.row.entityType!=="LINE"||second.row.entityType!=="LINE"||
      first.row.ownerHandle!==leader.row.ownerHandle||second.row.ownerHandle!==leader.row.ownerHandle)return;
    const ports=symbol(leader.segment,first.segment,second.segment,leader.width);
    if(!ports||placements.some(other=>ports.every(port=>other.some(point=>near(port,point)))))return;
    const pipe=pipes.find(({row,segment})=>row.ownerHandle===leader.row.ownerHandle&&ports.some(port=>segment.some(endpoint=>near(port,endpoint))));
    if(!pipe)return;
    placements.push(ports);
    for(const member of [id,id+1n,id+2n])consumed.add(member);
    pieces.push({symbolHandles:[leader.row.handle!,first.row.handle!,second.row.handle!],connectedPipeHandle:pipe.row.handle!});
  }
  if(consumed.size!==fittings.size)return;
  return cadHvacPipeFittingsSchema.parse({kind:"cad-hvac-pipe-fitting-positions.v1",pieces});
}
