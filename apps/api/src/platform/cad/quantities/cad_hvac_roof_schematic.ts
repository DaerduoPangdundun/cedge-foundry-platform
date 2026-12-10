import {z} from "zod";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";
import {readCadHvacPlanFrame} from "./cad_hvac_pipe_frames.js";
import {uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";

const handle=z.string().regex(/^[A-F0-9]{1,24}$/iu);
const route=z.strictObject({handle,meters:z.number().positive()});
const pair=z.strictObject({label:handle,firstMm:z.number().positive(),secondMm:z.number().positive()});
export const cadHvacRoofSchematicSchema=z.strictObject({kind:z.literal("cad-hvac-outdoor-location-sketch.v1"),
  frame:handle,title:handle,commonPath:route,branches:z.array(route.extend({diameter:pair.optional()})).min(2).max(100),branchMeters:z.number().positive(),
  diameterText:z.string().max(64).optional(),diameterLabels:z.array(handle).min(2).max(100)});
type Point={x:number;y:number};
type Row=HvacSourceSelection["rows"][number];
type Bounds=NonNullable<ReturnType<typeof readCadHvacPlanFrame>>;
const inside=(p:Point,b:Bounds)=>p.x>b.minX&&p.x<b.maxX&&p.y>b.minY&&p.y<b.maxY;
const length=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);
function on(p:Point,a:Point,b:Point,tol:number){
  const dx=b.x-a.x,dy=b.y-a.y,d=length(a,b);
  const along=((p.x-a.x)*dx+(p.y-a.y)*dy)/d;
  return d>tol&&along>=-tol&&along<=d+tol&&Math.abs((p.x-a.x)*dy-(p.y-a.y)*dx)<=tol*d;
}

export function readCadHvacRoofFrame(frames:HvacSourceSelection,tol:number){
  const rows=frames.rows.filter(r=>r.containerType==="layout"&&r.containerName==="Model");
  const headers=rows.filter(r=>r.entityType==="TEXT").flatMap(r=>{
    const g=JSON.parse(r.geometryJson??"null");
    return g?.type==="TEXT"&&/^(?:室外机|外机)点位示意图$/u.test(g.text)&&Array.isArray(g.insert)?[{r,p:{x:g.insert[0],y:g.insert[1]}}]:[];
  });
  if(headers.length!==1)return;
  const header=headers[0]!,rectangles=rows.filter(r=>r.entityType==="LWPOLYLINE"&&r.ownerHandle===header.r.ownerHandle)
    .flatMap(r=>{const b=readCadHvacPlanFrame(r,tol);return b&&inside(header.p,b)?[{r,b}]:[];});
  const innermost=rectangles.filter(f=>rectangles.every(outer=>outer===f||
    f.b.minX>outer.b.minX+tol&&f.b.maxX<outer.b.maxX-tol&&f.b.minY>outer.b.minY+tol&&f.b.maxY<outer.b.maxY-tol));
  if(innermost.length===1)return {frame:innermost[0]!,header,rows};
}

/** Text on the terminal side of a straight branch is assigned within one text height and its column of bends. */
function locateDiameterPairs(branches:{row:Row;points:Point[]}[],marks:Row[],texts:string[],tol:number){
  const found=new Map<string,z.infer<typeof pair>[]>();
  for(const [i,r] of marks.entries()){
    if(!r.height?.trim()||!r.rotation?.trim())continue;
    const x=Number(r.insertX),y=Number(r.insertY),height=Number(r.height),angle=Number(r.rotation)*Math.PI/180;
    if(!Number.isFinite(height)||height<=0||!Number.isFinite(angle))continue;
    const candidates=branches.flatMap(branch=>{
      const [a,b,end]=branch.points as [Point,Point,Point],len=length(a,b),last=length(b,end);
      const dx=(b.x-a.x)/len,dy=(b.y-a.y)/len,ex=(end.x-b.x)/last,ey=(end.y-b.y)/last;
      if(Math.abs(dx*Math.sin(angle)-dy*Math.cos(angle))*height>tol)return [];
      const along=(x-a.x)*dx+(y-a.y)*dy,off=(x-a.x)*ex+(y-a.y)*ey;
      if(along<=tol||along>=len-tol||off< -tol||off>height+tol)return [];
      return [{h:branch.row.handle!,toBend:len-along,offset:Math.abs(off)}];
    }).sort((a,b)=>Math.abs(a.toBend-b.toBend)>tol?a.toBend-b.toBend:a.offset-b.offset);
    const best=candidates[0],next=candidates[1];
    if(!best||next&&Math.abs(next.toBend-best.toBend)<=tol&&Math.abs(next.offset-best.offset)<=tol)continue;
    const [first,second]=texts[i]!.slice(1).split(/[/／]/u).map(Number);
    if(!first||!second)continue;
    const list=found.get(best.h)??[];
    list.push({label:r.handle!,firstMm:first,secondMm:second});found.set(best.h,list);
  }
  return new Map([...found].flatMap(([h,v])=>v.length===1?[[h,v[0]!] as const]:[]));
}

/** Only a named, enclosed point-location sketch with its own reconciled native lengths is admitted. */
export function projectCadHvacRoofSchematic(input:{sha:string;scale:number;frames:HvacSourceSelection;texts:HvacSourceSelection;ledger:HvacSourceSelection;layers:HvacSourceSelection;pairLayer:string}){
  const {scale}=input;
  if(!Number.isFinite(scale)||scale<=0)return;
  const tol=0.00002/scale,scope=readCadHvacRoofFrame(input.frames,tol);
  if(!scope)return;
  const {header,frame,rows}=scope,ledger=uniqueDuctSourceRows(input.ledger.rows,r=>r.handle);
  const layers=uniqueDuctSourceRows(input.layers.rows,r=>r.name);
  if([frame.r.layer,input.pairLayer].some(name=>{const l=name&&layers.get(name);return !l||l.isOff!=="false"||l.isFrozen!=="false";}))return;
  const marks=input.texts.rows.filter(r=>r.entityType==="TEXT"&&r.layer===input.pairLayer&&r.containerName==="Model"&&
    r.insertX?.trim()&&r.insertY?.trim()&&inside({x:Number(r.insertX),y:Number(r.insertY)},frame.b));
  const diameters=marks.map(r=>(r.plainText??"").replace(/^(?:%%c|[⌀ΦφØ])/iu,"Φ").trim());
  if(marks.length<2||marks.length>100||new Set(marks.map(r=>r.handle)).size!==marks.length||
    !diameters.every(d=>/^Φ\s*\d+(?:\.\d+)?\s*[/／]\s*\d+(?:\.\d+)?$/u.test(d)))return;
  const paths:{row:Row;points:Point[];meters:number;elevation:number}[]=[];
  for(const row of rows.filter(r=>r.entityType==="LWPOLYLINE"&&r.ownerHandle===frame.r.ownerHandle&&r.layer===frame.r.layer)){
    const g=JSON.parse(row.geometryJson??"null");
    if(g?.type!=="LWPOLYLINE"||g.closed!==false||!Array.isArray(g.points)||!g.points.some((p:Point)=>inside(p,frame.b)))continue;
    if(g.extrusion!==undefined||!Number.isFinite(g.elevation)||g.points.length!==3||
       !g.points.every((p:Point&{bulge:number})=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.bulge===0&&inside(p,frame.b)))return;
    const [a,b,c]=g.points as [Point,Point,Point],first=length(a,b),second=length(b,c);
    if(first<=tol||second<=tol||Math.abs((a.x-b.x)*(c.x-b.x)+(a.y-b.y)*(c.y-b.y))>tol*Math.max(first,second))return;
    const evidence=ledger.get(row.handle!),visibility=evidence&&nativePrimitiveVisibility(evidence,input.sha);
    const meters=Number(visibility?.sourceVisible?.normalizedValue);
    if(evidence?.entityId!==row.entityId||evidence?.layer!==row.layer||evidence?.normalizedUnit!=="m"||
       visibility?.status!=="source_visible"||visibility.visibleSourcePrimitiveContributions!=="1"||!Number.isFinite(meters)||
       Math.abs((first+second)*scale-meters)>0.00002)return;
    paths.push({row,points:g.points,meters,elevation:g.elevation});
  }
  if(paths.length!==marks.length+1||paths.some(p=>Math.abs(p.elevation-paths[0]!.elevation)>tol))return;
  const trees=paths.filter(path=>paths.every(p=>p===path||on(p.points[0]!,path.points[1]!,path.points[2]!,tol)));
  if(trees.length!==1)return;
  const trunk=trees[0]!,branches=paths.filter(p=>p!==trunk);
  if(branches.some(p=>branches.some(q=>p!==q&&(length(p.points[0]!,q.points[0]!)<=tol||length(p.points[2]!,q.points[2]!)<=tol))))return;
  const row=(p:typeof trunk)=>({handle:p.row.handle!,meters:p.meters});
  const pairs=locateDiameterPairs(branches,marks,diameters,tol),uniform=new Set(diameters).size===1;
  if(!uniform&&pairs.size!==branches.length)return;
  return cadHvacRoofSchematicSchema.parse({kind:"cad-hvac-outdoor-location-sketch.v1",frame:frame.r.handle,title:header.r.handle,
    commonPath:row(trunk),branches:branches.map(b=>({...row(b),...(pairs.has(b.row.handle!)?{diameter:pairs.get(b.row.handle!)}:{})})),
    branchMeters:Number(branches.reduce((n,p)=>n+p.meters,0).toFixed(9)),...(uniform?{diameterText:diameters[0]}:{}),diameterLabels:marks.map(r=>r.handle!)});
}
