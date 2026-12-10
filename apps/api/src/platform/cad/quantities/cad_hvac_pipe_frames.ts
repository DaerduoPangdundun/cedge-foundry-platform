import {z} from "zod";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {readDuctHandle,readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";
import {quantityAdd,quantityDecimal,quantityFormat,type QuantityDecimal} from "./quantity_decimal.js";

export const HVAC_FRAME_LAYER="暖通";
const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu);
const caption=z.string().regex(/^\d{1,3}(?:\/\d{1,3})?F$/u);
const meters=z.string().regex(/^\d+(?:\.\d{1,9})?$/u).max(30);
const maxRoutes=3000;
const quantity=z.strictObject({meters,handles:z.array(handle).max(maxRoutes)});
const quantities={refrigerant:quantity,condensate:quantity};
export const cadHvacPipeFramesSchema=z.strictObject({
  kind:z.literal("cad-hvac-pipe-plan-frames.v1"),
  geometrySnapshotId:z.string().min(1).max(512),
  ledgerSnapshotId:z.string().min(1).max(512),
  frameSnapshotId:z.string().min(1).max(512),
  views:z.array(z.strictObject({frameHandle:handle,labelHandle:handle,caption,...quantities})).min(1).max(80),
  unassigned:z.strictObject(quantities),
});

type Row=Record<string,string>;
type Point=[number,number,number];
type Bounds={minX:number;maxX:number;minY:number;maxY:number};
type Family="refrigerant"|"condensate";
const planarTolerance=0.00002;
const model=(row:Row)=>row.containerName==="Model"&&row.containerType==="layout";
const point=(value:unknown):value is Point=>Array.isArray(value)&&value.length===3&&value.every(Number.isFinite);
const bucket=()=>({refrigerant:{sum:quantityDecimal("0"),handles:[] as string[]},condensate:{sum:quantityDecimal("0"),handles:[] as string[]}});
const group=(item:ReturnType<typeof bucket>)=>({
  refrigerant:{meters:quantityFormat(item.refrigerant.sum,9),handles:item.refrigerant.handles},
  condensate:{meters:quantityFormat(item.condensate.sum,9),handles:item.condensate.handles},
});

function extent(points:Point[]):Bounds{
  return {minX:Math.min(...points.map(p=>p[0])),maxX:Math.max(...points.map(p=>p[0])),
    minY:Math.min(...points.map(p=>p[1])),maxY:Math.max(...points.map(p=>p[1]))};
}
export function readCadHvacPlanFrame(row:Row,tolerance:number){
  const geometry=JSON.parse(row.geometryJson??"null");
  if(geometry?.type!=="LWPOLYLINE"||geometry.closed!==true||geometry.extrusion!==undefined||
    !Number.isFinite(geometry.elevation)||!Array.isArray(geometry.points)||geometry.points.length!==4||
    !geometry.points.every((p:{x:number;y:number;bulge:number})=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.bulge===0))return;
  const points=geometry.points.map(({x,y}:{x:number;y:number})=>[x,y,geometry.elevation]) as Point[];
  const bounds=extent(points),{minX,maxX,minY,maxY}=bounds;
  if(maxX-minX<=tolerance||maxY-minY<=tolerance)return;
  const corners=points.map(([x,y])=>{
    if(Math.min(Math.abs(x-minX),Math.abs(x-maxX))>tolerance||
      Math.min(Math.abs(y-minY),Math.abs(y-maxY))>tolerance)return -1;
    return (x-minX<(maxX-minX)/2?0:2)+(y-minY<(maxY-minY)/2?0:1);
  });
  if(corners.includes(-1)||new Set(corners).size!==4||corners.some((corner,index)=>[0,3].includes(corner^corners[(index+1)%4]!)))return;
  return bounds;
}
export function readCadHvacCurveBounds(row:Row){
  if(row.entityType==="LINE"){
    const endpoints=readDuctLine(row);
    return endpoints&&extent(endpoints);
  }
  const arc=JSON.parse(row.geometryJson??"null");
  if(row.entityType!=="ARC"||arc?.type!=="ARC"||Object.keys(arc).length!==5||!point(arc.center)||
    !Number.isFinite(arc.radius)||arc.radius<=0||!Number.isFinite(arc.startAngle)||!Number.isFinite(arc.endAngle))return;
  const [x,y,z]=arc.center;
  return extent([[x-arc.radius,y-arc.radius,z],[x+arc.radius,y+arc.radius,z]]);
}

export function readCadHvacLabelledFrames(frames:HvacSourceSelection,tolerance:number,validCaption:(value:string)=>boolean=value=>caption.safeParse(value).success){
  if(frames.rows.length>1000)return;
  const frameIndex=uniqueDuctSourceRows(frames.rows,row=>readDuctHandle(row.handle));
  const candidates=frames.rows.filter(row=>model(row)&&row.layer===HVAC_FRAME_LAYER&&row.ownerHandle).flatMap(row=>{
    const key=readDuctHandle(row.handle);
    if(key===undefined||frameIndex.get(key)!==row||row.entityType!=="LWPOLYLINE")return [];
    const bounds=readCadHvacPlanFrame(row,tolerance);
    return bounds?[{row,bounds}]:[];
  });
  const pairs=frames.rows.flatMap(title=>{
    const key=readDuctHandle(title.handle);
    if(key===undefined||frameIndex.get(key)!==title||!model(title)||title.layer!==HVAC_FRAME_LAYER||title.entityType!=="TEXT")return [];
    const text=JSON.parse(title.geometryJson??"null");
    if(text?.type!=="TEXT"||typeof text.text!=="string"||!validCaption(text.text)||!point(text.insert))return [];
    const [x,y]=text.insert;
    const possible=candidates.filter(({row,bounds})=>row.ownerHandle===title.ownerHandle&&
      x<bounds.minX-tolerance&&bounds.minX-x<=bounds.maxX-bounds.minX&&y>bounds.minY+tolerance&&y<bounds.maxY-tolerance);
    if(possible.length!==1)return [];
    const {row,bounds}=possible[0]!;
    return [{bounds,caption:text.text as string,frameHandle:row.handle!,labelHandle:title.handle!,owner:row.ownerHandle!}];
  });
  const views=pairs.filter(v=>pairs.filter(p=>p.frameHandle===v.frameHandle).length===1);
  if(!views.length||views.length>80||
    new Set(views.map(view=>view.caption)).size!==views.length)return;
  return views;
}

export function projectCadHvacPipeFrames(input:{
  sourceSha256:string;scale:number;frames:HvacSourceSelection;geometry:HvacSourceSelection;ledger:HvacSourceSelection;
  layers:Record<Family,string>;totals:Record<Family,string>;
}){
  const {sourceSha256,scale,frames,geometry,ledger,layers,totals}=input;
  if(!Number.isFinite(scale)||scale<=0||frames.rows.length>1000||geometry.rows.length>maxRoutes||ledger.rows.length>maxRoutes)return;
  const tolerance=planarTolerance/scale;
  const labelled=readCadHvacLabelledFrames(frames,tolerance);
  if(!labelled)return;
  const views=labelled.map(v=>({...v,counts:bucket()}));
  const byEntity=uniqueDuctSourceRows(geometry.rows,row=>row.entityId);
  const used=new Set<string>(),usedEntities=new Set<string>(),overall=bucket(),unassigned=bucket();
  const add=(target:ReturnType<typeof bucket>[Family],handle:string,value:QuantityDecimal)=>{
    target.handles.push(handle);
    target.sum=quantityAdd(target.sum,value);
  };
  for(const item of ledger.rows){
    const row=byEntity.get(item.entityId);
    const family=item.layer===layers.refrigerant?"refrigerant":item.layer===layers.condensate?"condensate":undefined;
    const key=readDuctHandle(item.handle)?.toString(16);
    if(!row||!family||!key||!item.entityId||used.has(key)||usedEntities.has(item.entityId)||!model(item)||!model(row)||!row.ownerHandle||
      row.handle!==item.handle||row.layer!==item.layer||row.entityType!==item.entityType||item.quantityScope!=="placed_entity"||item.quantityKind!=="length")return;
    used.add(key);
    usedEntities.add(item.entityId);
    const source=nativePrimitiveVisibility(item,sourceSha256);
    if(source?.status==="source_hidden")continue;
    const value=source?.sourceVisible?.normalizedValue;
    const bounds=readCadHvacCurveBounds(row);
    if(source?.status!=="source_visible"||source.visibleSourcePrimitiveContributions!=="1"||item.normalizedUnit!=="m"||!value||!bounds)return;
    const measure=quantityDecimal(value);
    if(measure.n<=0n)return;
    const inside=views.filter(({bounds:frame,owner})=>row.ownerHandle===owner&&bounds.minX>frame.minX+tolerance&&bounds.maxX<frame.maxX-tolerance&&
      bounds.minY>frame.minY+tolerance&&bounds.maxY<frame.maxY-tolerance);
    add((inside.length===1?inside[0]!.counts:unassigned)[family],item.handle!,measure);
    add(overall[family],item.handle!,measure);
  }
  if(usedEntities.size!==geometry.rows.length||quantityFormat(overall.refrigerant.sum,9)!==totals.refrigerant||
    quantityFormat(overall.condensate.sum,9)!==totals.condensate)return;
  return cadHvacPipeFramesSchema.parse({kind:"cad-hvac-pipe-plan-frames.v1",geometrySnapshotId:geometry.snapshotId,ledgerSnapshotId:ledger.snapshotId,
    frameSnapshotId:frames.snapshotId,views:views.sort((a,b)=>a.bounds.minY-b.bounds.minY).map(({caption,frameHandle,labelHandle,counts})=>
      ({caption,frameHandle,labelHandle,...group(counts)})),unassigned:group(unassigned)});
}
