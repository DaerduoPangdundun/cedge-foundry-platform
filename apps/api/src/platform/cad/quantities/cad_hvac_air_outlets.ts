import {z} from "zod";
import {cadHvacBlockPlacementReader,cadHvacFaceCorners as corners,readCadHvacBlockFaces,type CadHvacBlockFaces} from "./cad_hvac_block_faces.js";
import {readDuctHandle,readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import type {PipePoint} from "./cad_hvac_pipe_geometry.js";
import type {CadHvacTakeoff,HvacSelections,HvacSourceSelection} from "./cad_hvac_takeoff.js";

const handle=z.string().regex(/^[0-9a-f]{1,24}$/iu),edges=z.array(handle).length(4);
const supply=z.strictObject({kind:z.literal("supply_duct"),axis:handle,walls:edges,ductWidthMm:z.number().positive(),
  offsetMm:z.number().nonnegative(),ductElevationMeters:z.number().finite()});
const casing=z.strictObject({kind:z.literal("casing_overlay"),equipment:handle,face:handle,casingElevationMeters:z.number().finite()});
const row=z.strictObject({outlet:handle,frame:handle.nullable(),definition:handle.nullable(),widthMm:z.number().positive().nullable(),
  depthMm:z.number().positive().nullable(),elevationMeters:z.number().finite().nullable(),
  location:z.discriminatedUnion("kind",[supply,casing,z.strictObject({kind:z.literal("unresolved")})])});
export const cadHvacAirOutletsSchema=z.strictObject({kind:z.literal("cad-hvac-plan-air-outlets.v1"),
  shapes:z.array(z.strictObject({definition:handle,outer:edges,inner:edges})).max(20),rows:z.array(row).min(1).max(1500)});
type SourceRow=HvacSourceSelection["rows"][number];
type Placement={insert:SourceRow;count:SourceRow};
type Shape=NonNullable<ReturnType<ReturnType<typeof cadHvacBlockPlacementReader>>>;
const rounded=(n:number)=>Number(n.toFixed(6));

type Duct={axis:string;walls:string[];widthMm:number;ends:[PipePoint,PipePoint]};
/** Both grille faces must be crossed by the duct axis and the full inner opening must fit inside its footprint. */
function supplyContact(duct:Duct,face:CadHvacBlockFaces,pose:Shape,scale:number){
  const [a,b]=duct.ends,[u,v]=duct.ends.map(pose.local) as [[number,number],[number,number]];
  const dy=v[1]-u[1],dx=v[0]-u[0],len=Math.hypot(b[0]-a[0],b[1]-a[1]),tol=0.00002/scale;
  if(!face.inner||Math.abs(dy*pose.sy)<=tol||len<=tol||Math.abs(a[2]-b[2])>tol)return;
  const [left,right,bottom,top]=face.sides,inner=face.inner;
  const f0=(bottom.at-u[1])/dy,f1=(top.at-u[1])/dy;
  if(Math.min(f0,f1)*len< -tol||Math.max(f0,f1)*len>len+tol||Math.abs(dx*(f1-f0)*pose.sx)>tol)return;
  const xs=[u[0]+f0*dx,u[0]+f1*dx];
  if(xs.some(x=>x<=inner[0].at||x>=inner[1].at))return;
  const ux=(b[0]-a[0])/len,uy=(b[1]-a[1])/len,halfWidth=duct.widthMm/(2000*scale);
  for(const [x,y] of corners(inner).map(pose.world)){
    const along=(x-a[0])*ux+(y-a[1])*uy,across=(y-a[1])*ux-(x-a[0])*uy;
    if(along< -tol||along>len+tol||Math.abs(across)>halfWidth+tol)return;
  }
  return {kind:"supply_duct" as const,axis:duct.axis,walls:duct.walls,ductWidthMm:duct.widthMm,
    offsetMm:rounded(Math.abs((xs[0]!+xs[1]!-left.at-right.at)*pose.sx/2)*scale*1000),ductElevationMeters:rounded(a[2]*scale)};
}
type Indoor={equipment:string;faces:CadHvacBlockFaces;pose:Shape};
function casingOverlay(points:PipePoint[],u:Indoor,scale:number){
  const local=points.map(u.pose.local),[left,right,bottom,top]=u.faces.sides,tol=0.00002/scale;
  const cx=local.reduce((n,p)=>n+p[0],0)/4,cy=local.reduce((n,p)=>n+p[1],0)/4;
  if(cx<=left.at||cx>=right.at||cy<=bottom.at||cy>=top.at)return;
  // A long grille edge coincides with the full casing edge on the plan. A nearby centre alone is insufficient.
  const faces=[bottom,top].filter(side=>[[local[0]!,local[1]!],[local[2]!,local[3]!]].some(pair=>
    pair.every(p=>Math.abs((p![1]-side.at)*u.pose.sy)<=tol)&&
    Math.min(...pair.map(p=>p![0]))<=left.at+tol/Math.abs(u.pose.sx)&&Math.max(...pair.map(p=>p![0]))>=right.at-tol/Math.abs(u.pose.sx)));
  return faces.length===1?{kind:"casing_overlay" as const,equipment:u.equipment,face:faces[0]!.row.handle!,
    casingElevationMeters:rounded(u.pose.world(faces[0]!.points[0])[2]*scale)}:undefined;
}
export function projectCadHvacAirOutlets(t:CadHvacTakeoff,src:HvacSelections,outlets:Placement[],indoor:Placement[],scale:number,layers:{duct:string;ductOutline:string}){
  const {outletBlocks,definitions,outletMembers,outletLayers,ductGeometry}=src;
  if(!Number.isFinite(scale)||scale<=0||!outlets.length||outlets.length>1500||!outletBlocks||!definitions||!outletMembers||!outletLayers||!ductGeometry)return;
  const blocks=readCadHvacBlockFaces(outletBlocks,definitions);
  const shapes=[...blocks.values()].flatMap(b=>b.inner?[{definition:b.handle,outer:b.sides.map(e=>e.row.handle!),inner:b.inner.map(e=>e.row.handle!)}]:[]);
  if(!shapes.length)return;
  const active=new Set(outletLayers.rows.filter(r=>r.isOff==="false"&&r.isFrozen==="false").map(r=>r.name));
  if(!active.has(layers.duct)||!active.has(layers.ductOutline))return;
  const geometry=uniqueDuctSourceRows(ductGeometry.rows,r=>r.handle),ducts:Duct[]=[];
  const runs=[...(t.ductSurface?.segments??[]).map(r=>({axis:r.centerlineHandle,walls:r.outlineHandles,widthMm:r.widthMm})),
    ...(t.ductFittings?.pieces??[]).filter(r=>r.kind==="unlabeled_straight").map(r=>({axis:r.centerlineHandles[0]!,walls:[...r.wallHandles,...r.openingHandles],widthMm:r.widthsMm[0]!}))];
  for(const r of runs){
    const axis=geometry.get(r.axis),ends=axis&&readDuctLine(axis);
    if(axis?.layer===layers.duct&&ends&&r.walls.length===4&&r.walls.every(h=>{const line=geometry.get(h);return line&&active.has(line.layer)&&readDuctLine(line);}))
      ducts.push({...r,ends});
  }
  const sha=t.sourceSha256,readOutlet=cadHvacBlockPlacementReader({sha,scale,members:outletMembers,layers:outletLayers});
  const units:Indoor[]=[];
  if(src.terminalBlocks&&src.terminalGeometry&&src.terminalMembers&&src.terminalLayers){
    const casings=readCadHvacBlockFaces(src.terminalBlocks,src.terminalGeometry),readUnit=cadHvacBlockPlacementReader({sha,scale,members:src.terminalMembers,layers:src.terminalLayers});
    for(const {insert,count} of indoor){
      const faces=casings.get(insert.blockName!),pose=readUnit(insert,count,faces);
      if(faces&&pose?.visible(faces.sides))units.push({equipment:insert.handle!,faces,pose});
    }
  }
  const frames=new Map(t.floorScenario?.specifications?.filter(s=>s.rowId.startsWith("outlet:")).flatMap(s=>s.frames.flatMap(f=>f.handles.map(h=>[h,f.frame] as const))));
  const rows:z.infer<typeof row>[]=[],seen=new Set<string>();
  for(const {insert,count} of outlets){
    const h=insert.handle;if(!h||!readDuctHandle(h)||seen.has(h))return;
    seen.add(h);
    const face=blocks.get(insert.blockName!),pose=readOutlet(insert,count,face),entry:z.infer<typeof row>={outlet:h,frame:frames.get(h)??null,
      definition:face?.handle??null,widthMm:null,depthMm:null,elevationMeters:null,location:{kind:"unresolved"}};
    rows.push(entry);
    if(!face?.inner||!pose||!pose.visible(face.sides)||!pose.visible(face.inner))continue;
    const points=corners(face.sides).map(pose.world);
    entry.widthMm=rounded(Math.abs((face.sides[1].at-face.sides[0].at)*pose.sx)*scale*1000);
    entry.depthMm=rounded(Math.abs((face.sides[3].at-face.sides[2].at)*pose.sy)*scale*1000);
    entry.elevationMeters=rounded(points[0]![2]*scale);
    if(entry.widthMm<=entry.depthMm)continue;
    const matches=[...ducts.map(d=>supplyContact(d,face,pose,scale)),...units.map(u=>casingOverlay(points,u,scale))].filter(v=>v!==undefined);
    if(matches.length===1)entry.location=matches[0]!;
  }
  if(!rows.some(r=>r.location.kind!=="unresolved"))return;
  return cadHvacAirOutletsSchema.parse({kind:"cad-hvac-plan-air-outlets.v1",shapes,rows});
}
