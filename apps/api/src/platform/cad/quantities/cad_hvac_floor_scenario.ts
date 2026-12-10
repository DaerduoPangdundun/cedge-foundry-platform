import {z} from "zod";
import {readCadHvacCurveBounds,readCadHvacPlanFrame} from "./cad_hvac_pipe_frames.js";
import {uniqueDuctSourceRows,readDuctHandle} from "./cad_hvac_duct_surface.js";
import {cadHvacDuctFittingSizeKey} from "./cad_hvac_duct_fittings.js";
import {cadHvacSizedSections} from "./cad_hvac_branch_sizing.js";
import {cadHvacOpenCapacitySections} from "./cad_hvac_interbranch_materials.js";
import type {CadHvacTakeoff,HvacSourceSelection} from "./cad_hvac_takeoff.js";

const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu),n=z.number().finite().nonnegative(),count=z.number().int().nonnegative();
const amounts=z.strictObject({refrigerantMeters:n,condensateMeters:n,ductMeters:n,ductSquareMeters:n,
  indoorUnits:count,outletSymbols:count,refrigerantFittings:count,ductFlanges:count});
const floorLabel=z.strictObject({floor:z.number().int().positive().max(999),identifier:z.string().max(80),inside:handle,independent:z.array(handle).min(1).max(8)});
const frameQuantity=z.strictObject({frame:handle,quantity:n,handles:z.array(handle).min(1).max(1500)});
const specification=z.strictObject({rowId:z.string().min(1).max(120),unit:z.enum(["处","m²"]),drawnQuantity:n,projectedQuantity:n,
  frames:z.array(frameQuantity).min(1).max(80)});
const copperTotal=z.strictObject({diameterMm:z.number().positive(),drawnMeters:n,projectedMeters:n});
const floorCopper=copperTotal.extend({frames:z.array(z.strictObject({frame:handle,meters:n})).min(1).max(80)});
export const cadHvacFloorScenarioSchema=z.strictObject({kind:z.literal("cad-hvac-shared-floor-scenario.v1"),basis:z.literal("conditional_repetition_of_depicted_plan"),
  floorCount:z.number().int().min(2).max(160),drawn:amounts,projected:amounts,
  specifications:z.array(specification).max(160).optional(),
  localCopper:z.array(floorCopper).min(1).max(160).optional(),
  views:z.array(z.strictObject({frame:handle,caption:z.string().max(32),label:handle,floors:z.array(z.number().int().positive().max(999)).min(1).max(2),
    corroboration:z.array(floorLabel).max(2),quantities:amounts})).min(1).max(80)});
export const cadHvacFloorSummarySchema=cadHvacFloorScenarioSchema.pick({basis:true,floorCount:true,drawn:true,projected:true}).extend({
  frameCount:z.number().int().positive().max(80),localCopper:z.array(copperTotal).min(1).max(160).optional()});
export const cadHvacFloorSummary=(f:z.infer<typeof cadHvacFloorScenarioSchema>)=>({basis:f.basis,floorCount:f.floorCount,frameCount:f.views.length,drawn:f.drawn,projected:f.projected,
  ...(f.localCopper?{localCopper:f.localCopper.map(({diameterMm,drawnMeters,projectedMeters})=>({diameterMm,drawnMeters,projectedMeters}))}:{})});
type Amount=z.infer<typeof amounts>;
type View=z.infer<typeof cadHvacFloorScenarioSchema>["views"][number];
type Source=HvacSourceSelection;
type Bounds={minX:number;maxX:number;minY:number;maxY:number};
const zero=():Amount=>({refrigerantMeters:0,condensateMeters:0,ductMeters:0,ductSquareMeters:0,indoorUnits:0,outletSymbols:0,refrigerantFittings:0,ductFlanges:0});
const keys=Object.keys(zero()) as (keyof Amount)[];
const xy=(x:number,y:number):Bounds=>({minX:x,maxX:x,minY:y,maxY:y});
type SystemLabel={floor:number;hp:number;tag:string;handle:string;frame:string|null;outside:boolean};

/** Expand only located, sized pipe intervals. Each side of a pipe may claim a station interval once. */
export function projectCadHvacFloorCopper(t:Pick<CadHvacTakeoff,"rows"|"pipePlanFrames"|"feedSizing"|"branchSizing"|"pipeSizing"|"terminalContacts">,
  views:ReadonlyMap<string,Pick<View,"floors">>):z.infer<typeof floorCopper>[]|undefined{
  const expected=new Map(t.rows.flatMap(row=>row.id.startsWith("pipe:copper:")&&row.conditionalDrawingMeters!==undefined?
    [[Number(row.id.slice("pipe:copper:".length)),row.conditionalDrawingMeters] as const]:[]));
  if(!expected.size||!t.pipePlanFrames)return;
  const owners=new Map<string,string>();
  for(const view of t.pipePlanFrames.views)for(const route of view.refrigerant.handles){
    if(owners.has(route))return;
    owners.set(route,view.frameHandle);
  }
  const sections=[...cadHvacSizedSections(t),...(t.branchSizing?.materialNotes?cadHvacOpenCapacitySections(t).map(s=>({
    frame:s.frame,spans:s.spans,gasMm:s.gas.diameterMm,liquidMm:s.liquid.diameterMm})):[])];
  const bySize=new Map<number,Map<string,number>>(),claimed=new Map<string,{start:number;end:number}[]>();
  for(const section of sections)for(const side of ["gasMm","liquidMm"] as const){
    const size=section[side];
    if(size===undefined||!expected.has(size))continue;
    const byFrame=bySize.get(size)??new Map<string,number>();
    for(const span of section.spans){
      if(!views.has(section.frame)||owners.get(span.route)!==section.frame)return;
      const start=Math.min(span.fromMeters,span.toMeters),end=Math.max(span.fromMeters,span.toMeters);
      if(Math.abs(end-start-span.meters)>1e-7)return;
      const key=span.route+"/"+side,intervals=claimed.get(key)??[];
      intervals.push({start,end});claimed.set(key,intervals);
      byFrame.set(section.frame,(byFrame.get(section.frame)??0)+span.meters);
    }
    bySize.set(size,byFrame);
  }
  for(const intervals of claimed.values()){
    intervals.sort((a,b)=>a.start-b.start);
    if(intervals.some((span,i)=>i>0&&span.start<intervals[i-1]!.end-1e-7))return;
  }
  const round=(v:number)=>Number(v.toFixed(9)),result:z.infer<typeof floorCopper>[]=[];
  for(const [diameterMm,expectedMeters] of expected){
    const byFrame=bySize.get(diameterMm);
    if(!byFrame?.size)return;
    let drawn=0,projected=0;
    const frames=[];
    for(const [frame,view] of views){
      const meters=byFrame.get(frame);
      if(meters===undefined)continue;
      drawn+=meters;projected+=meters*view.floors.length;frames.push({frame,meters:round(meters)});
    }
    if(Math.abs(drawn-expectedMeters)>1e-7)return;
    result.push({diameterMm,drawnMeters:round(drawn),projectedMeters:round(projected),frames});
  }
  return result.sort((a,b)=>a.diameterMm-b.diameterMm);
}

export function corroborateCadHvacSharedFloors(frame:string,floors:number[],labels:SystemLabel[]){
  const inside=labels.filter(r=>r.frame===frame),proof:View["corroboration"]=[];
  if(floors.length!==2||new Set(floors).size!==2||inside.length!==floors.length||new Set(inside.map(l=>l.hp)).size!==1)return;
  for(const floor of floors){
    const match=inside.filter(l=>l.floor===floor);
    if(match.length!==1)return;
    const item=match[0]!,outside=labels.filter(l=>l.outside&&l.tag===item.tag);
    if(!outside.length||outside.length>8||labels.some(l=>l.floor===floor&&l.tag!==item.tag))return;
    proof.push({floor,identifier:item.tag,inside:item.handle,independent:outside.map(l=>l.handle)});
  }
  return proof;
}

/** Project a separately labelled floor scenario only when every component category reconciles by frame. */
export function projectCadHvacFloorScenario(input:{takeoff:Omit<CadHvacTakeoff,"floorScenario">;scale:number;frames:Source;texts:Source;
  ducts:Source;outlets:Source["rows"];outletSizes:Map<string,string>;outdoorLabelLayer:string;allEquipmentVisible:boolean}){
  const {takeoff:t,scale}=input,{pipePlanFrames:plan,condensateRoutes:drain,terminalContacts,ductSurface,ductFittings,ductFlanges,pipeFittings}=t;
  if(!(scale>0)||!input.allEquipmentVisible||!plan||!drain||!terminalContacts||!ductSurface||!ductFittings||!ductFlanges||!pipeFittings||
    plan.unassigned.refrigerant.handles.length||plan.unassigned.condensate.handles.length||!plan.views.some(v=>v.caption.includes("/")))return;
  const tol=0.00002/scale,usedFloors=new Set<number>(),rawFrames=uniqueDuctSourceRows(input.frames.rows,r=>r.handle),frames=new Map<string,Bounds>(),views=new Map<string,View>();
  for(const v of plan.views){
    const row=rawFrames.get(v.frameHandle),bounds=row&&readCadHvacPlanFrame(row,tol),floors=v.caption.slice(0,-1).split("/").map(Number);
    if(!bounds||floors.some(f=>f<=0||!Number.isInteger(f)||usedFloors.has(f))||new Set(floors).size!==floors.length)return;
    for(const f of floors)usedFloors.add(f);
    frames.set(v.frameHandle,bounds);
    views.set(v.frameHandle,{frame:v.frameHandle,caption:v.caption,label:v.labelHandle,floors,corroboration:[],quantities:{...zero(),refrigerantMeters:Number(v.refrigerant.meters)}});
  }
  const enclosing=(b:Bounds)=>[...frames].filter(([,f])=>b.minX>f.minX+tol&&b.maxX<f.maxX-tol&&b.minY>f.minY+tol&&b.maxY<f.maxY-tol);
  const where=(b:Bounds)=>{const match=enclosing(b);return match.length===1?views.get(match[0]![0]):undefined;};
  const labels=input.texts.rows.filter(r=>r.containerName==="Model"&&r.layer===input.outdoorLabelLayer&&r.entityType==="TEXT"&&readDuctHandle(r.handle)).flatMap(r=>{
    const m=/^KT-(\d{1,3})F-(\d{1,3})HP$/iu.exec(r.plainText??"");
    if(!m||!r.insertX?.trim()||!r.insertY?.trim())return [];
    const x=Number(r.insertX),y=Number(r.insertY);
    if(!Number.isFinite(x)||!Number.isFinite(y))return [];
    const boxes=enclosing(xy(x,y));
    return [{floor:Number(m[1]),hp:Number(m[2]),tag:r.plainText!,handle:r.handle!,frame:boxes.length===1?boxes[0]![0]:null,outside:boxes.length===0}];
  });
  for(const v of views.values())if(v.floors.length>1){
    const proof=corroborateCadHvacSharedFloors(v.frame,v.floors,labels);
    if(!proof)return;v.corroboration=proof;
  }
  for(const s of drain.segments){
    const v=views.get(s.frame??"");if(!v)return;
    if(s.role==="straight"||s.role==="connected_arc")v.quantities.condensateMeters+=Number(s.meters);
  }
  if(terminalContacts.rows.length!==t.checks.indoorSymbols||input.outlets.length!==t.checks.outletSymbols)return;
  const grouped=new Map<string,Map<string,z.infer<typeof frameQuantity>>>(),instances=new Set<string>();
  function record(rowId:string,frame:string,handles:string[],quantity:number){
    if(!handles.length||new Set(handles).size!==handles.length||handles.some(h=>!readDuctHandle(h)||instances.has(h)))return false;
    const groups=grouped.get(rowId)??new Map<string,z.infer<typeof frameQuantity>>();
    const entry=groups.get(frame)??{frame,quantity:0,handles:[]};
    for(const h of handles){instances.add(h);entry.handles.push(h);}
    entry.quantity+=quantity;
    groups.set(frame,entry);grouped.set(rowId,groups);
    return true;
  }
  for(const e of terminalContacts.rows){
    const v=views.get(e.frame??"");
    if(!v||!record(`indoor:${e.capacityKw??"unassigned"}`,v.frame,[e.equipment],1))return;
    v.quantities.indoorUnits++;
  }
  for(const e of input.outlets){
    const v=e.insertX?.trim()&&e.insertY?.trim()?where(xy(Number(e.insertX),Number(e.insertY))):undefined;
    const size=input.outletSizes.get(e.handle!);
    if(!v||!record(`outlet:${size?.replace("×","x")??"unassigned"}`,v.frame,[e.handle!],1))return;
    v.quantities.outletSymbols++;
  }
  const native=uniqueDuctSourceRows(input.ducts.rows,r=>r.handle);
  function ductView(h:string){const row=native.get(h),b=row&&readCadHvacCurveBounds(row);return b&&where(b);}
  const straight=(width:number,height:number)=>`duct:surface:${width}x${height}`;
  const pieces=[...ductSurface.segments.map(s=>({rowId:straight(s.widthMm,s.heightMm),handles:[s.centerlineHandle],length:Number(s.lengthMeters),area:Number(s.areaSquareMeters)})),
    ...ductFittings.pieces.map(p=>({rowId:p.kind==="unlabeled_straight"?straight(p.widthsMm[0]!,p.heightMm):`duct:${cadHvacDuctFittingSizeKey(p)}`,
      handles:p.centerlineHandles,length:p.lengthMeters,area:p.areaSquareMeters}))];
  for(const piece of pieces){
    const v=ductView(piece.handles[0]!);
    if(!v||piece.handles.some(h=>ductView(h)!==v)||!record(piece.rowId,v.frame,piece.handles,piece.area))return;
    v.quantities.ductMeters+=piece.length;v.quantities.ductSquareMeters+=piece.area;
  }
  for(const f of ductFlanges.pieces){
    const v=ductView(f.flangeHandle);
    if(!v||ductView(f.openingHandle)!==v||!record(`duct:flanges:${f.widthMm}x${f.heightMm}`,v.frame,[f.flangeHandle],1))return;
    v.quantities.ductFlanges++;
  }
  const pipeFrames=new Map(plan.views.flatMap(v=>v.refrigerant.handles.map(h=>[h,v.frameHandle] as const)));
  for(const f of pipeFittings.pieces){const v=views.get(pipeFrames.get(f.connectedPipeHandle)??"");if(!v)return;v.quantities.refrigerantFittings++;}
  const drawn=zero(),projected=zero();
  for(const v of views.values())for(const k of keys){drawn[k]+=v.quantities[k];projected[k]+=v.floors.length*v.quantities[k];}
  function reconciled(actual:number,expected:string|number|null|undefined){return expected!==null&&expected!==undefined&&Math.abs(actual-Number(expected))<0.00001;}
  if(!reconciled(drawn.ductMeters,t.rows.find(r=>r.id==="duct:centerline")?.quantity)||!reconciled(drawn.refrigerantMeters,t.rows.find(r=>r.id==="pipe:refrigerant")?.quantity)||
    !reconciled(drawn.ductSquareMeters,Number(ductSurface.areaSquareMeters)+ductFittings.areaSquareMeters)||!reconciled(drawn.condensateMeters,drain.routeMeters))return;
  for(const v of [drawn,projected,...[...views.values()].map(v=>v.quantities)])for(const k of keys)v[k]=Number(v[k].toFixed(6));
  const specifications:z.infer<typeof specification>[]=[];
  for(const [rowId,byFrame] of grouped){
    const frames=[...byFrame.values()],source=t.rows.find(r=>r.id===rowId);
    const drawn=frames.reduce((sum,f)=>sum+f.quantity,0),projected=frames.reduce((sum,f)=>sum+views.get(f.frame)!.floors.length*f.quantity,0);
    if(!source||(source.unit!=="处"&&source.unit!=="m²")||!reconciled(drawn,source.quantity))return;
    specifications.push({rowId,unit:source.unit,drawnQuantity:Number(drawn.toFixed(9)),projectedQuantity:Number(projected.toFixed(9)),
      frames:frames.map(f=>({...f,quantity:Number(f.quantity.toFixed(9))}))});
  }
  const localCopper=projectCadHvacFloorCopper(t,views);
  return cadHvacFloorScenarioSchema.parse({kind:"cad-hvac-shared-floor-scenario.v1",basis:"conditional_repetition_of_depicted_plan",
    floorCount:usedFloors.size,drawn,projected,views:[...views.values()],specifications,...(localCopper?{localCopper}:{})});
}
