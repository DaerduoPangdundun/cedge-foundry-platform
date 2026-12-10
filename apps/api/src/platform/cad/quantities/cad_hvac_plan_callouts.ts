import {readCadHvacLabelledFrames,HVAC_FRAME_LAYER} from "./cad_hvac_pipe_frames.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";
import type {CadHvacTakeoff,HvacSelections} from "./cad_hvac_takeoff.js";

type Row=Record<string,string>;
export type PlanXY=readonly [number,number];
type XY=PlanXY;
type Vertex={x:number;y:number;bulge:number};
export type PlanView={frame:string;label:string;caption:string;floors:number[]};
type Kind="return_air"|"relocation"|"exposed_ceiling";
type Transform={world:(p:XY)=>XY;gain:number};
export type PlanCallout={kind:Kind;frame:PlanView;root:Row;block:Row;transform:Transform;ring:XY[];note:string;leader:string;cloud:string;
  text:string;shelf:XY;shelfEnd:XY;rimAlongMm:number;withinFrame:(p:XY)=>boolean};
const xy=(v:unknown):v is [number,number]=>Array.isArray(v)&&v.length>=2&&Number.isFinite(v[0])&&Number.isFinite(v[1]);
const geom=(r:Row)=>JSON.parse(r.geometryJson??"null");
const dist=(a:XY,b:XY)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const only=<T>(v:T[])=>v.length===1?v[0]:undefined;

export function cadHvacCoordinationKind(text:string):Kind|undefined{
  if(/回风建议(?:调整|改)为侧回/u.test(text))return "return_air";
  if(/(?:装饰|装修).{0,24}冲突.{0,10}建议(?:放置|移至|调整至)此处/u.test(text))return "relocation";
  if(/裸顶.{0,24}建议.{0,12}风口.{0,16}裸顶区/u.test(text))return "exposed_ceiling";
}

// Keep curved cloud edges. A point within the chord error of a boundary stays unresolved.
function cloudRing(points:Vertex[],precision:number){
  if(!Array.isArray(points)||points.length<3||points.length>256||
    points.some(p=>![p?.x,p?.y,p?.bulge].every(Number.isFinite)))return;
  const ring:XY[]=[];
  for(const [j,p] of points.entries()){
    const q=points[(j+1)%points.length]!,dx=q.x-p.x,dy=q.y-p.y,b=p.bulge;
    if(Math.hypot(dx,dy)<=precision)return;
    ring.push([p.x,p.y]);
    if(b===0)continue;
    const shift=(1-b*b)/(4*b),cx=(p.x+q.x)/2-dy*shift,cy=(p.y+q.y)/2+dx*shift;
    const r=Math.hypot(p.x-cx,p.y-cy),a=Math.atan2(p.y-cy,p.x-cx),sweep=4*Math.atan(b);
    const n=Math.ceil(Math.abs(sweep)/(2*Math.acos(Math.max(-1,1-precision/r))));
    if(!Number.isFinite(n)||n>256)return;
    for(let k=1;k<n;k++)ring.push([cx+r*Math.cos(a+sweep*k/n),cy+r*Math.sin(a+sweep*k/n)]);
  }
  return ring;
}

export function enclosed([x,y]:XY,ring:XY[],tolerance:number){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const [x0,y0]=ring[j]!,[x1,y1]=ring[i]!,dx=x1-x0,dy=y1-y0,length=dx*dx+dy*dy;
    const t=length?Math.min(1,Math.max(0,((x-x0)*dx+(y-y0)*dy)/length)):0;
    if(Math.hypot(x-x0-t*dx,y-y0-t*dy)<=tolerance)return;
    if((y0>y)!==(y1>y)&&x<x0+(y-y0)*dx/dy)inside=!inside;
  }
  return inside;
}

export function planInsertTransform(g:ReturnType<typeof geom>,base:unknown):Transform|undefined{
  if(g?.type!=="INSERT"||g.rowCount!==1||g.columnCount!==1||g.insertCoordinateSpace!=="source_ocs"||
    !xy(base)||!xy(g.scale)||!xy(g.insert)||g.scale[0]===0||g.scale[1]===0||!Number.isFinite(g.rotation)||
    JSON.stringify(g.extrusion)!=="[0,0,1]")return;
  const angle=g.rotation*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
  const world=(p:XY):XY=>{
    const dx=(p[0]-base[0])*g.scale[0],dy=(p[1]-base[1])*g.scale[1];
    return [g.insert[0]+dx*c-dy*s,g.insert[1]+dx*s+dy*c];
  };
  return {world,gain:Math.max(Math.abs(g.scale[0]),Math.abs(g.scale[1]))};
}

// Signed distance along the leader's first leg, positive toward its elbow. Keep the closest crossing.
function rimIntersection(tip:XY,knee:XY,ring:XY[],limit:number){
  const length=dist(knee,tip);
  if(!(length>limit))return;
  const x=(knee[0]-tip[0])/length,y=(knee[1]-tip[1])/length;
  let nearest:number|undefined;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[j]!,b=ring[i]!,dx=b[0]-a[0],dy=b[1]-a[1],det=x*dy-y*dx;
    if(Math.abs(det)<1e-9)continue;
    const ax=a[0]-tip[0],ay=a[1]-tip[1],along=(ax*dy-ay*dx)/det,v=(ax*y-ay*x)/det;
    if(v>=0&&v<=1&&Math.abs(along)<=limit&&(nearest===undefined||Math.abs(along)<Math.abs(nearest)))nearest=along;
  }
  return nearest;
}

export function readCadHvacPlanCallouts(t:CadHvacTakeoff,s:HvacSelections,scale:number){
  if(!s.pipeFrames||!s.returnGeometry||!s.returnNotes||!s.returnPlacements||!s.returnClouds||!s.returnBlocks||
    !s.returnLayer?.rows.some(r=>r.name===HVAC_FRAME_LAYER&&r.isOff==="false"&&r.isFrozen==="false")||Math.abs(scale-.001)>1e-12)return;
  const labelled=readCadHvacLabelledFrames(s.pipeFrames,.02);
  if(!labelled)return;
  const projected=new Map(t.floorScenario?.views.map(v=>[v.frame,v]));
  const frames=labelled.map(v=>{
    const {minX,maxX,minY,maxY}=v.bounds,p=projected.get(v.frameHandle);
    const floors=p&&p.label===v.labelHandle&&p.caption===v.caption?p.floors:/^[1-9]\d{0,2}F$/u.test(v.caption)?[Number(v.caption.slice(0,-1))]:[];
    const view:PlanView={frame:v.frameHandle,label:v.labelHandle,caption:v.caption,floors};
    return {view,within:([x,y]:XY)=>x>minX&&x<maxX&&y>minY&&y<maxY};
  });
  const marks:PlanCallout[]=[];
  for(const root of s.returnPlacements.rows){
    const proof=JSON.parse(root.evidenceJson??"null"),name=proof?.definitionName,g=JSON.parse(proof?.geometryJson??"null");
    const block=only(s.returnBlocks.rows.filter(b=>b.name===name&&b.isXref==="false"&&b.isLayout==="false"));
    if(!root.handle||!block||g?.name!==name||proof.entityId!==root.entityId)continue;
    const visibility=nativePrimitiveVisibility(root,t.sourceSha256,proof);
    const transform=planInsertTransform(g,JSON.parse(block.basePointJson??"null"));
    if(!transform||visibility?.status!=="source_visible"||Number(visibility.sourceVisible?.normalizedValue)!==1)continue;
    const members=s.returnGeometry.rows.filter(r=>r.containerName===name&&r.ownerHandle===block.handle);
    const leaders=members.filter(r=>r.entityType==="LEADER").flatMap(r=>{
      const g=geom(r);
      if(g?.type!=="LEADER"||g.leaderPathType!=="0"||!Array.isArray(g.points)||g.points.length!==3||!g.points.every(xy))return [];
      const [tip,a,b]=g.points as [XY,XY,XY],length=Math.abs(a[0]-b[0]);
      return length>0&&Math.abs(a[1]-b[1])<=.02?[{r,tip,knee:a,shelf:[Math.min(a[0],b[0]),a[1]] as XY,length}]:[];
    });
    const visible=new Set(s.returnClouds.rows.filter(r=>{
      const p=JSON.parse(r.evidenceJson??"null");
      return p?.sourceInstanceEntityId===root.entityId&&p.definitionHandle===r.handle&&p.nestingDepth===0&&
        nativePrimitiveVisibility(r,t.sourceSha256,p)?.status==="source_visible";
    }).map(r=>r.handle));
    const clouds=members.filter(r=>r.entityType==="LWPOLYLINE"&&visible.has(r.handle)).flatMap(r=>{
      const g=geom(r);
      if(g?.closed!==true||g.extrusion!==undefined||!Array.isArray(g.points))return [];
      const points=g.points as Vertex[],local=cloudRing(points,.01/transform.gain);
      if(!local)return [];
      const sag=Math.max(...points.map((p,i)=>{const q=points[(i+1)%points.length]!;return Math.abs(p.bulge)*Math.hypot(p.x-q.x,p.y-q.y)/2;}));
      return [{r,points,ring:local.map(transform.world),sag:sag*transform.gain}];
    });
    for(const n of s.returnNotes.rows.filter(r=>r.containerName===name&&r.ownerHandle===block.handle)){
      const g=geom(n),text=String(g?.text??"").replace(/\\C\d+;|[{}]/giu,"").trim(),kind=cadHvacCoordinationKind(text);
      if(!n.handle||!kind||text.length>256||!xy(g.insert))continue;
      const lead=only(leaders.filter(l=>g.insert[0]>=l.shelf[0]&&g.insert[0]<l.shelf[0]+.05*l.length&&
        g.insert[1]>l.shelf[1]&&g.insert[1]<l.shelf[1]+.16*l.length));
      if(!lead)continue;
      const tip=transform.world(lead.tip),knee=transform.world(lead.knee),shelf=transform.world(lead.shelf);
      const cloud=only(clouds.flatMap(c=>{
        if(c.points.some(p=>dist([p.x,p.y],lead.tip)<.02/transform.gain))return [{c,along:0}];
        if(kind==="return_air")return [];
        // A clouded detail can end its leader on the underlying chord or just outside the scallop.
        // Bound that association by the smaller of a scallop depth and half the note-to-shelf distance.
        const limit=Math.min(c.sag,dist(transform.world(g.insert),shelf)/2);
        const along=rimIntersection(tip,knee,c.ring,limit);
        return along===undefined?[]:[{c,along}];
      }));
      const frame=cloud&&only(frames.filter(f=>f.within(transform.world(g.insert))&&cloud.c.ring.every(f.within)));
      if(!cloud||!frame)continue;
      marks.push({kind,frame:frame.view,root,block,transform,ring:cloud.c.ring,note:n.handle,leader:lead.r.handle!,cloud:cloud.c.r.handle!,
        text,shelf,shelfEnd:transform.world([lead.shelf[0]+lead.length,lead.shelf[1]]),rimAlongMm:Number(cloud.along.toFixed(3)),withinFrame:frame.within});
    }
  }
  return {frames,marks:marks.filter(m=>marks.filter(q=>q.root.handle===m.root.handle&&(q.cloud===m.cloud||q.leader===m.leader)).length===1)};
}
