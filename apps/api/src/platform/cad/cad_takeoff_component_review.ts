import {CAD_COMPONENT_REVIEW_PAGE_SIZE,CAD_COMPONENT_FACT_PAGE_SIZE,CAD_COMPONENT_EVIDENCE_TEXT_LIMIT,cadComponentReviewResponseSchema,type CadComponentReviewRequest,
  type CadComponentReviewResponse,type CadComponentFact,type CadComponentReference} from "#shared/agents";
import {projectCadInventorySituation} from "./cad_inventory_situation_observation.js";
import type {CadJobCheckpoint} from "./cad_job_model.js";
import {cadDenied} from "./cad_source.js";
import type {CadHvacTakeoff} from "./quantities/cad_hvac_takeoff.js";
import {cadHvacBranchSections,cadHvacCoincidentConnection,cadHvacCoincidentHandles,cadHvacCoincidentText,cadHvacFittingOverlapHandles,cadHvacFittingOverlapText,cadHvacBranchSummary,cadHvacSizedSections} from "./quantities/cad_hvac_branch_sizing.js";
import {cadHvacTerminalJunctionRuns,cadHvacTerminalMaterials,cadHvacTerminalModelRules,cadHvacTerminalRuns,cadHvacTracedTerminalMeters} from "./quantities/cad_hvac_terminal_materials.js";
import {cadHvacTerminalJunctionHandles,cadHvacTerminalJunctionText} from "./quantities/cad_hvac_terminal_junctions.js";
import {terminalAlignmentHandles,terminalAlignmentMeters,terminalAlignmentText} from "./quantities/cad_hvac_terminal_route_alignment.js";
import {repeatedPlanHandles,repeatedPlanText} from "./quantities/cad_hvac_repeated_plan_connections.js";
import {cadHvacMeasuredLinkSummary,cadHvacOpenCapacitySections,cadHvacOpenCapacitySummary} from "./quantities/cad_hvac_interbranch_materials.js";
import {cadHvacDuctMaterialPieces,cadDuctPieceNames,type CadDuctPiece} from "./quantities/cad_hvac_duct_materials.js";
import {cadHvacDrainLoads} from "./quantities/cad_hvac_drain_loads.js";
import {cadHvacDrainSchedule,drainRoleNames,drainSizingManual} from "./quantities/cad_hvac_drain_schedule.js";
import {cadHvacDrainConnectionScenario} from "./quantities/cad_hvac_drain_connections_scenario.js";
import {cadHvacRoofRouteSchedule} from "./quantities/cad_hvac_roof_common_route.js";
import {cadHvacRiserSchedule} from "./quantities/cad_hvac_vertical_risers.js";
import {projectCadHvacFloorCopper} from "./quantities/cad_hvac_floor_scenario.js";
import {cadHvacUnassignedCopperSizeReason} from "./quantities/cad_hvac_refrigerant_capacity_envelope.js";
import {cadHvacEnglishPlanText} from "./quantities/cad_hvac_english_plan.js";
import {cadHvacEnglishPipeDiameterText,cadHvacEnglishPipeSource,cadHvacEnglishPipeText,cadHvacPipeDiameterQuestion,cadHvacPipeQuestionRoles,englishPipeNames} from "./quantities/cad_hvac_english_pipes.js";
import {quantityAdd,quantityDecimal,quantityFormat,quantitySubtract} from "./quantities/quantity_decimal.js";

function fact(field:CadComponentFact["field"],basis:CadComponentFact["basis"],value:string|null,unit:CadComponentFact["unit"],
  text:string,handles:string[],interval?:CadComponentFact["interval"],evidenceLimit:32|64=32):CadComponentFact{
  const refs=[...new Set(handles.map(h=>h.toUpperCase()))];
  return {field,basis,value,unit,text,evidenceHandles:refs.slice(0,evidenceLimit),totalEvidenceHandles:refs.length,...(interval?{interval}:{})};
}
import {cadHvacMaterialReference,cadHvacSheetLabel} from "./quantities/cad_hvac_sheet_scope.js";

function drawingDuctAreaText(t:CadHvacTakeoff,chinese:boolean){
  const pieces=cadHvacDuctMaterialPieces(t);
  if(!pieces?.length)return chinese?"当前图纸的风管展开面积仍待核。":"Duct developed area is pending source review.";
  let straight=0,fittings=0;
  for(const piece of pieces){
    if(piece.kind==="straight"||piece.kind==="unlabeled_straight")straight+=piece.bare;
    else fittings+=piece.bare;
  }
  const area=(value:number)=>String(Number(value.toFixed(9)));
  const handles=pieces.slice(0,6).map(piece=>piece.axes[0]).join(", ");
  return chinese?`图面已核风管展开面积 ${area(straight+fittings)} m²，共 ${pieces.length} 件。直管 ${area(straight)} m²，已核管件 ${area(fittings)} m²。原图中心线句柄示例 ${handles}。`:
    `Verified drawing duct developed area ${area(straight+fittings)} m² across ${pieces.length} pieces. Straight ducts ${area(straight)} m², verified fittings ${area(fittings)} m². Example source centerline handles ${handles}.`;
}

type EnglishPipePlan=NonNullable<CadHvacTakeoff["englishPipes"]>;
type EnglishPipeSection=EnglishPipePlan["sections"][number];
function englishPipeFamily({role}:EnglishPipeSection){
  if(role==="condensate")return "condensate_pipe";
  if(role==="refrigerant"||role==="liquid"||role==="gas"||role==="suction"||role==="hot_gas")return "refrigerant_pipe";
  return "hydronic_pipe";
}

function englishPipeFacts(plan:EnglishPipePlan,section:EnglishPipeSection):CadComponentFact[]{
  const source=cadHvacEnglishPipeSource(plan,section);
  const sourceCenterline={layer:section.layer,geometrySnapshotId:source.geometrySnapshotId,ledgerSnapshotId:source.ledgerSnapshotId};
  const meters=section.status==="measured"?section.meters:null;
  const reasons={measured:"图面长度待核。",geometry_unverified:"原图管线几何尚待核实。",
    overlap:"同类管线重叠，本段长度待核。",units_unverified:"原图比例单位待核，暂无米制长度。"};
  return [
    {...fact("drawing_length",meters===null?"unresolved":"drawing",meters===null?null:String(meters),"m",
      meters===null?reasons[section.status]:`原图中心线长度 ${meters} m。`,[section.handle]),sourceCenterline},
    fact("pipe_route_role","drawing",section.role,null,`原图图层 ${section.layer}，归类为${englishPipeNames[section.role]}。`,[section.handle]),
    ...(section.diameter?[fact("pipe_outside_diameter","drawing",section.diameter.outerDiameterMm,"mm",
      `编号 ${section.diameter.mark} 的原图外径 ${section.diameter.outerDiameterMm} mm，文字句柄 ${section.diameter.textHandle}。`,
      [section.handle,section.diameter.textHandle])]:[]),
  ];
}

const familyNames={hydronic_pipe:"暖通水管",roof_common:"屋面共用线",supply_duct:"送风管",refrigerant_pipe:"冷媒管",condensate_pipe:"冷凝水管图元",indoor_unit:"室内机",air_outlet:"风口",outdoor_unit:"室外机",roof_branch:"屋面冷媒支线",refrigerant_riser:"冷媒立管",condensate_riser:"冷凝水立管"};
const roles={straight:"直管图线",connected_arc:"两端相接弧段",center_rim_symbol:"圆心及圆缘相接的绘图标记",
  center_only_arc:"仅圆心接到管端的弧线",unverified_arc:"连接待核的弧段"};
const terminalNeeds={no_face_contact:"未见冷媒管端点与设备可见外框相接，需核对接管详图。",ambiguous_contact:"同一位置有多个候选接点，需核对设备接管详图。",
  casing_unverified:"需核对设备的可见外框及放置方向。",frame_unresolved:"需确认设备所在图框。",plan_contact:"需核对设备接管详图。"};

type Contact=NonNullable<NonNullable<CadHvacTakeoff["terminalContacts"]>["rows"][number]["contact"]>;
function casingContactText(p:Contact){
  return p.penetration?`冷媒管 ${p.route} 在原图里程 ${p.penetration.stationMeters} m 与设备外框 ${p.face} 相交，端部有 ${p.penetration.insideMeters} m 落在机壳投影内。`:
    `冷媒管 ${p.route} 的${p.end===0?"起点":"终点"}与设备外框 ${p.face} 平面相接。`;
}

function drainDestination(t:CadHvacTakeoff,h:string):CadComponentFact|undefined{
  const graph=t.condensateNetwork,n=graph?.networks.find(n=>n.routes.some(r=>r.handle===h));
  if(!graph)return;
  if(!n)return fact("condensate_destination","unresolved",null,null,"该段下游的唯一原图圆位待核。",[h]);
  const steps=new Map(n.routes.map(r=>[r.handle,r])),origin=steps.get(h)!;
  const refs=[h,n.circle,n.rimPipe,...(n.drain?[n.drain.label,n.drain.leader]:[])];
  let step=origin;
  const seen=new Set<string>();
  while(step.parent&&!seen.has(step.handle)){
    seen.add(step.handle);
    const p=step.parent,j=graph.joins.find(j=>(j.first===step.handle&&j.second===p)||(j.second===step.handle&&j.first===p));
    if(j)refs.push(j.first,j.second,...(j.marker?[j.marker]:[]),...(j.crossing?[j.crossing]:[]));
    refs.push(p);
    const next=steps.get(p);if(!next)break;
    step=next;
  }
  const trace={continuous:"沿相接管线",symbol:"沿相接管线和圆心圆缘标记",inferred_crossing:"按同图重复的跨线断开画法"}[origin.basis];
  return fact("condensate_destination",origin.basis==="inferred_crossing"?"inferred_connection":"drawing",n.circle,null,
    `${trace}追至冷凝水立管圆位 ${n.circle}。${n.drain?"引线 "+n.drain.leader+" 明示就近接入地漏。":"该圆位的最终排水去向及竖向长度待核。"}`,refs);
}


function drainPlanFacts(t:CadHvacTakeoff,h:string,unit=false):CadComponentFact[]{
  const graph=t.condensateNetwork,equipment=graph?.equipment;
  if(!graph||!equipment)return [];
  const joins=graph.joins.filter(j=>[j.first,j.second,j.marker].includes(h));
  const route=unit?equipment.rows.find(r=>r.equipment===h)?.contact?.route:joins[0]?.first??h;
  const n=graph.networks.find(n=>n.routes.some(r=>r.handle===route)),plan=n?.plan;
  if(!n||!plan)return [];
  const flow=cadHvacDrainLoads(n,equipment);
  if(!flow)return [];
  if(unit){
    const path=flow.paths.find(p=>p.unit===h),start=plan.loads.find(l=>l.unit===h);
    if(!path||!start)return [];
    const refs=[h,path.face,path.route,n.circle,n.rimPipe];
    for(let node=start.node;node>0;){
      const edge=plan.sections[node-1]!;
      refs.push(edge.route);
      if(edge.joinTo){
        refs.push(edge.joinTo);
        const j=graph.joins.find(j=>j.first===edge.route&&j.second===edge.joinTo);
        if(j?.marker)refs.push(j.marker);
        if(j?.crossing)refs.push(j.crossing);
      }
      node=edge.parent;
    }
    return [fact("condensate_path_to_riser",path.gaps?"inferred_connection":"drawing",String(path.meters),"m",
      `从室内机管端 ${path.route} 至立管圆缘 ${n.circle}，水平路径 ${path.meters} m，其中原图直管 ${path.drawn} m、断口净补 ${path.gaps} m。多台设备共用的下游管段只计一次。竖向与实际坡长另核。`,refs,undefined,64)];
  }
  const facts:CadComponentFact[]=[],byUnit=new Map(equipment.rows.map(u=>[u.equipment,u]));
  for(const e of flow.sections.filter(e=>e.route===h&&!e.joinTo)){
    const fromMeters=Math.min(e.nearMeters,e.farMeters),toMeters=Math.max(e.nearMeters,e.farMeters);
    const refs=[h,n.circle,...e.units.flatMap(id=>{
      const u=byUnit.get(id)!;
      return [id,...(u.capacityLabel?[u.capacityLabel]:[]),u.contact!.route];
    }),...e.open];
    facts.push(fact("condensate_upstream_capacity","inferred_connection",e.kw===null?null:String(e.kw),"kW",
      `原管里程 ${fromMeters} 至 ${toMeters} m 向立管 ${n.circle} 汇流。上游已定位 ${e.units.length} 台室内机，${e.kw===null?"制冷量文字待核":"图注制冷量合计 "+e.kw+" kW"}。${e.open.length?"这段上游另有 "+e.open.length+" 个未归机管端。":""}${flow.unplaced.length?"本平面另有 "+flow.unplaced.length+" 台设备的接点待核。":""}分段管径需核对最终机型和排水选径表。`,refs,{fromMeters,toMeters,coveredMeters:e.length},64));
  }
  for(const j of joins){
    const overlap=plan.overlaps.filter(o=>o.first===j.first&&o.second===j.second);
    const duplicate=overlap.reduce((s,o)=>s+o.toMeters-o.fromMeters,0);
    const meters=Number(flow.sections.filter(e=>e.route===j.first&&e.joinTo===j.second).reduce((s,e)=>s+e.length,0).toFixed(9));
    facts.push(fact("condensate_gap_projection","inferred_connection",String(meters),"m",
      `原管 ${j.first} 至 ${j.second} 的断口端距 ${j.gapMm} mm，已绘重合 ${Number((duplicate*1000).toFixed(6))} mm，平面接续净补 ${meters} m。`,
      [h,j.first,j.second,...overlap.map(o=>o.route),...(j.marker?[j.marker]:[]),...(j.crossing?[j.crossing]:[])]));
  }
  return facts;
}

function namedFloors(q:string){
  const digits="零一二三四五六七八九";
  const number=(s:string)=>{
    if(/^\d+$/u.test(s))return Number(s);
    const [t,u]=s.replace(/两/gu,"二").split("十");
    return u===undefined?digits.indexOf(t!):(t?digits.indexOf(t):1)*10+(u?digits.indexOf(u):0);
  };
  const floors=new Set([...q.matchAll(/(?<![A-Z0-9/])(\d{1,3}(?:\/\d{1,3})?F)(?![A-Z0-9])/giu)].map(m=>m[1]!.toUpperCase()));
  for(const m of q.matchAll(/(?:第)?(\d{1,3}|[一二两三四五六七八九十]{1,3})[层楼]/gu)){const n=number(m[1]!);if(n>0)floors.add(n+"F");}
  if(/屋面|屋顶|\bRF\b|\broof(?:top)?\b/iu.test(q))floors.add("RF");
  return [...floors];
}

export function cadHvacReviewPriorities(t:CadHvacTakeoff){
  const frames=new Map(t.pipePlanFrames?.views.map(v=>[v.frameHandle,v.caption]));
  const unresolved=new Set(t.refrigerantSystems?.unassigned.routeHandles);
  const pipes=t.refrigerantSystems?.segments.filter(s=>unresolved.has(s.handle))??[];
  const aligned=new Set(t.branchSizing?.terminalRouteLinks?.map(l=>l.equipment));
  const terminals=t.terminalContacts?.rows.filter(r=>!r.contact&&!aligned.has(r.equipment))??[];
  const items=[];
  if(pipes.length)items.push({issue:"refrigerant_system_unresolved",family:"refrigerant_pipe",count:pipes.length,meters:t.refrigerantSystems!.unassigned.meters,
    examples:pipes.slice(0,3).map(r=>({handle:r.handle,floor:frames.get(r.frame??"")??null})),needed:"系统编号引线或连续管路依据"});
  if(terminals.length)items.push({issue:"indoor_plan_contact_unresolved",family:"indoor_unit",count:terminals.length,
    examples:terminals.slice(0,3).map(r=>({handle:r.equipment,floor:frames.get(r.frame??"")??null})),needed:"室内机接管详图和实际接点"});
  if(t.feedSizing)items.push({issue:"conditional_feed_size",family:"refrigerant_pipe",count:t.feedSizing.feeds.length,
    examples:t.feedSizing.feeds.slice(0,3).map(f=>({handle:f.spans.at(-1)!.route,floor:f.caption})),needed:"设备配管要求及图示分歧位置复核"});
  const outlets=t.airOutlets?.rows.filter(r=>r.location.kind!=="supply_duct");
  if(outlets?.length)items.push({issue:"air_outlet_function_unresolved",family:"air_outlet",count:outlets.length,
    examples:outlets.slice(0,3).map(r=>({handle:r.outlet,floor:frames.get(r.frame??"")??null})),needed:"逐点送回风标注或对应设备的风口表"});
  return items;
}

function indoorReferences(t:CadHvacTakeoff){
  return t.terminalContacts?.rows.map(r=>({handle:r.equipment,frame:r.frame}))??(t.supplyCircuits?
    [...t.supplyCircuits.circuits.flatMap(c=>c.ports.map(p=>({handle:p.equipment,frame:c.frame}))),
      ...t.supplyCircuits.openEquipment.map(r=>({handle:r.equipment,frame:r.frame}))]:undefined);
}

function planCoordinationFacts(t:CadHvacTakeoff,handle:string,unit:boolean):CadComponentFact[]{
  const facts:CadComponentFact[]=[];
  for(const r of t.planCoordination?.rows??[]){
    const item=(unit?r.units:r.outlets).find(v=>v.handle===handle);
    if(!item)continue;
    const p=r.proposal,refs=[handle,r.note,r.cloud,r.leader,r.root,r.frame],relation=item.relation==="inside"?"外框完整落在云线内":
      `外框跨云线，约 ${(100*item.coveredFraction).toFixed(2)}% 的投影面积在圈内`;
    const association=r.rimAlongMm<0?`引线向云线延长 ${-r.rimAlongMm} mm 后相交，区域对应为推定。`:"";
    facts.push(fact("plan_coordination_region",r.rimAlongMm<0?"inferred_connection":"drawing",r.note,null,`${r.caption} 原文“${r.noteText}”。本构件${relation}。${association}`,refs));
    if(!unit||r.kind!=="relocation"||!p||item.relation!=="inside")continue;
    const target=r.units.find(u=>u.handle===handle)!;
    if(p.match?.unit===handle){
      const v=p.match;
      facts.push(fact("proposed_relocation","drawing",String(v.displacementMm),"mm",
        `建议图块 ${p.insert} 的 ${v.lines.length} 条线与本机轮廓逐条重合时，机壳中心平移 ${v.displacementMm} mm，平面旋转 ${v.rotationDegrees}°。该图块表示建议机位。`,
        [...refs,p.insert,p.definition,...v.lines.flat()]));
    }else if(Math.abs(p.sizeMm[0]-target.sizeMm[0])>.02){
      facts.push(fact("relocation_outline_conflict","unresolved",null,"mm",
        `建议轮廓 ${p.insert} 宽 ${p.sizeMm[0]} mm，本机原图外框宽 ${target.sizeMm[0]} mm。需核对调整所指设备及新机位。`,[...refs,p.insert,p.definition,...p.outline]));
    }
  }
  return facts;
}

function riserReferences(t:CadHvacTakeoff,family:"refrigerant_riser"|"condensate_riser"){
  const v=t.verticalRisers;if(!v)return;
  const stations=family==="refrigerant_riser"?v.refrigerant.flatMap(s=>[...s.plans,s.top]):[...v.condensate.flatMap(g=>g.plans),...v.openDrain];
  return stations.flatMap(p=>p.circles.map(handle=>({handle,frame:p.frame})));
}

function roofRouteFacts(t:CadHvacTakeoff,branch?:string,circle?:string):CadComponentFact[]{
  const a=cadHvacRoofRouteSchedule(t);
  if(!a)return [];
  const row=a.rows.find(r=>branch?r.branch===branch:r.circles.includes(circle!));
  if(!row)return [];
  const end=row.endpoint==="casing"?"机壳投影边":"原图支线端点",refs=[a.common,a.enclosure,row.branch,row.equipment,row.equipmentLabel,row.tag.label,row.tag.leader,row.tag.baseline,...row.circles,...row.faces,a.title];
  const facts=[fact("roof_boundary_to_endpoint","drawing",String(row.outsideMeters),"m",
    `从立管围框 ${a.enclosure} 出边沿示意线至${end}共 ${row.outsideMeters} m，其中共用线 ${row.commonMeters} m、支线 ${row.branchMeters} m。`+
    (row.tipGapMm!==undefined?`终点与机壳另有 ${row.tipGapMm} mm 平面净距。`:""),refs),
    fact("roof_riser_plan_gap","drawing",String(row.rimGapMm),"mm",`系统 ${row.system} 立管图示圆缘与框内共用线的最小平面净距为 ${row.rimGapMm} mm。`,refs)];
  if(row.fromRimMeters!==undefined){
    facts.push(fact("roof_rim_to_endpoint","inferred_connection",String(row.fromRimMeters),"m",
      `按屋面两端同号文字 ${row.system} 对应，从圆缘出边到${end}的平面示意路径为 ${row.fromRimMeters} m。圆缘出边在共用线里程 ${row.exitRimMeters} m，出框在 ${a.exitMeters} m。实际接管高差待核。`,refs));
  }else facts.push(fact("roof_rim_to_endpoint","unresolved",null,"m","同号立管圆到外机的完整示意路径缺少框内接续依据。",refs));
  const pair=row.diameter;
  if(pair)facts.push(fact("roof_shared_route_scenario","conditional_material",String(row.outsideMeters),"m",
    `若本系统气、液管均沿共用线且沿用支线标注 Φ${pair.firstMm}/${pair.secondMm}，从围框出边到${end}每根按 ${row.outsideMeters} m 测算。`,[...refs,pair.label]));
  return facts;
}
function roofCommonFacts(t:CadHvacTakeoff):CadComponentFact[]{
  const s=t.roofSchematic!,a=cadHvacRoofRouteSchedule(t),refs=[s.commonPath.handle,s.frame,s.title];
  const facts=[fact("drawing_length","drawing",String(s.commonPath.meters),"m",`共用线图元整长 ${s.commonPath.meters.toFixed(6)} m。`,refs)];
  if(a){
    const proof=[...refs,a.enclosure,...a.rows.map(r=>r.branch)];
    facts.push(fact("roof_common_outside","drawing",String(a.lineMeters),"m",`原线里程 ${a.exitMeters} m 穿出围框 ${a.enclosure}，框外唯一共用线长 ${a.lineMeters} m。`,proof),
      fact("roof_shared_route_scenario","conditional_material",String(a.allocatedMeters),"m",
        `若 ${a.rows.length} 个已对应系统各沿共用线至自己的分支，按每个系统单侧计，共用部分累计 ${a.allocatedMeters} m。各区间的经过系统数见「外机点位示意」。`,proof));
  }
  return facts;
}

function riserFacts(t:CadHvacTakeoff,c:CadComponentReference,fromFloor?:string,toFloor?:string){
  const v=t.verticalRisers!,schedule=cadHvacRiserSchedule(v),isCold=c.family==="refrigerant_riser";
  const sys=isCold?v.refrigerant.find(s=>[s.top,...s.plans].some(p=>p.circles.includes(c.handle))):undefined;
  const group=!isCold?v.condensate.find(g=>g.plans.some(p=>p.circles.includes(c.handle))):undefined;
  const p=(sys?[sys.top,...sys.plans]:group?.plans??v.openDrain).find(r=>r.circles.includes(c.handle))!;
  const ref=[...p.circles,p.frame,...(p.route?[p.route]:[]),...(p.tag?[p.tag.label,p.tag.leader,p.tag.baseline]:[])];
  const name=sys?.identifier,tag=sys?.top.tag;
  const position=fact("riser_position",name&&!p.tag?"inferred_connection":"drawing",name??p.route??p.circles[0]!,null,
    `此处有 ${p.circles.length} 个重合或单独的圆图元，按一个圆位统计。原图圆心 Z 为 ${p.modelElevationMeters} m。`+
    (name?(p.tag?"原图引线标注 ":"同图框相对坐标对应到 ")+name+"。":p.route?"可见排水管端 "+p.route+" 与圆缘相接。":"可见排水直管连接待核。"),ref);
  const id=name??group?.plans[0]?.circles[0],entry=(isCold?schedule.cold:schedule.water).find(g=>g.id===id);
  const intervals=entry?.floors??[],facts=[position];
  const allRefs=[...ref,...(sys&&tag?[...sys.top.circles,tag.label,tag.leader,tag.baseline,v.roof.levelLabel]:[]),...(sys?.plans??group?.plans??[]).flatMap(st=>st.circles)];
  const basis=isCold?"按冷媒系统中心路径计一次。":"冷凝水竖向连续性待确认。";
  if(toFloor){
    const asNumber=(f:string)=>f==="RF"?schedule.last+1:Number(f.replace(/F$/u,""));
    const asLabel=(n:number)=>n===schedule.last+1?"屋面":n+"F";
    const source=fromFloor??c.floor,requested=asNumber(toFloor);
    const origins=source==="RF"?[schedule.last+1]:(source??"").replace(/F$/u,"").split("/").map(Number);
    for(const origin of origins){
      const label=asLabel(origin)+" 至 "+(toFloor==="RF"?"屋面":toFloor);
      if(!source||toFloor!=="RF"&&!schedule.floors.includes(requested)){
        facts.push(fact("riser_intervals","unresolved",null,null,label+"的楼层图框待确认。",ref));continue;
      }
      const lo=Math.min(origin,requested),hi=Math.max(origin,requested);
      const needed=Array.from({length:hi-lo},(_,i)=>lo+i),missing=needed.filter(n=>!intervals.includes(n));
      if(missing.length){
        const gaps=missing.slice(0,3).map(n=>asLabel(n)+" 至 "+asLabel(n+1)).join("、");
        facts.push(fact("riser_intervals","unresolved",null,null,label+"的完整路径待核。其中有 "+(needed.length-missing.length)+" 个区间有逐层对应，缺少 "+gaps+(missing.length>3?" 等区间":"")+" 的连续依据。",allRefs));
      }else facts.push(fact("riser_intervals","inferred_connection",String(needed.length),null,label+"共 "+needed.length+" 个跨层区间。"+basis,allRefs));
    }
  }else if(intervals.length){
    facts.push(fact("riser_intervals","inferred_connection",String(intervals.length),null,
      `按同位置及楼层对应，该${isCold?"冷媒系统":"排水对齐组"}有 ${intervals.length} 个候选跨层区间，起层为 ${intervals.join("、")}F。`+basis,allRefs));
  }
  if(isCold&&p.frame===v.roof.frame&&!toFloor)facts.push(...roofRouteFacts(t,undefined,c.handle));
  facts.push(fact("riser_net_height","unresolved",null,"m","竖向米数待上下端同基准标高。主表「立管跨层与标高」可填写楼层标高测算净高，实际接管偏移另核。",ref));
  return facts;
}

function roofBranchFacts(t:CadHvacTakeoff,handle:string){
  const sketch=t.roofSchematic,branch=sketch?.branches.find(b=>b.handle===handle);
  if(!sketch||!branch)return [];
  const r=t.roofConnections?.rows.find(r=>r.branch===handle),ref=[handle,sketch.frame,sketch.title];
  const facts=[fact("drawing_length","drawing",String(branch.meters),"m",`屋面点位示意支线 ${handle} 的整条图线长 ${branch.meters.toFixed(6)} m。`,ref)];
  if(branch.diameter){
    const d=branch.diameter,size=`Φ${d.firstMm}/${d.secondMm}`;
    facts.push(fact("roof_diameter_pair","inferred_connection",size,"mm",`按文字与转弯端的位置，支线对应双径标注 ${size} mm。两种规格在该示意支线上各计同一图示长度。`,[...ref,d.label]));
  }
  if(r){
    const evidence=[...ref,r.equipment,r.definition,...r.faces];
    if(r.system)facts.push(fact("system","inferred_connection",r.system.identifier,null,
      `最近机壳 ${r.equipment} 边的外机编号文字和屋面立管编号均为 ${r.system.identifier}。设备编号按文字位置对应。`,[...evidence,r.system.equipmentLabel,r.system.systemLabel]));
    const planes=`支线模型 Z 为 ${r.routeZ} m，机壳图线 Z 为 ${r.bodyZ} m。`;
    if(r.kind==="casing_projection")facts.push(fact("roof_casing_projection","drawing",String(r.toFaceMeters),"m",
      `从共用线分支点到机壳边的平面图线长 ${r.toFaceMeters.toFixed(6)} m，端部另有 ${r.insideMeters.toFixed(6)} m 落在机壳投影内。`+planes,evidence));
    else facts.push(fact("roof_casing_gap","drawing",String(r.gapMm),"mm",
      `支线端点与最近可见机壳 ${r.equipment} 的平面净距为 ${r.gapMm} mm。此处接管待核。`+planes,evidence));
  }
  if(r)facts.push(...roofRouteFacts(t,handle));
  facts.push(fact("roof_installation_length","unresolved",null,"m","实际配管长度仍需屋面配管详图、设备接管位置和标高。",ref));
  return facts;
}

function ductFacts(t:CadHvacTakeoff,p:CadDuctPiece):CadComponentFact[]{
  const section=(p.kind==="reducing_tee"?p.widths.join(" / "):p.widths[0])+"×"+p.heightMm;
  const refs=[...p.axes,...p.dimensionRefs,...p.outline,...p.openings],name=cadDuctPieceNames[p.kind];
  const facts=[
    fact("duct_section","drawing",section,"mm",name+"截面宽 × 高为 "+section+" mm。"+(p.kind==="straight"?"尺寸见本段标注。":"宽度可核原管壁，高度见相连直段标注。"),refs),
    fact("drawing_length","drawing",String(p.meters),"m","整件中心线合计 "+p.meters+" m。原轴线 "+p.axes.join(" / ")+"。",p.axes),
    fact("duct_surface","drawing",String(p.bare),"m²","管壁净展开 "+p.bare+" m²，端部开口不封。",refs),
  ];
  const material=t.rows.filter(r=>r.id==="note:galvanized-duct"||r.id==="note:phenolic-duct");
  if(material.length){
    const sources=material.flatMap(r=>r.sources.filter(s=>s.table==="texts").flatMap(s=>s.handles));
    const sheets=t.sheetScope?.referenceSheets.filter(s=>s.noteHandles.some(h=>sources.includes(h)))??[];
    facts.push({...fact("duct_material","unresolved",null,null,(sheets.length?"参照图 "+sheets.map(cadHvacSheetLabel).join("、")+"。":"")+"该构件的实际材质及包覆范围需项目做法或逐段标注。",[...p.axes,...sources]),
      ...(sheets.length?{referenceSheetFrames:sheets.map(s=>s.frame)}:{})});
  }
  const profile=t.ductInsulation;
  if(profile&&p.insulation){
    const sheets=t.sheetScope?.referenceSheets.filter(s=>s.noteHandles.includes(profile.note))??[];
    const scope=sheets.length?"参照图 "+sheets.map(cadHvacSheetLabel).join("、"):"图内说明";
    const when=scope+" "+profile.note+"。若本件按 "+profile.thicknessMm+" mm 橡塑等厚满包，";
    const evidence=[profile.note,...p.axes,...p.outline,...p.openings,...p.dimensionRefs];
    for(const f of [fact("duct_insulation_outer_area","conditional_material",String(p.insulation.outer),"m²",when+"保温外表面积为 "+p.insulation.outer+" m²，计至原端口平面。",evidence),
      fact("duct_insulation_volume","conditional_material",String(p.insulation.volume),"m³",when+"保温净体积为 "+p.insulation.volume+" m³。",evidence)])
      facts.push(sheets.length?{...f,referenceSheetFrames:sheets.map(s=>s.frame)}:f);
  }
  return facts;
}

function readFacts(t:CadHvacTakeoff,c:CadComponentReference,fromFloor?:string,toFloor?:string,roofTopic?:"piping"|"mounting",duct?:CadDuctPiece){
  if(c.family==="supply_duct")return duct?ductFacts(t,duct):cadDenied("The selected duct has no unique source geometry.",409);
  const h=c.handle,same=(s:string)=>s.toUpperCase()===h;
  const facts:CadComponentFact[]=[];
  if(c.family==="refrigerant_riser"||c.family==="condensate_riser")return riserFacts(t,c,fromFloor,toFloor);
  if(c.family==="roof_common")return roofCommonFacts(t);
  if(c.family==="roof_branch")return roofBranchFacts(t,h);
  if(c.family==="outdoor_unit"){
    const roof=t.roofSupports!,u=roof.units.find(v=>same(v.equipment))!;
    const strips=[...new Set(u.projections.map(p=>p.strip))],refs=[h,u.definition,roof.frame,roof.title,...strips,...u.projections.flatMap(p=>[p.cap,p.stem,...p.legs,p.face])];
    facts.push(fact("roof_support_positions","drawing",String(u.projections.length),"处",
      `屋面外机点位示意图中，本机有 ${u.projections.length} 处外伸轮廓完整落在条带 ${strips.join(" / ")} 内。`,refs));
    facts.push(fact("mounting_hardware","unresolved",null,null,"原图可定位外伸轮廓。逐脚垫材数量、地脚螺栓根数和规格待安装详图确认。",[h,roof.title,...strips]));
    if(roofTopic==="mounting")return facts;
    const piping=t.roofConnections?.rows.filter(r=>r.equipment===h).flatMap(r=>roofBranchFacts(t,r.branch))??[];
    if(roofTopic==="piping")return piping.length?piping:[fact("roof_installation_length","unresolved",null,"m","该机组对应的屋面示意支线和实际接管长度待核。",[h,roof.frame])];
    return [...facts,...piping];
  }
  if(c.family==="air_outlet"){
    const audit=t.airOutlets!,r=audit.rows.find(r=>same(r.outlet))!,shape=audit.shapes.find(s=>s.definition===r.definition);
    const refs=[h,...(shape?[shape.definition,...shape.outer,...shape.inner]:[])],p=r.location;
    if(r.widthMm&&r.depthMm)facts.push(fact("outlet_face_size","drawing",r.widthMm+"×"+r.depthMm,"mm",
      `原图风口外框为 ${r.widthMm} × ${r.depthMm} mm。`,refs));
    if(p.kind==="supply_duct")facts.push(fact("outlet_location","drawing",p.axis,null,
      `送风直管 ${p.axis} 宽 ${p.ductWidthMm} mm，中心线沿短向贯穿风口，内框落在管壁以内。图面计 1 处，风口与管轴的模型标高为 ${r.elevationMeters} m 和 ${p.ductElevationMeters} m。`,
      [h,p.axis,...p.walls,...refs]));
    else if(p.kind==="casing_overlay")facts.push(fact("outlet_location","drawing",p.equipment,null,
      `风口长边与室内机 ${p.equipment} 的机壳边 ${p.face} 在平面重合。图面已定位，回风用途仍缺逐点标注。`,[h,p.equipment,p.face,...refs]));
    else facts.push(fact("outlet_location","unresolved",null,null,"风口与送风管或室内机的唯一平面对应待核。",refs));
    facts.push(...planCoordinationFacts(t,h,false));
    const circuit=t.supplyCircuits?.circuits.find(c=>c.outlets.some(same)),source=circuit?.ports[0];
    if(circuit?.ports.length===1&&source){
      facts.push(fact("supply_equipment","drawing",source.equipment,null,`此风口所在送风回路可沿原图管段追至室内机 ${source.equipment} 的接口 ${source.opening}。`,
        [h,source.equipment,source.opening,source.face,...circuit.axes,...circuit.joints.flatMap(j=>[j.first,j.second,...(j.flange?[j.flange]:[])])]));
    }
    return facts;
  }
  if(c.family==="indoor_unit"){
    const r=t.terminalContacts?.rows.find(r=>same(r.equipment)),p=r?.contact;
    if(r)facts.push(r.capacityLabel&&r.capacityKw?
      fact("capacity","drawing",String(r.capacityKw),"kW",`原图设备制冷量标注 ${r.capacityKw} kW。`,[h,r.capacityLabel]):
      fact("capacity","unresolved",null,"kW","制冷量标注归属待核。",[h]));
    facts.push(...planCoordinationFacts(t,h,true));
    const coordination=t.returnCoordination?.rows.find(p=>same(p.unit));
    if(coordination){
      const a=coordination,d=a.detail,refs=[h,a.placement,a.cloud,a.leader,a.note,a.frame];
      facts.push(fact("return_air_coordination","drawing",a.note,null,
        `室内机位于回风批注云线内。原文“${a.noteText}”。图框 ${a.caption}。${a.floors.length?`按注明楼层展开 ${a.floors.length} 处。`:"共用楼层展开待核。"}`,refs));
      if(d){
        const source=[...refs,...(a.reference?.handles??[]),d.sourceFrame,d.sourceNote,...d.textHandles,...d.capacityHandles];
        facts.push(fact("return_opening_option","conditional_sizing",d.opening.join("×"),"mm",
          `若采用 ${d.sourceCaption} 详图所列下回方案，每台回风口开孔为 ${d.opening.join(" × ")} mm。`,source));
        facts.push(fact("service_hatch_option","conditional_sizing",d.hatch.join("×"),"mm",
          `同一下回方案另设 ${d.hatch.join(" × ")} mm 检修口。`,source));
      }
    }
    const aligned=t.branchSizing?.terminalRouteLinks?.find(l=>same(l.equipment));
    if(r)facts.push(p?fact("terminal_contact","drawing",p.route,null,
      casingContactText(p)+`外框 Z 为 ${p.casingElevationMeters} m，管线 Z 为 ${p.routeElevationMeters} m。`,[h,p.face,p.route]):
      aligned?fact("terminal_contact","inferred_connection",aligned.stub,null,terminalAlignmentText(aligned),[h,...terminalAlignmentHandles(aligned)]):
      fact("terminal_contact","unresolved",null,null,terminalNeeds[r.status],[h]));
    const runs=cadHvacTerminalRuns(t),run=runs.get(h),joined=cadHvacTerminalJunctionRuns(t).get(h);
    if(run){
      const scope=run.whole?`由分歧件 ${run.fromFitting} 的出口 ${run.outlet} 至设备外框`:(joined||aligned)?"从设备外框至图示接点":"从设备外框至首个待核接点",
        refs=[h,...(run.fromFitting?[run.fromFitting]:[]),p!.face,...run.spans.map(s=>s.route),...run.marks];
      const extent=run.whole?"整条末端支路已追通":aligned?"此段已计入下列复核支路":joined?"端口侧原线可按接点画法另行量取":"其余支路长度待核";
      facts.push(fact(run.whole?"terminal_branch_length":"terminal_partial_length","drawing",String(run.meters),"m",
        `${scope}量得 ${run.meters} m，${extent}。选径需对应设备型号。`,refs));
      const notes=t.branchSizing?.materialNotes,ins=cadHvacTerminalMaterials(t,runs)?.modelTableInsulation;
      if(ins&&notes?.insulation){
        const meters=Number((2*run.meters).toFixed(9)),rules=cadHvacTerminalModelRules(t);
        facts.push(fact("terminal_insulation_length","conditional_sizing",String(meters),"m",
          `若该设备采用图中列出的任一机型档，气、液管均对应 ${ins.thicknessMm} mm 保温，此处两管合计 ${meters} m。`,
          [...refs,notes.copperNote,...notes.insulation.handles,...t.pipeSizing!.tables[0]!.placementHandles,...rules.map(x=>x.conditionHandle)]));
      }
    }
    if(joined){
      const j=joined.junction,refs=[...cadHvacTerminalJunctionHandles(j),...joined.stemSpans.map(s=>s.route),...(p?[p.face]:[])];
      facts.push(fact("terminal_branch_length","inferred_connection",String(joined.meters),"m",
        `按末端接点推定，由分歧件 ${j.from} 的出口 ${j.outlet} 到本机的两侧图线合计 ${joined.meters} m，其中端口侧 ${joined.portMeters} m、机壳侧 ${joined.tailMeters} m。`+cadHvacTerminalJunctionText(j),refs));
      const notes=t.branchSizing?.materialNotes;
      if(j.kind==="tee"&&j.closedPlan&&notes?.insulation){
        const ins=cadHvacTerminalMaterials(t,runs)?.modelTableInsulation,extra=Number((2*joined.portMeters).toFixed(9));
        if(ins)facts.push(fact("terminal_insulation_length","conditional_sizing",String(extra),"m",
          `若机型落在原表所列档位，端口侧气、液两根按 ${ins.thicknessMm} mm 保温另计 ${extra} m。`,
          [...refs,...notes.insulation.handles,...cadHvacTerminalModelRules(t).map(r=>r.conditionHandle)]));
      }
    }
    if(aligned){
      const meters=terminalAlignmentMeters(aligned),extra=terminalAlignmentMeters(aligned,true),refs=terminalAlignmentHandles(aligned);
      facts.push(fact("terminal_branch_length","inferred_connection",String(meters),"m",terminalAlignmentText(aligned)+`每侧管路 ${meters} m，其中 ${extra} m 为此次补计区间。`,refs));
      const notes=t.branchSizing?.materialNotes,ins=cadHvacTerminalMaterials(t,runs)?.modelTableInsulation;
      if(ins&&notes?.insulation)facts.push(fact("terminal_insulation_length","conditional_sizing",String(Number((2*extra).toFixed(9))),"m",
        `按图中机型档及该末端接续，两侧新增 ${ins.thicknessMm} mm 保温共 ${Number((2*extra).toFixed(9))} m。`,
        [...refs,...notes.insulation.handles,...cadHvacTerminalModelRules(t).map(r=>r.conditionHandle)]));
    }
    const supply=t.supplyCircuits,circuit=supply?.circuits.find(c=>c.ports.some(p=>same(p.equipment))),port=circuit?.ports.find(p=>same(p.equipment));
    if(circuit&&port){
      const refs=[h,port.axis,port.opening,port.face];
      facts.push(fact("supply_interface","drawing",port.axis,null,`送风管 ${port.axis} 的端线 ${port.opening} 与机壳边 ${port.face} 完整重合。接口截面 ${port.widthMm} × ${port.heightMm} mm，机壳和管端模型标高为 ${port.casingElevationMeters} m 和 ${port.ductElevationMeters} m。`,refs));
      if(circuit.ports.length===1){
        const witnesses=[...refs,...circuit.axes,...circuit.joints.flatMap(j=>[j.first,j.second,...(j.flange?[j.flange]:[])])];
        facts.push(fact("supply_circuit_length","drawing",String(circuit.meters),"m",`本机图示送风管路长 ${circuit.meters} m。`+
          (circuit.outlets.length?`已定位 ${circuit.outlets.length} 个送风口。`:"本回路尚缺定位到管内的风口。"),[...witnesses,...circuit.outlets]),
          fact("supply_circuit_area","drawing",String(circuit.squareMeters),"m²",`本回路已核风管展开面积 ${circuit.squareMeters} m²。`,witnesses));
      }
    }else if(supply?.openEquipment.some(r=>same(r.equipment))){
      facts.push(fact("supply_interface","unresolved",null,null,"原图未能唯一确认室内机与送风管端线的完整平面接口。",[h]));
    }
    const drain=t.condensateNetwork?.equipment?.rows.find(r=>same(r.equipment));
    if(drain){
      const p=drain.contact;
      facts.push(p?fact("condensate_equipment_contact","drawing",p.route,null,
        `冷凝水管 ${p.route} 与机壳边 ${p.face} 平面相接。${p.penetration?"管端在机壳投影内 "+p.penetration.insideMeters+" m。":""}`,[h,p.face,p.route]):
        fact("condensate_equipment_contact","unresolved",null,null,"与设备外框相接的冷凝水管端待核。",[h]));
      const destination=p&&drainDestination(t,p.route);if(destination)facts.push(destination);
      if(p)facts.push(...drainPlanFacts(t,h,true));
    }
    return facts;
  }
  if(c.family==="condensate_pipe"){
    const r=t.condensateRoutes!.segments.find(r=>same(r.handle))!,counted=r.role==="straight"||r.role==="connected_arc";
    const j=t.condensateNetwork?.joins.find(j=>j.marker===h);
    const refs=[h,...[r.centerPipe,r.rimPipe,j?.second,j?.crossing].filter((v):v is string=>!!v)];
    facts.push(fact("drawing_length","drawing",r.meters,"m",`源图元几何长度 ${r.meters} m。`,[h]),
      fact("condensate_geometry_role","drawing",r.role,null,roles[r.role]+"。",refs),
      counted?fact("condensate_route_length","drawing",r.meters,"m",`计入冷凝水图示路由 ${r.meters} m。`,refs):
        fact("condensate_route_length",r.role==="center_rim_symbol"||j?"drawing":"unresolved",null,"m",
          j||r.role==="center_rim_symbol"?"该弧为绘图标记，弧长从路由汇总中剔除。":"弧长单独列示，计入管路还缺两端连通依据。",refs));
    if(j)facts.push(fact("condensate_junction",j.crossing?"inferred_connection":"drawing",j.second,null,
      `标记 ${h} 的圆心落在 ${j.first}。${j.crossing?"另一侧管段 "+j.second+" 跨越冷媒管 "+j.crossing+"，根据同图重复断口推定接续。":"原图管段 "+j.second+" 的端点落在圆缘。"}`,refs));
    const destination=counted&&drainDestination(t,h);if(destination)facts.push(destination);
    facts.push(...drainPlanFacts(t,h));
    return facts;
  }
  const network=t.refrigerantSystems!,s=network.segments.find(r=>same(r.handle))!;
  const directOwners=network.systems.filter(v=>v.routeHandles.some(same)),inferredOwners=network.crossings?.groups.filter(v=>v.routeHandles.some(same))??[];
  const terminalOwners=network.terminalConnections?.groups.filter(g=>g.routeHandles.some(same))??[];
  const planOwners=network.repeatedPlans?.groups.filter(g=>g.routeHandles.some(same))??[],planOwner=planOwners[0];
  if(directOwners.length+inferredOwners.length+terminalOwners.length+planOwners.length+Number(network.unassigned.routeHandles.some(same))!==1)
    return cadDenied("The takeoff has conflicting or missing route membership.",409);
  const direct=directOwners[0],inferred=inferredOwners[0],terminalOwner=terminalOwners[0];
  facts.push(fact("drawing_length","drawing",s.meters,"m",`原图路径全长 ${s.meters} m。`,[h]));
  if(direct){
    const a=direct.anchor;
    facts.push(fact("system","drawing",direct.identifier,null,`经连通管网及编号引线追到 ${direct.identifier}。`,[h,a.label,a.leader,a.baseline,...a.circles,a.route]));
  }else if(inferred){
    facts.push(fact("system","inferred_connection",inferred.identifier,null,`按重复的跨线断开画法推定归属 ${inferred.identifier}。断口留白未计入长度。`,
      [h,inferred.label,...inferred.breaks.flatMap(b=>[b.pipeA,b.pipeB,b.crossingPipe])]));
  }else if(terminalOwner){
    const j=t.branchSizing?.terminalJunctions?.find(j=>j.equipment===terminalOwner.equipment&&j.frame===terminalOwner.frame&&j.systemLabel===terminalOwner.label);
    const s=network.systems.find(s=>s.frame===terminalOwner.frame&&s.anchor.label===terminalOwner.label);
    const aligned=t.branchSizing?.terminalRouteLinks?.find(l=>l.equipment===terminalOwner.equipment&&l.frame===terminalOwner.frame&&l.systemLabel===terminalOwner.label);
    if(!s||(!j&&!aligned)||j&&aligned)return cadDenied("The terminal connection lacks its source witnesses.",409);
    if(aligned)facts.push(fact("system","inferred_connection",s.identifier,null,`按末端支路复核推定归属 ${s.identifier}。`+terminalAlignmentText(aligned),
      [h,s.anchor.label,...terminalAlignmentHandles(aligned),s.anchor.leader,s.anchor.baseline]));
    else if(j)facts.push(fact("system","inferred_connection",s.identifier,null,`经室内机 ${j.equipment} 和分歧件 ${j.from} 出口 ${j.outlet} 推定归属 ${s.identifier}。`+cadHvacTerminalJunctionText(j),
      [h,s.anchor.label,...cadHvacTerminalJunctionHandles(j),s.anchor.leader,s.anchor.baseline]));
  }else if(planOwner){
    const link=t.branchSizing?.repeatedPlanLinks?.find(c=>c.frame===planOwner.frame&&c.outletPipe===planOwner.outletPipe&&c.systemLabel===planOwner.label);
    const system=network.systems.find(s=>s.frame===planOwner.frame&&s.anchor.label===planOwner.label);
    if(!link||!system)return cadDenied("The matching plan connection lacks its source witnesses.",409);
    facts.push(fact("system","inferred_connection",system.identifier,null,`按同图 ${link.references.length} 个平面的连续接管推定归属 ${system.identifier}。`+repeatedPlanText(link),
      [h,system.anchor.label,system.anchor.leader,...repeatedPlanHandles(link)]));
  }else facts.push(fact("system","unresolved",null,null,"该管段的系统归属待核，需核对系统编号引线或连续管线。",[h]));
  for(const link of t.branchSizing?.repeatedPlanLinks??[])if(same(link.outletPipe)||same(link.inletPipe))
    facts.push(fact("repeated_plan_connection","inferred_connection",String(link.gapMm),"mm",repeatedPlanText(link)+"图示长度仅取原线。",[h,link.systemLabel,...repeatedPlanHandles(link)]));
  for(const link of t.branchSizing?.terminalRouteLinks??[])for(const span of link.spans.filter(p=>same(p.route)))
    facts.push(fact("terminal_branch_length","inferred_connection",String(span.meters),"m",terminalAlignmentText(link)+`此区间 ${span.meters} m 计入该设备的末端支路。`,
      [h,...terminalAlignmentHandles(link)],{fromMeters:span.fromMeters,toMeters:span.toMeters,coveredMeters:span.meters}));
  let freeEnd=quantityDecimal("0");
  for(const {junction:j,stemSpans} of cadHvacTerminalJunctionRuns(t).values()){
    if(j.kind!=="tee"||!j.closedPlan)continue;
    const refs=cadHvacTerminalJunctionHandles(j);
    for(const span of stemSpans.filter(p=>same(p.route)))facts.push(fact("terminal_branch_length","inferred_connection",String(span.meters),"m",
      `分歧件 ${j.from} 出口 ${j.outlet} 至室内机 ${j.equipment} 的端口侧在本线量得 ${span.meters} m。`+cadHvacTerminalJunctionText(j),
      [h,...refs],{fromMeters:span.fromMeters,toMeters:span.toMeters,coveredMeters:span.meters}));
    if(same(j.stemRoute)){
      const {fromMeters,toMeters}=j.closedPlan,meters=Number(Math.abs(toMeters-fromMeters).toFixed(9));
      freeEnd=quantityAdd(freeEnd,quantityDecimal(meters.toFixed(9)));
      facts.push(fact("terminal_free_extension","inferred_connection",String(meters),"m",
        cadHvacTerminalJunctionText(j)+`末端配管量至交点，该点至原线端部的 ${meters} m 单列。`,
        [h,...refs],{fromMeters,toMeters,coveredMeters:meters}));
    }
  }
  let duplicated=quantityDecimal("0");
  for(const link of t.branchSizing?.measuredLinks??[]){
    const c=cadHvacCoincidentConnection(link);
    if(!c||!same(c.span.route)&&!same(c.duplicate.route))continue;
    const alias=same(c.duplicate.route),p=alias?c.duplicate:c.span;
    facts.push(fact("coincident_pipe_interval","inferred_connection",String(p.meters),"m",cadHvacCoincidentText(c)+
      (alias?"本线这段已在对应管线上计量。":"本线据此计量两端口间的外露管段。"),[h,...cadHvacCoincidentHandles(c)],
      {fromMeters:p.fromMeters,toMeters:p.toMeters,coveredMeters:p.meters}));
    if(alias)duplicated=quantityAdd(duplicated,quantityDecimal(p.meters.toFixed(9)));
  }
  let covered=quantityDecimal("0");
  for(const f of cadHvacSizedSections(t))for(const span of f.spans.filter(s=>same(s.route))){
    const {fromMeters,toMeters,meters:coveredMeters}=span,interval={fromMeters,toMeters,coveredMeters};
    const refs=[h,...f.evidence];
    for(const [field,mm,name] of [["gas_diameter",f.gasMm,"气管"],["liquid_diameter",f.liquidMm,"液管"]] as const)
      facts.push(fact(field,"conditional_sizing",String(mm),"mm",`从原图起点量起，里程 ${fromMeters} 至 ${toMeters} m，共 ${coveredMeters} m。按该区间下游 ${f.capacityKw} kW 查表推算，${name}外径 Φ${mm} mm。`,refs,interval));
    covered=quantityAdd(covered,quantityDecimal(coveredMeters.toFixed(9)));
  }
  let singleSide=false;
  const capacity=cadHvacOpenCapacitySections(t);
  for(const r of capacity)for(const span of r.spans.filter(p=>same(p.route))){
    const interval={fromMeters:span.fromMeters,toMeters:span.toMeters,coveredMeters:span.meters},refs=[h,r.from,r.to,...r.circles,...r.marks];
    const crossingRefs=r.crossings.flatMap(c=>[c.outletPipe,c.inletPipe,c.crossingPipe,c.from,c.to,c.systemLabel]);
    if(r.kind==="inlet")facts.push(fact("floor_inlet_length","drawing",String(span.meters),"m",
      `从编号入口沿原图量至首个分歧件 ${r.to} 共 ${r.meters} m，本管线里程 ${span.fromMeters} 至 ${span.toMeters} m 计 ${span.meters} m。`,refs,interval));
    const circuit=r.junctions.find(j=>j.kind==="tee"&&j.closedPlan);
    const census=circuit?.kind==="tee"&&circuit.closedPlan?`平面编号入口追至全部 ${circuit.closedPlan.units} 台并核对交点外的原线后，`:"";
    const connections=census+(r.crossings.length?"按原图跨线断口接续，":"")+(r.junctions.length?"按末端接点推定接续，":"")+
      (r.overlaps.length?`经分歧件重叠处的接管 ${r.overlaps.map(p=>p.route).join("、")} 追踪，`:"")+
      (r.overlaps.some(c=>c.outletComparison)?"两件直通出口的接法经其他平面对照推定，":"")+(r.plans.length?"按同图其他平面的连续支路推定接续，":"")+(r.alignments.length?"按末端支路复核推定接续，":"")+
      (r.coincidences.length?"两条同位原线在相邻分歧件端口间按一段追踪，":"");
    const load=`里程 ${span.fromMeters} 至 ${span.toMeters} m，${connections}已追到下游 ${r.units.length} 台，容量${r.complete?"为":"至少"} ${r.minimumKw} kW。`;
    for(const side of ["gas","liquid"] as const){
      const {diameterMm,insulationMm}=r[side],name=side==="gas"?"气管":"液管";
      if(!diameterMm&&!insulationMm)continue;
      const overlapRefs=r.overlaps.flatMap(cadHvacFittingOverlapHandles);
      const planRefs=r.plans.flatMap(l=>[l.outletPipe,l.inletPipe,...l.references.flatMap(p=>[p.outletPipe,p.inletPipe])]);
      const alignmentRefs=r.alignments.flatMap(c=>[c.stem,c.stub,c.kind==="overlaid_terminal"?c.overlay:c.reference.stem,c.marker,c.equipment,c.capacityLabel]);
      const junctionPorts=r.junctions.flatMap(j=>[j.stemRoute,j.tailRoute,...(j.kind==="arc"?[j.marker,j.referenceMarker]:j.closedPlan?[j.closedPlan.firstFitting,j.closedPlan.nearestRoute,j.closedPlan.face,j.equipment,j.capacityLabel]:[])]);
      const paired=r.coincidences.flatMap(c=>[c.span.route,c.duplicate.route,c.from,c.to]);
      const jointRefs=r.overlaps.filter(o=>o.sourceInterval).flatMap(o=>[o.route,o.from,o.to,...o.bodyLines,o.sourceInterval!.systemLabel]);
      const compared=r.overlaps.flatMap(o=>o.outletComparison?[o.route,o.outletComparison.reference.route,o.outletComparison.reference.frame]:[]);
      const tableRefs=[...refs,...compared,...jointRefs,...paired,...planRefs,...junctionPorts,...alignmentRefs,...(t.pipeSizing?.tables[0]?.placementHandles??[]),...r.rules.map(rule=>rule.condition),...r.rules.map(rule=>side==="gas"?rule.gasHandle:rule.liquidHandle),
        ...crossingRefs,...r.junctions.flatMap(cadHvacTerminalJunctionHandles),...overlapRefs];
      const unitRefs=r.units.flatMap(u=>[u.equipment,u.label]);
      if(diameterMm)facts.push(fact(`${side}_diameter`,"conditional_sizing",String(diameterMm),"mm",
        load+`原表所有适用档的${name}外径均为 Φ${diameterMm} mm。`,[...tableRefs,...unitRefs],interval,compared.length||census?64:32));
      if(insulationMm)facts.push(fact(`${side}_insulation_thickness`,"conditional_sizing",String(insulationMm),"mm",
        load+`按原表各适用档的${name}外径查保温说明，厚度均为 ${insulationMm} mm。`,
        [h,...(t.branchSizing?.materialNotes?.insulation?.handles??[]),...tableRefs,...unitRefs],interval,compared.length||census?64:32));
    }
    if(r.gas.diameterMm&&r.liquid.diameterMm)covered=quantityAdd(covered,quantityDecimal(span.meters.toFixed(9)));
    else if(r.gas.diameterMm||r.liquid.diameterMm)singleSide=true;
  }
  const contacts=t.terminalContacts?.rows.filter(r=>r.contact&&same(r.contact.route))??[];
  let inside=quantityDecimal("0");
  for(const {contact,equipment} of contacts){
    const p=contact!,clip=p.penetration;
    if(!clip)continue;
    inside=quantityAdd(inside,quantityDecimal(clip.insideMeters.toFixed(9)));
    facts.push(fact("casing_inside_length","drawing",String(clip.insideMeters),"m",
      `机壳 ${equipment} 投影内有 ${clip.insideMeters} m 原图管线。末端配管从外框 ${p.face} 的交点起量。`,
      [h,equipment,p.face],{fromMeters:p.end===0?0:Number(s.meters),toMeters:clip.stationMeters,coveredMeters:clip.insideMeters}));
  }
  const fittingIntervals=t.branchSizing?.overlappingFittingPorts?.filter(c=>same(c.route))??[];
  let insideFittings=quantityDecimal("0");
  for(const contact of fittingIntervals){
    const p=contact.sourceInterval;
    facts.push(fact("fitting_overlap_length","drawing",String(contact.meters),"m",contact.outletComparison?
      `原线 ${h} 全长 ${contact.meters} m 位于下游管件直通边 ${contact.bodyLines[1]} 内，两管件本体重叠 ${contact.outletComparison.commonBodyMeters} m，外露直管计 0 m。`:cadHvacFittingOverlapText(contact),
      [h,contact.from,contact.to,...contact.bodyLines,...(p?[p.systemLabel]:[])],
      {fromMeters:p?.fromMeters??0,toMeters:p?.toMeters??Number(s.meters),coveredMeters:contact.meters}));
    if(contact.outletComparison)facts.push(fact("fitting_outlet_connection","inferred_connection",contact.to,null,cadHvacFittingOverlapText(contact),cadHvacFittingOverlapHandles(contact)));
    insideFittings=quantityAdd(insideFittings,quantityDecimal(contact.meters.toFixed(9)));
  }
  const terminalOverlay=t.branchSizing?.terminalRouteLinks?.find(l=>l.kind==="overlaid_terminal"&&same(l.stub));
  const retained=terminalOverlay?.spans.find(p=>same(p.route)&&p.previouslyMeasured);
  const materialLength=retained?quantityDecimal(retained.meters.toFixed(9)):
    quantitySubtract(quantitySubtract(quantitySubtract(quantityDecimal(s.meters),insideFittings),duplicated),freeEnd);
  const rest=quantityFormat(quantitySubtract(quantitySubtract(materialLength,inside),covered),9);
  if(Number(rest)<-1e-8)return cadDenied("Sized intervals exceed the source route length.",409);
  if(Number(rest)>1e-8)facts.push(fact("remaining_unsized_length","unresolved",rest,"m",
    retained&&terminalOverlay?.kind==="overlaid_terminal"?`按末端接续计量，本线的 ${rest} m 待核机型。共线 ${terminalOverlay.overlapMm} mm 已计在 ${terminalOverlay.overlay}，超过交点的 ${terminalOverlay.pastCornerMm} mm 为图示延伸。`:singleSide?`尚有 ${rest} m 待补齐气液两侧规格，已确定的单侧管径见上述里程。`:
      `${quantityFormat(freeEnd,9)==="0"&&quantityFormat(covered,9)==="0"&&quantityFormat(inside,9)==="0"&&quantityFormat(duplicated,9)==="0"&&quantityFormat(insideFittings,9)==="0"?"全段":"另有"} ${rest} m 待选径，需核对分支所带负荷或末端机型及配管要求。`,terminalOverlay?[h,...terminalAlignmentHandles(terminalOverlay)]:[h]));
  for(const leg of cadHvacBranchSections(t.branchSizing).filter(l=>l.target==="terminal"))for(const span of leg.spans.filter(s=>same(s.route))){
    facts.push(fact("terminal_branch_length","drawing",String(span.meters),"m",
      `里程 ${span.fromMeters} 至 ${span.toMeters} m 位于分歧件 ${leg.from} 至室内机 ${leg.to} 的支路。整条支路图示长 ${leg.meters} m，末端 ${leg.capacityKw} kW，选径需对应室内机型号。`,
      [h,leg.from,leg.to,...leg.capacityLabels,...leg.marks],{fromMeters:span.fromMeters,toMeters:span.toMeters,coveredMeters:span.meters}));
  }
  for(const link of t.branchSizing?.measuredLinks??[])for(const span of link.spans.filter(p=>same(p.route)))
    facts.push(fact("measured_interbranch_length","drawing",String(span.meters),"m",
      `分歧件 ${link.from} 出口 ${link.outlet} 至 ${link.to} 已量通。本管线里程 ${span.fromMeters} 至 ${span.toMeters} m 的长度为 ${span.meters} m，整条支路 ${link.meters} m。`,
      [h,link.from,link.to,...link.marks],{fromMeters:span.fromMeters,toMeters:span.toMeters,coveredMeters:span.meters}));
  for(const r of t.branchSizing?.portRuns??[])for(const p of r.spans.filter(p=>same(p.route))){
    const stop={open_end:"原图管端",ambiguous_junction:"多向交点",system_boundary:"系统边界"}[r.stop];
    facts.push(fact("fitting_port_length","drawing",String(p.meters),"m",
      `从分歧件 ${r.from} 的${r.port===0?"入口":"出口 "+r.port} 量至${stop}共 ${r.meters} m。本管线里程 ${p.fromMeters} 至 ${p.toMeters} m 可计 ${p.meters} m。`,
      [h,r.from,...r.stopHandles,...r.marks],{fromMeters:p.fromMeters,toMeters:p.toMeters,coveredMeters:p.meters}));
  }
  for(const r of contacts)
    facts.push(fact("terminal_contact","drawing",r.equipment,null,`室内机 ${r.equipment}。`+casingContactText(r.contact!),[h,r.equipment,r.contact!.face]));
  for(const tail of t.branchSizing?.tails??[])for(const span of tail.spans.filter(p=>same(p.route))){
    const connected=t.branchSizing?.terminalRouteLinks?.some(c=>c.equipment===tail.equipment)||t.branchSizing?.terminalJunctions?.some(c=>c.equipment===tail.equipment);
    facts.push(fact("terminal_partial_length","drawing",String(span.meters),"m",`从室内机 ${tail.equipment} 追到图示接点，本管线里程 ${span.fromMeters} 至 ${span.toMeters} m 可计 ${span.meters} m。`+(connected?"此段已含在该设备的接续支路中。":"末端整条支路长度待核。"),
      [h,tail.equipment,...tail.marks],{fromMeters:span.fromMeters,toMeters:span.toMeters,coveredMeters:span.meters}));
  }
  return facts;
}

export function readCadHvacComponent(t:CadHvacTakeoff,snapshotSha256:string,request:CadComponentReviewRequest):CadComponentReviewResponse{
  if(request.expectedSnapshotSha256!==undefined&&request.expectedSnapshotSha256!==snapshotSha256)
    return cadDenied("The HVAC takeoff snapshot changed. Read the component list again.",409);
  const pins={kind:"cad.takeoff.component-review.v1",sourceSha256:t.sourceSha256,snapshotSha256,layout:"Model",quantityEligible:false};
  const englishPipes=t.englishPipes;
  const legacyPipeHandles=englishPipes&&new Set([...(t.refrigerantSystems?.segments??[]),...(t.condensateRoutes?.segments??[])]
    .map(section=>section.handle.toUpperCase()));
  const englishSections=englishPipes?.sections.filter(section=>!legacyPipeHandles?.has(section.handle.toUpperCase()))??[];
  if(request.action==="question"){
    const {question,previous}=request;
    if(previous&&(previous.sourceSha256!==t.sourceSha256||previous.snapshotSha256!==snapshotSha256))
      return cadDenied("The previous component belongs to another drawing or snapshot.",409);
    const byHandle=new Map<string,CadComponentReference["family"][]>();
    function index(family:CadComponentReference["family"],handles:string[]){
      for(const h of handles){const key=h.toUpperCase(),kinds=byHandle.get(key)??[];kinds.push(family);byHandle.set(key,kinds);}
    }
    index("refrigerant_pipe",t.refrigerantSystems?.segments.map(r=>r.handle)??[]);
    index("condensate_pipe",t.condensateRoutes?.segments.map(r=>r.handle)??[]);
    for(const section of englishSections)index(englishPipeFamily(section),[section.handle]);
    index("indoor_unit",indoorReferences(t)?.map(r=>r.handle)??[]);
    for(const family of ["refrigerant_riser","condensate_riser"] as const)index(family,riserReferences(t,family)?.map(r=>r.handle)??[]);
    index("outdoor_unit",t.roofSupports?.units.map(u=>u.equipment)??[]);
    index("roof_common",t.roofSchematic?[t.roofSchematic.commonPath.handle]:[]);
    index("roof_branch",t.roofSchematic?.branches.map(b=>b.handle)??[]);
    index("supply_duct",cadHvacDuctMaterialPieces(t)?.flatMap(p=>p.axes)??[]);
    index("air_outlet",t.airOutlets?.rows.map(r=>r.outlet)??[]);
    const diameterQuestion=t.englishPipes?cadHvacPipeDiameterQuestion(question):undefined;
    const words=[...(diameterQuestion?.remaining??question).toUpperCase().matchAll(/(?<![A-Z0-9_.])([A-F0-9]{2,24})(?![A-Z0-9_.])/gu)].map(m=>m[1]!);
    const named=[...question.matchAll(/(?:句柄|HANDLE)\s*[#：:]?\s*([A-F0-9]{1,24})(?![A-Z0-9])/giu)].map(m=>m[1]!.toUpperCase());
    if(named.some(h=>!byHandle.has(h)))return cadDenied("The stated handle is unavailable in this HVAC snapshot.",404);
    const acDrain=/\bAC[ -]+DRAIN\b/iu.test(question);
    const inferredHandles=words.filter(h=>byHandle.has(h)&&!(h==="AC"&&acDrain));
    const exact=[...new Set(named.length?named:inferredHandles)];
    if(exact.length>1)return cadDenied("Select one original component handle for this review.",400);
    const carries=/刚才|这(?:一)?(?:根|段|台|处|个风口)|上(?:一)?(?:根|段|台|处|个风口)|同一(?:根|段|台|个风口)|\b(?:same|previous|this|that) (?:pipe|unit|segment|outlet)\b/iu.test(question);
    const requestedPipeRoles=cadHvacPipeQuestionRoles(question);
    const legacyChinesePipeQuestion=/冷媒|冷凝水/u.test(question);
    const asksLength=/\b(?:lengths?|how (?:long|much)|takeoff|quantit(?:y|ies))\b|多长|长度|算量|工程量/iu.test(question);
    const asksRefrigerant=request.family==="refrigerant_pipe"||/冷媒|制冷剂/u.test(question)||
      (["refrigerant","liquid","gas","suction","hot_gas"] as const).some(role=>requestedPipeRoles.has(role));
    if(t.englishPipes&&diameterQuestion&&(diameterQuestion.diameters.size||diameterQuestion.nominal)&&asksLength&&asksRefrigerant&&
      !exact.length&&!carries&&!previous&&(!request.family||request.family==="refrigerant_pipe")&&!request.floor&&!namedFloors(question).length&&
      !/立管|屋顶|riser|roof/iu.test(question)&&
      (!t.refrigerantSystems?.segments.length||t.englishPipes.sections.some(section=>section.diameter))){
      const review=readCadHvacComponent(t,snapshotSha256,{action:"issues",expectedSnapshotSha256:snapshotSha256});
      return review.action==="issues"?{...review,evidenceText:cadHvacEnglishPipeDiameterText(t.englishPipes,question,requestedPipeRoles,
        diameterQuestion.diameters,diameterQuestion.nominal)}:review;
    }
    if(t.englishPipes&&!exact.length&&!carries&&!previous&&!request.family&&!request.floor&&!namedFloors(question).length&&
      (legacyChinesePipeQuestion||requestedPipeRoles.size>0)&&
      asksLength&&
      !/管径|外径|直径|立管|屋顶|diameter|riser|roof/iu.test(question)){
      const review=readCadHvacComponent(t,snapshotSha256,{action:"issues",expectedSnapshotSha256:snapshotSha256});
      if(review.action==="issues"&&requestedPipeRoles.size){
        const chinese=/\p{Script=Han}/u.test(question);
        const evidenceText=cadHvacEnglishPipeText(t.englishPipes,chinese?"zh":"en",requestedPipeRoles);
        return {...review,evidenceText:evidenceText||(chinese?"当前图纸没有核实所问管线的图面线长。":
          "No drawing length is verified for the requested pipe system.")};
      }
      return review;
    }
    if(!exact.length&&!carries&&!previous&&(!request.family||request.family==="supply_duct")&&!request.floor&&!namedFloors(question).length&&
      /(?:风管|风道)(?:的|图面)?展开面积|\b(?:ducts?|ductwork)\b[^.!?]*\b(?:developed|unfolded) (?:surface )?area\b/iu.test(question)&&
      !/回风|排风|排烟|新风|补风|保温|法兰|弯头|三通|安装|某段|分系统|按系统|\b(?:return|exhaust|fresh|insulat\w*|flange|elbow|tee|installed)\b/iu.test(question)){
      const review=readCadHvacComponent(t,snapshotSha256,{action:"issues",expectedSnapshotSha256:snapshotSha256});
      return review.action==="issues"?{...review,evidenceText:drawingDuctAreaText(t,/\p{Script=Han}/u.test(question))}:review;
    }
    if(t.englishPlan&&!exact.length&&!carries&&!previous&&!request.family&&!request.floor&&!namedFloors(question).length&&
      /\b(?:HVAC|ductwork|(?:supply|return|exhaust) (?:air|ducts?)|diffusers?|grilles?|air[ -]handling units?|air terminals?|AHUs?|FCUs?|RTUs?|VAVs?|CAVs?|(?:fire|smoke|balancing|volume control) dampers?)\b|英文暖通|变风量箱|定风量箱|防火阀|烟阀|风量调节阀/iu.test(question)&&
      /\b(?:take[ -]?off|quantit(?:y|ies)|lengths?|inventory|counts?|how (?:many|long|much)|recognized|missing)\b|算量|识别|工程量|多少|数量/iu.test(question)){
      const review=readCadHvacComponent(t,snapshotSha256,{action:"issues",expectedSnapshotSha256:snapshotSha256});
      return review.action==="issues"&&!/\p{Script=Han}/u.test(question)?
        {...review,evidenceText:cadHvacEnglishPlanText(t.englishPlan,"en")}:review;
    }
    if(!exact.length&&words.some(h=>h.length>=3&&/[A-F]/u.test(h)))return cadDenied("The stated component is unavailable in this HVAC snapshot.",404);
    if(!exact.length&&!carries&&(!request.family||request.family==="condensate_pipe")&&!request.floor&&!namedFloors(question).length&&
      /冷凝(?:水|排水)?管|凝结水管|condensate (?:piping|pipe|drain)/iu.test(question)&&
      (asksLength||/算|米数|多少|长度|多长|分径|管径|length|diameter|quantity/iu.test(question))&&
      !/冷媒|冷剂|保温|风管|地漏|refrigerant|insulation/iu.test(question)){
      const review=readCadHvacComponent(t,snapshotSha256,{action:"condensate",expectedSnapshotSha256:snapshotSha256});
      if(review.action==="condensate"&&review.coverage==="source_evidence_unavailable"&&!/\p{Script=Han}/u.test(question)){
        const raw=t.condensateRoutes?.routeMeters;
        return {...review,evidenceText:raw?`The drawing shows ${raw} m of condensate piping. Connections, floor repetition, and pipe sizes require review.`:
          "No condensate drain length is verified in the current drawing."};
      }
      return review;
    }
    if(!exact.length&&!carries&&(!request.family||request.family==="refrigerant_pipe")&&!request.floor&&!namedFloors(question).length&&
      /冷媒(?:管|配管|铜管)|制冷剂(?:管|铜管)|refrigerant (?:piping|pipe|copper)/iu.test(question)&&
      /外径|分径|管径|多少米|多长|长度|米数|算不出|算出来|没算|算量|diameter|length|unresolved/iu.test(question)&&
      !/屋面|立管|保温|冷凝水|风管|roof|riser|insulation/iu.test(question)){
      const matches=[...question.matchAll(/(?:[ΦφØ⌀]|外径\s*|diameter\s*)\s*(\d+(?:\.\d+)?)/giu),
        ...question.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:mm|毫米)?\s*的?\s*冷媒(?:管|铜管|配管)/giu)];
      const sizes=[...new Set(matches.map(m=>Number(m[1])))];
      return readCadHvacComponent(t,snapshotSha256,{action:"issues",refrigerantDiameters:sizes.length===1&&sizes[0]!>0?{diameterMm:sizes[0]}:{}});
    }
    if(!exact.length&&!carries&&!request.family&&!request.floor&&!namedFloors(question).length&&
      /整张图|整幅图|这张图|这幅图|本图|全图|整栋|项目|whole drawing|project-wide/iu.test(question)&&
      /待核|缺|还剩|未算|没算|算不出|漏算|算全|算满|unresolved|outstanding|pending/iu.test(question))
      return readCadHvacComponent(t,snapshotSha256,{action:"issues"});
    const h=exact[0]??(carries?previous?.handle.toUpperCase():undefined);
    if(!h)return cadDenied("Select an original component handle or an earlier verified component.",400);
    const kinds=byHandle.get(h),family=request.family??(!exact.length?previous?.family:undefined)??(kinds?.length===1?kinds[0]:undefined);
    if(!family||!kinds?.includes(family))return cadDenied("The original handle is ambiguous or outside the selected family.",409);
    const englishSection=englishSections.find(section=>section.handle===h);
    if(englishSection&&requestedPipeRoles.size&&!requestedPipeRoles.has(englishSection.role))
      return cadDenied("The stated pipe role does not match the original handle.",409);
    const namedType=/((?:屋面)?共用(?:路径|线)|(?:屋面)?冷媒支线|屋面支线|示意支线|冷凝水立管|冷媒立管|冷凝管(?:段)?|冷凝水(?:管(?:段)?|图元)?|冷媒管(?:段)?|室内机|室外机|外机|风口|(?:送风)?风管|弯头|三通)\s*(?:原图)?(?:句柄)?\s*([A-F0-9]{2,24})(?![A-Z0-9])/iu.exec(question);
    if(namedType?.[2]?.toUpperCase()===h){
      const type=namedType[1]!.includes("共用")?"roof_common":/风管|弯头|三通/u.test(namedType[1]!)?"supply_duct":namedType[1]!.endsWith("支线")?"roof_branch":namedType[1]==="冷媒立管"?"refrigerant_riser":namedType[1]==="冷凝水立管"?"condensate_riser":namedType[1]!.startsWith("冷凝")?"condensate_pipe":namedType[1]==="室内机"?"indoor_unit":namedType[1]==="风口"?"air_outlet":/外机/u.test(namedType[1]!)?"outdoor_unit":"refrigerant_pipe";
      if(type!==family)return cadDenied("The stated equipment or pipe family does not match the original handle.",409);
    }
    const isRiser=family==="refrigerant_riser"||family==="condensate_riser";
    const destination=/(?:通往|通向|直通|到|至)\s*(屋面|屋顶|RF\b|\d{1,3}F(?![A-Z0-9])|(?:第)?[\d一二三四五六七八九十两]+[楼层])/giu;
    const targets=isRiser?[...new Set([...question.matchAll(destination)].flatMap(m=>namedFloors(m[1]!)))]:[];
    const floors=namedFloors(isRiser?question.replace(destination,""):question);
    if(targets.length>1||floors.length>1||request.floor&&floors.length&&request.floor.toUpperCase()!==floors[0])return cadDenied("Select one source floor and one destination for this component.",400);
    const mounting=/锚固|锚栓|螺栓|减震|减振|隔振|垫材|外伸轮廓|支脚/u.test(question),piping=/共用线|出框|圆缘|立管|支线|冷媒管|管径|缺口|净距|接管|配管/u.test(question);
    const roofTopic=family==="outdoor_unit"&&mounting!==piping?(piping?"piping" as const:"mounting" as const):undefined;
    return readCadHvacComponent(t,snapshotSha256,{action:"read",family,handle:h,...(roofTopic?{roofTopic}:{}),floor:request.floor??floors[0],...(targets.length?{toFloor:targets[0]}:{}),expectedSnapshotSha256:snapshotSha256});
  }
  function window<T>(rows:T[],offset:number){
    if(offset>rows.length||offset>0&&!request.expectedSnapshotSha256)return cadDenied("Supply a valid continuation offset and snapshot SHA.",400);
    const page=rows.slice(offset,offset+CAD_COMPONENT_REVIEW_PAGE_SIZE),next=offset+page.length;
    return {offset,totalRows:rows.length,nextOffset:next<rows.length?next:null,rows:page};
  }
  if(request.action==="condensate"){
    const schedule=cadHvacDrainSchedule(t);
    if(!schedule){
      const raw=t.condensateRoutes?.routeMeters;
      return cadComponentReviewResponseSchema.parse({...pins,action:"condensate",coverage:"source_evidence_unavailable",plan:null,expanded:null,floorCount:0,groups:[],
        evidenceText:raw?"冷凝水原图可量管线 "+raw+" m。断口接续、楼层展开及管径还需逐段管网依据。":"当前图纸快照缺少可计长的冷凝水管线。"});
    }
    const {plan,expanded,complete,benchmark,floorCount}=schedule;
    const lines=[(complete?"冷凝水各平面":"已追通的冷凝水平面")+"各计一次，直管 "+plan.drawn.toFixed(2)+" m，净补 "+plan.gap.toFixed(2)+" m，接续水平长 "+plan.total.toFixed(2)+" m。"];
    if(expanded)lines.push("按图示 "+floorCount+" 层展开，水平长 "+expanded.total.toFixed(2)+" m，其中原线 "+expanded.drawn.toFixed(2)+" m、断口净补 "+expanded.gap.toFixed(2)+" m。");
    const totals=new Map<string,number>();
    for(const g of schedule.groups){
      const label=drainRoleNames[g.role]+(g.size!==null?" PVC"+g.size:"（规格待核）");
      totals.set(label,(totals.get(label)??0)+(g.expanded??g.plan).total);
    }
    if(benchmark)lines.push("若采用美的 VC Pro 水平排水表，坡度 1%，按 2.8 kW/HP、2 L/(HP·h) 试算，管径还需与最终机型排水口核对。");
    lines.push([...totals].map(([label,m])=>label+" "+m.toFixed(2)+" m").join("，")+"。");
    if(schedule.groups.some(g=>g.basis==="bounded"))lines.push("有未归机管端的共用段，仅在本层设备排水且上下限同档时计入该规格。");
    const option=cadHvacDrainConnectionScenario(t,schedule);
    if(option){
      lines.push("若补接唯一对准机壳的短距并修剪越过交点的短尾，"+(option.expanded===null?"所列平面":"展开后")+"水平长 "+(option.expanded??option.plan).toFixed(2)+" m。"+
        option.groups.map(g=>drainRoleNames[g.role]+(g.size?" PVC"+g.size:"")+" "+(g.expanded??g.plan).toFixed(2)+" m").join("，")+"。");
      if(option.remaining.length)lines.push("仍缺排水接点的设备："+option.remaining.slice(0,8).map(u=>u.floor+" "+u.unit).join("、")+"。");
    }
    lines.push("逐段见「冷凝水汇流区间」。竖向长度需上下接点标高，机旁提升需核采用处数。");
    return cadComponentReviewResponseSchema.parse({...pins,action:"condensate",coverage:complete?"complete_plan":"partial_plan",plan,expanded,floorCount,
      ...(benchmark?{sizingManual:drainSizingManual}:{}),...(option?{nearConnectionScenario:{planMeters:option.plan,expandedMeters:option.expanded,changes:option.changes.length,groups:option.groups}}:{}),
      groups:schedule.groups.map(g=>({role:g.role,basis:g.basis,size:g.size,planMeters:g.plan.total,expandedMeters:g.expanded?.total??null})),evidenceText:lines.join("\n")});
  }
  if(request.action==="issues"){
    const scope=request.refrigerantDiameters,scenario=t.floorScenario;
    const copper=scenario?.localCopper??(scope&&scenario?projectCadHvacFloorCopper(t,new Map(scenario.views.map(v=>[v.frame,v]))):undefined);
    const projected=new Map(copper?.map(c=>["pipe:copper:"+c.diameterMm,c.projectedMeters]));
    const unresolved=t.rows.filter(r=>r.quantity===null&&(!scope||(scope.diameterMm===undefined?
      r.id.startsWith("pipe:copper:"):r.id==="pipe:copper:"+scope.diameterMm))).map(r=>({id:r.id,name:r.name,specification:r.specification,unit:r.unit,
      partialMeters:r.conditionalDrawingMeters??null,...(r.referenceScenarioMeters?{referenceMeters:r.referenceScenarioMeters}:{}),
      ...(projected.has(r.id)?{projectedPartialMeters:projected.get(r.id)!}:{}),
      ...(r.referenceSheetFrames?{referenceSheetFrames:r.referenceSheetFrames}:{}),...(r.locatedDrawingCount?{locatedCount:r.locatedDrawingCount}:{}),needed:r.detail,sourceHandles:[...new Set(r.sources.flatMap(s=>s.handles))]}));
    if(scope){
      const sized=unresolved.filter(r=>r.partialMeters!==null),byFloor=sized.filter(r=>r.projectedPartialMeters!==undefined);
      const label=scope.diameterMm===undefined?"冷媒管按外径":`Φ${scope.diameterMm} mm 冷媒管`;
      const lines=[sized.length?`${label}，楼层平面各计一次，${sized.length} 个外径在已选径区间合计 ${sized.reduce((n,r)=>n+r.partialMeters!,0).toFixed(2)} m。`:
        `${label}，当前待核清单里没有能按项目配管表计入的楼层局部长度。`];
      if(byFloor.length&&scenario)lines.push(`按图名和系统编号将共用平面展开至 ${scenario.floorCount} 层，已选径区间合计 ${byFloor.reduce((n,r)=>n+r.projectedPartialMeters!,0).toFixed(2)} m，详见「共用楼层展开」。`);
      if(scope.diameterMm!==undefined&&!sized.length){
        const entry=unresolved[0];
        const references=t.sheetScope?.referenceSheets.filter(sheet=>entry?.referenceSheetFrames?.includes(sheet.frame))??[];
        if(references.length&&entry?.sourceHandles.length)
          lines.push(`该规格的材料条目来自参照图 ${references.map(cadHvacSheetLabel).join("、")}，原图句柄 ${entry.sourceHandles.slice(0,6).join("、")}。`);
        const reason=cadHvacUnassignedCopperSizeReason(t,scope.diameterMm);
        if(reason)lines.push(reason);
      }
      lines.push("气管和液管分别按外径计米。整栋安装量还需末端机型、立管高差和屋面接管依据。");
      return cadComponentReviewResponseSchema.parse({...pins,action:"issues",refrigerantDiameters:scope,priorities:[],evidenceText:lines.join("\n"),...window(unresolved,request.offset??0)});
    }
    const priorities=cadHvacReviewPriorities(t);
    const branches=t.branchSizing&&cadHvacBranchSummary(t.branchSizing);
    const terminal=cadHvacTerminalMaterials(t);
    const links=cadHvacMeasuredLinkSummary(t);
    const open=cadHvacOpenCapacitySummary(t);
    const outlets=t.airOutlets?.rows,drain=t.condensateNetwork,returns=t.returnCoordination?.rows;
    const moves=t.planCoordination?.rows.filter(r=>r.kind==="relocation");
    const materialRefs=cadHvacMaterialReference(t).map(cadHvacSheetLabel).join("、");
    const condition=materialRefs?`若本项目采用参照图 ${materialRefs} 的材料做法，`:"";
    const evidenceText=[`本图主表 ${t.rows.length} 行，${t.rows.length-unresolved.length} 行有图面数量。当前有 ${unresolved.length} 行缺少完整的分项工程量，其中 ${unresolved.filter(r=>r.partialMeters!==null).length} 行已有局部按表推算量。`,
      ...(drain?.networks.length?[`冷凝水有 ${drain.networks.reduce((n,g)=>n+g.routes.length,0)} 段追到 ${drain.networks.length} 个立管圆位，其中 ${drain.networks.filter(n=>n.drain).length} 处有地漏引线。其余圆位去向、竖向管长及分段管径待核。`]:[]),
      ...(t.verticalRisers?[`有 ${t.verticalRisers.refrigerant.length} 套冷媒系统的平面圆位可与屋面编号对应。跨层净高等待楼层标高，明细见「立管跨层与标高」。`]:[]),
      ...(outlets?[`风口图块 ${outlets.length} 处，其中 ${outlets.filter(r=>r.location.kind==="supply_duct").length} 处已定位到送风直管，${outlets.filter(r=>r.location.kind==="casing_overlay").length} 处叠在室内机上。回风总量需核实设备回风做法。`]:[]),
      ...(moves?.length?[`装修批注内有 ${moves.length} 个移机位置，${moves.filter(r=>r.proposal?.match).length} 处的建议轮廓与原机逐线吻合。其余对应及变更做法见「移机与裸顶风口」。`]:[]),
      ...(returns?[`回风协调批注已对到 ${returns.length} 台室内机。${returns.every(r=>r.floors.length)?`按楼层展开 ${returns.reduce((n,r)=>n+r.floors.length,0)} 处。`:"共用楼层展开待核。"}回风口与检修口的下回方案尺寸见「回风协调与开孔」。`]:[]),
      ...(t.supplyCircuits?[`逐台核到 ${t.supplyCircuits.circuits.reduce((n,c)=>n+c.ports.length,0)} 处送风接口，${t.supplyCircuits.openEquipment.length} 台室内机缺明确接口。帆布软接的实际件数及长度待核。`]:[]),
      ...(branches?[`按下游容量算出 ${branches.sizedSections} 条分歧间管路的管径，合计 ${branches.sizedMeters} m。另有 ${branches.terminalSections} 条末端支路已量得 ${branches.terminalMeters} m，需按室内机型号选径。`]:[]),
      ...(links?[`另有 ${links.count} 条分歧间支路两端已定位，共 ${links.routeMeters} m。各区间的下游负荷及可确定的管径见「入口与负荷下限」。${links.tableInsulation?.liquidMm?`${condition}按原容量表，液管这部分均用 ${links.tableInsulation.liquidMm} mm 保温。`:""}`]:[]),
      ...(t.refrigerantSystems?.terminalConnections?[`按末端接点推定系统归属 ${t.refrigerantSystems.terminalConnections.groups.reduce((n,g)=>n+g.routeHandles.length,0)} 段，共 ${t.refrigerantSystems.terminalConnections.meters} m。`]:[]),
      ...(t.refrigerantSystems?.repeatedPlans?[`按同图其他平面的连续支路推定系统归属 ${t.refrigerantSystems.repeatedPlans.groups.reduce((n,g)=>n+g.routeHandles.length,0)} 段，共 ${t.refrigerantSystems.repeatedPlans.meters} m。`]:[]),
      ...(t.branchSizing?.overlappingFittingPorts?[`${t.branchSizing.overlappingFittingPorts.length} 处原线连通两个重叠分歧件的端口。管件内图线计入接续依据，外露直管为 0 m。`]:[]),
      ...(open?.inletCount?[`另量得 ${open.inletCount} 条楼层入口至首个分歧件，共 ${open.inletMeters} m。各段的容量口径与配管规格见「入口与负荷下限」。`]:[]),
      ...(open?.exposedPorts?[`从 ${open.exposedPorts.count} 个分歧件端口量至首个断点或交点，共 ${open.exposedPorts.meters} m。各区间和停止依据见「分歧件至断点」。`]:[]),
      ...(terminal?[`末端局部接管另有 ${terminal.partialCount} 台、${terminal.partialMeters} m。已量末端的气管 ${terminal.gasMeters} m、液管 ${terminal.liquidMeters} m。`]:[]),
      ...(terminal?.modelTableInsulation?[`${condition}若末端均采用图中所列机型档，已量末端的 ${terminal.modelTableInsulation.thicknessMm} mm 保温合计 ${terminal.modelTableInsulation.meters} m。`]:[]),
      ...(terminal?.closedTipExtension?[`按 ${terminal.closedTipExtension.terminals} 个末端交点和全平面负荷复核，另量得端口侧每管 ${terminal.closedTipExtension.additionalRouteMeters} m。含各类已复核的末端接续，每侧合计 ${cadHvacTracedTerminalMeters(terminal)} m。`]:[]),
      ...(terminal?.junctionExtension?[`另按 ${terminal.junctionExtension.arcTerminals} 台末端弧线接续，端口侧每管增计 ${terminal.junctionExtension.additionalRouteMeters} m。`]:[]),
      ...(terminal?.alignedTerminals?[`复核 ${terminal.alignedTerminals.count} 台末端支路，每侧新增 ${terminal.alignedTerminals.additionalRouteMeters} m。`]:[]),
      ...(t.roofSupports?[`屋面 ${t.roofSupports.units.length} 个外机图块有 ${t.roofSupports.units.reduce((n,u)=>n+u.projections.length,0)} 处外伸轮廓落在条带内，逐脚锚栓和垫材明细待核。`]:[]),
      ...(t.roofSchematic?[`外机点位示意图 ${t.roofSchematic.title} 的 ${t.roofSchematic.branches.length} 条示意分支合计 ${t.roofSchematic.branchMeters} m，${t.roofConnections?`其中 ${t.roofConnections.rows.filter(r=>r.kind==="casing_projection").length} 条投影到壳，${t.roofConnections.rows.filter(r=>r.kind==="open_projection").length} 条与最近机壳有间隙。`:"供核对屋面布置。"}实际配管长度另核。`]:[]),
      ...priorities.map(p=>{
        const [label,unit]=p.family==="air_outlet"?["风口用途待核","处"]:p.family==="indoor_unit"?["室内机接管待核","台"]:
          p.issue==="conditional_feed_size"?["局部选径按表推算","处"]:["冷媒管段系统待核","段"];
        return `${label} ${p.count} ${unit}。例如 ${p.examples[0]?.floor??"图框待核"} ${p.examples[0]?.handle}，所需依据为${p.needed}。`;
      })].join("\n");
    const english=[t.englishPipes&&cadHvacEnglishPipeText(t.englishPipes),t.englishPlan&&cadHvacEnglishPlanText(t.englishPlan)].filter(Boolean);
    const note=english.length?[...english,evidenceText].join("\n").slice(0,CAD_COMPONENT_EVIDENCE_TEXT_LIMIT):evidenceText;
    return cadComponentReviewResponseSchema.parse({...pins,action:"issues",priorities,evidenceText:note,...window(unresolved,request.offset??0)});
  }
  const {family}=request,frames=new Map(t.pipePlanFrames?.views.map(v=>[v.frameHandle,v.caption]));
  if(t.roofSupports)frames.set(t.roofSupports.frame,"RF");
  if(t.roofSchematic)frames.set(t.roofSchematic.frame,"RF");
  if(t.verticalRisers){frames.set(t.verticalRisers.roof.frame,"RF");for(const v of t.verticalRisers.views)frames.set(v.frame,v.caption);}
  const ducts=family==="supply_duct"?cadHvacDuctMaterialPieces(t):undefined;
  if(ducts)for(const v of t.floorScenario?.views??[])frames.set(v.frame,v.caption);
  const legacySource=family==="roof_common"?(t.roofSchematic?[{handle:t.roofSchematic.commonPath.handle,frame:t.roofSchematic.frame}]:undefined):family==="supply_duct"?ducts?.map(p=>({handle:p.axes[0]!,frame:p.frame})):family==="roof_branch"?t.roofSchematic?.branches.map(b=>({handle:b.handle,frame:t.roofSchematic!.frame})):family==="refrigerant_riser"||family==="condensate_riser"?riserReferences(t,family):family==="outdoor_unit"?t.roofSupports?.units.map(u=>({handle:u.equipment,frame:t.roofSupports!.frame})):family==="refrigerant_pipe"?t.refrigerantSystems?.segments:family==="condensate_pipe"?t.condensateRoutes?.segments:
    family==="hydronic_pipe"?undefined:family==="air_outlet"?t.airOutlets?.rows.map(r=>({handle:r.outlet,frame:r.frame})):indoorReferences(t);
  const englishSource=englishSections.filter(section=>englishPipeFamily(section)===family);
  const source=englishSource.length?[...(legacySource??[]),...englishSource.map(section=>({handle:section.handle,frame:null}))]:legacySource;
  const all=(source??[]).map(r=>({family,handle:r.handle.toUpperCase(),frameHandle:r.frame,floor:frames.get(r.frame??"")??null}));
  if(new Set(all.map(r=>r.handle)).size!==all.length)return cadDenied("The pinned takeoff has ambiguous component handles.",409);
  const floor=request.floor?.toUpperCase(),rows=all.filter(r=>!floor||r.floor===floor||
    r.floor?.slice(0,-1).split("/").includes(floor.slice(0,-1)));
  if(request.action==="list"){
    return cadComponentReviewResponseSchema.parse({...pins,action:"list",family,coverage:source?"available":"source_evidence_unavailable",
      ...window(rows,request.offset??0)});
  }
  const handle=request.handle.toUpperCase(),duct=ducts?.find(p=>p.axes.includes(handle));
  const selected=rows.find(r=>r.handle===(duct?.axes[0]??handle));
  const component=selected&&{...selected,handle};
  if(!component)return cadDenied("This component is unavailable in the selected family, floor and drawing snapshot.",404);
  const refs=cadHvacMaterialReference(t);
  if(request.toFloor&&family!=="refrigerant_riser"&&family!=="condensate_riser")return cadDenied("Destination floors apply to vertical risers.",400);
  if(request.roofTopic&&family!=="outdoor_unit")return cadDenied("Roof piping and mounting topics apply to outdoor units.",400);
  const englishSection=englishSource.find(section=>section.handle===handle);
  const sourceFacts=englishSection&&englishPipes?englishPipeFacts(englishPipes,englishSection):
    readFacts(t,component,floor,request.toFloor?.toUpperCase(),request.roofTopic,duct);
  const allFacts=sourceFacts.map(f=>family!=="supply_duct"&&refs.length&&f.field.includes("insulation")?
    {...f,referenceSheetFrames:refs.map(s=>s.frame),text:("若本项目采用参照图 "+refs.map(cadHvacSheetLabel).join("、")+" 的保温做法，"+f.text).slice(0,500)}:f);
  const offset=request.offset??0;
  if(!Number.isSafeInteger(offset)||offset<0||offset>=allFacts.length)return cadDenied("Select an available fact offset for this component and snapshot.",400);
  const facts:CadComponentFact[]=[],lines=[`${component.floor??"图框待核"} · ${familyNames[family]} ${component.handle}`];
  const footer=`DWG SHA-256 ${t.sourceSha256}`;
  function pageNote(end:number){
    if(offset===0&&end===allFacts.length)return "";
    const more=end<allFacts.length?`。继续读取同一构件，offset ${end}`:"";
    return `本页依据 ${offset+1} 至 ${end}，共 ${allFacts.length} 条${more}。`;
  }
  for(const f of allFacts.slice(offset,offset+CAD_COMPONENT_FACT_PAGE_SIZE)){
    const line=`${f.text} 原图 ${f.evidenceHandles.slice(0,8).join(" / ")}${f.totalEvidenceHandles>8?` 等 ${f.totalEvidenceHandles} 个句柄`:""}`;
    const note=pageNote(offset+facts.length+1);
    if([...lines,line,note,footer].join("\n").length>CAD_COMPONENT_EVIDENCE_TEXT_LIMIT)break;
    lines.push(line);facts.push(f);
  }
  const end=offset+facts.length,note=pageNote(end);
  if(note)lines.push(note);
  const pagination=note?{offset,totalFacts:allFacts.length,nextOffset:end<allFacts.length?end:null}:{};
  lines.push(footer);
  const evidenceText=lines.join("\n");

  return cadComponentReviewResponseSchema.parse({...pins,action:"read",component,facts,evidenceText,...pagination});
}

export function projectCadTakeoffComponentReview(job:CadJobCheckpoint,bytes:Uint8Array,request:CadComponentReviewRequest){
  const t=projectCadInventorySituation(job,bytes).takeoff;
  if(!t||!job.result)return cadDenied("An HVAC component snapshot is required.",409);
  return readCadHvacComponent(t,job.result.sha256,request);
}
