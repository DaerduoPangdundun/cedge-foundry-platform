import {createHash} from "node:crypto";
import {gunzipSync} from "node:zlib";
import {z} from "zod";
import type {CadEnginePort} from "../cad_contract.js";
import {cadScheduleRowAppliesToLayout,reviewCadSourceScheduleTables} from "../cad_source_schedule_tables.js";
import type {CadHvacTakeoff,HvacSourceSelection} from "./cad_hvac_takeoff.js";
import {readDuctHandle,readDuctLine,uniqueDuctSourceRows} from "./cad_hvac_duct_surface.js";
import {nativeSummaryVisibility} from "./native_quantity_visibility.js";
import {cadHvacEnglishBlocksSchema,cadHvacBlockCountSchema,cadHvacBlockKindCount,englishBlockNames} from "./cad_hvac_english_blocks.js";
import {finitePipePoint,visiblePipeMeasure,type PipePoint} from "./cad_hvac_pipe_geometry.js";
import {airRoleNames,airRoles,cadHvacAirRole,type EnglishPlanLayers} from "./cad_hvac_plan_layer_roles.js";
import {cadHvacRunsTouch,distance,dot,midpoint,norm,pairCadHvacDuctRails,parallel,planTolerance,pointOnEdge,segmentEquals,
  subtract,unit,type PairedDuctRun,type PlanRail} from "./cad_hvac_paired_ducts.js";

const equipmentKinds=["ahu","fcu","rtu","erv","hrv","exhaust_fan","supply_fan"] as const;
const equipmentNames:Record<typeof equipmentKinds[number],string>={ahu:"组合式空气处理机",fcu:"风机盘管",rtu:"屋顶式空调机组",
  erv:"能量回收通风机",hrv:"热回收通风机",exhaust_fan:"排风机",supply_fan:"送风机"};
const deviceTags:Record<string,typeof equipmentKinds[number]>={
  AHU:"ahu","AIR HANDLING UNIT":"ahu",FCU:"fcu","FAN COIL UNIT":"fcu",RTU:"rtu",ERV:"erv",HRV:"hrv",
  EF:"exhaust_fan","EXHAUST FAN":"exhaust_fan",SF:"supply_fan","SUPPLY FAN":"supply_fan",
};
const handle=z.string().regex(/^[0-9A-F]{1,24}$/u),snap=z.string().min(1).max(512),layer=z.string().min(1).max(160);
const digest=z.string().regex(/^[a-f0-9]{64}$/u),positive=z.number().finite().positive(),role=z.enum(airRoles);
const railPair=z.tuple([handle,handle]),rawLabel=z.string().min(1).max(120);
const section=z.strictObject({label:handle,text:rawLabel,widthMm:positive,heightMm:positive,check:z.enum(["plan_width_matches","plan_width_differs"])});
const scheduleCell=z.strictObject({column:z.number().int().min(1).max(256),rawText:z.string().max(512),declaredValue:z.string().min(1).max(512)});
const equipmentScheduleReview=z.strictObject({
  sourceSnapshotId:snap,status:z.enum(["matched","conflicting","incomplete"]),
  rowCount:z.number().int().positive().max(51200),
  rows:z.array(z.strictObject({handle,entityId:z.string().regex(/^cad-entity:[a-f0-9]{32}$/u),row:z.number().int().min(3).max(256),
    layer,title:z.string().min(1).max(512),mark:scheduleCell,model:scheduleCell.optional(),declaredCount:scheduleCell.optional(),
    sourceLayout:z.string().min(1).max(4096).optional(),targetLayout:scheduleCell.optional()})).min(1).max(6),
  countIncludedInDrawingQuantity:z.literal(false),
});
export const cadHvacEnglishPlanSchema=z.strictObject({kind:z.literal("cad-hvac-english-plan.v1"),
  layersSnapshotId:snap,geometrySnapshotId:snap,ledgerSnapshotId:snap,textSnapshotId:snap,textSceneSha256:digest.optional(),
  ducts:z.array(z.strictObject({role,layer,rails:railPair,meters:positive,planWidthMm:positive,section:section.optional()})).max(600),
  equipment:z.array(z.strictObject({kind:z.enum(equipmentKinds),layer,boundary:handle,label:handle,tag:rawLabel,planSizeMm:z.tuple([positive,positive]),
    schedule:equipmentScheduleReview.optional()})).max(600),
  terminals:z.array(z.strictObject({role,layer,outline:handle,form:z.enum(["crossed_rectangle","round"]),
    marks:z.array(handle).max(2),ductRails:railPair,planSizeMm:z.array(positive).min(1).max(2)})).max(600),
  unpairedDuctLines:z.number().int().nonnegative().max(1200),blocks:cadHvacEnglishBlocksSchema.optional(),
});
type Plan=z.infer<typeof cadHvacEnglishPlanSchema>;
export const cadHvacEnglishPlanSummarySchema=z.strictObject({basis:z.literal("drawing_only"),
  equipment:z.number().int().nonnegative().max(600),unpairedDuctLines:z.number().int().nonnegative().max(1200),
  sectionWidthConflicts:z.number().int().nonnegative().max(600),systems:z.array(z.strictObject({role,
    ductRuns:z.number().int().nonnegative().max(600),conditionalMeters:z.number().nonnegative(),
    terminals:z.number().int().nonnegative().max(600)})).max(3),blockSymbols:z.array(cadHvacBlockCountSchema).max(cadHvacBlockKindCount).optional()});
type Row=Record<string,string>;
type PlanText={handle:string;owner:string;layer:string;text:string;at:PipePoint;height:number;rotation:number};
type Body={handle:string;owner:string;layer:string;center:PipePoint;corners:[PipePoint,PipePoint,PipePoint,PipePoint];
  edges:[PipePoint,PipePoint][];dimensions:[number,number];inside:(p:PipePoint)=>boolean};
type Round={handle:string;owner:string;layer:string;center:PipePoint;radius:number};
type Hint={handle:string;text:string;point:PipePoint;role:z.infer<typeof role>;widthMm:number;heightMm:number;angle:number;letterHeight:number;owner:string};
const rectEdgeLimit=1200;
const canonical=(value:string|undefined)=>readDuctHandle(value)!==undefined?value!.toUpperCase():undefined;
const near=(a:number,b:number,tolerance=planTolerance)=>Math.abs(a-b)<=tolerance;
const rounded=(n:number)=>Number(n.toFixed(9));
const mm=(meters:number)=>Number((meters*1000).toFixed(4));
const cleanText=(text:string)=>text.normalize("NFKC").trim();
const inModel=(row:Row)=>row.containerName==="Model"&&row.containerType==="layout";
const scalePoint=(point:PipePoint,scale:number):PipePoint=>[point[0]*scale,point[1]*scale,point[2]*scale];

export function cadHvacVisiblePlanText(scene:Awaited<ReturnType<CadEnginePort["scene"]>>,sourceSha256:string){
  if(scene.drawingSourceSha256!==sourceSha256)throw Error("Foreign HVAC label scene");
  if(scene.version!=="cad-scene.v2"||scene.uncompressedBytes>16*1024*1024||scene.modelEntityCount>60000)return;
  const raw=gunzipSync(scene.payloadBytes,{maxOutputLength:16*1024*1024});
  const payload=JSON.parse(raw.toString("utf8"));
  if(payload.sha256!==sourceSha256||payload.version!==scene.version||raw.length!==scene.uncompressedBytes||
     !Array.isArray(payload.model)||payload.model.length!==scene.modelEntityCount)throw Error("HVAC label scene receipt disagrees");
  const counts=new Map<string,number>(),textHandles=new Set<string>();
  for(const row of payload.model){
    if(!Array.isArray(row)||typeof row[0]!=="string")continue;
    const key=canonical(row[0]);if(!key)continue;
    counts.set(key,(counts.get(key)??0)+1);
    if(row[1]==="TEXT"||row[1]==="MTEXT")textHandles.add(key);
  }
  return {sha256:createHash("sha256").update(scene.payloadBytes).digest("hex"),handles:new Set([...textHandles].filter(key=>counts.get(key)===1))};
}

function rectangle(row:Row,identity:{handle:string;owner:string;layer:string},scale:number,measured:number):Body|undefined{
  const geo=JSON.parse(row.geometryJson||"null");
  if(geo?.type!=="LWPOLYLINE"||geo.closed!==true||geo.extrusion!==undefined||!Number.isFinite(geo.elevation)||geo.points?.length!==4||
    !geo.points.every((point:{x:number;y:number;bulge:number;startWidth?:number;endWidth?:number})=>point&&Number.isFinite(point.x)&&
      Number.isFinite(point.y)&&point.bulge===0&&!point.startWidth&&!point.endWidth))return;
  const corners=geo.points.map(({x,y}:{x:number;y:number})=>scalePoint([x,y,geo.elevation],scale)) as Body["corners"];
  const [a,b,c,d]=corners,ab=subtract(b,a),ad=subtract(d,a),width=norm(ab),depth=norm(ad);
  if(Math.min(width,depth)<.04||Math.max(width,depth)>40||!near(measured,2*(width+depth))||
     Math.abs(dot(unit(ab),ad))>planTolerance||!near(distance(subtract(c,b),ad),0))return;
  const inside=(point:PipePoint)=>{
    const relative=subtract(point,a),x=dot(relative,unit(ab,width)),y=dot(relative,unit(ad,depth));
    return near(point[2],a[2])&&x>planTolerance&&x<width-planTolerance&&y>planTolerance&&y<depth-planTolerance;
  };
  return {...identity,corners,center:midpoint(a,c),edges:[[a,b],[b,c],[c,d],[d,a]],dimensions:[width,depth],inside};
}

function readDeviceTag(text:string){
  const match=/^(AHU|AIR HANDLING UNIT|FCU|FAN COIL UNIT|RTU|ERV|HRV|EF|EXHAUST FAN|SF|SUPPLY FAN)[ -]+([A-Z]{0,4}\d{1,5}[A-Z0-9]{0,4})$/u.exec(cleanText(text).toUpperCase());
  return match?{kind:deviceTags[match[1]!]!,key:deviceTags[match[1]!]!+":"+match[2],tag:text}:undefined;
}

function readSectionHint(note:PlanText,scale:number):Hint|undefined{
  const text=cleanText(note.text).toUpperCase().replace(/^(送风|回风|排风)(?:风管|管)(?=\s)/u,"$1");
  const match=/^(SUPPLY|RETURN|EXHAUST|SUPP|RETN|EXH|SA|RA|EA|送风|回风|排风)(?: AIR)?(?: DUCT)?\s+(\d+(?:\.\d+)?)(?:\s*(MM|IN|"))?\s*[X×]\s*(\d+(?:\.\d+)?)(?:\s*(MM|IN|"))?$/u.exec(text);
  if(!match)return;
  const direction=cadHvacAirRole([match[1]!]);
  const units=(u:string|undefined)=>u==='"'?"IN":u;
  const left=units(match[3]),right=units(match[5]),amount=left??right??(scale===.001?"MM":undefined);
  if(!direction||!amount||left&&right&&left!==right)return;
  const factor=amount==="MM"?1:25.4,widthMm=rounded(Number(match[2])*factor),heightMm=rounded(Number(match[4])*factor);
  if(Math.min(widthMm,heightMm)<25||Math.max(widthMm,heightMm)>3000)return;
  return {handle:note.handle,text:note.text,point:note.at,role:direction,widthMm,heightMm,
    angle:note.rotation*Math.PI/180,letterHeight:note.height,owner:note.owner};
}

function hintFits(run:PairedDuctRun,hint:Hint){
  const axis=run.axis[0],relative=subtract(hint.point,axis),station=dot(relative,run.direction);
  return run.role===hint.role&&run.rails[0].owner===hint.owner&&near(hint.point[2],axis[2])&&
    parallel(run.direction,[Math.cos(hint.angle),Math.sin(hint.angle),0])&&station>planTolerance&&station<run.meters-planTolerance&&
    Math.abs(relative[0]*run.direction[1]-relative[1]*run.direction[0])<=run.width/2+Math.min(.5,2*hint.letterHeight);
}

export function projectCadHvacEnglishPlan(input:{
  sourceSha256:string;scale:number;definitions:EnglishPlanLayers;layers:HvacSourceSelection;geometry:HvacSourceSelection;
  ledger:HvacSourceSelection;texts:HvacSourceSelection;visibleText?:ReturnType<typeof cadHvacVisiblePlanText>;
}):Plan|undefined{
  const {sourceSha256,scale,definitions:roles,layers,geometry,ledger,texts,visibleText}=input;
  if(!Number.isFinite(scale)||scale<=0||roles.limitExceeded||geometry.rows.length>rectEdgeLimit||ledger.rows.length>rectEdgeLimit)return;
  const drawingId="cad-drawing:"+sourceSha256.slice(0,32);
  const byHandle=uniqueDuctSourceRows(geometry.rows,row=>canonical(row.handle)),byLedger=uniqueDuctSourceRows(ledger.rows,row=>row.entityId);
  const byEntity=uniqueDuctSourceRows(geometry.rows,row=>row.entityId);
  const bodies:Body[]=[],outletBodies:Body[]=[],round:Round[]=[],rails:PlanRail[]=[],outletLines:PlanRail[]=[];
  for(const row of geometry.rows){
    const handle=canonical(row.handle),owner=row.ownerHandle,layer=row.layer;
    if(!handle||!owner||!layer||!inModel(row)||row.drawingId!==drawingId||byHandle.get(handle)!==row||byEntity.get(row.entityId!)!==row)continue;
    const evidence=byLedger.get(row.entityId!);
    if(evidence?.drawingId!==drawingId)continue;
    const measured=Number(visiblePipeMeasure(row,byLedger,sourceSha256));
    if(!Number.isFinite(measured)||measured<=0)continue;
    const identity={handle,owner,layer};
    if(row.entityType==="LINE"&&(roles.ducts.has(layer)||roles.outlets.has(layer))){
      const raw=readDuctLine(row);if(!raw)continue;
      const points:[PipePoint,PipePoint]=[scalePoint(raw[0],scale),scalePoint(raw[1],scale)];
      if(!near(points[0][2],points[1][2])||!near(distance(...points),measured))continue;
      (roles.ducts.has(layer)?rails:outletLines).push({...identity,points,meters:measured});
    }else if(row.entityType==="LWPOLYLINE"&&(roles.equipment.has(layer)||roles.outlets.has(layer))){
      const body=rectangle(row,identity,scale,measured);
      if(body)(roles.equipment.has(layer)?bodies:outletBodies).push(body);
    }else if(row.entityType==="CIRCLE"&&roles.outlets.has(layer)){
      const circle=JSON.parse(row.geometryJson||"null"),radius=Number(circle?.radius)*scale;
      if(circle?.type==="CIRCLE"&&circle.extrusion===undefined&&finitePipePoint(circle.center)&&radius>=.02&&radius<=2&&near(measured,2*Math.PI*radius))
        round.push({...identity,center:scalePoint(circle.center,scale),radius});
    }
  }
  const names=uniqueDuctSourceRows(texts.rows,row=>canonical(row.handle));
  const notes:PlanText[]=texts.rows.flatMap(row=>{
    const handle=canonical(row.handle),witness=handle?byHandle.get(handle):undefined,at=[row.insertX,row.insertY,row.insertZ].map(item=>item?.trim()?Number(item):NaN);
    if(!handle||!visibleText?.handles.has(handle)||names.get(handle)!==row||!witness?.ownerHandle||!inModel(witness)||
      witness.drawingId!==drawingId||row.drawingId!==drawingId||row.containerName!=="Model"||witness.entityId!==row.entityId||
      witness.entityType!==row.entityType||witness.layer!==row.layer||!roles.labels.has(row.layer!)||
      !finitePipePoint(at)||!row.plainText||row.plainText.length>120||!["TEXT","MTEXT"].includes(row.entityType!))return [];
    return [{handle,owner:witness.ownerHandle,layer:row.layer!,text:row.plainText,at:scalePoint(at,scale),
      height:Number(row.height)*scale,rotation:row.rotation?.trim()?Number(row.rotation):NaN}];
  });
  const bodyPairs=notes.flatMap(note=>{
    const label=readDeviceTag(note.text);if(!label)return [];
    const matches=bodies.filter(body=>body.owner===note.owner&&body.inside(note.at));
    return matches.length===1?[{body:matches[0]!,note,label}]:[];
  }).filter((match,_,all)=>all.filter(other=>other.body===match.body||other.label.key===match.label.key).length===1);
  const equipment=bodyPairs.map(({body,note,label})=>({kind:label.kind,layer:body.layer,boundary:body.handle,label:note.handle,
    tag:label.tag,planSizeMm:body.dimensions.map(mm) as [number,number]}));
  const runs=pairCadHvacDuctRails(rails,roles.ducts),seeds=new Set<PairedDuctRun>();
  for(const run of runs)if(bodyPairs.some(({body})=>body.owner===run.rails[0].owner&&run.ends.some((end,index)=>
    !body.inside(run.axis[1-index]!)&&body.edges.some(edge=>end.every(port=>pointOnEdge(port,edge))))))seeds.add(run);
  const hints=notes.flatMap(note=>{
    const hint=readSectionHint(note,scale);
    return hint&&Number.isFinite(hint.angle)&&hint.letterHeight>0?[hint]:[];
  });
  const sectionPairs=hints.flatMap(hint=>{
    const matches=runs.filter(run=>hintFits(run,hint));
    return matches.length===1?[{run:matches[0]!,hint}]:[];
  });
  const sections=new Map<PairedDuctRun,z.infer<typeof section>>();
  for(const {run,hint} of sectionPairs){
    if(sectionPairs.filter(item=>item.run===run).length!==1)continue;
    sections.set(run,{label:hint.handle,text:hint.text,widthMm:hint.widthMm,heightMm:hint.heightMm,
      check:near(run.width,hint.widthMm/1000,.001)?"plan_width_matches":"plan_width_differs"});
    seeds.add(run);
  }
  const candidates:Array<{run:PairedDuctRun;end:number;symbol:Plan["terminals"][number]}>=[];
  const terminal=(shape:Body|Round,form:Plan["terminals"][number]["form"],marks:string[],size:number[],
    connects:(run:PairedDuctRun,end:PairedDuctRun["ends"][number],index:number)=>boolean)=>{
    const matches=runs.flatMap(run=>run.rails[0].owner===shape.owner?
      run.ends.flatMap((end,index)=>connects(run,end,index)?[{run,end:index}]:[]):[]);
    if(matches.length!==1)return;
    const target=matches[0]!;
    const layerRole=roles.outletRoles.get(shape.layer);
    if(layerRole&&layerRole!==target.run.role)return;
    candidates.push({...target,symbol:{role:target.run.role,layer:shape.layer,outline:shape.handle,form,marks,
      ductRails:[target.run.rails[0].handle,target.run.rails[1].handle],planSizeMm:size}});
  };
  for(const body of outletBodies){
    if(Math.max(...body.dimensions)>4||outletBodies.some(other=>other!==body&&other.owner===body.owner&&distance(other.center,body.center)<=planTolerance))continue;
    const [a,b,c,d]=body.corners;
    const cross=([ [a,c],[b,d] ] as [PipePoint,PipePoint][]).map(diagonal=>outletLines.filter(line=>
      line.layer===body.layer&&line.owner===body.owner&&segmentEquals(line.points,diagonal)));
    if(cross.some(mark=>mark.length!==1))continue;
    terminal(body,"crossed_rectangle",cross.map(mark=>mark[0]!.handle),body.dimensions.map(mm),(run,end,index)=>
      !body.inside(run.axis[1-index]!)&&body.edges.some(edge=>end.every(port=>pointOnEdge(port,edge))));
  }
  for(const circle of round){
    if(round.some(other=>other!==circle&&other.owner===circle.owner&&distance(other.center,circle.center)<=planTolerance))continue;
    terminal(circle,"round",[],[mm(circle.radius*2)],(run,end,index)=>{
      const port=run.axis[index]!,radial=subtract(port,circle.center);
      return near(port[2],circle.center[2])&&near(norm(radial),circle.radius)&&run.width<=circle.radius*2&&
        Math.abs(dot(unit(radial),unit(subtract(end[1],end[0]))))<1e-6&&
        dot(subtract(run.axis[1-index]!,port),radial)>0;
    });
  }
  const accepted=candidates.filter(item=>candidates.filter(other=>other.run===item.run&&other.end===item.end).length===1);
  for(const {run} of accepted)seeds.add(run);
  const witnessed=new Set(seeds),queue=[...seeds];
  for(const current of queue){
    for(const next of runs)if(!witnessed.has(next)&&cadHvacRunsTouch(current,next)){witnessed.add(next);queue.push(next);}
  }
  if(!witnessed.size&&!equipment.length)return;
  const ducts=runs.filter(run=>witnessed.has(run)).map(run=>({role:run.role,layer:run.rails[0].layer,
    rails:[run.rails[0].handle,run.rails[1].handle] as [string,string],meters:rounded(run.meters),planWidthMm:mm(run.width),
    ...(sections.has(run)?{section:sections.get(run)!}:{})}));
  return cadHvacEnglishPlanSchema.parse({kind:"cad-hvac-english-plan.v1",layersSnapshotId:layers.snapshotId,
    geometrySnapshotId:geometry.snapshotId,ledgerSnapshotId:ledger.snapshotId,textSnapshotId:texts.snapshotId,
    ...(visibleText?{textSceneSha256:visibleText.sha256}:{}),ducts,equipment,terminals:accepted.map(item=>item.symbol),
    unpairedDuctLines:rails.length-ducts.length*2});
}

export function cadHvacEnglishPlanSummary(plan:Plan):z.infer<typeof cadHvacEnglishPlanSummarySchema>{
  const blockCounts=new Map<NonNullable<Plan["blocks"]>["symbols"][number]["kind"],number>();
  for(const {kind} of plan.blocks?.symbols??[])blockCounts.set(kind,(blockCounts.get(kind)??0)+1);
  return {basis:"drawing_only",equipment:plan.equipment.length,unpairedDuctLines:plan.unpairedDuctLines,
    ...(blockCounts.size?{blockSymbols:[...blockCounts].map(([kind,positions])=>({kind,positions}))}:{}),
    sectionWidthConflicts:plan.ducts.filter(run=>run.section?.check==="plan_width_differs").length,
    systems:airRoles.flatMap(role=>{
      const ducts=plan.ducts.filter(run=>run.role===role),terminals=plan.terminals.filter(port=>port.role===role).length;
      return ducts.length||terminals?[{role,terminals,ductRuns:ducts.length,conditionalMeters:rounded(ducts.reduce((total,run)=>total+run.meters,0))}]:[];
    })};
}

export function associateCadHvacPlanEquipmentSchedules(plan:Plan,sourceSha256:string,source:HvacSourceSelection,visibleLayers:ReadonlySet<string>):Plan{
  if(!plan.equipment.length||!source.rows.length)return plan;
  const byHandle=uniqueDuctSourceRows(source.rows,row=>canonical(row.handle)),byId=uniqueDuctSourceRows(source.rows,row=>row.entityId);
  const visible=source.rows.filter(row=>row.containerType==="layout"&&row.containerName&&row.containerName.length<=4096&&
    row.layer&&row.layer.length<=160&&visibleLayers.has(row.layer)&&
    byHandle.get(canonical(row.handle)!)===row&&byId.get(row.entityId!)===row);
  const tables=reviewCadSourceScheduleTables(visible,visible.map(row=>row.geometryJson),sourceSha256,source.snapshotId).items;
  const byTag=new Map<string,z.infer<typeof equipmentScheduleReview>["rows"]>();
  for(const table of tables){
    if(table.status!=="literal_cells_available"||table.schedule?.family!=="equipment"||
      table.schedule.equipmentDiscipline&&table.schedule.equipmentDiscipline!=="hvacSymbolReview")continue;
    for(const entry of table.schedule.rows){
      if(!cadScheduleRowAppliesToLayout(table.schedule,entry,table.containerName,"Model"))continue;
      const {row,fields}=entry;
      const mark=fields.mark!,separated=mark.declaredValue.replace(/^(AHU|FCU|RTU|ERV|HRV|EF|SF)(?=\d)/iu,"$1-");
      const key=readDeviceTag(separated)?.key,handle=canonical(table.handle);
      if(!key||!handle)continue;
      const evidence={handle,entityId:table.entityId,layer:table.layer,title:table.schedule.title,row,mark,
        sourceLayout:table.containerName,...(fields.targetLayout?{targetLayout:fields.targetLayout}:{}),
        ...(fields.model?{model:fields.model}:{}),...(fields.count?{declaredCount:fields.count}:{})};
      const entries=byTag.get(key);
      if(entries)entries.push(evidence);else byTag.set(key,[evidence]);
    }
  }
  if(!byTag.size)return plan;
  return cadHvacEnglishPlanSchema.parse({...plan,equipment:plan.equipment.map(device=>{
    const key=readDeviceTag(device.tag)?.key,rows=key?byTag.get(key):undefined;
    if(!rows?.length)return device;
    const models=new Set(rows.flatMap(row=>row.model?[row.model.declaredValue]:[]));
    const counts=new Set(rows.flatMap(row=>row.declaredCount?[row.declaredCount.declaredValue]:[]));
    return {...device,schedule:{sourceSnapshotId:source.snapshotId,rowCount:rows.length,rows:rows.slice(0,6),
      countIncludedInDrawingQuantity:false,status:models.size>1||counts.size>1?"conflicting":rows.some(row=>!row.model)?"incomplete":"matched"}};
  })});
}

export function cadHvacEnglishPlanText(plan:Plan,language:"zh"|"en"="zh"){
  const summary=cadHvacEnglishPlanSummary(plan);
  const conflict=plan.ducts.find(run=>run.section?.check==="plan_width_differs");
  const label=conflict?.section,firstEquipment=plan.equipment[0];
  const scheduled=plan.equipment.find(item=>item.schedule?.status==="matched");
  const modelEvidence=scheduled?.schedule?.rows[0];
  const scheduleConflicts=plan.equipment.filter(item=>item.schedule?.status==="conflicting").length;
  const examples=[...new Set(plan.blocks?.symbols.map(item=>(item.alias?item.name+" / "+item.alias.name:item.name)+" ("+
    ("nesting" in item?item.nesting.root+" / ":"")+item.insert+")"))].slice(0,8).join(", ");
  const blocks=plan.blocks?.symbols.length??0;
  const blockCounts=summary.blockSymbols?.map(({kind,positions})=>{
    const name=language==="zh"?englishBlockNames[kind]:kind.length===3?kind.toUpperCase():kind.replaceAll("_"," ");
    return language==="zh"?name+" "+positions+" 处":name+" "+positions;
  }).join(language==="zh"?"、":", ");
  if(language==="en"){
    const systems=summary.systems.map(item=>"The "+item.role+" air system has "+item.terminals+" terminal positions and "
      +item.conditionalMeters+" m of straight duct estimated from paired edges.");
    return ["The drawing shows "+summary.equipment+" equipment positions"
      +(firstEquipment?" including "+firstEquipment.tag+" (outline "+firstEquipment.boundary+", tag "+firstEquipment.label+")":"")+".",
      ...(scheduled&&modelEvidence?.model?["Schedule model for "+scheduled.tag+" is "+modelEvidence.model.declaredValue
        +" (table "+modelEvidence.handle+", row "+modelEvidence.row+")."]:[]),
      ...(scheduleConflicts?[scheduleConflicts+" equipment tags have conflicting schedule declarations."]:[]),
      ...systems,
      ...(examples?["Named HVAC blocks found at "+blocks+" drawing positions ("+blockCounts+"). Source examples include "+examples+"."]:[]),
      ...(label&&conflict?["Width discrepancies found on "+summary.sectionWidthConflicts+" duct runs. Annotation "+label.label
        +" reads “"+label.text+"” with a width of "+label.widthMm+" mm. The measured edge spacing is "+conflict.planWidthMm+" mm."]:[]),
      ...(summary.unpairedDuctLines?[summary.unpairedDuctLines+" unpaired duct lines need review."]:[]),
      "Installation quantities require verification."].join(" ");
  }
  const systems=summary.systems.map(item=>airRoleNames[item.role]+"端口 "+item.terminals+" 处，直风管 "+item.conditionalMeters+" m（推算）。");
  return "图面设备 "+summary.equipment+" 处"+(firstEquipment?"，含 "+firstEquipment.tag+"（外框 "+firstEquipment.boundary+"，标注 "+firstEquipment.label+"）":"")+"。"
    +(scheduled&&modelEvidence?.model?scheduled.tag+" 的设备表型号为 "+modelEvidence.model.declaredValue+
      "（表 "+modelEvidence.handle+"，第 "+modelEvidence.row+" 行）。":"")
    +(scheduleConflicts?"有 "+scheduleConflicts+" 个设备编号的表列声明冲突。":"")
    +systems.join("")
    +(examples?"具名暖通图块 "+blocks+" 处，"+blockCounts+"。原图示例 "+examples+"。":"")
    +(label&&conflict?"有 "+summary.sectionWidthConflicts+" 处图示宽度与标注首值不符。原图标注 "+label.label
      +" 为“"+label.text+"”，标注宽度 "+label.widthMm+" mm，管边间距 "+conflict.planWidthMm+" mm。":"")
    +(summary.unpairedDuctLines?"剩余 "+summary.unpairedDuctLines+" 条管边待归并。":"")+"安装工程量待核对。";
}

export function addCadHvacEnglishPlan(takeoff:CadHvacTakeoff,plan:Plan,lengths?:HvacSourceSelection):CadHvacTakeoff{
  const rows:CadHvacTakeoff["rows"]=[];
  const open=new Set(takeoff.openItems);
  const entities=(handles:string[])=>({table:"entities" as const,snapshotId:plan.geometrySnapshotId,handles:[...new Set(handles)].slice(0,4)});
  const texts=(handles:string[])=>({table:"texts" as const,snapshotId:plan.textSnapshotId,handles:[...new Set(handles)].slice(0,4)});
  if(plan.blocks){
    for(const {kind,positions} of cadHvacEnglishPlanSummary(plan).blockSymbols??[]){
      const examples=plan.blocks.symbols.filter(symbol=>symbol.kind===kind).slice(0,4);
      const direct=examples.flatMap(item=>"member" in item?[item]:[]);
      const nested=examples.flatMap(item=>"nesting" in item?[item]:[]);
      const nestedProof=plan.blocks.nested;
      rows.push({id:"plan-en:block:"+kind,family:"accessory",name:englishBlockNames[kind]+"图块",
        specification:"具名图块落点",unit:"处",quantity:String(positions),basis:"source_plan_component",
        detail:"按模型空间可见的具名图块落点统计。与其他图示口径的重复关系待核对。",
        sources:[...(direct.length?[{table:"inserts" as const,snapshotId:plan.blocks.insertsSnapshotId,handles:direct.map(item=>item.insert)},
          {table:"quantity_primitives" as const,snapshotId:plan.blocks.membersSnapshotId,handles:[...new Set(direct.map(item=>item.member))]}]:[]),
          ...(nested.length&&nestedProof?[{table:"inserts" as const,snapshotId:nestedProof.rootsSnapshotId,handles:[...new Set(nested.map(item=>item.nesting.root))]},
          {table:"quantity_primitives" as const,snapshotId:nestedProof.countsSnapshotId,handles:[...new Set(nested.map(item=>item.insert))]}]:[])]});
    }
  }
  for(const kind of equipmentKinds){
    const devices=plan.equipment.filter(item=>item.kind===kind);
    const scheduleEntries=devices.flatMap(item=>item.schedule?[item.schedule]:[]);
    if(devices.length)rows.push({id:"plan-en:equipment:"+kind,family:"equipment",name:equipmentNames[kind],
      specification:"原图编号与外框相互核对",unit:"处",quantity:String(devices.length),basis:"source_plan_component",
      detail:"按编号落在唯一可见设备外框计位。图示外框不是厂家机型或安装确认。",
      sources:[entities(devices.map(item=>item.boundary)),texts(devices.map(item=>item.label)),
        ...(scheduleEntries.length?[{table:"entities" as const,snapshotId:scheduleEntries[0]!.sourceSnapshotId,
          handles:[...new Set(scheduleEntries.flatMap(entry=>entry.rows.map(row=>row.handle)))].slice(0,4)}]:[])]});
  }
  for(const role of airRoles){
    for(const form of ["crossed_rectangle","round"] as const){
      const terminals=plan.terminals.filter(item=>item.role===role&&item.form===form);
      if(terminals.length)rows.push({id:"plan-en:terminal:"+role+":"+form,family:"outlet",name:airRoleNames[role]+"端口",
        specification:form==="round"?"圆形端口图示":"带对角线的矩形端口图示",unit:"处",quantity:String(terminals.length),basis:"source_plan_component",
        detail:"原图端口轮廓和同向双线管段端点相接。只计图示点位，不确认设备选型。",
        sources:[entities(terminals.flatMap(item=>[item.outline,...item.ductRails]))]});
    }
    const ducts=plan.ducts.filter(item=>item.role===role);
    if(ducts.length)rows.push({id:"plan-en:duct:"+role,family:"duct",name:airRoleNames[role]+"直风管",
      specification:"两侧边线等跨且一对一",unit:"m",quantity:null,conditionalDrawingMeters:rounded(ducts.reduce((total,item)=>total+item.meters,0)),
      detail:ducts.length+" 段有可追溯的管边、端口或标注；按两侧边线的共同长度推算。不含弯头、竖向、穿越或未配对区间。",
      basis:"source_plan_component",sources:[entities(ducts.flatMap(item=>item.rails))]});
  }
  if(plan.unpairedDuctLines)open.add("english_plan_duct_edges_unpaired");
  if(plan.ducts.some(run=>run.section?.check==="plan_width_differs"))open.add("english_plan_duct_width_conflict");
  if(plan.ducts.some(run=>!run.section))open.add("english_plan_duct_sections_unverified");
  const resolvedLayers=new Set<string>();
  for(const layer of new Set(plan.ducts.map(run=>run.layer))){
    const runs=plan.ducts.filter(run=>run.layer===layer),source=lengths?.rows.filter(row=>row.layer===layer)??[];
    const evidence=source.map(row=>nativeSummaryVisibility(row,takeoff.sourceSha256));
    if(evidence.length&&evidence.every(item=>item?.sourceVisible?.normalizedValue!==null&&item?.sourceVisible?.normalizedValue!==undefined)&&
      evidence.reduce((count,item)=>count+item!.visibleContributingLedgerRowCount,0)===runs.length*2&&
      near(evidence.reduce((total,item)=>total+Number(item!.sourceVisible!.normalizedValue),0),runs.reduce((total,run)=>total+run.meters*2,0)))
      resolvedLayers.add(layer);
  }
  const retained=takeoff.rows.filter(row=>!(row.basis==="source_layer_candidate"&&row.family==="duct"&&resolvedLayers.has(row.specification)));
  if(!retained.some(row=>row.basis==="source_layer_candidate"))open.delete("source_layer_roles_unconfirmed");
  if(!retained.some(row=>row.basis==="source_layer_candidate"&&row.family==="duct")&&!plan.unpairedDuctLines)open.delete("duct_centerlines_unassigned");
  open.delete("supported_hvac_source_conventions_not_found");
  return {...takeoff,englishPlan:plan,rows:[...retained,...rows],openItems:[...open]};
}
