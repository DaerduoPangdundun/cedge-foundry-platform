import {z} from "zod";
import {cadHvacBlockPlacementReader,readCadHvacBlockFaces} from "./cad_hvac_block_faces.js";
import {readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {pipeDistance,type PipePoint} from "./cad_hvac_pipe_geometry.js";
import type {CadHvacTakeoff,HvacSelections,HvacSourceSelection} from "./cad_hvac_takeoff.js";

const handle=z.string().regex(/^[0-9a-f]{1,24}$/iu);
const port=z.strictObject({equipment:handle,axis:handle,opening:handle,face:handle,widthMm:z.number().positive(),heightMm:z.number().positive(),
  casingElevationMeters:z.number().finite(),ductElevationMeters:z.number().finite()});
const joint=z.strictObject({first:handle,second:handle,gapMm:z.number().nonnegative(),flange:handle.optional()});
const circuit=z.strictObject({frame:handle.nullable(),axes:z.array(handle).min(1).max(800),ports:z.array(port).max(1500),
  outlets:z.array(handle).max(1500),joints:z.array(joint).max(2400),meters:z.number().nonnegative(),squareMeters:z.number().nonnegative()});
export const cadHvacSupplyCircuitsSchema=z.strictObject({kind:z.literal("cad-hvac-supply-circuits.v1"),circuits:z.array(circuit).min(1).max(800),
  openEquipment:z.array(z.strictObject({equipment:handle,frame:handle.nullable(),reason:z.enum(["no_interface","ambiguous","unverified_casing"])})).max(1500)});
type SourceRow=HvacSourceSelection["rows"][number];
type Piece={axes:string[];caps:string[];widths:number[];height:number;adjacent:string[];straight:boolean;meters:number;area:number};
type End={piece:number;axis:string;cap:string;width:number;height:number;owner:string;ends:[PipePoint,PipePoint];mid:PipePoint;inward:PipePoint};
type Link=z.infer<typeof joint>&{from:number;to:number};
type UnitPort=z.infer<typeof port>;
const round=(value:number)=>Number(value.toFixed(9));
const xyDistance=(a:PipePoint,b:PipePoint)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const sub=(a:PipePoint,b:PipePoint):PipePoint=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a:PipePoint,b:PipePoint)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const mid=(a:PipePoint,b:PipePoint):PipePoint=>[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
const sameEdge=(a:[PipePoint,PipePoint],b:[PipePoint,PipePoint],tol:number,dist=pipeDistance)=>
  dist(a[0],b[0])<=tol&&dist(a[1],b[1])<=tol||dist(a[0],b[1])<=tol&&dist(a[1],b[0])<=tol;

/** Trace recognized plan ducts through witnessed openings. A casing contact is a plan measurement. */
export function projectCadHvacSupplyCircuits(t:CadHvacTakeoff,src:HvacSelections,indoor:{insert:SourceRow;count:SourceRow}[],scale:number,
  layers:{duct:string;ductOutline:string;ductOpening:string}){
  const {ductGeometry,terminalLayers,terminalBlocks,terminalGeometry,terminalMembers}=src;
  if(!t.ductSurface||!ductGeometry||!terminalLayers||!terminalBlocks||!terminalGeometry||!terminalMembers||
    !indoor.length||indoor.length>1500||!Number.isFinite(scale)||scale<=0)return;
  const visible=new Set(terminalLayers.rows.filter(r=>r.isFrozen==="false"&&r.isOff==="false").map(r=>r.name));
  const byHandle=uniqueDuctSourceRows(ductGeometry.rows,r=>r.handle);
  const read=(h:string,layer:string)=>{
    const row=byHandle.get(h);
    if(!row?.ownerHandle||row.layer!==layer||!visible.has(layer)||row.containerType!=="layout"||row.containerName!=="Model")return;
    const ends=readDuctLine(row);
    return ends?{owner:row.ownerHandle,ends}:undefined;
  };
  const pieces:Piece[]=t.ductSurface.segments.map(s=>({axes:[s.centerlineHandle],caps:s.outlineHandles,widths:[s.widthMm,s.widthMm],
    height:s.heightMm,adjacent:[],straight:true,meters:Number(s.lengthMeters),area:Number(s.areaSquareMeters)}));
  for(const p of t.ductFittings?.pieces??[]){
    const straight=p.kind==="unlabeled_straight";
    pieces.push({axes:p.centerlineHandles,caps:straight?p.wallHandles:p.openingHandles,widths:p.widthsMm,height:p.heightMm,adjacent:p.adjacentHandles,
      straight,meters:p.lengthMeters,area:p.areaSquareMeters});
  }
  if(pieces.length>800)return;
  const specifications=t.floorScenario?.specifications??[];
  const frames=new Map(specifications.filter(s=>s.rowId.startsWith("duct:")).flatMap(s=>s.frames.flatMap(f=>f.handles.map(h=>[h,f.frame] as const))));
  const frameOf=(p:Piece)=>[...new Set(p.axes.flatMap(h=>frames.has(h)?[frames.get(h)!]:[]))];
  const componentFrames=pieces.map(frameOf);
  if(componentFrames.some(f=>f.length>1))return;
  const nativeAxisCount=pieces.flatMap(p=>p.axes);
  if(new Set(nativeAxisCount).size!==nativeAxisCount.length)return;
  const tol=0.00002/scale,ends:End[]=[];
  for(const [i,p] of pieces.entries()){
    const caps=p.caps.map(h=>({h,line:read(h,p.straight?layers.ductOutline:layers.ductOpening)}));
    const found:End[]=[];
    for(const axis of p.axes){
      const line=read(axis,layers.duct);
      if(!line)continue; // A curved elbow also has two straight port stubs.
      for(const [j,tip] of line.ends.entries()){
        const other=line.ends[1-j]!,length=pipeDistance(tip,other);
        if(length<=tol||Math.abs(tip[2]-other[2])>tol)continue;
        const inward=sub(other,tip).map(v=>v/length) as PipePoint;
        const hits=caps.filter(c=>c.line?.owner===line.owner&&pipeDistance(tip,mid(...c.line.ends))<=tol);
        if(hits.length!==1)continue;
        const cap=hits[0]!,edge=cap.line!.ends,width=Math.round(pipeDistance(...edge)*scale*1000);
        if(!p.widths.includes(width)||Math.abs(dot(inward,sub(edge[1],edge[0])))>tol||Math.abs(edge[0][2]-edge[1][2])>tol)continue;
        found.push({piece:i,axis,cap:cap.h,width,height:p.height,owner:line.owner,ends:edge,mid:mid(...edge),inward});
      }
    }
    if(found.length===p.widths.length&&new Set(found.map(e=>e.cap)).size===found.length)ends.push(...found);
  }
  const flanges=uniqueDuctSourceRows((t.ductFlanges?.pieces??[]).map(p=>({cap:p.openingHandle,flange:p.flangeHandle})),r=>r.cap);
  const neighbours=ends.map(()=>[] as {other:number;flange?:string;gapMm:number}[]);
  for(let i=0;i<ends.length;i++)for(let j=0;j<i;j++){
    const a=ends[i]!,b=ends[j]!;
    if(a.piece===b.piece||a.owner!==b.owner||a.width!==b.width||a.height!==b.height||dot(a.inward,b.inward)>-1+1e-8)continue;
    const fa=componentFrames[a.piece]![0],fb=componentFrames[b.piece]![0];
    if(fa&&fb&&fa!==fb)continue;
    const delta=sub(b.mid,a.mid),d=Math.hypot(...delta);
    if(d*scale>.00025||Math.abs(delta[2])>tol||Math.abs(delta[0]*a.inward[1]-delta[1]*a.inward[0])>tol||dot(delta,a.inward)>tol)continue;
    const first=pieces[a.piece]!,second=pieces[b.piece]!;
    const corroborated=first.adjacent.some(h=>second.axes.includes(h))||second.adjacent.some(h=>first.axes.includes(h));
    const flange=flanges.get(a.cap)?.flange??flanges.get(b.cap)?.flange;
    if(d>tol&&(!flange||!corroborated))continue;
    const translated=b.ends.map(p=>sub(p,delta)) as [PipePoint,PipePoint];
    if(!sameEdge(a.ends,translated,tol))continue;
    const witness={gapMm:round(d*scale*1000),...(flange?{flange}:{})};
    neighbours[i]!.push({other:j,...witness});neighbours[j]!.push({other:i,...witness});
  }
  const links:Link[]=[],adjacent=pieces.map(()=>new Set<number>());
  for(const [i,matches] of neighbours.entries()){
    const match=matches[0];
    if(matches.length!==1||!match||i>=match.other||neighbours[match.other]!.length!==1)continue;
    const a=ends[i]!,b=ends[match.other]!;
    links.push({from:a.piece,to:b.piece,first:a.cap,second:b.cap,gapMm:match.gapMm,...(match.flange?{flange:match.flange}:{})});
    adjacent[a.piece]!.add(b.piece);adjacent[b.piece]!.add(a.piece);
  }
  const free=ends.filter((_,i)=>!neighbours[i]!.length);
  const casings=readCadHvacBlockFaces(terminalBlocks,terminalGeometry),placement=cadHvacBlockPlacementReader({members:terminalMembers,layers:terminalLayers,scale,sha:t.sourceSha256});
  const unitFrames=new Map(t.terminalContacts?.rows.map(r=>[r.equipment,r.frame]));
  for(const s of specifications.filter(s=>s.rowId.startsWith("indoor:")))for(const f of s.frames)for(const h of f.handles)unitFrames.set(h,f.frame);
  const openEquipment:z.infer<typeof cadHvacSupplyCircuitsSchema>["openEquipment"]=[],candidates:{piece:number;port:UnitPort}[]=[];
  for(const {insert,count} of indoor){
    const equipment=insert.handle!,frame=unitFrames.get(equipment)??null,faces=casings.get(insert.blockName!),pose=placement(insert,count,faces);
    if(!faces||!pose?.visible(faces.sides)){openEquipment.push({equipment,frame,reason:"unverified_casing"});continue;}
    const centre=pose.world([(faces.sides[0].at+faces.sides[1].at)/2,(faces.sides[2].at+faces.sides[3].at)/2,faces.base[2]]);
    const hits=[];
    for(const face of faces.sides){
      const edge=face.points.map(pose.world) as [PipePoint,PipePoint];
      for(const e of free){
        if(frame&&componentFrames[e.piece]![0]&&frame!==componentFrames[e.piece]![0])continue;
        if(!sameEdge(edge,e.ends,tol,xyDistance))continue;
        const outward=sub(e.mid,centre);outward[2]=0;
        if(dot(e.inward,outward)<=tol)continue;
        hits.push({piece:e.piece,port:{equipment,axis:e.axis,opening:e.cap,face:face.row.handle!,widthMm:e.width,heightMm:e.height,
          casingElevationMeters:round(edge[0][2]*scale),ductElevationMeters:round(e.mid[2]*scale)}});
      }
    }
    if(hits.length===1)candidates.push(hits[0]!);
    else openEquipment.push({equipment,frame,reason:hits.length?"ambiguous":"no_interface"});
  }
  const claimed=new Map<string,number>();
  for(const {port:p} of candidates)claimed.set(p.opening,(claimed.get(p.opening)??0)+1);
  const verified=candidates.filter(({port:p})=>claimed.get(p.opening)===1);
  if(!verified.length)return;
  for(const {port:p} of candidates)if(claimed.get(p.opening)!>1)openEquipment.push({equipment:p.equipment,frame:unitFrames.get(p.equipment)??null,reason:"ambiguous"});
  const walked=new Set<number>(),circuits:z.infer<typeof circuit>[]=[];
  for(const seed of pieces.keys()){
    if(walked.has(seed))continue;
    const pending=[seed],indices=new Set<number>();
    while(pending.length){
      const i=pending.pop()!;
      if(walked.has(i))continue;
      walked.add(i);indices.add(i);pending.push(...adjacent[i]!);
    }
    const members=[...indices].map(i=>pieces[i]!),axes=members.flatMap(m=>m.axes),axisSet=new Set(axes);
    const ports=verified.filter(v=>indices.has(v.piece)).map(v=>v.port);
    const outlets=(t.airOutlets?.rows??[]).filter(r=>r.location.kind==="supply_duct"&&axisSet.has(r.location.axis));
    const drawingFrames=new Set([...indices].flatMap(i=>componentFrames[i]!).concat(ports.flatMap(p=>unitFrames.get(p.equipment)??[]),outlets.flatMap(r=>r.frame??[])));
    if(drawingFrames.size>1)return;
    circuits.push({frame:[...drawingFrames][0]??null,axes,ports,outlets:outlets.map(r=>r.outlet),
      joints:links.filter(l=>indices.has(l.from)).map(({from,to,...witness})=>witness),
      meters:round(members.reduce((n,p)=>n+p.meters,0)),squareMeters:round(members.reduce((n,p)=>n+p.area,0))});
  }
  return cadHvacSupplyCircuitsSchema.parse({kind:"cad-hvac-supply-circuits.v1",circuits,openEquipment});
}
