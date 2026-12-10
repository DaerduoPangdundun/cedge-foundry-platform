import type {Workbook,Worksheet} from "exceljs";
import {cadHvacCapacityConnectionBasis,type cadHvacOpenCapacitySections} from "./quantities/cad_hvac_interbranch_materials.js";
import {cadHvacTerminalJunctionText} from "./quantities/cad_hvac_terminal_junctions.js";
import {terminalAlignmentText} from "./quantities/cad_hvac_terminal_route_alignment.js";
import {cadHvacCoincidentText,cadHvacFittingOverlapText} from "./quantities/cad_hvac_branch_sizing.js";
import {repeatedPlanText} from "./quantities/cad_hvac_repeated_plan_connections.js";
import type {CadHvacTakeoff} from "./quantities/cad_hvac_takeoff.js";

export function writeCadTakeoffCapacitySheet(book:Workbook,t:CadHvacTakeoff,routes:ReturnType<typeof cadHvacOpenCapacitySections>,
  head:(s:Worksheet,r:number,labels:string[])=>void,title:(s:Worksheet,r:number,last:number,label:string)=>void){
  const frames=new Map(t.pipePlanFrames?.views.map(v=>[v.frameHandle,v.caption])),copies=new Map(t.floorScenario?.views.map(v=>[v.frame,v.floors.length]));
  const ports=t.branchSizing?.portRuns;
  if(ports?.length){
    const sheet=book.addWorksheet("分歧件至断点",{views:[{state:"frozen",xSplit:3,ySplit:4}]});
    [14,18,14,18,19,19,19,20,21,36,24,16,20].forEach((width,i)=>sheet.getColumn(i+1).width=width);
    title(sheet,1,13,"分歧件端口至首个待核接点 · 原图实测");
    title(sheet,2,13,"端口合计可跨多行，汇总时使用区间列。每段长度均取自端口外的可见管线，图面留白另行核对。");
    title(sheet,3,13,`原图 SHA-256  ${t.sourceSha256}`);
    head(sheet,4,["图框","分歧件","端口","原图管线","从里程 m","至里程 m","区间 m","端口合计 m","停止原因","断点处图元","沿途标记","楼层倍数","展开区间 m"]);
    const stops={open_end:"原图管端",ambiguous_junction:"多向交点",system_boundary:"系统边界"};
    for(const r of ports)for(const p of r.spans){
      const repeat=copies.get(r.frame);
      const row=sheet.addRow([frames.get(r.frame),r.from,r.port===0?"入口":"出口 "+r.port,p.route,p.fromMeters,p.toMeters,p.meters,r.meters,
        stops[r.stop],r.stopHandles.join(" / "),r.marks.join(" / ")||null,repeat,repeat?Number((p.meters*repeat).toFixed(9)):null]);
      for(const i of [5,6,7,8,13])row.getCell(i).numFmt="#,##0.000000";
    }
    sheet.autoFilter=`A4:M${sheet.rowCount}`;
  }
  if(!routes.length)return;
  const sheet=book.addWorksheet("入口与负荷下限",{views:[{state:"frozen",xSplit:2,ySplit:5}]});
  const hasJunctions=routes.some(r=>r.junctions.length||r.alignments.length),hasCrossings=routes.some(r=>r.crossings.length),hasOverlaps=routes.some(r=>r.overlaps.length);
  const hasPairs=routes.some(r=>r.coincidences.length),hasPlans=routes.some(r=>r.plans.length),showPlans=hasPlans||hasPairs,showOverlaps=hasOverlaps||showPlans;
  const showCrossings=hasCrossings||hasJunctions||showOverlaps,showJunctions=hasJunctions||showOverlaps;
  [14,24,31,24,18,19,19,18,19,20,17,17,19,19,38,41,44,35,17,20,...(showCrossings?[50]:[]),...(showJunctions?[76]:[]),...(showOverlaps?[68]:[]),...(showPlans?[82]:[]),...(hasPairs?[85]:[])].forEach((width,i)=>sheet.getColumn(i+1).width=width);
  title(sheet,1,14,"楼层入口、分歧间支路及分歧件入口 · 下游容量与配管材料");
  title(sheet,2,14,"容量下限只累加从下游分歧件出口追到的独立室内机。其余出口待核时，逐档核对所有仍可能的容量档。");
  title(sheet,3,14,"外径或保温厚度在所有适用档均相同即可确定该侧材料。里程从原图管线起点量起，每个图框计一次。");
  title(sheet,4,14,`容量表 ${t.pipeSizing?.tables[0]?.placementHandles.join(" / ")??"待核"}。图中紫铜管及保温依据 ${[t.branchSizing?.materialNotes?.copperNote,...(t.branchSizing?.materialNotes?.insulation?.handles??[])].filter(Boolean).join(" / ")}。`);
  head(sheet,5,["图框","路由范围","入口编号文字／起点分歧件","终点分歧件／断点管线","原图管段","从里程 m","至里程 m","区间长度 m","已追到容量 kW","容量口径",
    "气管外径 mm","液管外径 mm","气管保温厚 mm","液管保温厚 mm","适用容量表行","室内机句柄","容量文字句柄","入口圆／沿途标记","共用楼层倍数","展开区间 m",...(showCrossings?["跨线两侧管线／横穿冷凝水管／间距"]:[]),...(showJunctions?["末端接点与同图对照"]:[]),...(showOverlaps?["重叠管件端口及原线"]:[]),...(showPlans?["同图其他平面接管对照"]:[]),...(hasPairs?["端口间共线原管与计量里程"]:[])]);
  sheet.getRow(5).eachCell(cell=>{cell.alignment={...cell.alignment,vertical:"middle",wrapText:true};});
  sheet.getRow(5).height=32;
  for(const r of routes)for(const p of r.spans){
    const repeat=copies.get(r.frame);
    const scope={inlet:"入口至首个分歧件",branch:"分歧间",port_inlet:"分歧件入口至断点",port_outlet:"跨线前的分歧件出口段",plan_outlet:"平面对照的分歧件出口段"};
    const kind=r.complete?"已追通全量":"下限",proof=r.crossings.map(c=>`${c.outletPipe} / ${c.inletPipe} / ${c.crossingPipe} · ${c.gapMm} mm`).join("\n");
    const row=sheet.addRow([frames.get(r.frame),scope[r.kind],r.from,r.to,p.route,p.fromMeters,p.toMeters,p.meters,r.minimumKw,
      cadHvacCapacityConnectionBasis(r)?cadHvacCapacityConnectionBasis(r)+(r.complete?"推定全量":"推定下限"):kind,r.gas.diameterMm,r.liquid.diameterMm,r.gas.insulationMm,r.liquid.insulationMm,r.rules.map(rule=>rule.condition).join(" / "),
      r.units.map(u=>u.equipment).join(" / "),r.units.map(u=>u.label).join(" / "),[...r.circles,...r.marks].join(" / ")||null,repeat,repeat?Number((p.meters*repeat).toFixed(9)):null,
      ...(showCrossings?[proof||null]:[]),...(showJunctions?[[...r.junctions.map(j=>`${j.equipment} / ${j.from} 出口 ${j.outlet}。${cadHvacTerminalJunctionText(j)}`),...r.alignments.map(terminalAlignmentText)].join("\n")||null]:[]),
      ...(showOverlaps?[r.overlaps.map(cadHvacFittingOverlapText).join("\n")||null]:[]),
      ...(showPlans?[r.plans.map(repeatedPlanText).join("\n")||null]:[]),...(hasPairs?[r.coincidences.map(cadHvacCoincidentText).join("\n")||null]:[])]);
    row.alignment={vertical:"middle"};
    for(const c of [6,7,8,20])row.getCell(c).numFmt="#,##0.000000";
    for(const c of [15,16,17,18,...(showCrossings?[21]:[]),...(showJunctions?[22]:[]),...(showOverlaps?[23]:[]),...(showPlans?[24]:[]),...(hasPairs?[25]:[])])row.getCell(c).alignment={wrapText:true,vertical:"middle"};
    row.height=Math.max(32,Math.ceil(r.units.length/6)*16,r.junctions.length*34,r.overlaps.reduce((height,c)=>height+(c.outletComparison?134:52),0),r.plans.length*64,r.coincidences.length*68,r.junctions.length*34+r.alignments.length*62);
  }
  sheet.autoFilter=`A5:${hasPairs?"Y":hasPlans?"X":hasOverlaps?"W":hasJunctions?"V":hasCrossings?"U":"T"}${sheet.rowCount}`;
}
