import {readDuctHandle,readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {finitePipePoint,pipeDistance,type PipePoint} from "./cad_hvac_pipe_geometry.js";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";

type Source=HvacSourceSelection;
type Row=Source["rows"][number];
type Edge={row:Row;points:[PipePoint,PipePoint];axis:0|1;at:number;lo:number;hi:number};
type Sides=[Edge,Edge,Edge,Edge];
export type CadHvacBlockFaces={name:string;handle:string;base:PipePoint;sides:Sides;inner?:Sides};
const near=(a:number,b:number,t:number)=>Math.abs(a-b)<=t;

/** Find a single enclosing four-line rectangle in the block's own coordinate system. */
export function readCadHvacBlockFaces(blocks:Source,geometry:Source){
  const casings=new Map<string,CadHvacBlockFaces>(),blockIndex=uniqueDuctSourceRows(blocks.rows,b=>b.name);
  for(const block of blocks.rows){
    if(!block.name||blockIndex.get(block.name)!==block||!block.handle||block.isXref!=="false"||block.isLayout!=="false")continue;
    const base=JSON.parse(block.basePointJson??"null");
    const rows=geometry.rows.filter(r=>r.containerName===block.name);
    if(!finitePipePoint(base)||rows.length<4||rows.length>128||
      new Set(rows.map(r=>r.handle)).size!==rows.length||rows.some(r=>r.containerType!=="block"||r.ownerHandle!==block.handle||!readDuctHandle(r.handle)))continue;
    const lines=rows.map(readDuctLine);
    if(lines.some(l=>!l))continue;
    const plane=lines[0]![0][2],tol=1e-6,edges:Edge[]=[];
    if(lines.some(l=>l!.some(p=>!near(p[2],plane,tol))))continue;
    for(const [i,line] of lines.entries()){
      const [a,b]=line!,axis=near(a[0],b[0],tol)?0:near(a[1],b[1],tol)?1:undefined;
      if(axis===undefined)continue;
      const k=1-axis,lo=Math.min(a[k]!,b[k]!),hi=Math.max(a[k]!,b[k]!);
      if(hi>lo+tol)edges.push({row:rows[i]!,points:line!,axis,at:a[axis],lo,hi});
    }
    const vertical=edges.filter(e=>e.axis===0),horizontal=edges.filter(e=>e.axis===1);
    const boxes:{sides:Sides;area:number}[]=[];
    for(const left of vertical)for(const right of vertical){
      if(right.at<=left.at+tol||!near(left.lo,right.lo,tol)||!near(left.hi,right.hi,tol))continue;
      const sides=horizontal.filter(e=>near(e.lo,left.at,tol)&&near(e.hi,right.at,tol));
      const bottom=sides.filter(e=>near(e.at,left.lo,tol)),top=sides.filter(e=>near(e.at,left.hi,tol));
      if(bottom.length===1&&top.length===1)boxes.push({sides:[left,right,bottom[0]!,top[0]!],area:(right.at-left.at)*(left.hi-left.lo)});
    }
    boxes.sort((a,b)=>b.area-a.area);
    const outer=boxes[0];
    if(!outer||boxes.slice(1).some(b=>near(b.area,outer.area,tol)||b.sides.some(e=>e.points.some(p=>
      p[0]<outer.sides[0].at-tol||p[0]>outer.sides[1].at+tol||p[1]<outer.sides[2].at-tol||p[1]>outer.sides[3].at+tol))))continue;
    const inside=boxes.length===2?boxes[1]?.sides:undefined;
    const inner=inside&&inside.every((side,i)=>i%2===0?side.at>outer.sides[i]!.at+tol:side.at<outer.sides[i]!.at-tol)?inside:undefined;
    casings.set(block.name,{name:block.name,handle:block.handle,base,sides:outer.sides,...(inner?{inner}:{})});
  }
  return casings;
}

export function cadHvacFaceCorners(sides:CadHvacBlockFaces["sides"]):PipePoint[]{
  const z=sides[0].points[0][2];
  return [[sides[0].at,sides[2].at,z],[sides[1].at,sides[2].at,z],[sides[1].at,sides[3].at,z],[sides[0].at,sides[3].at,z]];
}

export function cadHvacBlockPlacementReader(input:{members:Source;layers:Source;sha:string;scale:number}){
  const {sha,scale}=input,openLayers=new Set(input.layers.rows.filter(r=>r.isOff==="false"&&r.isFrozen==="false").map(r=>r.name));
  const members=new Map<string,Row|null>();
  for(const r of input.members.rows){
    const proof=JSON.parse(r.evidenceJson??"null");
    if(!proof||r.quantityScope!=="inserted_block_definition_geometry"||r.containerName!=="Model"||r.containerType!=="layout"||
      r.entityType!=="LINE"||r.quantityKind!=="length"||r.normalizedUnit!=="m"||!openLayers.has(r.layer)||
      !r.handle||proof.definitionHandle!==r.handle||proof.nestingDepth!==0||proof.geometryCoordinateSpace!=="definition_local")continue;
    const key=proof.sourceInstanceEntityId+"/"+r.handle;
    members.set(key,members.has(key)?null:r);
  }
  return (insert:Row,count:Row,casing:Pick<CadHvacBlockFaces,"name"|"base">|undefined)=>{
    const parent=JSON.parse(count.evidenceJson??"null"),g=JSON.parse(parent?.geometryJson??"null");
    if(!casing||casing.name!==insert.blockName||g?.type!=="INSERT"||parent.entityId!==insert.entityId||parent.definitionName!==casing.name||g.name!==casing.name||
      !openLayers.has(insert.layer)||g.rowCount!==1||g.columnCount!==1||g.insertCoordinateSpace!=="source_ocs"||
      !finitePipePoint(g.extrusion)||g.extrusion[0]!==0||g.extrusion[1]!==0||g.extrusion[2]!==1||
      !finitePipePoint(g.insert)||!finitePipePoint(g.scale)||g.scale.some((n:number)=>n===0)||!Number.isFinite(g.rotation))return;
    const [x,y,z]=g.insert,[sx,sy,sz]=g.scale,rad=g.rotation*Math.PI/180,c=Math.cos(rad),s=Math.sin(rad);
    const [bx,by,bz]=casing.base;
    const world=(p:PipePoint):PipePoint=>[x+(p[0]-bx)*sx*c-(p[1]-by)*sy*s,y+(p[0]-bx)*sx*s+(p[1]-by)*sy*c,z+(p[2]-bz)*sz];
    const local=(p:PipePoint):[number,number]=>[bx+((p[0]-x)*c+(p[1]-y)*s)/sx,by+(-(p[0]-x)*s+(p[1]-y)*c)/sy];
    const visible=(sides:ReadonlyArray<Pick<Edge,"row"|"points">>)=>sides.every(e=>{
      const member=members.get(insert.entityId+"/"+e.row.handle);
      if(!member||member.layer!==(e.row.layer==="0"?insert.layer:e.row.layer)||!openLayers.has(e.row.layer))return false;
      const evidence=JSON.parse(member.evidenceJson!);
      if(evidence.definitionName!==casing.name||evidence.definitionEntityId!==e.row.entityId||typeof evidence.geometryJson!=="string")return false;
      const line=readDuctLine({entityType:"LINE",geometryJson:evidence.geometryJson});
      if(!line||line.some((p,i)=>pipeDistance(p,e.points[i]!)>1e-7))return false;
      const proof=nativePrimitiveVisibility(member,sha,evidence);
      return proof?.status==="source_visible"&&proof.visibleSourcePrimitiveContributions==="1"&&
        near(Number(proof.sourceVisible?.normalizedValue),pipeDistance(world(e.points[0]),world(e.points[1]))*scale,0.00002);
    });
    return {world,local,visible,sx,sy};
  };
}
