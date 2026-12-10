import {z} from "zod";
import {readDuctHandle,readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {nativePrimitiveVisibility} from "./native_quantity_visibility.js";
import type {HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {cadMtextDisplayText} from "../agent-tools/platform_agent_cad_mtext_display.js";

const handle=z.string().regex(/^[a-f0-9]{1,24}$/iu),sourceId=z.string().min(1).max(512);
const selector=z.discriminatedUnion("kind",[
  z.strictObject({kind:z.literal("total_capacity_kw"),minimumKw:z.number().nonnegative(),belowKw:z.number().positive().nullable()}),
  z.strictObject({kind:z.literal("equipment_model"),fromModel:z.number().int().positive(),throughModel:z.number().int().positive()}),
]);
const ruleSchema=z.strictObject({condition:z.string().min(1).max(100),selector,conditionHandle:handle,
  gasMm:z.number().positive(),gasHandle:handle,liquidMm:z.number().positive(),liquidHandle:handle,
  headingHandles:z.tuple([handle,handle,handle,handle]),boundaryHandles:z.array(handle).min(4).max(128)});
const scheduleSchema=z.strictObject({blockName:z.string().min(1).max(256),blockHandle:handle,placementHandles:z.array(handle).min(1).max(32),
  unitHandle:handle,rules:z.array(ruleSchema).min(1).max(80)});
export const cadHvacPipeSizingSchema=z.strictObject({
  kind:z.literal("cad-hvac-pipe-sizing-schedules.v1"),tables:z.array(scheduleSchema).min(1).max(8),
  definitionSnapshotId:sourceId,placementSnapshotId:sourceId,visibilitySnapshotId:sourceId,blockSnapshotId:sourceId,layerSnapshotId:sourceId,
});
type Text={handle:string;value:string;x:number;y:number};
type Edge={handle:string;fixed:number;lo:number;hi:number};
type Cell={left:number;right:number;bottom:number;top:number;edges:string[];texts:Text[]};
type Source=HvacSourceSelection;
const normalized=(s:string)=>s.normalize("NFKC").replace(/\s+/gu,"");
const point=(a:unknown):a is number[]=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite);

function parseSelector(value:string):z.infer<typeof selector>|undefined{
  const s=normalized(value).toLowerCase().replace(/≤/gu,"<=");
  let m=/^<(\d+(?:\.\d+)?)kw$/u.exec(s);
  if(m&&Number(m[1])>0)return {kind:"total_capacity_kw",minimumKw:0,belowKw:Number(m[1])};
  m=/^(\d+(?:\.\d+)?)kw<=x(?:<(\d+(?:\.\d+)?)kw)?$/u.exec(s);
  if(m&&(!m[2]||Number(m[2])>Number(m[1])))return {kind:"total_capacity_kw",minimumKw:Number(m[1]),belowKw:m[2]?Number(m[2]):null};
  m=/^(\d+)(?:[-~～](\d+))?型$/u.exec(s);
  if(m&&Number(m[1])>0&&Number(m[2]??m[1])>=Number(m[1]))return {kind:"equipment_model",fromModel:Number(m[1]),throughModel:Number(m[2]??m[1])};
}

/** An actual closed grid cell can span multiple rows. Require an unbroken boundary on each side. */
function cells(horizontal:Edge[],vertical:Edge[],texts:Text[],eps:number){
  function coverage(edges:Edge[],fixed:number,lo:number,hi:number){
    const sides=edges.filter(e=>Math.abs(e.fixed-fixed)<=eps&&e.hi>lo+eps&&e.lo<hi-eps).sort((a,b)=>a.lo-b.lo||b.hi-a.hi);
    let end=lo;const handles:string[]=[];
    for(const side of sides){
      if(side.lo>end+eps)return;
      if(side.hi>end){end=side.hi;handles.push(side.handle);}
      if(end>=hi-eps)return handles;
    }
  }
  function bounds(edges:Edge[],at:number,other:number){
    let lo=-Infinity,hi=Infinity;
    for(const e of edges)if(other>=e.lo-eps&&other<=e.hi+eps){
      if(Math.abs(e.fixed-at)<=eps)return;
      if(e.fixed<at)lo=Math.max(lo,e.fixed);else hi=Math.min(hi,e.fixed);
    }
    if(Number.isFinite(lo)&&Number.isFinite(hi))return [lo,hi] as const;
  }
  return (x:number,y:number):Cell|undefined=>{
    const xb=bounds(vertical,x,y),yb=bounds(horizontal,y,x);
    if(!xb||!yb)return;
    const [left,right]=xb,[bottom,top]=yb;
    const sides=[coverage(vertical,left,bottom,top),coverage(vertical,right,bottom,top),
      coverage(horizontal,bottom,left,right),coverage(horizontal,top,left,right)];
    if(sides.some(s=>!s))return;
    return {left,right,bottom,top,edges:[...new Set(sides.flatMap(s=>s!))],
      texts:texts.filter(t=>t.x>left+eps&&t.x<right-eps&&t.y>bottom+eps&&t.y<top-eps)};
  };
}

function readRules(rows:Source["rows"],visibleLayers:Set<string>){
  if(!rows.length||rows.length>1000||rows.some(r=>!visibleLayers.has(r.layer!)))return;
  const texts:Text[]=[],horizontal:Edge[]=[],vertical:Edge[]=[];
  const ids=new Set<string>(),planes:number[]=[];
  for(const row of rows){
    if(!row.handle||readDuctHandle(row.handle)===undefined||ids.has(row.handle)||row.containerType!=="block")return;
    ids.add(row.handle);
    if(row.entityType==="TEXT"){
      const g=JSON.parse(row.geometryJson??"null");
      if(g?.type!=="TEXT"||!point(g.insert)||typeof g.text!=="string"||g.text.length>200)return;
      texts.push({handle:row.handle,value:cadMtextDisplayText(g.text),x:g.insert[0]!,y:g.insert[1]!});planes.push(g.insert[2]!);
    }else{
      const line=readDuctLine(row);
      if(!line)return;
      const [p,q]=line;planes.push(p[2],q[2]);
      if(Math.abs(p[1]-q[1])<1e-6&&Math.abs(p[0]-q[0])>1e-6)horizontal.push({handle:row.handle,fixed:p[1],lo:Math.min(p[0],q[0]),hi:Math.max(p[0],q[0])});
      else if(Math.abs(p[0]-q[0])<1e-6&&Math.abs(p[1]-q[1])>1e-6)vertical.push({handle:row.handle,fixed:p[0],lo:Math.min(p[1],q[1]),hi:Math.max(p[1],q[1])});
      else return;
    }
  }
  if(!horizontal.length||!vertical.length||Math.max(...planes)-Math.min(...planes)>1e-6)return;
  const width=Math.max(...vertical.map(e=>e.fixed))-Math.min(...vertical.map(e=>e.fixed)),eps=Math.max(1e-8,width*1e-9);
  const cell=cells(horizontal,vertical,texts,eps);
  const unit=texts.filter(t=>/单位/u.test(t.value)),gasHeaders=texts.filter(t=>normalized(t.value)==="气侧配管").sort((a,b)=>b.y-a.y);
  if(unit.length!==1||!/^\(?单位:mm\)?$/iu.test(normalized(unit[0]!.value))||!gasHeaders.length||gasHeaders.length>8)return;
  const conditions=texts.flatMap(t=>{const selector=parseSelector(t.value);return selector?[{text:t,selector}]:[];});
  const diameters=texts.filter(t=>/^(?:Φ|φ|Ø|⌀|%%c)\s*\d+(?:\.\d+)?$/iu.test(t.value));
  const rules:z.infer<typeof ruleSchema>[]=[],used=new Set<string>();
  const sole=(c:Cell|undefined)=>c?.texts.length===1?c.texts[0]:undefined;
  for(const hdr of gasHeaders){
    const gas=cell(hdr.x,hdr.y);
    if(!gas||sole(gas)!==hdr)return;
    const liquidHeader=texts.filter(t=>normalized(t.value)==="液侧配管"&&t.x>gas.right&&t.y>gas.bottom&&t.y<gas.top);
    if(liquidHeader.length!==1)return;
    const l=liquidHeader[0]!,liquid=cell(l.x,l.y);
    if(!liquid||sole(liquid)!==l||Math.abs(gas.right-liquid.left)>eps||Math.abs(gas.top-liquid.top)>eps||Math.abs(gas.bottom-liquid.bottom)>eps)return;
    const headingCells=(value:string)=>texts.filter(t=>normalized(t.value)===value).flatMap(t=>{
      const box=cell(t.x,t.y);return box&&sole(box)===t?[{t,box}]:[];
    });
    const pairHeaders=headingCells("配管尺寸").filter(({box})=>Math.abs(box.bottom-gas.top)<=eps&&
      Math.abs(box.left-gas.left)<=eps&&Math.abs(box.right-liquid.right)<=eps);
    if(pairHeaders.length!==1)return;
    const pair=pairHeaders[0]!;
    const subjects=headingCells("室内机总容量指数").filter(({box})=>Math.abs(box.right-gas.left)<=eps&&
      Math.abs(box.bottom-gas.bottom)<=eps&&Math.abs(box.top-pair.box.top)<=eps);
    if(subjects.length!==1)return;
    const {box:subject,t:subjectText}=subjects[0]!;
    let above=gas.bottom;
    const columnX=(subject.left+subject.right)/2;
    const prior=rules.length;
    while(true){
      const lower=horizontal.filter(e=>columnX>e.lo+eps&&columnX<e.hi-eps&&e.fixed<above-eps).reduce((top,e)=>Math.max(top,e.fixed),-Infinity);
      if(!Number.isFinite(lower))break;
      const row=cell(columnX,(above+lower)/2),condition=sole(row);
      if(!row||Math.abs(row.top-above)>eps||Math.abs(row.left-subject.left)>eps||Math.abs(row.right-subject.right)>eps)break;
      const entry=conditions.find(c=>c.text===condition);
      if(!condition||!entry)return;
      if(used.has(condition.handle))return;
      const gasCell=cell(hdr.x,condition.y),liquidCell=cell(l.x,condition.y);
      function dimension(c:Cell|undefined,column:Cell){
        const t=sole(c);
        if(!c||!t||!diameters.includes(t)||Math.abs(c.left-column.left)>eps||Math.abs(c.right-column.right)>eps||
          c.top<row!.top-eps||c.bottom>row!.bottom+eps)return;
        const mm=Number(t.value.replace(/^(?:Φ|φ|Ø|⌀|%%c)\s*/iu,""));
        if(Number.isFinite(mm)&&mm>0)return {t,mm};
      }
      const g=dimension(gasCell,gas),v=dimension(liquidCell,liquid);
      if(!g||!v||g.mm<v.mm)return;
      for(const t of [condition,g.t,v.t])used.add(t.handle);
      const boundaryHandles=[...new Set([...row.edges,...gasCell!.edges,...liquidCell!.edges])];
      if(boundaryHandles.length>128||rules.length>=80)return;
      rules.push({condition:condition.value,selector:entry.selector,conditionHandle:condition.handle,
        gasMm:g.mm,gasHandle:g.t.handle,liquidMm:v.mm,liquidHandle:v.t.handle,
        headingHandles:[subjectText.handle,pair.t.handle,hdr.handle,l.handle],boundaryHandles});
      above=row.bottom;
    }
    if(rules.length===prior)return;
  }
  if(conditions.length!==rules.length||diameters.some(t=>!used.has(t.handle)))return;
  return {unitHandle:unit[0]!.handle,rules};
}

export function projectCadHvacPipeSizing(input:{
  sha:string;blocks:Source;placements:Source;counts:Source;geometry:Source;layers:Source;
}){
  const {blocks,placements,counts,geometry,layers,sha}=input;
  const byEntity=uniqueDuctSourceRows(counts.rows,r=>r.entityId);
  const visibleLayers=new Set(layers.rows.filter(r=>r.isOff==="false"&&r.isFrozen==="false").map(r=>r.name!));
  if(!blocks.rows.length||blocks.rows.length>8||placements.rows.length>32||geometry.rows.length>2000)return;
  const tables:z.infer<typeof scheduleSchema>[]=[];
  for(const block of blocks.rows){
    if(!block.name||block.name.length>256||!block.handle||readDuctHandle(block.handle)===undefined||block.isLayout!=="false"||block.isXref!=="false")continue;
    const placed=placements.rows.filter(r=>r.blockName===block.name&&r.containerName==="Model"&&visibleLayers.has(r.layer!)).flatMap(r=>{
      const count=byEntity.get(r.entityId!);
      if(!r.handle||readDuctHandle(r.handle)===undefined||Number(r.rowCount)!==1||Number(r.columnCount)!==1||!count||
        count.handle!==r.handle||count.layer!==r.layer||count.entityType!=="INSERT"||count.quantityScope!=="placed_entity"||
        count.containerType!=="layout"||count.containerName!=="Model"||count.quantityKind!=="count"||count.normalizedUnit!=="count")return [];
      const parent=JSON.parse(count.evidenceJson??"null");
      if(parent?.entityId!==r.entityId||parent.definitionName!==block.name)return [];
      const visibility=nativePrimitiveVisibility(count,sha,parent);
      return visibility?.status==="source_visible"&&visibility.visibleSourcePrimitiveContributions==="1"&&Number(visibility.sourceVisible?.normalizedValue)===1?[r.handle]:[];
    });
    if(!placed.length||new Set(placed).size!==placed.length)continue;
    const definition=geometry.rows.filter(r=>r.containerName===block.name);
    if(definition.some(r=>r.ownerHandle?.toUpperCase()!==block.handle!.toUpperCase()))continue;
    const data=readRules(definition,visibleLayers);
    if(data)tables.push({blockName:block.name,blockHandle:block.handle,placementHandles:placed,...data});
  }
  if(!tables.length)return;
  return cadHvacPipeSizingSchema.parse({kind:"cad-hvac-pipe-sizing-schedules.v1",tables,
    definitionSnapshotId:geometry.snapshotId,placementSnapshotId:placements.snapshotId,visibilitySnapshotId:counts.snapshotId,
    blockSnapshotId:blocks.snapshotId,layerSnapshotId:layers.snapshotId});
}
