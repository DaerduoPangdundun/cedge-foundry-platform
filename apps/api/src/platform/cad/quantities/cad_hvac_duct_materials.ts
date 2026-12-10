import {z} from "zod";
import {cadHvacSheetLabel} from "./cad_hvac_sheet_scope.js";
import {cadHvacDuctFace} from "./cad_hvac_duct_fittings.js";
import {readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import type {CadHvacTakeoff,HvacSourceSelection} from "./cad_hvac_takeoff.js";

type Point=[number,number,number];
type Edge={ends:[Point,Point];opening:boolean};
const handle=z.string().regex(/^[0-9a-f]{1,24}$/iu),positive=z.number().finite().positive();
const footprint=z.strictObject({axis:handle,outerFaceSquareMeters:positive,outerWallMeters:positive});
export const cadHvacDuctInsulationSchema=z.strictObject({note:handle,thicknessMm:positive,teeFootprints:z.array(footprint).max(800)});
type Scope=Pick<CadHvacTakeoff,"rows"|"ductSurface"|"ductFittings"|"supplyCircuits"|"floorScenario"|"ductInsulation">;
type Insulation=z.infer<typeof cadHvacDuctInsulationSchema>;
const round=(value:number)=>Number(value.toFixed(9));

/** Miter the insulated walls of a constant-height fitting and finish each run on its original port plane. */
export function cadHvacMiteredFootprint(lines:Edge[],thickness:number){
  const face=cadHvacDuctFace(lines);
  if(!face||!(thickness>0)||!Number.isFinite(thickness))return;
  const {vertices,edges}=face,sign=Math.sign(face.signedArea);
  const normals=vertices.map((a,i)=>{
    const b=vertices[(i+1)%vertices.length]!,dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
    return {x:sign*dy/length,y:-sign*dx/length,shift:edges[i]!.opening?0:thickness,length};
  });
  const outer:Point[]=[];
  for(const [i,p] of vertices.entries()){
    const a=normals[(i+vertices.length-1)%vertices.length]!,b=normals[i]!,det=a.x*b.y-a.y*b.x;
    if(Math.abs(det)<1e-10){
      if(a.x*b.x+a.y*b.y<=0||a.shift!==b.shift)return;
      outer.push([p[0]+b.x*b.shift,p[1]+b.y*b.shift,p[2]]);
    }else outer.push([p[0]+(a.shift*b.y-b.shift*a.y)/det,p[1]+(a.x*b.shift-b.x*a.shift)/det,p[2]]);
  }
  const shell=outer.map((p,i):Edge=>({ends:[p,outer[(i+1)%outer.length]!],opening:edges[i]!.opening}));
  let outerWallMeters=0,wallMeters=0;
  for(const [i,line] of shell.entries()){
    const [a,b]=line.ends,p=vertices[i]!,q=vertices[(i+1)%outer.length]!;
    const dx=b[0]-a[0],dy=b[1]-a[1];
    if((dx*(q[0]-p[0])+dy*(q[1]-p[1]))/normals[i]!.length<=.00002)return;
    if(!line.opening){outerWallMeters+=Math.hypot(dx,dy);wallMeters+=normals[i]!.length;}
  }
  const outerFace=cadHvacDuctFace(shell);
  if(outerFace&&outerFace.area>face.area&&Math.sign(outerFace.signedArea)===sign)
    return {face:face.area,wallMeters,outerFaceSquareMeters:outerFace.area,outerWallMeters};
}

export function projectCadHvacDuctInsulation(t:Pick<Scope,"rows"|"ductSurface"|"ductFittings">,groups:HvacSourceSelection[],geometry:HvacSourceSelection,scale:number){
  const material=t.rows.find(r=>r.id==="note:duct-insulation");
  const handles=material?.sources.filter(s=>s.table==="texts").flatMap(s=>s.handles);
  if(!t.ductSurface||!handles||handles.length!==1||!(scale>0))return;
  const note=handles[0]!,sources=groups.filter(g=>g.rows.some(r=>r.handle===note));
  if(sources.length!==1)return;
  const group=sources[0]!;
  const matches=group.rows.filter(r=>r.handle===note);
  if(matches.length!==1)return;
  const source=matches[0]!;
  const clauses=group.rows.filter(r=>r.layer===source.layer&&/镀锌铁皮风管.*橡塑保温厚度/u.test(r.plainText??""));
  if(!source.plainText||clauses.length!==1||clauses[0]!==source)return;
  const rule=/橡塑保温厚度\s*(?:≥|>=|不小于|不低于|至少)\s*(\d+(?:\.\d+)?)\s*mm[。.]?$/iu.exec(source.plainText.trim().normalize("NFKC"));
  const thicknessMm=Number(rule?.[1]);
  if(!Number.isFinite(thicknessMm)||thicknessMm<=0)return;
  const byHandle=uniqueDuctSourceRows(geometry.rows,r=>r.handle),teeFootprints:Insulation["teeFootprints"]=[];
  for(const f of t.ductFittings?.pieces.filter(p=>p.kind==="reducing_tee")??[]){
    const handles=[...f.wallHandles,...f.openingHandles];
    const edges=handles.flatMap((h,i)=>{
      const row=byHandle.get(h),line=row&&readDuctLine(row);
      if(!line)return [];
      const scaled=(p:Point):Point=>[p[0]*scale,p[1]*scale,p[2]*scale];
      return [{ends:[scaled(line[0]),scaled(line[1])] as [Point,Point],opening:i>=f.wallHandles.length}];
    });
    if(edges.length!==handles.length)continue;
    const value=cadHvacMiteredFootprint(edges,thicknessMm/1000);
    if(value&&Math.abs(value.face-f.faceAreaSquareMeters)<1e-7&&Math.abs(value.wallMeters-f.wallRunMeters)<1e-7)
      teeFootprints.push({axis:f.centerlineHandles[0]!,outerFaceSquareMeters:value.outerFaceSquareMeters,outerWallMeters:value.outerWallMeters});
  }
  return {note,thicknessMm,teeFootprints};
}

export type CadDuctPiece={
  kind:"straight"|"unlabeled_straight"|"elbow"|"reducing_tee";axes:string[];outline:string[];openings:string[];dimensionRefs:string[];
  widths:number[];heightMm:number;meters:number;bare:number;frame:string|null;copies:number|null;
  insulation?:{outer:number;volume:number};
};
const coatedTotals=z.strictObject({pieces:z.number().int().positive(),outerSquareMeters:positive,netCubicMeters:positive});
export const cadHvacDuctInsulationSummarySchema=z.strictObject({basis:z.literal("conditional_full_coverage"),note:handle,thicknessMm:positive,
  referenceSheets:z.array(z.string().min(1).max(260)).max(32),measuredPieces:z.number().int().positive(),drawing:coatedTotals,expanded:coatedTotals.optional()});
export function cadHvacDuctInsulationSummary(t:Scope&Pick<CadHvacTakeoff,"sheetScope">){
  if(!t.ductInsulation)return;
  const {note,thicknessMm}=t.ductInsulation,pieces=cadHvacDuctMaterialPieces(t);
  const modeled=pieces?.filter(p=>p.insulation);
  if(!pieces||!modeled?.length)return;
  function totals(expand:boolean){
    let count=0,area=0,volume=0;
    for(const p of modeled!){
      const copies=expand?p.copies!:1;
      count+=copies;area+=copies*p.insulation!.outer;volume+=copies*p.insulation!.volume;
    }
    return {pieces:count,outerSquareMeters:round(area),netCubicMeters:round(volume)};
  }
  const referenceSheets=t.sheetScope?.referenceSheets.filter(s=>s.noteHandles.includes(note)).map(cadHvacSheetLabel)??[];
  return {basis:"conditional_full_coverage" as const,note,thicknessMm,referenceSheets,measuredPieces:pieces.length,
    drawing:totals(false),...(modeled.every(p=>p.copies)?{expanded:totals(true)}:{})};
}
export const cadDuctPieceNames={straight:"标注直段",unlabeled_straight:"邻段定径直段",elbow:"弯头",reducing_tee:"异径三通"};
export function cadHvacDuctMaterialPieces(t:Scope){
  if(!t.ductSurface)return;
  const pieces:CadDuctPiece[]=[],axes=new Set<string>();
  const frames=new Map<string,string|null>(),copies=new Map(t.floorScenario?.views.map(v=>[v.frame,v.floors.length]));
  for(const circuit of t.supplyCircuits?.circuits??[])for(const axis of circuit.axes)frames.set(axis,frames.has(axis)?null:circuit.frame);
  const profile=t.ductInsulation,d=(profile?.thicknessMm??0)/1000,tees=new Map(profile?.teeFootprints.map(row=>[row.axis,row]));
  function add(p:Omit<CadDuctPiece,"frame"|"copies"|"insulation">,face:number,wall:number,bendRadiusMm?:number){
    if(!p.axes.length||p.axes.some(axis=>axes.has(axis))||new Set(p.axes).size!==p.axes.length)return false;
    for(const axis of p.axes)axes.add(axis);
    const first=frames.get(p.axes[0]!),frame=first&&p.axes.every(axis=>frames.get(axis)===first)?first:null;
    const row:CadDuctPiece={...p,frame,copies:frame?copies.get(frame)??null:null};
    if(profile&&Math.abs(p.bare-(2*face+wall*p.heightMm/1000))<1e-6){
      let outerFace=face+d*wall,outerWall=wall;
      if(p.kind==="reducing_tee"){
        const shape=tees.get(p.axes[0]!);outerFace=shape?.outerFaceSquareMeters??NaN;outerWall=shape?.outerWallMeters??NaN;
      }else if(p.kind==="elbow"&&(bendRadiusMm===undefined||bendRadiusMm-p.widths[0]!/2<=profile.thicknessMm))outerFace=NaN;
      const height=p.heightMm/1000,outer=2*outerFace+(height+2*d)*outerWall,volume=(height+2*d)*outerFace-height*face;
      if(Number.isFinite(outer)&&outer>p.bare&&volume>0)row.insulation={outer:round(outer),volume:round(volume)};
    }
    pieces.push(row);return true;
  }
  for(const s of t.ductSurface.segments){
    const meters=Number(s.lengthMeters);
    if(!add({kind:"straight",axes:[s.centerlineHandle],outline:s.outlineHandles,openings:[],dimensionRefs:s.annotationHandles,
      widths:[s.widthMm],heightMm:s.heightMm,meters,bare:Number(s.areaSquareMeters)},meters*s.widthMm/1000,2*meters))return;
  }
  for(const f of t.ductFittings?.pieces??[]){
    if(!add({kind:f.kind,axes:f.centerlineHandles,outline:f.wallHandles,openings:f.openingHandles,dimensionRefs:f.adjacentHandles,
      widths:f.widthsMm,heightMm:f.heightMm,meters:f.lengthMeters,bare:f.areaSquareMeters},f.faceAreaSquareMeters,f.wallRunMeters,f.bendRadiusMm))return;
  }
  return pieces;
}
