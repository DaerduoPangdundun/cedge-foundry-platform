import {z} from "zod";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";
import {quantityAdd,quantityDecimal,quantityFormat,quantityMultiply,quantitySubtract,type QuantityDecimal} from "./quantity_decimal.js";

type Row=Record<string,string>;
type Point=[number,number,number];
type DuctLabel={size:string; evidence:Row[]};
const metersTolerance=0.00002;
const maxSegments=800;
const handle=z.string().regex(/^[0-9A-Fa-f]{1,24}$/u);
const magnitude=z.string().regex(/^(?:0|[1-9]\d*)(?:\.\d+)?$/u).max(28);
const segment=z.object({
  widthMm:z.number().int().positive().max(99999),heightMm:z.number().int().positive().max(99999),
  centerlineHandle:handle,outlineHandles:z.tuple([handle,handle,handle,handle]),annotationHandles:z.tuple([handle,handle,handle]),
  lengthMeters:magnitude,areaSquareMeters:magnitude,
}).strict();
export const cadHvacDuctSurfaceSchema=z.object({
  kind:z.literal("cad-hvac-rectangular-duct-surface.v1"),
  lengthMeters:magnitude,unmatchedCenterlineLengthMeters:magnitude,areaSquareMeters:magnitude,
  segments:z.array(segment).min(1).max(maxSegments),
}).strict();
export type DuctSegment=z.infer<typeof segment>;

export const readDuctHandle=(value:string|undefined)=>value&&/^[0-9a-f]{1,24}$/iu.test(value)?BigInt(`0x${value}`):undefined;
const scalar=(value:string|undefined)=>value?.trim()?Number(value):NaN;

export function uniqueDuctSourceRows(rows:readonly Row[],key:(row:Row)=>bigint|string|undefined){
  const index=new Map<bigint|string,Row|undefined>();
  for(const row of rows){
    const id=key(row);
    if(id!==undefined)index.set(id,index.has(id)?undefined:row);
  }
  return index;
}

export function readDuctLine(row:Row):[Point,Point]|undefined {
  if(row.entityType!=="LINE"||!row.geometryJson)return;
  const geometry:unknown=JSON.parse(row.geometryJson??"null");
  if(!geometry||typeof geometry!=="object"||!("type" in geometry)||geometry.type!=="LINE"||!("start" in geometry)||!("end" in geometry))return;
  const point=(value:unknown):value is Point=>Array.isArray(value)&&value.length===3&&value.every(coord=>typeof coord==="number"&&Number.isFinite(coord));
  if(point(geometry.start)&&point(geometry.end))return [geometry.start,geometry.end];
}

/** Recognize generated straight runs using the exact source group, its drawn outline, and its native length. */
export function projectCadHvacDuctSurface(input:{
  sourceSha256:string;scaleToMeters:number;geometry:HvacSourceSelection;lengthLedger:HvacSourceSelection;
  layers:{centerline:string;outline:string;annotation:string};labels:readonly DuctLabel[];totalCenterlineLength:string;
}){
  const {sourceSha256,scaleToMeters,geometry,lengthLedger,layers,labels,totalCenterlineLength}=input;
  if(!Number.isFinite(scaleToMeters)||!(scaleToMeters>0)||labels.length>maxSegments)return;
  const byHandle=uniqueDuctSourceRows(geometry.rows,row=>readDuctHandle(row.handle));
  const byLedgerEntity=uniqueDuctSourceRows(lengthLedger.rows,row=>row.entityId);
  const used=new Set<string>();
  const items:Array<{segment:DuctSegment;length:QuantityDecimal;area:QuantityDecimal}>=[];

  for(const {size,evidence} of labels){
    if(evidence.length!==3)continue;
    const [left,marker,right]=evidence as [Row,Row,Row];
    const first=readDuctHandle(left.handle);
    if(first===undefined||first<5n||readDuctHandle(marker.handle)!==first+1n||readDuctHandle(right.handle)!==first+2n)continue;
    const center=byHandle.get(first-1n);
    if(!center||center.layer!==layers.centerline||!center.ownerHandle||!center.entityId||used.has(center.entityId))continue;
    if(evidence.some((text,i)=>{
      const sourceText=byHandle.get(first+BigInt(i));
      return !sourceText||sourceText.layer!==layers.annotation||sourceText.entityType!=="TEXT"||sourceText.entityId!==text.entityId||sourceText.ownerHandle!==center.ownerHandle;
    }))continue;
    const leading=[5n,4n,3n,2n].map(offset=>byHandle.get(first-offset));
    if(leading.some(item=>!item||item.layer!==layers.outline||item.ownerHandle!==center.ownerHandle))continue;
    const edges=leading as [Row,Row,Row,Row];
    const axis=readDuctLine(center);
    if(!axis)continue;
    const [start,end]=axis;
    const dx=(end[0]-start[0])*scaleToMeters,dy=(end[1]-start[1])*scaleToMeters,len=Math.hypot(dx,dy);
    if(!Number.isFinite(len)||len<=metersTolerance||Math.abs(end[2]-start[2])*scaleToMeters>metersTolerance)continue;
    const plane=(p:Point)=>Math.abs(p[2]-start[2])*scaleToMeters<=metersTolerance;
    const project=(p:Point)=>{
      const x=(p[0]-start[0])*scaleToMeters,y=(p[1]-start[1])*scaleToMeters;
      return [(x*dx+y*dy)/len,(y*dx-x*dy)/len] as const;
    };
    const section=/^([1-9]\d{1,4})×([1-9]\d{1,4})$/u.exec(size);
    if(!section)continue;
    const widthMm=Number(section[1]),heightMm=Number(section[2]);
    const halfWidth=widthMm/2000;
    const corners=[[0,-halfWidth],[len,-halfWidth],[len,halfWidth],[0,halfWidth]];
    const perimeterEdges=edges.map(readDuctLine);
    if(perimeterEdges.some(edge=>!edge||edge.some(point=>!plane(point))))continue;
    const matches=(point:Point,corner:number[])=>{
      const [station,offset]=project(point);
      return Math.abs(station-corner[0]!)<=metersTolerance&&Math.abs(offset-corner[1]!)<=metersTolerance;
    };
    if(!corners.every((corner,i)=>perimeterEdges.some(edge=>{
      const [a,b]=edge!,next=corners[(i+1)%4]!;
      return matches(a,corner)&&matches(b,next)||matches(a,next)&&matches(b,corner);
    })))continue;

    const markerPoint:Point=[scalar(marker.insertX),scalar(marker.insertY),scalar(marker.insertZ)];
    // Generated plan labels may be drawn at a separate annotation elevation.
    // Their own fragments must share one plane; the rectangle is verified on its geometry plane.
    if(!markerPoint.every(Number.isFinite)||evidence.some(text=>!(Math.abs(scalar(text.insertZ)-markerPoint[2])*scaleToMeters<=metersTolerance)))continue;
    const [station,offset]=project(markerPoint),angle=scalar(marker.rotation)*Math.PI/180,fontHeight=scalar(marker.height)*scaleToMeters;
    if(!(fontHeight>0)||!(Math.abs(Math.cos(angle)*dy-Math.sin(angle)*dx)/len<0.00001)||
       station< -metersTolerance*25||station>len+metersTolerance*25||Math.abs(offset)>2*fontHeight)continue;

    const ledger=byLedgerEntity.get(center.entityId);
    if(!ledger||ledger.handle!==center.handle||ledger.layer!==layers.centerline||ledger.normalizedUnit!=="m")continue;
    const visibility=nativePrimitiveVisibility(ledger,sourceSha256);
    const value=visibility?.sourceVisible?.normalizedValue;
    if(visibility?.status!=="source_visible"||visibility.visibleSourcePrimitiveContributions!=="1"||
       !value||Math.abs(Number(value)-len)>metersTolerance)continue;
    const length=quantityDecimal(value),area=quantityMultiply(length,quantityDecimal(String(2*(widthMm+heightMm)/1000)));
    used.add(center.entityId);
    items.push({length,area,segment:{widthMm,heightMm,centerlineHandle:center.handle!,
      outlineHandles:[edges[0].handle!,edges[1].handle!,edges[2].handle!,edges[3].handle!],
      annotationHandles:[left.handle!,marker.handle!,right.handle!],lengthMeters:quantityFormat(length,9),areaSquareMeters:quantityFormat(area,9)}});
  }
  if(!items.length)return;
  const sum=(key:"length"|"area")=>items.reduce((value,row)=>quantityAdd(value,row[key]),quantityDecimal("0"));
  const length=sum("length"),remaining=quantitySubtract(quantityDecimal(totalCenterlineLength),length);
  // The independent whole-layer length and these immutable subset sums must reconcile.
  if(Number(quantityFormat(remaining,9)) < -metersTolerance)return;
  const surface=cadHvacDuctSurfaceSchema.parse({kind:"cad-hvac-rectangular-duct-surface.v1",lengthMeters:quantityFormat(length,9),
    unmatchedCenterlineLengthMeters:remaining.n<0n?"0":quantityFormat(remaining,9),areaSquareMeters:quantityFormat(sum("area"),9),
    segments:items.map(item=>item.segment)});
  return {surface,items};
}
