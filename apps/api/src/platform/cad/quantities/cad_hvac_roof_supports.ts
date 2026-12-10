import {z} from "zod";
import {cadHvacBlockPlacementReader} from "./cad_hvac_block_faces.js";
import {readDuctHandle,readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {finitePipePoint,pipeDistance,visiblePipeMeasure,type PipePoint} from "./cad_hvac_pipe_geometry.js";
import {readCadHvacRoofFrame} from "./cad_hvac_roof_schematic.js";
import type {HvacSelections,HvacSourceSelection} from "./cad_hvac_takeoff.js";

const handle=z.string().regex(/^[A-F0-9]{1,24}$/iu);
const projection=z.strictObject({cap:handle,stem:handle,legs:z.tuple([handle,handle]),face:handle,strip:handle,capCenterMm:z.tuple([z.number(),z.number()])});
const casing=z.strictObject({cornersMm:z.array(z.tuple([z.number(),z.number(),z.number()])).length(4),sides:z.array(z.array(handle).min(1).max(8)).length(4)});
export const cadHvacRoofSupportsSchema=z.strictObject({kind:z.literal("cad-hvac-roof-projections.v1"),frame:handle,title:handle,
  units:z.array(z.strictObject({equipment:handle,definition:handle,casing:casing.optional(),projections:z.array(projection).min(2).max(32)})).min(1).max(256),
  casingCandidates:z.array(handle).min(1).max(256).optional(),
  strips:z.array(z.strictObject({handle,lengthMeters:z.number().positive(),widthMeters:z.number().positive()})).min(2).max(512)});

type Row=HvacSourceSelection["rows"][number];
type Edge={row:Row;points:[PipePoint,PipePoint]};
type Tab={cap:Edge;stem:Edge;legs:[Edge,Edge];face:Edge;center:PipePoint;corners:PipePoint[]};
const delta=(a:PipePoint,b:PipePoint):PipePoint=>[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
const dot=(a:PipePoint,b:PipePoint)=>a[0]*b[0]+a[1]*b[1];
const cross=(a:PipePoint,b:PipePoint)=>a[0]*b[1]-a[1]*b[0];
const direction=(e:Edge)=>delta(...e.points);
const middle=([a,b]:[PipePoint,PipePoint]):PipePoint=>[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
function opposite(e:Edge,p:PipePoint,tol:number){
  const [a,b]=e.points;
  if(pipeDistance(a,p)<=tol)return b;
  if(pipeDistance(b,p)<=tol)return a;
}
function onFace(p:PipePoint,e:Edge,tol:number){
  const [a,b]=e.points,ab=delta(a,b),ap=delta(a,p),d=pipeDistance(a,b);
  const u=dot(ab,ap)/d;
  return Math.abs(cross(ab,ap))<=tol*d&&u>=-tol&&u<=d+tol;
}

/** Two splayed legs from the cap ends and a perpendicular from its midpoint all meet the same casing edge. */
function tabsOnFaces(edges:Edge[],tol:number){
  const tabs:Tab[]=[];
  for(const cap of edges){
    const capVector=direction(cap),capLength=pipeDistance(...cap.points),center=middle(cap.points);
    for(const stem of edges){
      const root=opposite(stem,center,tol);
      if(!root||Math.abs(dot(delta(center,root),capVector))>tol*capLength)continue;
      for(const face of edges){
        if(face===cap||face===stem||!onFace(root,face,tol)||pipeDistance(...face.points)<=capLength||
           Math.abs(cross(direction(face),capVector))>tol*capLength)continue;
        const wings=cap.points.map((p,k)=>edges.flatMap(e=>{
          if(e===cap||e===stem||e===face)return [];
          const foot=opposite(e,p,tol);
          return foot&&onFace(foot,face,tol)&&(k===0?-1:1)*dot(delta(p,foot),capVector)>tol*capLength?[{e,foot}]:[];
        }));
        if(wings[0]?.length!==1||wings[1]?.length!==1)continue;
        const left=wings[0][0]!,right=wings[1][0]!;
        tabs.push({cap,stem,legs:[left.e,right.e],face,center,corners:[...cap.points,right.foot,left.foot]});
      }
    }
  }
  if(tabs.length<2||tabs.length>32||new Set(tabs.flatMap(t=>[t.cap,t.stem,...t.legs])).size!==4*tabs.length)return;
  const faces=[...new Set(tabs.map(t=>t.face))];
  if(faces.length!==2)return;
  const [first,second]=faces as [Edge,Edge],along=direction(first),d=pipeDistance(...first.points);
  if(Math.abs(cross(along,direction(second)))>tol*d)return;
  // The two rows must point away from the casing and pair across its opposite sides.
  for(const [face,other] of [[first,second],[second,first]] as const){
    const thisSide=tabs.filter(t=>t.face===face),opposed=tabs.filter(t=>t.face===other);
    const distance=cross(along,delta(face.points[0],other.points[0]))/d;
    if(Math.abs(distance)<=tol||thisSide.length!==opposed.length)return;
    for(const tab of thisSide){
      const offset=cross(along,delta(face.points[0],tab.center))/d;
      if(Math.abs(offset)<=tol||Math.sign(distance)===Math.sign(offset)||
         opposed.filter(v=>Math.abs(dot(along,delta(tab.center,v.center)))<=tol*d).length!==1)return;
    }
  }
  return tabs;
}

function readStrip(row:Row,tol:number){
  const g=JSON.parse(row.geometryJson??"null");
  if(g?.type!=="LWPOLYLINE"||!g.closed||g.extrusion!==undefined||!Number.isFinite(g.elevation)||g.points?.length!==4||
     !g.points.every((p:{x:number;y:number;bulge:number})=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.bulge===0))return;
  const [a,b,c,d]=g.points.map((p:{x:number;y:number}):PipePoint=>[p.x,p.y,g.elevation]) as [PipePoint,PipePoint,PipePoint,PipePoint];
  const ab=delta(a,b),ad=delta(a,d),width=pipeDistance(a,b),depth=pipeDistance(a,d);
  if(Math.min(width,depth)<=tol||Math.abs(dot(ab,ad))>tol*Math.min(width,depth)||
     Math.hypot(b[0]+ad[0]-c[0],b[1]+ad[1]-c[1])>tol)return;
  const covers=(p:PipePoint)=>{
    const diff=delta(a,p),u=dot(diff,ab)/width,v=dot(diff,ad)/depth;
    return Math.abs(diff[2])<=tol&&u>=-tol&&v>=-tol&&u<=width+tol&&v<=depth+tol;
  };
  return {points:[a,b,c,d],covers,length:Math.max(width,depth),width:Math.min(width,depth)};
}

function casingBoundary(tabs:Tab[],edges:Edge[],tol:number){
  const faces=[...new Set(tabs.map(t=>t.face))];
  if(faces.length!==2)return;
  const [a,b]=faces[0]!.points;
  let [c,d]=faces[1]!.points;
  if(pipeDistance(b,d)<pipeDistance(b,c))[c,d]=[d,c];
  const ab=delta(a,b),bc=delta(b,c);
  if(Math.abs(dot(ab,bc))>tol*pipeDistance(a,b)||pipeDistance(a,b)<=tol||pipeDistance(b,c)<=tol||
     pipeDistance(delta(a,d),bc)>tol)return;
  const corners=[a,b,c,d];
  const sides=corners.map((start,i)=>{
    const end=corners[(i+1)%4]!;
    return edges.filter(({points:[p,q]})=>pipeDistance(start,p)<=tol&&pipeDistance(end,q)<=tol||
      pipeDistance(start,q)<=tol&&pipeDistance(end,p)<=tol);
  });
  if(sides.every(lines=>lines.length>0&&lines.length<=8))return {corners,sides};
}

export function cadHvacRoofDefinitions(roofBlocks:HvacSourceSelection,roofBlockLines:HvacSourceSelection,tol:number){
  const definitions=new Map<string,{name:string;base:PipePoint;handle:string;tabs:Tab[];body:ReturnType<typeof casingBoundary>}>();
  const blockIndex=uniqueDuctSourceRows(roofBlocks.rows,r=>r.name);
  for(const block of roofBlocks.rows){
    if(!block.name||blockIndex.get(block.name)!==block||!readDuctHandle(block.handle)||block.isXref!=="false"||block.isLayout!=="false")continue;
    const base=JSON.parse(block.basePointJson??"null"),source=roofBlockLines.rows.filter(r=>r.containerName===block.name);
    if(!finitePipePoint(base)||source.length<8||source.length>256||new Set(source.map(r=>r.handle)).size!==source.length)continue;
    const edges=source.flatMap(row=>{
      const points=readDuctLine(row);
      return points&&readDuctHandle(row.handle)&&row.containerType==="block"&&row.ownerHandle===block.handle&&pipeDistance(...points)>tol?[{row,points}]:[];
    });
    if(edges.length!==source.length||edges.some(e=>e.points.some(p=>Math.abs(p[2]-edges[0]!.points[0][2])>tol)))continue;
    const tabs=tabsOnFaces(edges,tol);
    if(tabs)definitions.set(block.name,{name:block.name,base,handle:block.handle!,tabs,body:casingBoundary(tabs,edges,tol)});
  }
  return definitions;
}

export function projectCadHvacRoofSupports(sha:string,scale:number,s:HvacSelections,placements:{insert:Row;count:Row}[]){
  const {pipeFrames,roofLayers,roofLedger,roofBlocks,roofBlockLines,roofMembers}=s;
  if(!Number.isFinite(scale)||scale<=0||!pipeFrames||!roofLayers||!roofLedger||!roofBlocks||!roofBlockLines||!roofMembers)return;
  const tol=.00002/scale,scope=readCadHvacRoofFrame(pipeFrames,tol);
  if(!scope)return;
  const {frame,header,rows}=scope,open=uniqueDuctSourceRows(roofLayers.rows,r=>r.name);
  const l=open.get(frame.r.layer!);
  if(header.r.layer!==frame.r.layer||l?.isFrozen!=="false"||l.isOff!=="false")return;
  const bounds=frame.b,inside=([x,y]:PipePoint)=>x>bounds.minX+tol&&x<bounds.maxX-tol&&y>bounds.minY+tol&&y<bounds.maxY-tol;
  const ledger=uniqueDuctSourceRows(roofLedger.rows,r=>r.entityId);
  const strips=rows.flatMap(row=>{
    if(row.entityType!=="LWPOLYLINE"||row.ownerHandle!==frame.r.ownerHandle||row.layer!==frame.r.layer)return [];
    const rect=readStrip(row,tol);
    if(!rect||!rect.points.every(inside))return [];
    const meters=visiblePipeMeasure(row,ledger,sha),source=ledger.get(row.entityId!);
    const geometry=source&&JSON.parse(source.evidenceJson??"null")?.geometryJson;
    const measured=!!meters&&geometry===row.geometryJson&&Math.abs(Number(meters)-2*(rect.length+rect.width)*scale)<=.00002;
    return [{row,rect,measured}];
  });
  const definitions=cadHvacRoofDefinitions(roofBlocks,roofBlockLines,tol);
  const place=cadHvacBlockPlacementReader({members:roofMembers,layers:roofLayers,sha,scale}),units=[];
  const mm=(x:number)=>Number((x*scale*1000).toFixed(3));
  const casingCandidates:(string|null)[]=[];
  for(const {insert,count} of placements){
    const block=definitions.get(insert.blockName??""),placement=place(insert,count,block);
    const corners=block?.body&&placement?block.body.corners.map(placement.world):undefined;
    // Native insert origins may be far outside their visible block. Exclude an instance only by its transformed body.
    const outside=corners&&([0,1] as const).some(axis=>{
      const lo=axis===0?bounds.minX:bounds.minY,hi=axis===0?bounds.maxX:bounds.maxY;
      return corners.every(p=>p[axis]<lo-tol)||corners.every(p=>p[axis]>hi+tol);
    });
    if(!outside)casingCandidates.push(readDuctHandle(insert.handle)?insert.handle!:null);
    if(!block||!placement||!placement.visible(block.tabs.flatMap(t=>[t.cap,t.stem,...t.legs,t.face])))continue;
    const projections=block.tabs.flatMap(t=>{
      const points=t.corners.map(placement.world),matches=strips.filter(s=>points.every(s.rect.covers));
      if(matches.length!==1||!matches[0]!.measured)return [];
      const [x,y]=placement.world(t.center),[left,right]=t.legs;
      return [{cap:t.cap.row.handle!,stem:t.stem.row.handle!,legs:[left.row.handle!,right.row.handle!] as [string,string],
        face:t.face.row.handle!,strip:matches[0]!.row.handle!,capCenterMm:[mm(x),mm(y)] as [number,number]}];
    });
    if(projections.length!==block.tabs.length||new Set(projections.map(p=>p.strip)).size!==2||
       new Set(projections.map(p=>p.face+"/"+p.strip)).size!==2)continue;
    const body=block.body;
    const outline=body&&placement.visible(body.sides.flat())?{cornersMm:body.corners.map(p=>
      placement.world(p).map(v=>Number((v*scale*1000).toFixed(6))) as PipePoint),
      sides:body.sides.map(group=>group.map(e=>e.row.handle!).sort())}:undefined;
    units.push({equipment:insert.handle!,definition:block.handle,projections,...(outline?{casing:outline}:{})});
  }
  if(!units.length||units.length>256)return;
  const used=new Set(units.flatMap(u=>u.projections.map(p=>p.strip)));
  const meters=(n:number)=>Number((n*scale).toFixed(9));
  return cadHvacRoofSupportsSchema.parse({kind:"cad-hvac-roof-projections.v1",frame:frame.r.handle,title:header.r.handle,units,
    ...(casingCandidates.length&&casingCandidates.length<=256&&casingCandidates.every(h=>h!==null)?{casingCandidates}:{}),
    strips:strips.filter(s=>used.has(s.row.handle!)).map(s=>({handle:s.row.handle!,lengthMeters:meters(s.rect.length),widthMeters:meters(s.rect.width)}))});
}
