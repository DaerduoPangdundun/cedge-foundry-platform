import {z} from "zod";
import {readCadHvacLabelledFrames,HVAC_FRAME_LAYER} from "./cad_hvac_pipe_frames.js";
import {cadHvacSystemIdentifier,cadHvacSystemTag,readCadHvacSystemSymbols,readCadHvacRefrigerantMark} from "./cad_hvac_refrigerant_systems.js";
import {readCadHvacRoofFrame} from "./cad_hvac_roof_schematic.js";
import {pipeDistance,visiblePipeMeasure,type PipePoint} from "./cad_hvac_pipe_geometry.js";
import {uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import type {CadHvacTakeoff,HvacSelections} from "./cad_hvac_takeoff.js";

const handle=z.string().regex(/^[0-9A-F]{1,24}$/iu),floor=z.number().int().positive().max(999);
const view=z.strictObject({frame:handle,label:handle,caption:z.string().max(32),floors:z.array(floor).min(1).max(2)});
const tag=z.strictObject({label:handle,leader:handle,baseline:handle});
const station=z.strictObject({frame:handle,circles:z.array(handle).min(1).max(32),localMm:z.tuple([z.number(),z.number()]),radiusMm:z.number().positive(),modelElevationMeters:z.number(),
  tag:tag.optional(),route:handle.optional()});
export const cadHvacVerticalRisersSchema=z.strictObject({kind:z.literal("cad-hvac-riser-net-height-scenario.v1"),
  highestKnownFloor:floor.optional(),roof:z.strictObject({frame:handle,label:handle,levelFrame:handle,levelLabel:handle}),views:z.array(view).min(1).max(80),
  refrigerant:z.array(z.strictObject({identifier:cadHvacSystemIdentifier,serving:z.array(floor).min(1).max(160),top:station,plans:z.array(station).min(1).max(80)})).min(1).max(160),
  condensate:z.array(z.strictObject({alignmentSystem:cadHvacSystemIdentifier.optional(),plans:z.array(station).min(1).max(80)})).max(300),
  openDrain:z.array(station).max(300)});
type Evidence=z.infer<typeof cadHvacVerticalRisersSchema>;
type Station=z.infer<typeof station>;
type Bound={minX:number;maxX:number;minY:number;maxY:number};
type Frame=z.infer<typeof view>&{bounds:Bound;owner:string};
type Mark=ReturnType<typeof readCadHvacSystemSymbols>["marks"][number];
type Position={view:Frame;center:PipePoint;radius:number;record:Station;identifier?:string};
const inside=(b:Bound,x:number,y:number,r=0)=>x-r>b.minX&&x+r<b.maxX&&y-r>b.minY&&y+r<b.maxY;
const distance2=(a:number[],b:number[])=>Math.hypot(a[0]!-b[0]!,a[1]!-b[1]!);
const sameSize=(a:Bound,b:Bound,tol:number)=>Math.abs((a.maxX-a.minX)-(b.maxX-b.minX))<=tol&&Math.abs((a.maxY-a.minY)-(b.maxY-b.minY))<=tol;

function positions(marks:Mark[],views:Frame[],scale:number,tol:number){
  const result:Position[]=[],mm=(n:number)=>Number((n*scale*1000).toFixed(3));
  for(const m of marks.filter(m=>m.circle)){
    const inFrame=views.filter(v=>inside(v.bounds,m.center[0],m.center[1],m.radius+tol));
    if(inFrame.length!==1)continue;
    const view=inFrame[0]!,matches=result.filter(r=>r.view===view&&pipeDistance(m.center,r.center)<=tol&&Math.abs(m.radius-r.radius)<=tol);
    if(matches.length>1)return [];
    if(matches.length){
      if(matches[0]!.record.circles.includes(m.handle))return [];
      matches[0]!.record.circles.push(m.handle);
    }else result.push({view,center:m.center,radius:m.radius,record:{frame:view.frame,circles:[m.handle],
      localMm:[mm(m.center[0]-view.bounds.minX),mm(m.center[1]-view.bounds.minY)],radiusMm:mm(m.radius),modelElevationMeters:Number((m.center[2]*scale).toFixed(9))}});
  }
  for(const p of result)p.record.circles.sort();
  return result;
}

function servedFloors(identifier:string){
  const m=/^KT-(?:\((\d+)[~～](\d+)\)|(\d+))F-/iu.exec(identifier);
  if(!m)return [];
  const lo=Number(m[1]??m[3]),hi=Number(m[2]??m[3]);
  return lo>0&&hi<=999&&hi>=lo&&hi-lo<160?Array.from({length:hi-lo+1},(_,i)=>lo+i):[];
}

/** A witness at both ends of each gap is required. A shared plan can depict a higher floor's new riser on its lower-floor print. */
export function cadHvacRiserSchedule(r:Evidence){
  const frameFloors=new Map(r.views.map(v=>[v.frame,v.floors]));
  const floors=[...new Set(r.views.flatMap(v=>v.floors))].sort((a,b)=>a-b),last=Math.max(floors.at(-1)!,r.highestKnownFloor??0);
  const intervals=(plans:Station[],from:number,roof:boolean)=>{
    const observed=new Map(plans.flatMap(p=>(frameFloors.get(p.frame)??[]).filter(f=>f>=from).map(f=>[f,p] as const)));
    return floors.filter(f=>observed.has(f)&&(observed.has(f+1)||roof&&f===last));
  };
  const cold=r.refrigerant.map(s=>({id:s.identifier,floors:intervals(s.plans,Math.min(...s.serving),true)}));
  const water=r.condensate.map(s=>({id:s.plans[0]!.circles[0]!,floors:s.alignmentSystem?intervals(s.plans,0,false):[]}));
  const gaps=floors.map(f=>({from:f,to:f===last?"RF" as const:f+1,cold:cold.filter(v=>v.floors.includes(f)).map(v=>v.id),
    water:water.filter(v=>v.floors.includes(f)).map(v=>v.id)})).filter(g=>g.cold.length||g.water.length);
  return {floors,last,gaps,cold,water};
}

export function projectCadHvacVerticalRisers(t:CadHvacTakeoff,s:HvacSelections,scale:number,layers:{outdoor:string;refrigerantRisers:string;condensateRisers:string}){
  const {pipeFrames,roofLayers,refrigerantSystemGeometry,refrigerantSystemLedger,drainGeometry,drainLedger}=s;
  if(!Number.isFinite(scale)||scale<=0||!pipeFrames||!roofLayers||!refrigerantSystemGeometry||!refrigerantSystemLedger||!t.refrigerantSystems)return;
  const tol=.00002/scale,sha=t.sourceSha256;
  const layerIndex=uniqueDuctSourceRows(roofLayers.rows,r=>r.name);
  const open=(name:string)=>{const r=layerIndex.get(name);return r?.isOff==="false"&&r.isFrozen==="false";};
  if(![HVAC_FRAME_LAYER,layers.outdoor,layers.refrigerantRisers].every(open))return;
  const plans=readCadHvacLabelledFrames(pipeFrames,tol),roofLabels=readCadHvacLabelledFrames(pipeFrames,tol,t=>/^(?:屋面|屋顶)(?:层)?$/u.test(t)),
    drawing=readCadHvacRoofFrame(pipeFrames,tol);
  if(!plans||roofLabels?.length!==1||!drawing)return;
  const roof=roofLabels[0]!,b=drawing.frame.b;
  if(roof.owner!==drawing.frame.r.ownerHandle||!inside(roof.bounds,b.minX,b.minY,tol)||!inside(roof.bounds,b.maxX,b.maxY,tol))return;
  const floorViews=new Map(t.floorScenario?.views.map(v=>[v.frame,v]));
  const views:Frame[]=plans.flatMap(v=>{
    const f=floorViews.get(v.frameHandle);
    const floors=f?.label===v.labelHandle&&f.caption===v.caption?f.floors:/^\d+F$/u.test(v.caption)?[Number(v.caption.slice(0,-1))]:[];
    return floors.length?[{frame:v.frameHandle,label:v.labelHandle,caption:v.caption,floors,bounds:v.bounds,owner:v.owner}]:[];
  }).sort((a,b)=>a.floors[0]!-b.floors[0]!);
  if(!views.length||plans.length!==views.length||new Set(views.flatMap(v=>v.floors)).size!==views.flatMap(v=>v.floors).length||
     views.some(v=>v.owner!==roof.owner||!sameSize(v.bounds,views[0]!.bounds,tol)))return;
  const top:Frame={frame:drawing.frame.r.handle!,label:drawing.header.r.handle!,caption:"RF",floors:[],bounds:b,owner:roof.owner};
  const {marks,leaders}=readCadHvacSystemSymbols(sha,scale,{...refrigerantSystemGeometry,rows:refrigerantSystemGeometry.rows.filter(r=>r.ownerHandle===roof.owner)},refrigerantSystemLedger,{riser:layers.refrigerantRisers,label:layers.outdoor});
  const tags=s.texts.rows.filter(r=>r.entityType==="TEXT"&&r.layer===layers.outdoor&&r.containerName==="Model"&&cadHvacSystemIdentifier.safeParse(r.plainText).success);
  const all=positions(marks,[...views,top],scale,tol);
  for(const p of all){
    const localLabels=tags.filter(r=>inside(p.view.bounds,Number(r.insertX),Number(r.insertY)));
    const named=cadHvacSystemTag(p.center,leaders,localLabels,tol);
    if(named){
      const {identifier,...tag}=named;
      p.identifier=identifier;p.record.tag=tag;
    }
  }
  const floorMarks=all.filter(p=>p.view!==top),tops=all.filter(p=>p.view===top&&p.identifier);
  const important=new Map(t.refrigerantSystems.systems.flatMap(s=>s.anchor.circles.map(h=>[h,s] as const)));
  for(const p of floorMarks){
    const routes=[...new Set(p.record.circles.map(c=>important.get(c)).filter(v=>v!==undefined))];
    if(routes.length===1&&routes[0]!.frame===p.view.frame&&routes[0]!.anchor.label===p.record.tag?.label&&routes[0]!.identifier===p.identifier)
      p.record.route=routes[0]!.anchor.route;
  }
  const matches=(a:Position,b:Position)=>distance2(a.record.localMm,b.record.localMm)<=.021&&Math.abs(a.record.radiusMm-b.record.radiusMm)<=.021;
  const refrigerant:Evidence["refrigerant"]=[];
  for(const high of tops){
    const identifier=high.identifier!,serving=servedFloors(identifier),named=floorMarks.filter(r=>r.identifier===identifier);
    if(tops.filter(p=>p.identifier===identifier).length!==1||!named.length||!serving.length||!named.every(p=>matches(p,named[0]!))||
       !serving.every(f=>named.some(p=>p.view.floors.includes(f)))||named.some(p=>!p.view.floors.some(f=>serving.includes(f))))continue;
    const plans=floorMarks.filter(p=>matches(p,named[0]!));
    if(plans.some(p=>p.identifier&&p.identifier!==identifier||!p.view.floors.some(f=>f>=serving[0]!))||
       new Set(plans.map(p=>p.view.frame)).size!==plans.length)continue;
    const paired=plans.every(p=>!p.identifier||p.record.route||floorViews.get(p.view.frame)?.corroboration.some(c=>c.identifier===identifier&&
      c.inside===p.record.tag?.label&&c.independent.includes(high.record.tag!.label)));
    if(paired)refrigerant.push({identifier,serving,top:high.record,plans:plans.map(p=>p.record).sort((a,b)=>views.findIndex(v=>v.frame===a.frame)-views.findIndex(v=>v.frame===b.frame))});
  }
  if(!refrigerant.length)return;
  refrigerant.sort((a,b)=>a.serving[0]!-b.serving[0]!||a.identifier.localeCompare(b.identifier));
  const condensate:Evidence["condensate"]=[],openDrain:Station[]=[];
  if(open(layers.condensateRisers)&&drainGeometry&&drainLedger&&t.condensateNetwork){
    const ledger=uniqueDuctSourceRows(drainLedger.rows,r=>r.entityId);
    const drainMarks=drainGeometry.rows.flatMap(row=>{
      if(row.ownerHandle!==roof.owner||row.layer!==layers.condensateRisers||row.entityType!=="CIRCLE")return [];
      const length=visiblePipeMeasure(row,ledger,sha),mark=length&&readCadHvacRefrigerantMark(row,length,scale);
      return mark?[mark]:[];
    });
    const connections=new Map(t.condensateNetwork.networks.map(n=>[n.circle,n]));
    const grouped=new Set<Position>(),connected=positions(drainMarks,views,scale,tol).filter(p=>{
      const ends=p.record.circles.flatMap(c=>connections.get(c)??[]);
      if(ends.length===1&&ends[0]!.frame===p.view.frame){
        p.record.route=ends[0]!.rimPipe;return true;
      }
      openDrain.push(p.record);return false;
    }).sort((a,b)=>a.view.floors[0]!-b.view.floors[0]!);
    for(const p of connected){
      if(grouped.has(p))continue;
      const same=connected.filter(n=>!grouped.has(n)&&matches(p,n)),unique=new Set(same.map(n=>n.view.frame)).size===same.length;
      const ref=unique&&refrigerant.find(sys=>same.every(n=>sys.plans.some(st=>st.frame===n.view.frame)));
      if(ref){
        // Verify the drain offset against a second, independently named refrigerant position on each compared sheet.
        const offsets=same.map(n=>{const c=ref.plans.find(st=>st.frame===n.view.frame)!;return n.record.localMm.map((x,i)=>x-c.localMm[i]!);});
        if(offsets.every(v=>distance2(v,offsets[0]!)<=.021)){
          same.forEach(n=>grouped.add(n));condensate.push({alignmentSystem:ref.identifier,plans:same.map(n=>n.record)});continue;
        }
      }
      grouped.add(p);condensate.push({plans:[p.record]});
    }
  }
  const mappedTop=Math.max(...views.flatMap(v=>v.floors));
  const knownTop=Math.max(mappedTop,...[...floorViews.values()].flatMap(v=>v.floors),...tops.flatMap(p=>servedFloors(p.identifier!)));
  return cadHvacVerticalRisersSchema.parse({kind:"cad-hvac-riser-net-height-scenario.v1",
    ...(knownTop>mappedTop?{highestKnownFloor:knownTop}:{}),
    roof:{frame:top.frame,label:top.label,levelFrame:roof.frameHandle,levelLabel:roof.labelHandle},
    views:views.map(({frame,label,caption,floors})=>({frame,label,caption,floors})),refrigerant,condensate,openDrain});
}
