import {z} from "zod";
import {readDuctHandle,readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {readCadHvacFittingPorts,type cadHvacPipeFittingsSchema} from "./cad_hvac_pipe_fittings.js";
import type {cadHvacPipeFramesSchema} from "./cad_hvac_pipe_frames.js";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {pipeDistance as distance,finitePipePoint as point,pipePortIndex as pointIndex,visiblePipeMeasure as verifiedMeasure,
  type PipePoint as Point} from "./cad_hvac_pipe_geometry.js";
import {quantityAdd,quantityDecimal,quantityFormat} from "./quantity_decimal.js";
import {projectCadHvacPipeCrossings,cadHvacPipeCrossingsSchema,type CrossoverComponent} from "./cad_hvac_pipe_crossings.js";

const handle=z.string().regex(/^[0-9a-f]{1,24}$/iu);
const handles=z.array(handle).max(3000);
const meters=z.string().regex(/^\d+(?:\.\d{1,9})?$/u).max(30);
export const cadHvacSystemIdentifier=z.string().regex(/^KT-(?:\d+|\(\d+[~～]\d+\))F-\d{1,3}HP$/iu);
const identifier=cadHvacSystemIdentifier;
const sourceId=z.string().min(1).max(512);
const coordinate=z.tuple([z.number().finite(),z.number().finite(),z.number().finite()]);
const anchorSchema=z.strictObject({circles:z.array(handle).min(1).max(32),route:handle,leader:handle,baseline:handle,label:handle});
const networkSchema=z.strictObject({
  identifier,frame:handle,caption:z.string().min(1).max(64),anchor:anchorSchema,
  routeHandles:handles,meters,fittingHandles:handles,connectionMarks:handles,
});
export const cadHvacRefrigerantSystemsSchema=z.strictObject({
  kind:z.literal("cad-hvac-refrigerant-systems.v1"),
  geometrySnapshotId:sourceId,ledgerSnapshotId:sourceId,labelSnapshotId:sourceId,
  coordinateSource:z.strictObject({geometrySnapshotId:sourceId,ledgerSnapshotId:sourceId,metersPerUnit:z.number().finite().positive()}).optional(),
  segments:z.array(z.strictObject({handle,frame:handle.nullable(),meters,endpoints:z.tuple([coordinate,coordinate]).optional()})).min(1).max(3000),
  systems:z.array(networkSchema).min(1).max(160),
  crossings:cadHvacPipeCrossingsSchema.optional(),
  terminalConnections:z.strictObject({meters,groups:z.array(z.strictObject({frame:handle,label:handle,equipment:handle,routeHandles:handles,meters})).min(1).max(1500)}).optional(),
  repeatedPlans:z.strictObject({meters,groups:z.array(z.strictObject({frame:handle,label:handle,outletPipe:handle,routeHandles:handles,meters})).min(1).max(160)}).optional(),
  tracedMeters:meters,unassigned:z.strictObject({meters,routeHandles:handles,unanchoredGroups:z.array(handles).max(1500).optional()}),
});
type Line=[Point,Point];
type Row=Record<string,string>;
type Route={handle:string;line:Line;value:string;frame?:string};
type RoundMark={handle:string;center:Point;radius:number;circle:boolean;owner?:string;startDegrees?:number};
type Port={point:Point;handle:string};
type Anchor={circle:string;route:string;tag?:{identifier:string;leader:string;baseline:string;label:string}};
type Source=HvacSourceSelection;

const sum=(routes:Route[])=>quantityFormat(routes.reduce((s,r)=>quantityAdd(s,quantityDecimal(r.value)),quantityDecimal("0")),9);

export function readCadHvacRefrigerantMark(row:Row,metersValue:string,scale:number):RoundMark|undefined{
  const a=JSON.parse(row.geometryJson??"null"),circle=row.entityType==="CIRCLE";
  if((!circle&&row.entityType!=="ARC")||a?.type!==row.entityType||!point(a.center)||
    a.extrusion!==undefined||!Number.isFinite(a.radius)||a.radius<=0)return;
  if(!circle&&(!Number.isFinite(a.startAngle)||!Number.isFinite(a.endAngle)||
    Math.abs(((a.endAngle-a.startAngle)%360+360)%360-270)>0.00001))return;
  const circumference=2*Math.PI*a.radius*scale;
  if(Math.abs(Number(metersValue)-circumference*(circle?1:0.75))>0.00002)return;
  return {handle:row.handle!,center:a.center,radius:a.radius,circle,...(!circle?{owner:row.ownerHandle,startDegrees:a.startAngle}:{})};
}

function aligned(line:Line,origin:Point,axis:Point,tolerance:number){
  const length=Math.hypot(axis[0],axis[1]);
  if(length<=tolerance)return;
  const x=axis[0]/length,y=axis[1]/length;
  if(line.some(p=>Math.abs(p[2]-origin[2])>tolerance||Math.abs((p[0]-origin[0])*y-(p[1]-origin[1])*x)>tolerance))return;
  return line.map(p=>(p[0]-origin[0])*x+(p[1]-origin[1])*y);
}

export function cadHvacSystemTag(center:Point,leaders:{handle:string;line:Line}[],labels:Row[],tolerance:number){
  const found=[];
  for(const leader of leaders){
    const at=leader.line.findIndex(p=>distance(p,center)<=tolerance);
    if(at<0||Math.abs(leader.line[0][1]-leader.line[1][1])<=tolerance)continue;
    const knee=leader.line[1-at]!;
    for(const baseline of leaders){
      const [p,q]=baseline.line;
      if(Math.abs(p[1]-q[1])>tolerance||Math.abs(p[2]-q[2])>tolerance||!baseline.line.some(e=>distance(e,knee)<=tolerance))continue;
      const left=Math.min(p[0],q[0]),right=Math.max(p[0],q[0]);
      for(const label of labels){
        const x=Number(label.insertX),y=Number(label.insertY),height=Number(label.height);
        if(label.insertZ?.trim()&&Math.abs(Number(label.insertZ)-p[2])<=tolerance&&Number(label.rotation)===0&&
          height>tolerance&&x>=left&&x<right&&x-left<=height&&y>p[1]&&y-p[1]<height){
          found.push({identifier:label.plainText!,label:label.handle!,leader:leader.handle,baseline:baseline.handle});
        }
      }
    }
  }
  if(found.length===1)return found[0];
}

export function readCadHvacSystemSymbols(sha:string,scale:number,source:Source,sourceLedger:Source,layers:{riser:string;label:string}){
  const ledger=uniqueDuctSourceRows(sourceLedger.rows,r=>r.entityId);
  const marks:RoundMark[]=[],leaders:{handle:string;line:Line}[]=[];
  for(const row of source.rows){
    const value=verifiedMeasure(row,ledger,sha);
    if(!value)continue;
    if(row.layer===layers.riser){
      const mark=readCadHvacRefrigerantMark(row,value,scale);
      if(mark)marks.push(mark);
    }else if(row.layer===layers.label){
      const line=readDuctLine(row);
      if(line&&Math.abs(distance(...line)*scale-Number(value))<=0.00002)leaders.push({handle:row.handle!,line});
    }
  }
  return {marks,leaders};
}

export function projectCadHvacRefrigerantSystems(input:{
  sha:string;scale:number;frames:z.infer<typeof cadHvacPipeFramesSchema>;fittings?:z.infer<typeof cadHvacPipeFittingsSchema>;
  routes:Source;routeLedger:Source;fittingGeometry?:Source;marks:Source;markLedger:Source;texts:Source;
  layers:{route:string;riser:string;label:string;crossing?:string};total:string;
}){
  const {sha,scale,frames,layers}=input;
  if(!Number.isFinite(scale)||scale<=0||input.marks.rows.length>3000||input.routes.rows.length>3000)return;
  const tolerance=0.00002/scale;
  const routeLedger=uniqueDuctSourceRows(input.routeLedger.rows,r=>r.entityId);
  const frameOf=new Map(frames.views.flatMap(v=>v.refrigerant.handles.map(h=>[h,v.frameHandle] as const)));
  const routes:Route[]=[];
  for(const row of input.routes.rows.filter(r=>r.layer===layers.route)){
    const value=verifiedMeasure(row,routeLedger,sha);
    if(!value)continue;
    const line=readDuctLine(row);
    if(!line||Math.abs(distance(...line)*scale-Number(value))>0.00002)return;
    routes.push({handle:row.handle!,value,line,frame:frameOf.get(row.handle!)});
  }
  const expected=[...frameOf.keys(),...frames.unassigned.refrigerant.handles].sort();
  if(!routes.length||routes.length!==expected.length||routes.map(r=>r.handle).sort().some((h,i)=>h!==expected[i])||sum(routes)!==input.total)return;
  const byHandle=new Map(routes.map(r=>[r.handle,r]));
  const labels=input.texts.rows.filter(row=>row.containerName==="Model"&&row.layer===layers.label&&
    row.entityType==="TEXT"&&readDuctHandle(row.handle)!==undefined&&identifier.safeParse(row.plainText).success);
  if(!labels.length)return;
  const {marks,leaders}=readCadHvacSystemSymbols(sha,scale,input.marks,input.markLedger,layers);
  if(!marks.some(m=>m.circle)||!leaders.length)return;
  const graph=new Map<string,Set<string>>();
  function link(a:string,b:string){
    if(a===b)return;
    if(!graph.has(a))graph.set(a,new Set());
    if(!graph.has(b))graph.set(b,new Set());
    graph.get(a)!.add(b);graph.get(b)!.add(a);
  }
  const endpoints=routes.flatMap(r=>r.line.map(point=>({point,handle:r.handle})));
  const ports=[...endpoints],fittingHandles=new Set<string>();
  const fittingRows=new Map(input.fittingGeometry?.rows.map(row=>[row.handle!,row]));
  for(const piece of input.fittings?.pieces??[]){
    const points=readCadHvacFittingPorts(piece.symbolHandles,fittingRows);
    if(!points)return;
    const [tip,end]=points,axis:Point=[end[0]-tip[0],end[1]-tip[1],0],handle=piece.symbolHandles[0];
    fittingHandles.add(handle);
    for(const point of points){
      ports.push({point,handle});
      for(const route of routes){
        const along=aligned(route.line,point,axis,tolerance);
        // Accept a drawn port embedded along a pipe, never a bare crossing of two routes.
        if(along&&Math.min(...along)<-tolerance&&Math.max(...along)>tolerance)link(handle,route.handle);
      }
    }
  }
  const nearPort=pointIndex(ports),nearPipe=pointIndex(endpoints);
  for(const port of ports)for(const other of nearPort(port.point,tolerance)){
    if(distance(port.point,other.point)<=tolerance)link(port.handle,other.handle);
  }
  const anchors:Anchor[]=[],arcHandles=new Set<string>();
  for(const mark of marks){
    const candidates=nearPipe(mark.center,mark.radius+tolerance);
    const rim=candidates.filter(port=>{
      if(Math.abs(distance(port.point,mark.center)-mark.radius)>tolerance||Math.abs(port.point[2]-mark.center[2])>tolerance)return false;
      const axis:Point=[port.point[0]-mark.center[0],port.point[1]-mark.center[1],0];
      const along=aligned(byHandle.get(port.handle)!.line,mark.center,axis,tolerance);
      return along&&Math.max(...along)>mark.radius+tolerance;
    });
    if(mark.circle){
      // An ambiguous contact prevents assignment to a system through a different root.
      const tag=rim.length===1?cadHvacSystemTag(mark.center,leaders,labels,tolerance):undefined;
      for(const port of rim)anchors.push({circle:mark.handle,route:port.handle,tag});
    }else{
      const center=candidates.filter(port=>distance(port.point,mark.center)<=tolerance);
      if(center.length!==1||rim.length!==1||center[0]!.handle===rim[0]!.handle)continue;
      link(center[0]!.handle,mark.handle);link(mark.handle,rim[0]!.handle);
      arcHandles.add(mark.handle);
    }
  }
  const visited=new Set<string>(),unassigned:Route[]=[],traced:Route[]=[];
  const systems:z.infer<typeof networkSchema>[]=[];
  const components:CrossoverComponent[]=[];
  for(const route of routes){
    if(visited.has(route.handle))continue;
    const members=new Set([route.handle]),stack=[route.handle];
    while(stack.length){
      for(const h of graph.get(stack.pop()!)??[])if(!members.has(h)){members.add(h);stack.push(h);}
    }
    const lines:Route[]=[];
    for(const h of members){
      visited.add(h);const line=byHandle.get(h);if(line)lines.push(line);
    }
    const roots=anchors.filter(a=>members.has(a.route));
    const root=roots[0],tag=root?.tag,frame=frames.views.find(v=>v.frameHandle===route.frame);
    const sameFrame=frame&&lines.every(l=>l.frame===route.frame);
    if(!root||!tag||!sameFrame||
      roots.length>32||roots.some(a=>a.route!==root.route||a.tag?.label!==tag.label||a.tag.leader!==tag.leader||a.tag.baseline!==tag.baseline)){
      components.push({routes:lines,frame:route.frame,blocked:!!roots.length||!sameFrame});
      unassigned.push(...lines);continue;
    }
    components.push({routes:lines,frame:frame.frameHandle,identifier:tag.identifier,label:tag.label,blocked:false});
    traced.push(...lines);
    systems.push({identifier:tag.identifier,caption:frame.caption,frame:frame.frameHandle,
      anchor:{circles:roots.map(a=>a.circle).sort(),route:root.route,leader:tag.leader,baseline:tag.baseline,label:tag.label},
      routeHandles:lines.map(l=>l.handle).sort(),meters:sum(lines),fittingHandles:[...members].filter(h=>fittingHandles.has(h)).sort(),
      connectionMarks:[...members].filter(h=>arcHandles.has(h)).sort()});
  }
  if(!systems.length||systems.length>160||traced.length+unassigned.length!==routes.length)return;
  const waterFrames=new Map(frames.views.flatMap(v=>v.condensate.handles.map(h=>[h,v.frameHandle] as const)));
  const crossingPipes=input.routes.rows.flatMap(row=>{
    const frame=waterFrames.get(row.handle!);
    if(!layers.crossing||row.layer!==layers.crossing||row.entityType!=="LINE"||!frame)return [];
    const value=verifiedMeasure(row,routeLedger,sha),line=readDuctLine(row);
    return value&&line&&Math.abs(distance(...line)*scale-Number(value))<=0.00002?[{handle:row.handle!,frame,line}]:[];
  });
  const crossings=projectCadHvacPipeCrossings({scale,routes,crossingPipes,components,ports});
  const inferred=new Set(crossings?.groups.flatMap(group=>group.routeHandles));
  const unresolved=unassigned.filter(r=>!inferred.has(r.handle));
  const unanchoredGroups=components.filter(c=>!c.blocked&&!c.label&&c.routes.length>0&&c.routes.every(r=>!inferred.has(r.handle)))
    .map(c=>c.routes.map(r=>r.handle).sort());
  if(traced.length+inferred.size+unresolved.length!==routes.length)return;
  const segments=routes.map(r=>({handle:r.handle,frame:r.frame??null,meters:quantityFormat(quantityDecimal(r.value),9),endpoints:r.line}));
  return cadHvacRefrigerantSystemsSchema.parse({kind:"cad-hvac-refrigerant-systems.v1",geometrySnapshotId:input.marks.snapshotId,segments,
    ledgerSnapshotId:input.markLedger.snapshotId,labelSnapshotId:input.texts.snapshotId,systems,tracedMeters:sum(traced),
    coordinateSource:{geometrySnapshotId:input.routes.snapshotId,ledgerSnapshotId:input.routeLedger.snapshotId,metersPerUnit:scale},
    ...(crossings?{crossings}:{}),unassigned:{meters:sum(unresolved),routeHandles:unresolved.map(r=>r.handle).sort(),...(unanchoredGroups.length?{unanchoredGroups}:{})}});
}
