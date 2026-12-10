import {z} from "zod";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {readDuctHandle,readDuctLine,uniqueDuctSourceRows,type DuctSegment} from "./cad_hvac_duct_surface.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";

type Row=Record<string,string>;
type Point=[number,number,number];
type Line={row:Row; ends:[Point,Point]; length:number};
type Port={point:Point; direction:Point; widthMm:number; source:Row; heightMm?:number};
type Arc={center:Point; radius:number; start:number; sweep:number};
type PieceKind="elbow"|"unlabeled_straight"|"reducing_tee";
const tolerance=0.00002;
const portGap=0.00025;
const angleTolerance=1e-8;
const maxCenterlines=800;
const fullTurn=2*Math.PI;
const digestHandle=z.string().regex(/^[0-9a-f]{1,24}$/iu);
const magnitude=z.number().finite().nonnegative();
const dimensions=z.number().int().positive().max(99999);
const fitting=z.object({
  kind:z.enum(["elbow","unlabeled_straight","reducing_tee"]),
  widthsMm:z.array(dimensions).min(2).max(3),heightMm:dimensions,
  bendDegrees:magnitude.optional(),bendRadiusMm:magnitude.optional(),
  centerlineHandles:z.array(digestHandle).min(1).max(3),wallHandles:z.array(digestHandle).min(4).max(6),
  openingHandles:z.array(digestHandle).max(3),adjacentHandles:z.array(digestHandle).min(1).max(3),
  lengthMeters:magnitude,faceAreaSquareMeters:magnitude,wallRunMeters:magnitude,areaSquareMeters:magnitude,
}).strict();
export const cadHvacDuctFittingsSchema=z.object({
  kind:z.literal("cad-hvac-duct-fittings.v1"),pieces:z.array(fitting).min(1).max(maxCenterlines),
  lengthMeters:magnitude,areaSquareMeters:magnitude,unmatchedCenterlineLengthMeters:magnitude,
}).strict();
export type DuctFitting=z.infer<typeof fitting>;

export function cadHvacDuctFittingSizeKey(piece:DuctFitting){
  return [piece.kind,piece.widthsMm.join("-"),piece.heightMm,piece.bendRadiusMm?.toFixed(2),piece.bendDegrees?.toFixed(3)].filter(Boolean).join(":");
}

const difference=(a:Point,b:Point):Point=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const dot=(a:Point,b:Point)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:Point,b:Point)=>a[0]*b[1]-a[1]*b[0];
const norm=(a:Point)=>Math.hypot(...a);
const scalePoint=(a:Point,s:number):Point=>[a[0]*s,a[1]*s,a[2]*s];
const unit=(a:Point):Point=>scalePoint(a,1/norm(a));
const distance=(a:Point,b:Point)=>norm(difference(a,b));
const near=(a:Point,b:Point)=>distance(a,b)<=tolerance;
const midpoint=(a:Point,b:Point):Point=>[(a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2];
const endpoints=(line:Line,a:Point,b:Point)=>near(line.ends[0],a)&&near(line.ends[1],b)||near(line.ends[1],a)&&near(line.ends[0],b);
const sourceHandles=(rows:readonly Row[])=>rows.map(row=>row.handle!);
const distinct=<T>(items:readonly T[])=>[...new Set(items)];
const one=<T>(items:readonly T[])=>items.length===1?items[0]:undefined;
const present=<T>(value:T|undefined):value is T=>value!==undefined;
const rounded=(value:number)=>Number(value.toFixed(9));

function samePlane(lines:readonly Pick<Line,"ends">[],elevation:number){
  return lines.every(line=>line.ends.every(point=>Math.abs(point[2]-elevation)<=tolerance));
}
function pointForArc(arc:Arc,angle:number):Point {
  return [arc.center[0]+arc.radius*Math.cos(angle),arc.center[1]+arc.radius*Math.sin(angle),arc.center[2]];
}
function normalizedSweep(value:number){return (value%fullTurn+fullTurn)%fullTurn;}
function angularDistance(a:number,b:number){return Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));}

function atPort(axis:Line,end:Point,opening:Line):Port|undefined {
  if(!near(midpoint(...opening.ends),end))return;
  const other=near(end,axis.ends[0])?axis.ends[1]:axis.ends[0];
  const direction=unit(difference(end,other));
  if(Math.abs(dot(direction,unit(difference(opening.ends[1],opening.ends[0]))))>angleTolerance)return;
  const widthMm=Math.round(opening.length*1000);
  if(widthMm<=0||Math.abs(opening.length-widthMm/1000)>tolerance)return;
  return {point:end,direction,widthMm,source:axis.row};
}

function adjacentPort(port:Port,options:readonly Port[]){
  const matches=options.filter(other=>{
    if(other.source.handle===port.source.handle||other.source.ownerHandle!==port.source.ownerHandle)return false;
    const delta=difference(other.point,port.point),along=dot(delta,port.direction);
    return dot(port.direction,other.direction)<-1+angleTolerance&&norm(delta)<=portGap&&along>=-tolerance&&
      Math.abs(delta[2])<=tolerance&&Math.abs(cross(delta,port.direction))<=tolerance;
  });
  const match=one(matches);
  return match?.widthMm===port.widthMm?match:undefined;
}

function intersects(a:Point,b:Point,c:Point,d:Point){
  const offset=(p:Point,q:Point,r:Point)=>cross(unit(difference(q,p)),difference(r,p));
  const abC=offset(a,b,c),abD=offset(a,b,d),cdA=offset(c,d,a),cdB=offset(c,d,b);
  const between=(p:Point,q:Point,r:Point)=>dot(difference(r,p),unit(difference(q,p)))>=-tolerance&&
    dot(difference(r,q),unit(difference(q,p)))<=tolerance;
  return ((abC>tolerance&&abD< -tolerance||abD>tolerance&&abC< -tolerance)&&
    (cdA>tolerance&&cdB< -tolerance||cdB>tolerance&&cdA< -tolerance))||
    Math.abs(abC)<=tolerance&&between(a,b,c)||Math.abs(abD)<=tolerance&&between(a,b,d)||
    Math.abs(cdA)<=tolerance&&between(c,d,a)||Math.abs(cdB)<=tolerance&&between(c,d,b);
}

export function cadHvacDuctFace<L extends Pick<Line,"ends">>(lines:readonly L[]){
  if(!lines.length||!samePlane(lines,lines[0]!.ends[0][2]))return;
  const [first,...rest]=lines;
  const vertices=[...first!.ends],edges=[first!];
  while(rest.length){
    const end=vertices.at(-1)!;
    const match=one(rest.filter(line=>line.ends.some(point=>near(point,end))));
    if(!match)return;
    vertices.push(near(match.ends[0],end)?match.ends[1]:match.ends[0]);
    edges.push(match);rest.splice(rest.indexOf(match),1);
  }
  if(!near(vertices[0]!,vertices.pop()!))return;
  let twiceArea=0;
  for(const [i,a] of vertices.entries()){
    const b=vertices[(i+1)%vertices.length]!;
    twiceArea+=cross(difference(a,vertices[0]!),difference(b,vertices[0]!));
    for(let j=i+2;j<vertices.length;j++){
      if(i===0&&j===vertices.length-1)continue;
      if(intersects(a,b,vertices[j]!,vertices[(j+1)%vertices.length]!))return;
    }
  }
  const area=Math.abs(twiceArea)/2;
  return area>tolerance*tolerance?{vertices,edges,area,signedArea:twiceArea/2}:undefined;
}

/** Resolve recognized DWG fitting groups from their own geometry and adjacent proven sections. */
export function projectCadHvacDuctFittings(input:{
  sourceSha256:string;scaleToMeters:number;geometry:HvacSourceSelection;lengthLedger:HvacSourceSelection;
  layers:{centerline:string;outline:string;opening:string};annotated:readonly DuctSegment[];remainingMeters:string;
}){
  const {sourceSha256,scaleToMeters,geometry,lengthLedger,layers,annotated,remainingMeters}=input;
  const centerlines=geometry.rows.filter(row=>row.layer===layers.centerline);
  if(centerlines.length>maxCenterlines||!Number.isFinite(scaleToMeters)||!(scaleToMeters>0))return;
  const rowIndex=uniqueDuctSourceRows(geometry.rows,row=>readDuctHandle(row.handle));
  const ledgerIndex=uniqueDuctSourceRows(lengthLedger.rows,row=>row.entityId);
  const seen=new Set(annotated.map(item=>item.centerlineHandle));
  const pieces:DuctFitting[]=[];
  const line=(row:Row):Line|undefined=>{
    const xy=readDuctLine(row);
    if(!xy)return;
    const ends=xy.map(point=>scalePoint(point,scaleToMeters)) as [Point,Point];
    const length=distance(...ends);
    if(Number.isFinite(length)&&length>tolerance)return {row,ends,length};
  };
  const lines=(rows:readonly Row[])=>{
    const mapped=rows.map(line).filter(present);
    return mapped.length===rows.length?mapped:undefined;
  };
  function group(row:Row,offsets:readonly number[],layer:string){
    const anchor=readDuctHandle(row.handle);
    if(anchor===undefined||!row.ownerHandle||rowIndex.get(anchor)!==row)return;
    const selected=offsets.map(offset=>rowIndex.get(anchor+BigInt(offset))).filter(present);
    if(selected.length===offsets.length&&selected.every(item=>item.layer===layer&&item.ownerHandle===row.ownerHandle))return selected;
  }
  function arc(row:Row|undefined):Arc|undefined {
    if(row?.entityType!=="ARC"||!row.geometryJson)return;
    const value=JSON.parse(row.geometryJson) as Record<string,unknown>;
    // The native default-OCS payload has these five fields. Non-default OCS has a different contract.
    if(value.type!=="ARC"||Object.keys(value).length!==5||!Array.isArray(value.center)||value.center.length!==3||
      value.center.some(coord=>typeof coord!=="number"||!Number.isFinite(coord))||
      ![value.radius,value.startAngle,value.endAngle].every(coord=>typeof coord==="number"&&Number.isFinite(coord)))return;
    const radius=Number(value.radius)*scaleToMeters,start=Number(value.startAngle)*Math.PI/180;
    const sweep=normalizedSweep(Number(value.endAngle)*Math.PI/180-start);
    if(radius>0&&sweep>angleTolerance&&sweep<=Math.PI)return {center:scalePoint(value.center as Point,scaleToMeters),radius,start,sweep};
  }
  function nativeLength(records:readonly {row:Row;length:number}[]){
    let total=0;
    for(const {row,length} of records){
      if(!row.entityId||!row.handle||seen.has(row.handle))return;
      const ledger=ledgerIndex.get(row.entityId);
      if(!ledger||ledger.handle!==row.handle||ledger.entityType!==row.entityType||ledger.layer!==layers.centerline||ledger.normalizedUnit!=="m")return;
      const evidence=nativePrimitiveVisibility(ledger,sourceSha256);
      const actual=Number(evidence?.sourceVisible?.normalizedValue??NaN);
      if(evidence?.status!=="source_visible"||evidence.visibleSourcePrimitiveContributions!=="1"||!(actual>0)||Math.abs(length-actual)>tolerance)return;
      total+=actual;
    }
    return total;
  }
  function add(kind:PieceKind,ports:readonly Port[],adjacent:readonly Port[],heightMm:number,center:readonly Row[],walls:readonly Row[],caps:readonly Row[],
    length:number,face:number,wallLength:number,bend?:{bendDegrees:number;bendRadiusMm:number}){
    const piece={kind,widthsMm:ports.map(port=>port.widthMm).sort((a,b)=>b-a),heightMm,...bend,
      centerlineHandles:sourceHandles(center),wallHandles:sourceHandles(walls),openingHandles:sourceHandles(caps),
      adjacentHandles:distinct(adjacent.map(port=>port.source.handle!)),lengthMeters:rounded(length),
      faceAreaSquareMeters:rounded(face),wallRunMeters:rounded(wallLength),areaSquareMeters:rounded(2*face+wallLength*heightMm/1000)};
    pieces.push(piece);
    for(const handle of piece.centerlineHandles)seen.add(handle);
  }

  const anchors=annotated.flatMap(item=>{
    const key=readDuctHandle(item.centerlineHandle),row=key===undefined?undefined:rowIndex.get(key);
    const axis=row&&line(row);
    if(!axis)return [];
    return axis.ends.map((point,i):Port=>({point,direction:unit(difference(point,axis.ends[1-i]!)),
      widthMm:item.widthMm,heightMm:item.heightMm,source:axis.row}));
  });
  const rectangles=centerlines.flatMap(row=>{
    if(seen.has(row.handle??"")||row.entityType!=="LINE")return [];
    const axis=line(row),wallRows=group(row,[-4,-3,-2,-1],layers.outline),walls=wallRows&&lines(wallRows);
    if(!axis||!walls||!samePlane([axis,...walls],axis.ends[0][2]))return [];
    const ports=axis.ends.map(point=>one(walls.map(wall=>atPort(axis,point,wall)).filter(present)));
    if(!ports[0]||!ports[1]||ports[0].widthMm!==ports[1].widthMm)return [];
    const face=cadHvacDuctFace(walls)?.area;
    if(face===undefined||Math.abs(face-axis.length*ports[0].widthMm/1000)>tolerance*axis.length)return [];
    return [{axis,walls,ports:[ports[0],ports[1]]}];
  });
  const rectanglePorts=[...anchors,...rectangles.flatMap(item=>item.ports)];
  const elbowPorts:Port[]=[];

  for(const row of centerlines){
    const middle=arc(row);
    if(!middle)continue;
    const wallArcs=group(row,[-8,-5],layers.outline);
    const inner=arc(wallArcs?.[1]),outer=arc(wallArcs?.[0]);
    const wallStubs=group(row,[-9,-7,-6,-4],layers.outline),capRows=group(row,[-3,-2],layers.opening),stubRows=group(row,[-1,1],layers.centerline);
    const walls=wallStubs&&lines(wallStubs),caps=capRows&&lines(capRows),stubs=stubRows&&lines(stubRows);
    if(!inner||!outer||!walls||!caps||!stubs||!wallArcs||!samePlane([...walls,...caps,...stubs],middle.center[2]))continue;
    const width=outer.radius-inner.radius;
    if(!(width>0)||Math.abs(outer.radius+inner.radius-2*middle.radius)>tolerance||[outer,inner].some(edge=>
      !near(edge.center,middle.center)||angularDistance(edge.start,middle.start)>angleTolerance||Math.abs(edge.sweep-middle.sweep)>angleTolerance))continue;
    const ports=[middle.start,middle.start+middle.sweep].map((angle,i)=>{
      const tangent=scalePoint([-Math.sin(angle),Math.cos(angle),0],i===0?-1:1);
      const extension=(curve:Arc,options:Line[])=>{
        const joint=pointForArc(curve,angle);
        return one(options.flatMap(segment=>{
          const tip=near(segment.ends[0],joint)?segment.ends[1]:near(segment.ends[1],joint)?segment.ends[0]:undefined;
          return tip&&dot(unit(difference(tip,joint)),tangent)>1-angleTolerance?[{segment,tip}]:[];
        }));
      };
      const centerStub=extension(middle,stubs),inside=extension(inner,walls),outside=extension(outer,walls);
      if(!centerStub||!inside||!outside||[inside,outside].some(edge=>Math.abs(edge!.segment.length-centerStub.segment.length)>tolerance))return;
      const opening=one(caps.filter(cap=>endpoints(cap,inside.tip,outside.tip)));
      const port=opening&&atPort(centerStub.segment,centerStub.tip,opening);
      return port&&Math.abs(port.widthMm/1000-width)<=tolerance?{...port,source:row}:undefined;
    }).filter(present);
    if(ports.length!==2)continue;
    const connected=ports.map(port=>adjacentPort(port,rectanglePorts)).filter(present);
    const height=one(distinct(connected.flatMap(port=>port.heightMm===undefined?[]:[port.heightMm])));
    const center=[...stubs.map(stub=>stub.row),row];
    const length=nativeLength([...stubs,{row,length:middle.radius*middle.sweep}]);
    if(connected.length!==2||!height||!length)continue;
    add("elbow",ports,connected,height,center,[...walls.map(wall=>wall.row),...wallArcs],caps.map(cap=>cap.row),length,length*width,2*length,
      {bendDegrees:rounded(middle.sweep*180/Math.PI),bendRadiusMm:rounded(middle.radius*1000)});
    elbowPorts.push(...ports.map(port=>({...port,heightMm:height})));
  }

  const confirmedPorts=[...anchors,...elbowPorts];
  for(const {axis,walls,ports} of rectangles){
    const connected=ports.map(port=>adjacentPort(port,confirmedPorts)).filter(present);
    const height=one(distinct(connected.flatMap(port=>port.heightMm===undefined?[]:[port.heightMm]))),length=nativeLength([axis]);
    if(!height||!length)continue;
    add("unlabeled_straight",ports,connected,height,[axis.row],walls.map(wall=>wall.row),[],length,length*ports[0]!.widthMm/1000,2*length);
  }

  for(const row of centerlines){
    if(seen.has(row.handle??"")||row.entityType!=="LINE")continue;
    const wallRows=group(row,[-9,-8,-7,-6,-5,-4],layers.outline),capRows=group(row,[-3,-2,-1],layers.opening);
    const center=group(row,[0,1,2],layers.centerline),branches=center&&lines(center),walls=wallRows&&lines(wallRows),caps=capRows&&lines(capRows);
    if(!center||!wallRows||!capRows||!branches||!walls||!caps||!samePlane([...branches,...walls,...caps],branches[0]!.ends[0][2]))continue;
    const junction=one(branches[0]!.ends.filter(point=>branches.every(branch=>branch.ends.some(other=>near(point,other)))));
    if(!junction||branches.some(branch=>walls.some(wall=>intersects(...branch.ends,...wall.ends))))continue;
    const ports=branches.map(branch=>{
      const end=near(branch.ends[0],junction)?branch.ends[1]:branch.ends[0];
      return one(caps.map(cap=>atPort(branch,end,cap)).filter(present));
    }).filter(present);
    if(ports.length!==3||distinct(ports.map(port=>port.widthMm)).length===1)continue;
    const orientations=[dot(ports[0]!.direction,ports[1]!.direction),dot(ports[0]!.direction,ports[2]!.direction),dot(ports[1]!.direction,ports[2]!.direction)].sort((a,b)=>a-b);
    if(orientations[0]!> -1+angleTolerance||orientations.slice(1).some(value=>Math.abs(value)>angleTolerance))continue;
    const connected=ports.map(port=>adjacentPort(port,confirmedPorts)).filter(present);
    const height=one(distinct(connected.map(port=>port.heightMm)));
    const face=cadHvacDuctFace([...walls,...caps])?.area,length=nativeLength(branches);
    if(connected.length!==3||!height||!face||!length)continue;
    add("reducing_tee",ports,connected,height,center,wallRows,capRows,length,face,walls.reduce((sum,wall)=>sum+wall.length,0));
  }

  if(!pieces.length)return;
  const length=pieces.reduce((sum,piece)=>sum+piece.lengthMeters,0),residual=Number(remainingMeters)-length;
  if(!Number.isFinite(residual)||residual< -tolerance)return;
  return cadHvacDuctFittingsSchema.parse({kind:"cad-hvac-duct-fittings.v1",pieces,lengthMeters:rounded(length),
    areaSquareMeters:rounded(pieces.reduce((sum,piece)=>sum+piece.areaSquareMeters,0)),
    unmatchedCenterlineLengthMeters:Math.abs(residual)<1e-8?0:rounded(Math.max(0,residual))});
}
