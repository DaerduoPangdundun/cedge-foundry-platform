import {z} from "zod";
import {cadHvacBlockPlacementReader,cadHvacFaceCorners,readCadHvacBlockFaces} from "./cad_hvac_block_faces.js";
import {readDuctLine} from "./cad_hvac_duct_surface.js";
import {enclosed,planInsertTransform,type PlanCallout,type PlanXY as XY} from "./cad_hvac_plan_callouts.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";
import type {CadHvacTakeoff,HvacSelections,HvacSourceSelection} from "./cad_hvac_takeoff.js";
import type {PipePoint} from "./cad_hvac_pipe_geometry.js";

const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu),dimensions=z.tuple([z.number().positive(),z.number().positive()]);
const bounds=z.strictObject({handle,relation:z.enum(["inside","crosses"]),coveredFraction:z.number().min(0).max(1)});
const unit=bounds.extend({kw:z.number().positive().nullable(),capacityLabel:handle.nullable(),sizeMm:dimensions});
const fit=z.strictObject({unit:handle,rotationDegrees:z.number().finite(),deltaXmm:z.number().finite(),deltaYmm:z.number().finite(),
  displacementMm:z.number().nonnegative(),lines:z.array(z.tuple([handle,handle])).min(4).max(128)});
const proposal=z.strictObject({insert:handle,definition:handle,sizeMm:dimensions,outline:z.array(handle).length(4),strokes:z.number().int().positive(),match:fit.optional()});
const mark=z.strictObject({kind:z.enum(["relocation","exposed_ceiling"]),frame:handle,caption:z.string().min(1).max(32),floors:z.array(z.number().int().positive()).max(2),
  root:handle,cloud:handle,leader:handle,note:handle,noteText:z.string().min(1).max(256),rimAlongMm:z.number().finite(),
  units:z.array(unit).max(1500),outlets:z.array(bounds).max(1500),proposal:proposal.optional()});
export const cadHvacPlanCoordinationSchema=z.strictObject({kind:z.literal("cad-hvac-plan-coordination.v1"),completeUnits:z.boolean(),completeOutlets:z.boolean(),rows:z.array(mark).min(1).max(512)});
type Mark=z.infer<typeof mark>;
type Row=Record<string,string>;
type Placed={insert:Row;count:Row};
type Power={kw:number|null;label:string|null};
type Edge={handle:string;a:XY;b:XY};
type Transform=(p:XY)=>XY;
const distance=(a:XY,b:XY)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const rounded=(n:number,d=4)=>Number(n.toFixed(d));
const xy=(p:PipePoint):XY=>[p[0],p[1]];
const center=(p:XY[]):XY=>[(p[0]![0]+p[2]![0])/2,(p[0]![1]+p[2]![1])/2];
const extent=(p:XY[])=>[Math.min(...p.map(q=>q[0])),Math.min(...p.map(q=>q[1])),Math.max(...p.map(q=>q[0])),Math.max(...p.map(q=>q[1]))] as const;
function longEdge(p:XY[]){
  return distance(p[0]!,p[1]!)>=distance(p[1]!,p[2]!)?[p[0]!,p[1]!] as const:[p[1]!,p[2]!] as const;
}
function size(p:XY[]):[number,number]{
  const a=distance(p[0]!,p[1]!),b=distance(p[1]!,p[2]!);
  return [rounded(Math.max(a,b)),rounded(Math.min(a,b))];
}
function signedArea(points:XY[]){
  if(points.length<3)return 0;
  const [x,y]=points[0]!;
  let sum=0;
  for(let i=1;i+1<points.length;i++){const a=points[i]!,b=points[i+1]!;sum+=(a[0]-x)*(b[1]-y)-(b[0]-x)*(a[1]-y);}
  return sum/2;
}

// Clip the scalloped outline against the rectangle's four half planes. A centre test misses
// grilles and casings crossing the cloud boundary on dense coordination drawings.
function coverage(ring:XY[],rectangle:XY[],box:ReturnType<typeof extent>){
  const [x0,y0,x1,y1]=extent(rectangle);
  if(x1<=box[0]||x0>=box[2]||y1<=box[1]||y0>=box[3])return;
  const area=signedArea(rectangle),direction=Math.sign(area);
  if(!direction)return;
  let points=ring;
  for(let k=0;k<4;k++){
    const a=rectangle[k]!,b=rectangle[(k+1)%4]!;
    const side=(p:XY)=>direction*((b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]));
    const clipped:XY[]=[];
    for(let i=0,j=points.length-1;i<points.length;j=i++){
      const last=points[j]!,p=points[i]!,v=side(p),w=side(last);
      if((v>=0)!==(w>=0)){const f=w/(w-v);clipped.push([last[0]+(p[0]-last[0])*f,last[1]+(p[1]-last[1])*f]);}
      if(v>=0)clipped.push(p);
    }
    points=clipped;
    if(points.length<3)return;
  }
  const fraction=Math.min(1,Math.abs(signedArea(points)/area));
  if(fraction<1e-8)return;
  const inside=fraction>1-1e-8&&rectangle.every(p=>enclosed(p,ring,.021)===true);
  return {relation:inside?"inside" as const:"crosses" as const,coveredFraction:rounded(fraction,7)};
}

function placedFaces(placed:Placed[],blocks:HvacSourceSelection|undefined,lines:HvacSourceSelection|undefined,members:HvacSourceSelection|undefined,
  layers:HvacSourceSelection|undefined,sha:string,scale:number){
  if(!blocks||!lines||!members||!layers)return [];
  const shapes=readCadHvacBlockFaces(blocks,lines),read=cadHvacBlockPlacementReader({members,layers,sha,scale});
  return placed.flatMap(({insert,count})=>{
    const f=shapes.get(insert.blockName!),p=read(insert,count,f);
    if(!insert.handle||!f||!p||!p.visible(f.sides))return [];
    return [{insert,faces:f,pose:p,handle:insert.handle,points:cadHvacFaceCorners(f.sides).map(v=>xy(p.world(v)))}];
  });
}

function geometricFit(original:XY[],edges:Edge[],target:XY[],sketch:Edge[],unit:string){
  const a=center(original),b=center(target),[v,w]=longEdge(original),[p,q]=longEdge(target);
  const start=Math.atan2(q[1]-p[1],q[0]-p[0])-Math.atan2(w[1]-v[1],w[0]-v[0]);
  const matches=[];
  for(const angle of [start,start+Math.PI]){
    const c=Math.cos(angle),s=Math.sin(angle);
    const turn=(n:XY):XY=>{const x=n[0]-a[0],y=n[1]-a[1];return [b[0]+c*x-s*y,b[1]+s*x+c*y];};
    const turned=edges.map(e=>({handle:e.handle,a:turn(e.a),b:turn(e.b)}));
    const lines:[string,string][]=[];
    for(const e of sketch){
      const hits=turned.filter(v=>distance(e.a,v.a)<=.02&&distance(e.b,v.b)<=.02||distance(e.a,v.b)<=.02&&distance(e.b,v.a)<=.02);
      if(hits.length!==1)break;
      lines.push([e.handle,hits[0]!.handle]);
    }
    if(lines.length===sketch.length&&new Set(lines.map(l=>l[1])).size===lines.length){
      const theta=Math.atan2(s,c)*180/Math.PI;
      matches.push({unit,rotationDegrees:rounded(theta,5),deltaXmm:rounded(b[0]-a[0],3),deltaYmm:rounded(b[1]-a[1],3),
        displacementMm:rounded(distance(a,b),3),lines});
    }
  }
  return matches.length===1?matches[0]:undefined;
}

function placedSketches(root:PlanCallout,s:HvacSelections,sha:string,scale:number){
  const defs=s.coordinationSymbolBlocks,geometry=s.coordinationSymbolLines,ledger=s.coordinationSymbolLedger;
  if(!defs||!geometry||!ledger||!s.returnGeometry)return [];
  const shapes=readCadHvacBlockFaces(defs,geometry),result=[];
  for(const shape of shapes.values()){
    const source=geometry.rows.filter(r=>r.containerName===shape.name),lines=source.flatMap(r=>{
      const line=readDuctLine(r);return line&&r.handle&&(r.layer==="0"||r.layer===root.root.layer)&&Math.abs(line[0][2]-line[1][2])<=.00002?[{handle:r.handle,a:xy(line[0]),b:xy(line[1])}]:[];
    });
    if(lines.length!==source.length||lines.length<4)continue;
    const children=s.returnGeometry.rows.filter(r=>r.ownerHandle===root.block.handle&&r.entityType==="INSERT"&&JSON.parse(r.geometryJson!).name===shape.name);
    const placed=children.flatMap(r=>{
      const count=ledger.rows.filter(q=>q.handle===r.handle&&q.quantityScope==="nested_insert_instance"&&q.quantityKind==="count"&&q.normalizedUnit==="count"&&
        JSON.parse(q.evidenceJson!).sourceInstanceEntityId===root.root.entityId);
      if(!r.handle||count.length!==1)return [];
      const row=count[0]!,proof=JSON.parse(row.evidenceJson!);
      if(proof.definitionEntityId!==r.entityId||proof.geometryJson!==r.geometryJson||proof.nestingDepth!==0||row.layer!==root.root.layer||
        nativePrimitiveVisibility(row,sha,proof)?.status!=="source_visible"||Number(row.normalizedValue)!==1)return [];
      const child=planInsertTransform(JSON.parse(r.geometryJson!),shape.base);
      if(!child)return [];
      const world:Transform=p=>root.transform.world(child.world(p));
      return [{insert:r.handle,definition:shape.handle,outline:shape.sides.map(e=>e.row.handle!),points:cadHvacFaceCorners(shape.sides).map(p=>world(xy(p))),
        lines:lines.map(e=>({handle:e.handle,a:world(e.a),b:world(e.b)}))}];
    });
    if(!placed.length||placed.length!==children.length)continue;
    const roll=ledger.rows.filter(r=>r.quantityScope==="nested_insert_definition_rollup"&&r.entityType==="LINE"&&r.quantityKind==="length"&&r.normalizedUnit==="m"&&
      r.layer===root.root.layer&&r.definitionName===shape.name&&JSON.parse(r.evidenceJson!).sourceInstanceEntityId===root.root.entityId);
    if(roll.length!==1)continue;
    const row=roll[0]!,proof=JSON.parse(row.evidenceJson!),vis=nativePrimitiveVisibility(row,sha,proof);
    const meters=placed.reduce((n,p)=>n+p.lines.reduce((s,e)=>s+distance(e.a,e.b)*scale,0),0);
    if(proof.maximumNestingDepth===1&&proof.minimumNestingDepth===1&&vis?.status==="source_visible"&&
      Number(vis.visibleSourcePrimitiveContributions)===placed.length*lines.length&&Math.abs(Number(row.normalizedValue)-meters)<.00002)result.push(...placed);
  }
  return result;
}

export function projectCadHvacPlanCoordination(t:CadHvacTakeoff,s:HvacSelections,marks:PlanCallout[],indoor:Placed[],outlets:Placed[],
  power:Map<string,Power>,complete:{units:boolean;outlets:boolean},scale:number){
  const selected=marks.filter(m=>m.kind!=="return_air");
  if(!selected.length||selected.length>512||scale!==.001)return;
  const units=placedFaces(indoor,s.terminalBlocks,s.terminalGeometry,s.terminalMembers,s.terminalLayers,t.sourceSha256,scale);
  const grilles=placedFaces(outlets,s.outletBlocks,s.definitions,s.outletMembers,s.outletLayers,t.sourceSha256,scale);
  const ledger=new Map<string,Row|null>();
  for(const r of s.terminalMembers?.rows??[]){
    const p=JSON.parse(r.evidenceJson??"null");
    if(p?.definitionHandle!==r.handle||!p?.sourceInstanceEntityId)continue;
    const key=p.sourceInstanceEntityId+"/"+r.handle;
    ledger.set(key,ledger.has(key)?null:r);
  }
  function visibleLines(u:typeof units[number]){
    return (s.terminalGeometry?.rows??[]).filter(r=>r.containerName===u.faces.name&&r.ownerHandle===u.faces.handle).flatMap(r=>{
      const m=ledger.get(u.insert.entityId+"/"+r.handle),l=readDuctLine(r);
      if(!m||!l||m.layer!==(r.layer==="0"?u.insert.layer:r.layer)||m.normalizedUnit!=="m")return [];
      const p=JSON.parse(m.evidenceJson!);
      const source=readDuctLine({entityType:"LINE",geometryJson:p.geometryJson});
      if(p.nestingDepth!==0||p.definitionEntityId!==r.entityId||!source||source.some((a,k)=>a.some((x,j)=>Math.abs(x-l[k]![j]!)>1e-7))||
        nativePrimitiveVisibility(m,t.sourceSha256,p)?.status!=="source_visible")return [];
      const a=xy(u.pose.world(l[0])),b=xy(u.pose.world(l[1]));
      return Math.abs(distance(a,b)*scale-Number(m.normalizedValue))<.00002?[{handle:r.handle!,a,b}]:[];
    });
  }
  const cache=new Map<string,ReturnType<typeof placedSketches>>();
  const rows:Mark[]=selected.map(m=>{
    const box=extent(m.ring);
    const bounded=units.flatMap(u=>{const relation=coverage(m.ring,u.points,box);return relation?[{u,relation}]:[];});
    const members=bounded.map(({u,relation})=>({handle:u.handle,...relation,kw:power.get(u.handle)?.kw??null,capacityLabel:power.get(u.handle)?.label??null,sizeMm:size(u.points)}));
    const row:Mark={kind:m.kind==="relocation"?"relocation":"exposed_ceiling",frame:m.frame.frame,caption:m.frame.caption,floors:m.frame.floors,
      root:m.root.handle!,cloud:m.cloud,leader:m.leader,note:m.note,noteText:m.text,rimAlongMm:m.rimAlongMm,units:members,
      outlets:grilles.flatMap(g=>{const r=coverage(m.ring,g.points,box);return r?[{handle:g.handle,...r}]:[];})};
    if(row.kind!=="relocation")return row;
    if(!cache.has(m.root.handle!))cache.set(m.root.handle!,placedSketches(m,s,t.sourceSha256,scale));
    const placed=cache.get(m.root.handle!)!.filter(p=>coverage(m.ring,p.points,box)?.relation==="inside");
    if(placed.length!==1)return row;
    const p=placed[0]!,matches=bounded.flatMap(({u,relation})=>{
      if(relation.relation!=="inside")return [];
      const fit=geometricFit(u.points,visibleLines(u),p.points,p.lines,u.handle);return fit?[fit]:[];
    });
    row.proposal={insert:p.insert,definition:p.definition,outline:p.outline,sizeMm:size(p.points),strokes:p.lines.length,
      ...(matches.length===1&&complete.units&&units.length===indoor.length?{match:matches[0]}:{})};
    return row;
  });
  return cadHvacPlanCoordinationSchema.parse({kind:"cad-hvac-plan-coordination.v1",completeUnits:complete.units&&units.length===indoor.length,
    completeOutlets:complete.outlets&&grilles.length===outlets.length,rows:rows.sort((a,b)=>(a.floors[0]??Infinity)-(b.floors[0]??Infinity)||a.kind.localeCompare(b.kind))});
}

export function cadHvacMarkedCircuits(t:CadHvacTakeoff,row:Mark){
  const units=new Set(row.units.filter(u=>u.relation==="inside").map(u=>u.handle));
  return t.supplyCircuits?.circuits.filter(c=>c.ports.some(p=>units.has(p.equipment)));
}
