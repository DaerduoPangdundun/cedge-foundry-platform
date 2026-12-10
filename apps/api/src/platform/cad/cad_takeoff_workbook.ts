import type {CadSourcePin} from "./cad_contract.js";
import type {Worksheet} from "exceljs";
import {cadHvacDrawingPositions,cadHvacPipeSummary,type CadHvacTakeoff} from "./quantities/cad_hvac_takeoff.js";
import type {CadDrawingMeasurementReport} from "./cad_quantity_inventory.js";
import {CAD_TAKEOFF_MAX_BYTES,type CadTakeoffSummary} from "./cad_takeoff_delivery_contract.js";
import {reviewCadDuctSupplement} from "./quantities/cad_hvac_duct_review.js";
import {cadHvacMarkedCircuits} from "./quantities/cad_hvac_plan_coordination.js";
import {cadHvacFloorSummary} from "./quantities/cad_hvac_floor_scenario.js";
import {cadHvacBranchSections,cadHvacBranchSummary,cadHvacCoincidentConnection,cadHvacCoincidentText,cadHvacFittingOverlapText,cadHvacSizedSections} from "./quantities/cad_hvac_branch_sizing.js";
import {cadHvacTerminalRuns} from "./quantities/cad_hvac_terminal_materials.js";
import {cadHvacDuctInsulationSummary} from "./quantities/cad_hvac_duct_materials.js";
import {cadHvacRoofRouteSummary} from "./quantities/cad_hvac_roof_common_route.js";
import {writeCadTakeoffRoofRouteSheet} from "./cad_takeoff_roof_route_sheet.js";
import {writeCadTakeoffDuctMaterials} from "./cad_takeoff_duct_material_sheet.js";
import {writeCadTakeoffTerminalSheet} from "./cad_takeoff_terminal_sheet.js";
import {cadHvacCapacityConnectionBasis,cadHvacOpenCapacitySections} from "./quantities/cad_hvac_interbranch_materials.js";
import {cadHvacTerminalJunctionText} from "./quantities/cad_hvac_terminal_junctions.js";
import {terminalAlignmentText} from "./quantities/cad_hvac_terminal_route_alignment.js";
import {repeatedPlanText} from "./quantities/cad_hvac_repeated_plan_connections.js";

import {writeCadDrainPlanSheet,writeCadDrainSizeSheet} from "./cad_takeoff_drain_plan_sheet.js";
import {cadHvacDrainSchedule} from "./quantities/cad_hvac_drain_schedule.js";
import {cadHvacDrainConnectionScenario} from "./quantities/cad_hvac_drain_connections_scenario.js";
import {writeCadHvacRiserSheet} from "./cad_takeoff_riser_sheet.js";
import {writeCadTakeoffCapacitySheet} from "./cad_takeoff_capacity_sheet.js";
import {cadHvacRoofBranchTotals} from "./quantities/cad_hvac_roof_branch_connections.js";
import {cadHvacRefrigerantCapacityEnvelope,cadHvacUnassignedCopperSizeReason} from "./quantities/cad_hvac_refrigerant_capacity_envelope.js";
import {cadHvacEnglishPlanSummary} from "./quantities/cad_hvac_english_plan.js";
import {writeCadTakeoffEnglishPlanSheet} from "./cad_takeoff_english_plan_sheet.js";
import {cadHvacEnglishPipeSource,englishPipeNames,summarizeCadHvacEnglishPipeDiameters} from "./quantities/cad_hvac_english_pipes.js";

const text=(value:string)=>value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu,"").slice(0,512);

export async function createCadTakeoffWorkbook(source:CadSourcePin,result:{hvac:CadHvacTakeoff}|CadDrawingMeasurementReport){
  const ExcelJS=(await import("exceljs")).default;
  const workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet("算量结果",{views:[{state:"frozen",ySplit:5}]});
  workbook.creator="Cedge";
  workbook.created=new Date(0);
  const hvac="hvac" in result?result.hvac:undefined;
  const capacityEnvelope=hvac&&cadHvacRefrigerantCapacityEnvelope(hvac);
  const drainSchedule=hvac&&cadHvacDrainSchedule(hvac);
  const openSections=hvac?cadHvacOpenCapacitySections(hvac):[];
  const supplement=hvac?reviewCadDuctSupplement(hvac):undefined;
  const rows="rows" in result?result.rows:result.hvac.rows;
  const blocks="blocks" in result&&result.blocks.rows.length?result.blocks:undefined;
  const summary:CadTakeoffSummary={profile:hvac?"hvac_inventory":"drawing_measurements",lineCount:rows.length,
    quantifiedLineCount:rows.filter(row=>row.quantity!==null).length,status:"review_required",settlementAmount:null};
  const positions=hvac?cadHvacDrawingPositions(hvac):undefined;
  if(positions)summary.drawingPositions=positions;
  const pipes=hvac?cadHvacPipeSummary(hvac):undefined;
  if(pipes)summary.pipes=pipes;
  const roofRoute=hvac&&cadHvacRoofRouteSummary(hvac);
  if(roofRoute)summary.roofRoute=roofRoute;
  if(hvac?.floorScenario)summary.floorScenario=cadHvacFloorSummary(hvac.floorScenario);
  if(hvac?.englishPlan)summary.englishPlan=cadHvacEnglishPlanSummary(hvac.englishPlan);
  if(hvac?.ductSurface){
    const insulationScenario=cadHvacDuctInsulationSummary(hvac);
    const centerline=hvac.rows.find(row=>row.id==="duct:centerline")?.quantity;
    if(centerline)summary.ducts={centerlineMeters:Number(centerline),surfaceSquareMeters:Number(hvac.ductSurface.areaSquareMeters)+(hvac.ductFittings?.areaSquareMeters??0),
      ...(insulationScenario?{insulationScenario}:{}),...(supplement?{supplement}:{})};
  }
  const head=(target:Worksheet,number:number,values:string[])=>{
    const row=target.getRow(number);row.values=values;row.height=24;
    row.eachCell(cell=>{cell.font={color:{argb:"FFFFFFFF"},bold:true};cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF174375"}};});
  };
  const title=(target:Worksheet,row:number,last:number,value:string)=>{
    target.mergeCells(row,1,row,last);
    target.getCell(row,1).value=text(value);
    target.getRow(row).height=22;
  };
  [8,25,38,16,12,14,14,14,15,54].forEach((width,i)=>sheet.getColumn(i+1).width=width);
  const hasLayerCandidates=hvac?.rows.some(row=>row.basis==="source_layer_candidate");
  title(sheet,1,10,hasLayerCandidates?"暖通算量 · 图层候选与待核项":hvac?"暖通算量 · 物料清单":"CAD 算量 · 图面量测汇总");
  title(sheet,2,10,`原图  ${source.fileName}`);
  title(sheet,3,10,blocks?"按名称统计的图块数量见「图块清单」。安装核定量和合同单价待填写。":"图面量已汇总。安装核定量和合同单价待填写。");
  title(sheet,4,10,summary.ducts?`送风中心线 ${summary.ducts.centerlineMeters.toFixed(3)} m · 已复核展开面积 ${summary.ducts.surfaceSquareMeters.toFixed(3)} m²`:`${summary.lineCount} 项 · ${summary.quantifiedLineCount} 项有图面数量`);
  const scope=hvac?.sheetScope;
  if(scope)sheet.getCell("A3").value="图签复核见「说明适用范围」。参照图材料需确认本项目采用后计入。";
  const scenario=hvac?.floorScenario;
  if(hvac?.rows.some(r=>r.quantity===null&&r.conditionalDrawingMeters!==undefined))sheet.getColumn(4).width=26;
  const located=hvac?.rows.some(r=>r.locatedDrawingCount!==undefined),locatedColumn=11+Number(!!scenario);
  if(located)sheet.getColumn(locatedColumn).width=23;
  const referenceColumn=locatedColumn+Number(!!located);
  if(scope){sheet.getColumn(referenceColumn).width=30;sheet.getColumn(referenceColumn+1).width=34;}
  const localCopper=new Map(scenario?.localCopper?.map(row=>[`pipe:copper:${row.diameterMm}`,row]));
  const localFloorColumn=referenceColumn+(scope?2:0);
  if(localCopper.size)sheet.getColumn(localFloorColumn).width=29;
  const byFloor=new Map(scenario?.specifications?.map(s=>[s.rowId,s.projectedQuantity]));
  if(scenario&&hvac){
    for(const [rowId,metric,basis] of [
      ["pipe:refrigerant","refrigerantMeters","visible_drawing_length"],["pipe:condensate","condensateMeters","source_pipe_route_length"],
      ["note:drain-insulation","condensateMeters","source_insulation_covered_length"],["duct:centerline","ductMeters","visible_drawing_length"],
      ["pipe:fittings","refrigerantFittings","source_pipe_fitting_positions"],
    ] as const){
      const row=hvac.rows.find(r=>r.id===rowId);
      if(row?.basis===basis&&row.quantity!==null&&Math.abs(Number(row.quantity)-scenario.drawn[metric])<1e-5)byFloor.set(rowId,scenario.projected[metric]);
    }
    sheet.getColumn(11).width=25;
  }
  head(sheet,5,["序号","物料／图层","规格／量测类型","图面量","图面单位","核定单位","核定量","合同单价","合价","口径与复核",
    ...(scenario?["按标注楼层展开（设计量）"]:[]),...(located?[hvac?.returnCoordination?"已定位图面数（件／处）":"已定位图面件数"]:[]),...(scope?["若采用参照图的测算 m","材料做法来源（采用待核）"]:[]),
    ...(localCopper.size?["按楼层展开的局部冷媒管长 m"]:[])]);
  for(const [index,item] of rows.entries()){
    const drainItem="id" in item&&item.id==="pipe:condensate"&&drainSchedule;
    const hvacRow=hvac?.rows[index];
    const copperSize=hvacRow?.quantity===null&&hvacRow.conditionalDrawingMeters===undefined&&/^pipe:copper:(\d+(?:\.\d+)?)$/u.exec(hvacRow.id);
    const copperReason=hvac&&copperSize?
      cadHvacUnassignedCopperSizeReason(hvac,Number(copperSize[1]),hvacRow?.referenceSheetFrames,capacityEnvelope):undefined;
    const detail=drainItem&&drainItem.expanded?(drainItem.complete?"":"已追通部分，")+"按图示 "+drainItem.floorCount+" 层，原图直管 "+drainItem.expanded.drawn.toFixed(2)+" m，断口净补 "+drainItem.expanded.gap.toFixed(2)+" m，接续水平长 "+drainItem.expanded.total.toFixed(2)+" m。分项见「冷凝水分径」。 "+item.detail:copperReason??item.detail;
    const estimate=item.quantity===null&&"conditionalDrawingMeters" in item&&typeof item.conditionalDrawingMeters==="number"?item.conditionalDrawingMeters:null;
    const row=sheet.addRow([index+1,text(item.name),text(item.specification),item.quantity===null?estimate:Number(item.quantity),text(item.unit),null,null,null,null,text(detail)]);
    if(located&&"locatedDrawingCount" in item&&typeof item.locatedDrawingCount==="number")row.getCell(locatedColumn).value=item.locatedDrawingCount;
    if(scope&&"referenceScenarioMeters" in item&&typeof item.referenceScenarioMeters==="number"){
      row.getCell(referenceColumn).value=item.referenceScenarioMeters;row.getCell(referenceColumn).numFmt="#,##0.000000";
    }
    if(scope&&"referenceSheetFrames" in item&&Array.isArray(item.referenceSheetFrames)){
      const sheets=item.referenceSheetFrames;
      row.getCell(referenceColumn+1).value=scope.referenceSheets.filter(s=>sheets.includes(s.frame)).map(s=>s.project.value+" "+s.number.value).join("、");
    }
    const projected="id" in item&&typeof item.id==="string"?byFloor.get(item.id):undefined;
    const copper="id" in item&&typeof item.id==="string"?localCopper.get(item.id):undefined;
    if(copper){row.getCell(localFloorColumn).value=copper.projectedMeters;row.getCell(localFloorColumn).numFmt="#,##0.000000";}
    const numericFormat=hvac?["m","m²","m³","kg"].includes(item.unit)?"#,##0.000":"#,##0":"#,##0.###";
    if(projected!==undefined){row.getCell(11).value=projected;row.getCell(11).numFmt=numericFormat;}
    row.alignment={vertical:"middle",wrapText:true};
    const availableWidth=(sheet.getColumn(10).width??54)-4;
    const detailLines=text(detail).split(/\r?\n/u).reduce((lines,line)=>{
      const displayWidth=line.replace(/[^\x00-\x7F]/gu,"  ").length;
      return lines+Math.max(1,Math.ceil(displayWidth/availableWidth));
    },0);
    row.height=Math.max(28,16*detailLines+4);
    row.getCell(4).numFmt=estimate===null?numericFormat:'#,##0.000000"（推算）"';
    const reference=("referenceScenarioMeters" in item&&item.referenceScenarioMeters!==undefined)||"basis" in item&&(item.basis==="visible_drawing_length"||item.basis==="source_pipe_route_length"||item.basis==="source_layer_candidate"||
      item.basis==="source_duct_flange_positions"||item.basis==="source_pipe_fitting_positions"||item.basis==="source_insulation_covered_length"||
      item.basis==="source_annotated_tie_in"||item.basis==="drawing_detail_symbol_count"||item.basis==="source_plan_component");
    if(hvac&&!reference&&item.unit!=="条标注")row.getCell(9).value={formula:`IF(AND(LEN(TRIM(F${row.number}))>0,COUNT(G${row.number}:H${row.number})=2),ROUND(G${row.number}*H${row.number},2),"")`,result:""};
  }
  for(const note of ("notes" in result?result.notes:["型号与安装数量按设备表、系统图及合同复核。原图证据句柄用于定位。"])){title(sheet,sheet.rowCount+2,10,note);}
  title(sheet,sheet.rowCount+1,10,`原图 SHA-256  ${source.sourceSha256}`);

  if(blocks){
    const header=blocks.omittedRows?4:3;
    const detail=workbook.addWorksheet("图块清单",{views:[{state:"frozen",ySplit:header,showGridLines:false}]});
    [44,19,22,22].forEach((width,i)=>detail.getColumn(i+1).width=width);
    title(detail,1,4,"模型空间图块清单");
    title(detail,2,4,"直接放置的图块按原图块名跨图层汇总，阵列按实例计数。");
    if(blocks.omittedRows)title(detail,3,4,`清单已达汇总上限，另有 ${blocks.omittedRows} 条插入记录待查。`);
    head(detail,header,["原图块名","图块数量（个）","已计数插入记录","待复核插入记录"]);
    for(const item of blocks.rows){
      const row=detail.addRow([text(item.name),item.quantity===null?null:Number(item.quantity),item.known,item.unresolved]);
      row.alignment={vertical:"middle",wrapText:true};row.height=24;
      row.getCell(2).numFmt="#,##0";
    }
    detail.autoFilter=`A${header}:D${detail.rowCount}`;
  }

  const names={elbow:"弯头",unlabeled_straight:"无标注直段",reducing_tee:"异径三通"};
  if(supplement?.firstPassUnmatchedMeters){
    title(sheet,sheet.rowCount+2,10,`送风管补算：首轮未覆盖 ${supplement.firstPassUnmatchedMeters.toFixed(3)} m，原图确认 ${supplement.confirmedMeters.toFixed(3)} m，待核 ${supplement.unresolvedMeters.toFixed(3)} m。`);
    head(sheet,sheet.rowCount+1,["","补算构件","件数","中心线 m","展开 m²"]);
    for(const group of supplement.groups.filter(group=>group.pieces)){
      const row=sheet.addRow([null,names[group.kind],group.pieces,group.centerlineMeters,group.surfaceSquareMeters]);
      row.height=22;for(const index of [4,5])row.getCell(index).numFmt="#,##0.000";
    }
    const row=sheet.addRow([null,"补算合计",supplement.pieceCount,supplement.confirmedMeters,supplement.confirmedSurfaceSquareMeters]);
    row.height=22;row.font={bold:true};for(const index of [4,5])row.getCell(index).numFmt="#,##0.000";
  }
  if(hvac?.ductSurface){
    const proof=workbook.addWorksheet("风管逐件复核",{views:[{state:"frozen",ySplit:1}]});
    [19,32,12,14,15,15,15,24,39,25].forEach((width,i)=>proof.getColumn(i+1).width=width);
    head(proof,1,["构件","截面／管口","高度 mm","中心线 m","单面投影 m²","侧壁长 m","展开 m²","中心线句柄","轮廓／端口句柄","规格依据句柄"]);
    const add=(values:(string|number|null)[],area:number)=>{
      const row=proof.addRow(values);row.alignment={vertical:"middle",wrapText:true};row.height=36;
      row.getCell(7).value={formula:`2*E${row.number}+F${row.number}*C${row.number}/1000`,result:area};
      for(const index of [4,5,6,7])row.getCell(index).numFmt="#,##0.000";
    };
    for(const item of hvac.ductFittings?.pieces??[])add([names[item.kind],item.widthsMm.map(width=>`${width}×${item.heightMm}`).join(" / "),item.heightMm,
      item.lengthMeters,item.faceAreaSquareMeters,item.wallRunMeters,null,item.centerlineHandles.join(" / "),[...item.wallHandles,...item.openingHandles].join(" / "),item.adjacentHandles.join(" / ")],item.areaSquareMeters);
    for(const item of hvac.ductSurface.segments){
      const length=Number(item.lengthMeters);
      add(["原标注直管",`${item.widthMm}×${item.heightMm}`,item.heightMm,length,item.widthMm*length/1000,2*length,null,item.centerlineHandle,
        item.outlineHandles.join(" / "),item.annotationHandles.join(" / ")],Number(item.areaSquareMeters));
    }
  }
  if(hvac?.ductFlanges){
    const proof=workbook.addWorksheet("法兰位置证据",{views:[{state:"frozen",ySplit:3}]});
    [22,22,22,22].forEach((width,index)=>proof.getColumn(index+1).width=width);
    title(proof,1,4,"模型空间：法兰线与端口一一对应，不等同采购套数");
    title(proof,2,4,`原图 SHA-256  ${source.sourceSha256}`);
    head(proof,3,["风管宽 mm","风管高 mm","法兰线句柄","端口线句柄"]);
    for(const item of hvac.ductFlanges.pieces)proof.addRow([item.widthMm,item.heightMm,item.flangeHandle,item.openingHandle]);
    proof.autoFilter=`A3:D${proof.rowCount}`;
  }
  if(hvac?.pipeFittings){
    const proof=workbook.addWorksheet("冷媒配件证据",{views:[{state:"frozen",ySplit:3}]});
    [22,22,22,22].forEach((width,index)=>proof.getColumn(index+1).width=width);
    title(proof,1,4,"模型空间：三条配件图元归并为一处，不等同采购件数");
    title(proof,2,4,`原图 SHA-256  ${source.sourceSha256}`);
    head(proof,3,["渐宽线句柄","配件线句柄 A","配件线句柄 B","相接管线句柄"]);
    for(const item of hvac.pipeFittings.pieces)proof.addRow([...item.symbolHandles,item.connectedPipeHandle]);
    proof.autoFilter=`A3:D${proof.rowCount}`;
  }
  if(hvac?.pipePlanFrames){
    const proof=workbook.addWorksheet("管线分图框",{views:[{state:"frozen",ySplit:4}]});
    [14,16,16,14,18,17,19,30,30,20].forEach((width,index)=>proof.getColumn(index+1).width=width);
    title(proof,1,10,"管线分图框 · 模型空间图示长度");
    title(proof,2,10,"共用图框各计一次。冷凝水图元包含绘图符号，可计管段长度另列。");
    title(proof,3,10,`原图 SHA-256  ${source.sourceSha256}`);
    head(proof,4,["图框标注","图框句柄","标注句柄","冷媒段数","冷媒 m","冷凝水图元数","冷凝水图元 m","冷媒段句柄","冷凝水图元句柄","冷凝水路由 m"]);
    const measured=new Map<string|null,number>();
    for(const part of hvac.condensateRoutes?.segments??[])if(part.role==="straight"||part.role==="connected_arc")
      measured.set(part.frame,(measured.get(part.frame)??0)+Number(part.meters));
    const add=(caption:string,frame:string|null,label:string|null,quantities:typeof hvac.pipePlanFrames.unassigned)=>{
      const {refrigerant,condensate}=quantities;
      const row=proof.addRow([caption,frame,label,refrigerant.handles.length,Number(refrigerant.meters),
        condensate.handles.length,Number(condensate.meters),refrigerant.handles.join(" / "),condensate.handles.join(" / "),
        hvac.condensateRoutes?(measured.get(frame)??0):null]);
      row.getCell(5).numFmt="#,##0.000";
      row.getCell(7).numFmt="#,##0.000";
      row.getCell(10).numFmt="#,##0.000";
    };
    for(const view of hvac.pipePlanFrames.views)add(view.caption,view.frameHandle,view.labelHandle,view);
    add("未唯一落框",null,null,hvac.pipePlanFrames.unassigned);
    proof.autoFilter=`A4:J${proof.rowCount}`;
  }
  if(hvac?.refrigerantSystems&&hvac.pipePlanFrames){
    const network=hvac.refrigerantSystems;
    const proof=workbook.addWorksheet("冷媒分系统",{views:[{state:"frozen",ySplit:4}]});
    const endpointGroups=network.terminalConnections?.groups??[],junctions=new Map(hvac.branchSizing?.terminalJunctions?.map(j=>[j.equipment,j]));
    const aligned=new Map(hvac.branchSizing?.terminalRouteLinks?.map(r=>[r.equipment,r]));
    const terminalOwners=new Map(endpointGroups.flatMap(g=>g.routeHandles.map(h=>[h,g] as const)));
    const labelsByHandle=new Map(network.systems.map(s=>[s.anchor.label,s.identifier]));
    const plans=network.repeatedPlans?.groups??[],showEnds=!!(endpointGroups.length||plans.length);
    const planOwners=new Map(plans.flatMap(g=>g.routeHandles.map(h=>[h,g] as const)));
    const planLinks=new Map(hvac.branchSizing?.repeatedPlanLinks?.map(p=>[p.outletPipe,p]));
    [23,14,16,19,18,17,22,15,17,17,17,17,38,...(showEnds?[18,21,70]:[]),...(plans.length?[20,21,80]:[])].forEach((width,i)=>proof.getColumn(i+1).width=width);
    title(proof,1,13,"冷媒管图示长度 · 按系统编号引线和管网连接归属");
    title(proof,2,13,"共用图框各计一次。跨线推定列只计原图已有管段，断口留白长度另行核实。");
    title(proof,3,13,`原图 SHA-256  ${source.sourceSha256}`);
    head(proof,4,["原图系统编号","图框","直接连通段数","直接连通 m","分支符号数","连接标记数","相接圆句柄","起始管段","引线及横线","系统文字","跨线推定段数","跨线推定 m","断口两端 / 横穿冷凝水管",...(showEnds?["末端接点推定段数","末端接点推定 m","末端设备 / 计入管线"]:[]),
      ...(plans.length?["平面对照推定段数","平面对照推定 m","断口与对照图框原线"]:[])]);
    const crossingGroups=network.crossings?.groups??[];
    const inferredOwners=new Map(crossingGroups.flatMap(g=>g.routeHandles.map(h=>[h,g] as const)));
    const crossingProof=(g:typeof crossingGroups[number])=>g.breaks.map(b=>`${b.pipeA}—${b.pipeB} / ${b.crossingPipe} (${b.gapMm} mm)`).join("，");
    for(const item of network.systems){
      const group=crossingGroups.find(g=>g.frame===item.frame&&g.label===item.anchor.label);
      const ends=endpointGroups.filter(g=>g.frame===item.frame&&g.label===item.anchor.label);
      const copies=plans.filter(g=>g.frame===item.frame&&g.label===item.anchor.label);
      const row=proof.addRow([item.identifier,item.caption,item.routeHandles.length,Number(item.meters),item.fittingHandles.length,
        item.connectionMarks.length,item.anchor.circles.join(" / "),item.anchor.route,[item.anchor.leader,item.anchor.baseline].join(" / "),item.anchor.label,
        group?.routeHandles.length??0,Number(group?.meters??0),group?crossingProof(group):null,...(showEnds?[ends.reduce((n,e)=>n+e.routeHandles.length,0),
          Number(ends.reduce((n,e)=>n+Number(e.meters),0).toFixed(9)),ends.map(e=>e.equipment+" / "+e.routeHandles.join(" / ")).join("，")||null]:[]),
        ...(plans.length?[copies.reduce((n,g)=>n+g.routeHandles.length,0),Number(copies.reduce((n,g)=>n+Number(g.meters),0).toFixed(9)),
          copies.flatMap(g=>{const c=planLinks.get(g.outletPipe);return c?[repeatedPlanText(c)]:[];}).join("\n")||null]:[])]);
      if(copies.length){row.getCell(18).numFmt="#,##0.000000";row.getCell(19).alignment={wrapText:true,vertical:"middle"};row.height=Math.max(48,copies.length*48);}
      if(ends.length)row.getCell(15).numFmt="#,##0.000000";
      row.getCell(4).numFmt="#,##0.000";
      row.getCell(12).numFmt="#,##0.000";
    }
    proof.autoFilter=`A4:${plans.length?"S":showEnds?"P":"M"}${proof.rowCount}`;
    title(proof,proof.rowCount+1,13,`连通归属待核共 ${network.unassigned.routeHandles.length} 段，${Number(network.unassigned.meters).toFixed(3)} m。管段可在「冷媒管段」筛选。`);
    const detail=workbook.addWorksheet("冷媒管段",{views:[{state:"frozen",ySplit:3}]});
    const insideByRoute=new Map<string,number>();
    for(const u of hvac.terminalContacts?.rows??[]){
      const p=u.contact;
      if(p?.penetration)insideByRoute.set(p.route,(insideByRoute.get(p.route)??0)+p.penetration.insideMeters);
    }
    const measuredLinks=hvac.branchSizing?.measuredLinks,openNetwork=hvac.branchSizing?.openNetwork,showInside=!!hvac.branchSizing&&insideByRoute.size>0;
    const ports=hvac.branchSizing?.portRuns;
    const coincidences=(measuredLinks??[]).flatMap(l=>cadHvacCoincidentConnection(l)??[]);
    const width=(openNetwork?14:measuredLinks?13:hvac.branchSizing?12:9)+Number(showInside)+Number(!!ports?.length)+Number(!!coincidences.length);
    const coords=network.coordinateSource,coordinateColumns=coords?["起点 X","起点 Y","起点 Z","终点 X","终点 Y","终点 Z","米／图纸单位","端点复算 m","绝对差 mm"]:[];
    const widths=[...[15,25,20,20,41,20,18,20,38,22,24,25,26,28,25,26,76].slice(0,width),...coordinateColumns.map(()=>19)];
    widths.forEach((w,i)=>detail.getColumn(i+1).width=w);
    title(detail,1,width,"冷媒管段明细 · 每个原图管段计一次");
    title(detail,2,width,`原图 SHA-256  ${source.sourceSha256}`);
    if(coords){
      detail.mergeCells(1,width+1,1,widths.length);detail.getCell(1,width+1).value="原图模型坐标 · 按两端 XYZ 复算三维直线长度";
      detail.mergeCells(2,width+1,2,widths.length);
      detail.getCell(2,width+1).value=`线几何 ${coords.geometrySnapshotId} · 长度台账 ${coords.ledgerSnapshotId}`;
    }
    head(detail,3,["图框","原图系统编号","管段句柄","图示长度 m","气液管径","相接圆句柄","系统文字句柄","系统归属依据",plans.length?"管段接续及对照依据":endpointGroups.length?"断口或末端接点依据":"断口两端 / 横穿冷凝水管",
      ...(hvac.branchSizing?["连续支路按表选径 m","已量末端、机型待核 m","其余图示路径待核 m"]:[]),...(measuredLinks||openNetwork?["另量分歧间区间 m"]:[]),
      ...(openNetwork?["另量楼层入口 m"]:[]),...(showInside?["机壳内原图线 m"]:[]),...(ports?.length?["分歧件端口至断点 m"]:[]),...(coincidences.length?["同位原线计量依据"]:[]),...coordinateColumns]);
    const owners=new Map(network.systems.flatMap(s=>s.routeHandles.map(h=>[h,s] as const)));
    const frames=new Map(hvac.pipePlanFrames.views.map(v=>[v.frameHandle,v.caption]));
    const sizes=new Map<string,{value:string;meters:number}[]>();
    const terminalLength=new Map<string,number>();
    const betweenFittings=new Map<string,number>();
    const inletLength=new Map<string,number>(),singleSide=new Map<string,string[]>(),completeOpenLength=new Map<string,number>(),portLength=new Map<string,number>();
    for(const r of ports??[])for(const p of r.spans)portLength.set(p.route,(portLength.get(p.route)??0)+p.meters);
    for(const r of openSections)for(const p of r.spans){
      if(r.gas.diameterMm&&r.liquid.diameterMm)completeOpenLength.set(p.route,(completeOpenLength.get(p.route)??0)+p.meters);
      if(r.kind==="inlet")inletLength.set(p.route,(inletLength.get(p.route)??0)+p.meters);
      const sizes=[["气",r.gas.diameterMm],["液",r.liquid.diameterMm]].flatMap(([name,mm])=>mm?[`${name} Φ${mm}`]:[]);
      if(sizes.length){const list=singleSide.get(p.route)??[];
        const method=cadHvacCapacityConnectionBasis(r),basis=method==="跨线"?"按跨线断口追踪下游容量":method?`按${method}追踪下游容量`:"适用容量档一致";
        list.push(`${sizes.join(" / ")}，${basis}（${p.fromMeters.toFixed(3)} 至 ${p.toMeters.toFixed(3)} m）`);singleSide.set(p.route,list);}
    }
    for(const link of measuredLinks??[])for(const p of link.spans)betweenFittings.set(p.route,(betweenFittings.get(p.route)??0)+p.meters);
    for(const s of cadHvacTerminalRuns(hvac).values())
      for(const p of s.spans)terminalLength.set(p.route,(terminalLength.get(p.route)??0)+p.meters);
    for(const section of cadHvacSizedSections(hvac))for(const s of section.spans){
      const intervals=sizes.get(s.route)??[];
      intervals.push({value:`气 Φ${section.gasMm} / 液 Φ${section.liquidMm}，按表推算 ${s.meters.toFixed(3)} m（${s.fromMeters.toFixed(3)} 至 ${s.toMeters.toFixed(3)}）`,meters:s.meters});
      sizes.set(s.route,intervals);
    }
    for(const segment of network.segments){
      const owner=owners.get(segment.handle),inferred=inferredOwners.get(segment.handle),terminal=terminalOwners.get(segment.handle);
      const j=terminal&&junctions.get(terminal.equipment),plan=planOwners.get(segment.handle),planLink=plan&&planLinks.get(plan.outletPipe);
      const alignment=terminal&&aligned.get(terminal.equipment);
      const contacts=hvac.branchSizing?.overlappingFittingPorts?.filter(p=>p.route===segment.handle)??[];
      const pairs=coincidences.filter(c=>[c.span.route,c.duplicate.route].includes(segment.handle));
      const repeated=pairs.reduce((n,c)=>n+(c.duplicate.route===segment.handle?c.duplicate.meters:0),0);
      const inside=insideByRoute.get(segment.handle)??0;
      const intervals=sizes.get(segment.handle)??[],rest=Number(segment.meters)-inside-repeated-contacts.reduce((n,c)=>n+c.meters,0)-(completeOpenLength.get(segment.handle)??0)-intervals.reduce((n,s)=>n+s.meters,0);
      const labels=intervals.map(s=>s.value);
      if(intervals.length&&rest>1e-8)labels.push(`其余 ${rest.toFixed(3)} m 的完整配管规格待核`);
      labels.push(...(singleSide.get(segment.handle)??[]));
      labels.push(...contacts.map(cadHvacFittingOverlapText));
      const row=detail.addRow([segment.frame?frames.get(segment.frame):"待核",owner?.identifier??inferred?.identifier??(terminal&&labelsByHandle.get(terminal.label))??(plan&&labelsByHandle.get(plan.label))??"连通归属待核",
        segment.handle,Number(segment.meters),labels.join("\n")||"待核",owner?.anchor.circles.join(" / "),owner?.anchor.label??inferred?.label??terminal?.label??plan?.label,
        owner?"直接连通":inferred?"跨线推定":alignment?"末端支路复核推定":terminal?"末端接点推定":plan?"平面支路对照推定":"待核",inferred?crossingProof(inferred):j?cadHvacTerminalJunctionText(j):alignment?terminalAlignmentText(alignment):planLink?repeatedPlanText(planLink):null]);
      if(pairs.length){
        const proofCell=row.getCell(width);proofCell.value=pairs.map(cadHvacCoincidentText).join("\n");
        proofCell.alignment={wrapText:true,vertical:"middle"};
      }
      if(j||planLink||alignment)row.getCell(9).alignment={wrapText:true,vertical:"middle"};
      row.getCell(4).numFmt="#,##0.000000";
      if(coords&&segment.endpoints){
        const [start,end]=segment.endpoints;
        const cells=Array.from({length:9},(_,i)=>row.getCell(width+i+1));
        [...start,...end,coords.metersPerUnit].forEach((v,i)=>{cells[i]!.value=v;cells[i]!.numFmt="0.000000";});
        const squares=start.map((_,i)=>`(${cells[i+3]!.address}-${cells[i]!.address})^2`).join("+");
        const length=Math.hypot(end[0]-start[0],end[1]-start[1],end[2]-start[2])*coords.metersPerUnit;
        cells[7]!.value={formula:`SQRT(${squares})*${cells[6]!.address}`,result:length};
        cells[8]!.value={formula:`ABS(${cells[7]!.address}-D${row.number})*1000`,result:Math.abs(length-Number(segment.meters))*1000};
        cells[7]!.numFmt="0.000000";cells[8]!.numFmt="0.000000";
      }
      if(labels.length||j||planLink||alignment){row.getCell(5).alignment={wrapText:true,vertical:"middle"};row.height=Math.max(32*labels.length,j?64:0,planLink?100:0,alignment?128:0);}
      if(contacts.some(c=>c.outletComparison))row.height=Math.max(row.height??0,132);
      if(pairs.length)row.height=Math.max(row.height??0,pairs.length*69);
      if(hvac.branchSizing){
        const sized=intervals.reduce((n,s)=>n+s.meters,0),terminal=terminalLength.get(segment.handle)??0;
        const pending=betweenFittings.get(segment.handle)??0;
        const inlet=inletLength.get(segment.handle)??0,port=portLength.get(segment.handle)??0;
        const quantities=[sized,terminal,Math.max(0,Number(segment.meters)-sized-terminal-pending-inlet-inside-port),...(measuredLinks||openNetwork?[pending]:[]),
          ...(openNetwork?[inlet]:[]),...(showInside?[inside]:[]),...(ports?.length?[port]:[])];
        quantities.forEach((q,i)=>{const cell=row.getCell(10+i);cell.value=Number(q.toFixed(9));cell.numFmt="#,##0.000000";});
      }
    }
    detail.autoFilter=`A3:${detail.getColumn(widths.length).letter}${detail.rowCount}`;
  }
  if(hvac?.condensateRoutes&&hvac.pipePlanFrames){
    const routes=hvac.condensateRoutes,frames=new Map(hvac.pipePlanFrames.views.map(v=>[v.frameHandle,v.caption]));
    const detail=workbook.addWorksheet("冷凝水管段",{views:[{state:"frozen",ySplit:4}]});
    const graph=hvac.condensateNetwork,owners=new Map(graph?.networks.flatMap(n=>n.routes.map(r=>[r.handle,{n,r}] as const))),
      markers=new Map(graph?.joins.filter(j=>j.marker).map(j=>[j.marker!,j])),units=new Map(graph?.equipment?.rows.filter(u=>u.contact).map(u=>[u.contact!.route,u]));
    const columns=["图框","原图句柄","图元判读","原图元长 m","计入路由 m","圆心相接管句柄","圆缘相接管句柄",
      ...(graph?["立管圆位","至圆位的路径依据","向圆位的相邻管段","标记另一侧管段","横穿冷媒管","相接室内机","机壳边线","壳内投影 m"]:[])];
    [15,18,31,18,20,21,21,16,25,22,20,20,18,17,17].slice(0,columns.length).forEach((w,i)=>detail.getColumn(i+1).width=w);
    title(detail,1,columns.length,"冷凝水管段与符号逐件复核");
    title(detail,2,columns.length,`图元合计 ${Number(routes.sourceMeters).toFixed(3)} m，计入管路 ${Number(routes.routeMeters).toFixed(3)} m，另列弧长 ${Number(routes.excludedArcMeters).toFixed(3)} m`);
    title(detail,3,columns.length,`原图 SHA-256  ${source.sourceSha256}`);
    head(detail,4,columns);
    const roles={straight:"直管图线",connected_arc:"两端相接弧段",center_rim_symbol:"圆心及圆缘相接标记",
      center_only_arc:"圆心相接，弧线用途待核",unverified_arc:"弧段连接待核"};
    for(const item of routes.segments){
      const counted=item.role==="straight"||item.role==="connected_arc";
      const j=markers.get(item.handle),s=owners.get(counted?item.handle:j?.first??""),u=units.get(item.handle);
      const basis=s&&{continuous:"图线连续",symbol:"经圆心圆缘标记",inferred_crossing:"按重复跨线断口推定"}[s.r.basis];
      const row=detail.addRow([item.frame?frames.get(item.frame):"待核",item.handle,j?.kind==="symbol_crossing"?"圆心接管，另一侧跨线断开":roles[item.role],Number(item.meters),
        counted?Number(item.meters):null,item.centerPipe,item.rimPipe,...(graph?[s?.n.circle,basis,s&&counted?s.r.parent:null,j?.second,j?.crossing,
          u?.equipment,u?.contact?.face,u?.contact?.penetration?.insideMeters]:[])]);
      for(const i of [4,5,...(graph?[15]:[])])row.getCell(i).numFmt="#,##0.000000";
    }
    detail.autoFilter=`A4:${graph?"O":"G"}${detail.rowCount}`;
  }
  if(hvac?.pipeSizing){
    const sheet=workbook.addWorksheet("冷媒配管选型",{views:[{state:"frozen",ySplit:4}]});
    [20,27,16,16,20,17,17,19,23,18,42,45].forEach((width,i)=>sheet.getColumn(i+1).width=width);
    title(sheet,1,12,"原图配管选型表 · 气侧和液侧管径");
    title(sheet,2,12,"每行保留原表条件及单位。分支所带容量、末端机型与管段的对应关系须另行核对。");
    title(sheet,3,12,`原图 SHA-256  ${source.sourceSha256}`);
    head(sheet,4,["条件类别","原表条件","气管外径 mm","液管外径 mm","原图块名","放置句柄","块定义句柄","条件文字句柄","气侧 / 液侧文字","单位文字句柄","表头句柄","原表单元格边线句柄"]);
    for(const table of hvac.pipeSizing.tables)for(const rule of table.rules){
      sheet.addRow([rule.selector.kind==="total_capacity_kw"?"室内机总容量":"室内机型号",rule.condition,rule.gasMm,rule.liquidMm,
        table.blockName,table.placementHandles.join(" / "),table.blockHandle,rule.conditionHandle,[rule.gasHandle,rule.liquidHandle].join(" / "),
        table.unitHandle,rule.headingHandles.join(" / "),rule.boundaryHandles.join(" / ")]);
    }
    sheet.autoFilter=`A4:L${sheet.rowCount}`;
    if(capacityEnvelope){
      const start=sheet.rowCount+2;
      title(sheet,start,12,`按图示系统统计室内机容量 · ${capacityEnvelope.systems.length} 套 · 最大 ${capacityEnvelope.maximumKw.toFixed(1)} kW`);
      title(sheet,start+1,12,`实绘 ${capacityEnvelope.drawnIndoorUnits} 台，按标注楼层展开 ${capacityEnvelope.projectedIndoorUnits} 台。未追通接点的室内机仍计入；仅用来核对选径门槛，不代表安装规格或长度。`);
      head(sheet,start+2,["系统编号","服务楼层","室内机台数","容量合计 kW","平面编号句柄","屋面编号句柄","室内机容量文字句柄"]);
      for(const system of capacityEnvelope.systems){
        const row=sheet.addRow([system.identifier,system.floorLoads.map(floor=>floor.floor+"F").join(" + "),system.unitCount,
          system.kw,system.planTags.join(" / "),system.roofTag,system.capacityLabels.join(" / ")]);
        sheet.mergeCells(row.number,7,row.number,12);
        row.getCell(4).numFmt="0.0##";
        row.getCell(7).alignment={wrapText:true,vertical:"middle"};
        row.height=24+16*Math.floor(system.capacityLabels.join(" / ").length/112);
      }
    }
  }
  if(hvac?.terminalContacts){
    const sheet=workbook.addWorksheet("室内机接管",{views:[{state:"frozen",ySplit:4}]});
    const inferredContacts=hvac.branchSizing?.terminalRouteLinks?.filter(c=>c.kind==="displaced_plan")??[];
    const clipped=hvac.terminalContacts.rows.some(r=>r.contact?.penetration),cols=inferredContacts.length?14:clipped?12:10;
    [15,18,18,16,26,22,18,18,20,20,23,22,20,78].slice(0,cols).forEach((width,i)=>sheet.getColumn(i+1).width=width);
    title(sheet,1,cols,"室内机与冷媒支管的平面接点");
    title(sheet,2,cols,clipped?"管端落在机壳内时，从管线与可见外框的交点量起。交点里程由原线起点量起，标高列保存原图 Z 坐标。":"管线端点垂直接到设备可见外框。标高列保存原图 Z 坐标。");
    title(sheet,3,cols,`原图 SHA-256  ${source.sourceSha256}`);
    head(sheet,4,["图框","室内机句柄","制冷量标注句柄","制冷量 kW","接管判读","冷媒管段句柄","管段端点","设备外框边句柄","设备外框 Z（m）","管段 Z（m）",
      ...(clipped||inferredContacts.length?["外框交点里程 m","机壳内图线 m"]:[]),...(inferredContacts.length?["对照推定管段","推定接管依据"]:[])]);
    const reason={plan_contact:"平面相接",no_face_contact:"未见外框接点",ambiguous_contact:"接点不唯一",
      casing_unverified:"设备外框待核",frame_unresolved:"图框待核"};
    const frames=new Map(hvac.pipePlanFrames?.views.map(v=>[v.frameHandle,v.caption]));
    for(const r of hvac.terminalContacts.rows){
      const p=r.contact,l=inferredContacts.find(c=>c.equipment===r.equipment);
      const row=sheet.addRow([r.frame?frames.get(r.frame):null,r.equipment,r.capacityLabel,r.capacityKw,p?.penetration?"穿入机壳，按外框截取":l?"其他平面对照推定":reason[r.status],
        p?.route,p?p.end===0?"起点":"终点":null,p?.face,p?.casingElevationMeters,p?.routeElevationMeters,
        ...(clipped||inferredContacts.length?[p?.penetration?.stationMeters,p?.penetration?.insideMeters]:[]),...(l?[l.stub,terminalAlignmentText(l)]:[])]);
      if(l){row.getCell(14).alignment={wrapText:true,vertical:"middle"};row.height=66;}
      if(p?.penetration)for(const c of [11,12])row.getCell(c).numFmt="0.000000000";
    }
    sheet.autoFilter=`A4:${sheet.getColumn(cols).letter}${sheet.rowCount}`;
  }
  if(hvac)writeCadTakeoffTerminalSheet(workbook,hvac,head,title);
  if(hvac?.feedSizing){
    const sheet=workbook.addWorksheet("冷媒主干选径",{views:[{state:"frozen",ySplit:4}]});
    [14,22,20,16,16,16,18,17,17,15,22,18,24,26,22].forEach((width,i)=>sheet.getColumn(i+1).width=width);
    title(sheet,1,15,"楼层入口至首个分歧件 · 按本图框下游室内机制冷量推算");
    title(sheet,2,15,"里程从每条管线的原图起点量起。气管、液管各取已覆盖区间的长度。");
    title(sheet,3,15,`原图 SHA-256  ${source.sourceSha256}`);
    head(sheet,4,["图框","原图系统编号","冷媒管段句柄","从里程 m","至里程 m","区间长度 m","下游制冷量 kW","气管外径 mm","液管外径 mm","首个分歧件","入口圆句柄","系统编号句柄","室内机句柄","制冷量文字句柄","选型表放置 / 条件"]);
    for(const f of hvac.feedSizing.feeds)for(const s of f.spans){
      const row=sheet.addRow([f.caption,f.system,s.route,s.fromMeters,s.toMeters,s.meters,f.capacityKw,f.gasMm,f.liquidMm,f.firstFitting,
        f.inletCircles.join(" / "),f.systemLabel,f.equipment.join(" / "),f.capacityLabels.join(" / "),[...f.tablePlacements,f.conditionHandle].join(" / ")]);
      for(const c of [4,5,6])row.getCell(c).numFmt="#,##0.000000";
    }
    sheet.autoFilter=`A4:O${sheet.rowCount}`;
  }
  if(hvac?.branchSizing){
    const sheet=workbook.addWorksheet("冷媒分支取量",{views:[{state:"frozen",ySplit:4,xSplit:2}]});
    const frames=new Map(hvac.pipePlanFrames?.views.map(v=>[v.frameHandle,v.caption])),b=cadHvacBranchSummary(hvac.branchSizing);
    [13,24,16,14,12,14,22,16,17,17,17,18,15,15,26,40,40,35,28,28,33].forEach((w,i)=>sheet.getColumn(i+1).width=w);
    title(sheet,1,21,"冷媒分支 · 按图框、分歧件端口和原图管线里程复核");
    title(sheet,2,21,`分歧件间有 ${b.sizedSections} 条可按下游容量选径，共 ${b.sizedMeters.toFixed(3)} m。另有 ${b.terminalSections} 条末端支路量得 ${b.terminalMeters.toFixed(3)} m，选径需核对室内机型号。`);
    title(sheet,3,21,"每行计一个原图管线区间。里程从该管线起点量起，两分歧件直接相接时记零。系统归属依据见编号和断口对照列。");
    head(sheet,4,["图框","原图系统编号","编号依据","起点分歧件","出口序号","终点句柄","区间用途","原图管段","从里程 m","至里程 m","区间长度 m","下游制冷量 kW",
      "气管外径 mm","液管外径 mm","表放置 / 条件","下游室内机","制冷量文字","下游分歧件","转弯符号","系统编号文字","断口依据"]);
    const basis={direct:"直接连通",crossing_inferred:"跨线推定",repeated_plan_inferred:"平面支路对照推定",unassigned:"系统待核"};
    for(const s of cadHvacBranchSections(hvac.branchSizing))for(const span of s.spans.length?s.spans:[null]){
      const row=sheet.addRow([frames.get(s.frame),s.system??"待核",basis[s.systemBasis],s.from,s.outlet,s.to,
        !s.meters?"分歧件直接相接":s.target==="terminal"?"末端接管 · 机型待核":s.sizing?"分歧间 · 按表选径":"分歧间 · 选径待核",
        span?.route,span?.fromMeters,span?.toMeters,span?.meters??0,s.capacityKw,s.sizing?.gasMm,s.sizing?.liquidMm,
        s.sizing?[...s.sizing.tablePlacements,s.sizing.conditionHandle].join(" / "):null,s.equipment.join(" / "),s.capacityLabels.join(" / "),
        s.downstreamFittings.join(" / "),s.marks.join(" / "),s.systemLabel,s.systemEvidenceHandles.join(" / ")]);
      for(const c of [9,10,11])row.getCell(c).numFmt="#,##0.000000";
    }
    sheet.autoFilter=`A4:U${sheet.rowCount}`;
  }
  if(hvac&&scenario){
    const sheet=workbook.addWorksheet("共用楼层展开",{views:[{state:"frozen",ySplit:4}]});
    [17,18,16,14,16,16,16,16,14,17,17,17,20,20,36,40].forEach((w,i)=>sheet.getColumn(i+1).width=w);
    title(sheet,1,16,"按共用图框所列楼层展开的平面设计量");
    title(sheet,2,16,"同框各层沿用该图示布置时适用。源图框与各层系统编号分别列出，立管高差另核。");
    title(sheet,3,16,`原图 SHA-256  ${source.sourceSha256}`);
    head(sheet,4,["图框","计入楼层","本行层数","室内机 台","风口图块 个","冷媒路径 m","冷凝水路由 m","风管中心线 m","风管展开 m²","冷媒管件位置","风管法兰位置","图框句柄","楼层标题句柄","系统编号","框内编号句柄","框外同编号句柄"]);
    const measures=(a:typeof scenario.drawn)=>[a.indoorUnits,a.outletSymbols,a.refrigerantMeters,a.condensateMeters,a.ductMeters,a.ductSquareMeters,a.refrigerantFittings,a.ductFlanges];
    for(const v of scenario.views)for(const floor of v.floors){
      const p=v.corroboration.find(c=>c.floor===floor);
      const row=sheet.addRow([v.caption,`${floor}F`,1,...measures(v.quantities),v.frame,v.label,p?.identifier,p?.inside,p?.independent.join(" / ")]);
      for(const c of [6,7,8,9])row.getCell(c).numFmt="#,##0.000";
    }
    sheet.autoFilter=`A4:P${sheet.rowCount}`;
    sheet.addRow(["图框各计一次",null,scenario.views.length,...measures(scenario.drawn)]);
    const total=sheet.addRow(["按列明楼层展开",null,scenario.floorCount,...measures(scenario.projected)]);
    total.font={bold:true};
    title(sheet,1+total.number,16,"冷凝水保温沿用可计路由。冷媒路径按气液共线的原图计一次。");
    if(scenario.specifications?.length){
      const specs=new Map(scenario.specifications.map(s=>[s.rowId,s])),views=new Map(scenario.views.map(v=>[v.frame,v]));
      head(sheet,sheet.rowCount+2,["分项","规格","图框／楼层","图框句柄","图面量","图面单位","按层设计量","来源句柄"]);
      for(const item of hvac.rows){
        const spec=specs.get(item.id);
        for(const frame of spec?.frames??[]){
          const view=views.get(frame.frame)!;
          for(let i=0;i<frame.handles.length;i+=32){
            const references=frame.handles.slice(i,i+32).join(" / ");
            const row=sheet.addRow([item.name,item.specification,view.caption,frame.frame,i===0?frame.quantity:null,
              spec!.unit,i===0?frame.quantity*view.floors.length:null,references]);
            sheet.mergeCells(row.number,8,row.number,16);
            row.alignment={vertical:"middle",wrapText:true};row.height=32;
            for(const c of [5,7])row.getCell(c).numFmt=spec!.unit==="处"?"#,##0":"#,##0.000";
          }
        }
      }
    }
  }
  if(scenario?.localCopper?.length){
    const sheet=workbook.getWorksheet("共用楼层展开")!,views=new Map(scenario.views.map(v=>[v.frame,v]));
    title(sheet,sheet.rowCount+2,16,"冷媒管按外径展开 · 仅含楼层已按项目配管表选径的区间，气管与液管各按其外径计米。");
    head(sheet,sheet.rowCount+1,["外径 mm","图框","图框句柄","计入层数","图面局部量","单位","按层局部量","图名句柄","共用平面对应的系统编号"]);
    for(const size of scenario.localCopper)for(const f of size.frames){
      const view=views.get(f.frame)!;
      const row=sheet.addRow([size.diameterMm,view.caption,f.frame,view.floors.length,f.meters,"m",f.meters*view.floors.length,view.label,
        view.corroboration.map(p=>p.identifier).join(" / ")||null]);
      sheet.mergeCells(row.number,9,row.number,16);
      for(const col of [5,7])row.getCell(col).numFmt="#,##0.000000";
    }
  }
  if(hvac?.roofSchematic){
    const r=hvac.roofSchematic,roof=workbook.addWorksheet("外机点位示意",{views:[{state:"frozen",ySplit:4}]});
    [25,18,19,28,24].forEach((width,i)=>roof.getColumn(i+1).width=width);
    title(roof,1,5,"外机点位示意图的图线量测");
    title(roof,2,5,`图框 ${r.frame}，原图标题 ${r.title}。示意支线按图线长度列示，实际敷设长度待核。`);
    title(roof,3,5,`原图 SHA-256  ${source.sourceSha256}`);
    head(roof,4,["几何用途","原图句柄","图线长度 m","同框管径文字","文字句柄"]);
    roof.addRow(["共用路径",r.commonPath.handle,r.commonPath.meters]);
    const paired=new Map(r.branches.flatMap(b=>b.diameter?[[b.diameter.label,b] as const]:[]));
    for(const branch of r.branches)roof.addRow(["示意分支",branch.handle,branch.meters,branch.diameter?`Φ${branch.diameter.firstMm}/${branch.diameter.secondMm}`:null,branch.diameter?.label]);
    const total=roof.addRow(["分支小计",null,r.branchMeters]);
    total.font={bold:true};roof.getColumn(3).numFmt="#,##0.000";
    for(const h of r.diameterLabels){
      const branch=paired.get(h),d=branch?.diameter;
      roof.addRow([d?"已对应双径标注":"同框双径标注",branch?.handle,null,d?`Φ${d.firstMm}/${d.secondMm}`:r.diameterText,h]);
    }
    title(roof,roof.rowCount+2,5,`已按文字位置对应 ${paired.size} 处双径标注。共用路径的管束根数、立管高差和实际敷设仍需配管详图。`);
  }
  if(hvac?.roofSupports){
    const supports=hvac.roofSupports,roof=workbook.getWorksheet("外机点位示意")??workbook.addWorksheet("外机点位示意",{views:[{state:"frozen",ySplit:2}]});
    [25,18,19,28,24,27,19,19].forEach((w,i)=>roof.getColumn(i+1).width=w);
    const start=roof.rowCount?roof.rowCount+2:1;
    title(roof,start,8,`屋面外机外伸轮廓与条带 · 图框 ${supports.frame} · 标题 ${supports.title}`);
    title(roof,start+1,8,"坐标为外伸短边中点的原图平面坐标。锚栓孔位、每脚螺栓及垫材明细待安装详图确认。");
    head(roof,start+2,["外机图块","机型块定义","条带句柄","外伸短边","中线","两侧斜线","短边中点 X mm","短边中点 Y mm"]);
    for(const u of supports.units)for(const p of u.projections){
      const row=roof.addRow([u.equipment,u.definition,p.strip,p.cap,p.stem,p.legs.join(" / "),...p.capCenterMm]);
      for(const k of [7,8])row.getCell(k).numFmt="0.000";
    }
    const total=supports.units.reduce((n,u)=>n+u.projections.length,0);
    title(roof,roof.rowCount+1,8,`图上逐个定位 ${supports.units.length} 个外机图块，${total} 处外伸轮廓，涉及 ${supports.strips.length} 条带。`);
  }
  if(hvac?.roofSchematic&&hvac.roofConnections){
    const sk=hvac.roofSchematic,proof=hvac.roofConnections,sums=cadHvacRoofBranchTotals(hvac)!;
    const roof=workbook.getWorksheet("外机点位示意")!,start=roof.rowCount+2,first=start+3;
    const branches=new Map(sk.branches.map(b=>[b.handle,b]));
    [22,23,20,22,19,19,26].forEach((width,i)=>roof.getColumn(9+i).width=width);
    title(roof,start,15,"屋面冷媒支线与外机机壳的平面量测");
    title(roof,start+1,15,"按模型 X、Y 坐标量测支线与可见机壳边的平面关系。机组编号按邻近文字对应，实际接管位置与高差待设备接管详图确认。");
    head(roof,start+2,["示意支线","外机图块","邻近机组编号","示意双径 mm","管径文字句柄","整条示意 m","至机壳边 m","进入机壳投影 m","端点平面缺口 mm","平面关系","机壳边句柄","共用线上分支里程 m","支线模型 Z m","机壳模型 Z m","机组文字 / 立管文字"]);
    for(const row of proof.rows){
      const branch=branches.get(row.branch)!,d=branch.diameter,atCasing=row.kind==="casing_projection";
      const entry=roof.addRow([branch.handle,row.equipment,row.system?.identifier,d?`Φ${d.firstMm}/${d.secondMm}`:null,d?.label,
        branch.meters,atCasing?row.toFaceMeters:null,atCasing?row.insideMeters:null,atCasing?null:row.gapMm,
        atCasing?"末段触及机壳投影":"端点在机壳外",row.faces.join(" / "),row.commonStationMeters,row.routeZ,row.bodyZ,
        row.system?[row.system.equipmentLabel,row.system.systemLabel].join(" / "):null]);
      for(const k of [6,7,8,12])entry.getCell(k).numFmt="0.000000";
      for(const k of [9,13,14])entry.getCell(k).numFmt="0.000";
    }
    const last=first+proof.rows.length-1,total=roof.addRow(["已核支线小计"]);
    for(const [col,value] of [["F",sums.reachedMeters+sums.openMeters],["G",sums.toFaceMeters],["H",sums.insideMeters]] as const){
      const cell=total.getCell(col);cell.value={formula:`SUM(${col}${first}:${col}${last})`,result:Number(value.toFixed(9))};cell.numFmt="0.000000";
    }
    total.font={bold:true};
    head(roof,total.number+2,["图示规格","对应支线数","每规格图示长度 m"]);
    for(const s of sums.perSize){
      const count=sk.branches.filter(b=>b.diameter&&(b.diameter.firstMm===s.mm||b.diameter.secondMm===s.mm)).length;
      roof.addRow([`Φ${s.mm}`,count,s.sketchMeters]).getCell(3).numFmt="0.000000";
    }
    title(roof,roof.rowCount+1,15,`触及机壳投影的支线全长 ${sums.reachedMeters.toFixed(6)} m，其中至机壳边 ${sums.toFaceMeters.toFixed(6)} m，进入投影 ${sums.insideMeters.toFixed(6)} m。端点停在壳外的支线图长 ${sums.openMeters.toFixed(6)} m。各径示意米数单列，楼层局部量和实际敷设量另核。`);
    if(proof.origin){
      const o=proof.origin;
      title(roof,roof.rowCount+1,15,`共用线 ${proof.common} 图长 ${sk.commonPath.meters.toFixed(6)} m。起点所在原框 ${o.enclosure} 围住 ${o.circles.length} 个立管圆，起点压在圆边投影 ${o.startRims.join(" / ")||"待核"}。${o.shaftZ!=null?"立管圆模型 Z 为 "+o.shaftZ+" m。":""}共用线内每种管的根数待配管详图确认。`);
    }
  }
  if(hvac&&roofRoute)writeCadTakeoffRoofRouteSheet(workbook.getWorksheet("外机点位示意")!,hvac,head,title);
  if(hvac?.branchSizing?.measuredLinks&&pipes?.measuredLinks){
    const links=hvac.branchSizing.measuredLinks,m=pipes.measuredLinks,ins=m.tableInsulation,proof=workbook.addWorksheet("分歧间实测待选径",{views:[{state:"frozen",ySplit:5}]});
    const hasPairs=links.some(l=>l.coincident);
    [16,19,13,19,19,20,20,19,25,17,22,...(hasPairs?[76]:[])].forEach((w,i)=>proof.getColumn(i+1).width=w);
    const frames=new Map(hvac.pipePlanFrames?.views.map(v=>[v.frameHandle,v.caption])),copies=new Map(hvac.floorScenario?.views.map(v=>[v.frame,v.floors.length]));
    title(proof,1,11,"相邻分歧件之间的原图实测区间");
    title(proof,2,11,`共 ${m.count} 条，图示路径 ${m.routeMeters.toFixed(6)} m。${m.pairedCopper?"依原图气管、液管各计同段长度。":""}每个图框各计一次。`);
    const thickness=[["气管",ins?.gasMm],["液管",ins?.liquidMm]].flatMap(([side,mm])=>mm?[`${side} ${mm} mm 保温`]:[]);
    const sizingRef=openSections.length?"逐段负荷、管径及保温依据见「入口与负荷下限」。":"管径和保温采用原图配管表按下游负荷核定。";
    title(proof,3,11,ins?`原表 ${ins.ruleCount} 档均适用${thickness.join("、")}，每个适用侧计 ${m.routeMeters.toFixed(6)} m。${sizingRef}`:sizingRef);
    const table=hvac.pipeSizing?.tables[0],rules=table?.rules.filter(r=>r.selector.kind==="total_capacity_kw")??[],notes=hvac.branchSizing.materialNotes;
    title(proof,4,11,[...(table?["容量表 "+[...table.placementHandles,...rules.map(r=>r.conditionHandle)].join(" / ")]:[]),
      ...(notes?["气液管 "+notes.copperNote]:[]),...(notes?.insulation?["保温 "+notes.insulation.handles.join(" / ")]:[])].join("。"));
    head(proof,5,["图框","起点分歧件","出口序号","终点分歧件","原图管段","从里程 m","至里程 m","区间长度 m","转弯符号","共用楼层倍数","展开区间 m",...(hasPairs?["同位原线及端口依据"]:[])]);
    for(const l of links)for(const span of l.spans){
      const coincident=cadHvacCoincidentConnection(l);
      const repeat=copies.get(l.frame),r=proof.addRow([frames.get(l.frame),l.from,l.outlet,l.to,span.route,span.fromMeters,span.toMeters,span.meters,
        l.marks.join(" / ")||null,repeat,repeat?Number((span.meters*repeat).toFixed(9)):null,...(hasPairs?[coincident?cadHvacCoincidentText(coincident):null]:[])]);
      if(coincident){r.getCell(12).alignment={wrapText:true,vertical:"middle"};r.height=70;}
      for(const c of [6,7,8,11])r.getCell(c).numFmt="#,##0.000000";
    }
    proof.autoFilter=`A5:${hasPairs?"L":"K"}${proof.rowCount}`;
  }
  if(hvac)writeCadTakeoffCapacitySheet(workbook,hvac,openSections,head,title);
  if(hvac?.airOutlets){
    const proof=workbook.addWorksheet("风口与送风管",{views:[{state:"frozen",xSplit:2,ySplit:4}]});
    [15,17,15,15,24,19,20,18,18,19,17,37,34,34,16].forEach((width,i)=>proof.getColumn(i+1).width=width);
    const views=new Map(hvac.floorScenario?.views.map(v=>[v.frame,v])),shapes=new Map(hvac.airOutlets.shapes.map(s=>[s.definition,s]));
    title(proof,1,15,"风口图块的平面用途核对");
    title(proof,2,15,"计入送风位置的图块须由唯一送风直管中心线沿短向贯穿，且整个风口内框落在管壁以内。与机壳边重合的图块另列。");
    title(proof,3,15,`原图 SHA-256  ${source.sourceSha256}`);
    head(proof,4,["平面图框","风口句柄","外框宽 mm","外框深 mm","原图平面对应","管轴／室内机","风管宽 mm","中心偏距 mm","风口标高 m","管轴／机壳标高 m","原块定义","风管边／机壳边","风口外框四边","风口内框四边","楼层倍数"]);
    for(const r of hvac.airOutlets.rows){
      const p=r.location,s=r.definition&&shapes.get(r.definition),view=r.frame?views.get(r.frame):undefined;
      const supply=p.kind==="supply_duct"?p:undefined,unit=p.kind==="casing_overlay"?p:undefined;
      const row=proof.addRow([view?.caption??"待核",r.outlet,r.widthMm,r.depthMm,supply?"定位到送风直管":unit?"叠合机壳，功能待核":"用途待核",
        supply?.axis??unit?.equipment,supply?.ductWidthMm,supply?.offsetMm,r.elevationMeters,supply?.ductElevationMeters??unit?.casingElevationMeters,r.definition,
        supply?.walls.join(" / ")??unit?.face,s?s.outer.join(" / "):null,s?s.inner.join(" / "):null,view?.floors.length]);
      row.getCell(8).numFmt="0.000";row.height=24;
    }
    proof.autoFilter=`A4:O${proof.rowCount}`;
  }
  if(hvac?.supplyCircuits){
    const proof=workbook.addWorksheet("室内机送风回路",{views:[{state:"frozen",xSplit:2,ySplit:5}]});
    [14,22,15,18,18,18,16,16,17,26,13,18,20,13,48,67,14,16,16,29].forEach((w,i)=>proof.getColumn(i+1).width=w);
    const views=new Map(hvac.floorScenario?.views.map(v=>[v.frame,v])),units=new Map(hvac.terminalContacts?.rows.map(v=>[v.equipment,v]));
    title(proof,1,20,"室内机送风接口与图示管路");
    title(proof,2,20,"机壳与管口按平面全边核对。每个连通回路计一次，管件处按两端线及法兰取证，图示间隙单列。");
    title(proof,3,20,"接口周长按已核截面计算。帆布软接的套用、件数和安装长度仍需逐台确认。");
    title(proof,4,20,`原图 SHA-256  ${source.sourceSha256}`);
    head(proof,5,["平面图框","室内机句柄","制冷量 kW","接口管轴","管口端线","机壳边线","接口宽 mm","接口高 mm","接口周长合计 m","风口句柄",
      "定位风口数","图面管长 m","几何展开 m²","管间接点数","中心线句柄","管间接点两端线／法兰／图示间隙","楼层倍数","机壳标高 m","管端标高 m","平面核查结果"]);
    for(const c of hvac.supplyCircuits.circuits){
      const view=views.get(c.frame??""),p=c.ports.length===1?c.ports[0]:undefined;
      const handles=(values:string[])=>values.length?values.join(" / "):null;
      const row=proof.addRow([view?.caption,c.ports.length?handles(c.ports.map(p=>p.equipment)):null,p?units.get(p.equipment)?.capacityKw:null,
        handles(c.ports.map(p=>p.axis)),handles(c.ports.map(p=>p.opening)),handles(c.ports.map(p=>p.face)),p?.widthMm,p?.heightMm,
        c.ports.length?Number((c.ports.reduce((n,p)=>n+2*(p.widthMm+p.heightMm),0)/1000).toFixed(9)):null,handles(c.outlets),hvac.airOutlets?c.outlets.length:null,
        c.meters,c.squareMeters,c.joints.length,handles(c.axes),c.joints.map(j=>`${j.first} / ${j.second}${j.flange?" / "+j.flange:""} · ${j.gapMm} mm`).join("\n")||null,
        view?.floors.length,p?.casingElevationMeters,p?.ductElevationMeters,c.ports.length===0?"设备接口待核":c.ports.length>1?"多台设备共用图示管路":c.outlets.length?"已定位设备与风口":"设备已定位，末端风口待核"]);
      row.height=22+16*Math.max(0,c.joints.length-1);row.alignment={vertical:"middle",wrapText:true};
      row.getCell(9).numFmt="0.00";row.getCell(12).numFmt="0.000000";row.getCell(13).numFmt="0.000000";
    }
    for(const e of hvac.supplyCircuits.openEquipment){
      const view=views.get(e.frame??"");
      proof.addRow([view?.caption,e.equipment,units.get(e.equipment)?.capacityKw,null,null,null,null,null,null,null,null,null,null,null,null,null,view?.floors.length,null,null,"送风管接口待核"]);
    }
    proof.autoFilter=`A5:T${proof.rowCount}`;
  }
  if(hvac?.condensateNetwork){
    const graph=hvac.condensateNetwork,sheet=workbook.addWorksheet("冷凝水排水去向",{views:[{state:"frozen",xSplit:2,ySplit:5}]});
    [17,20,20,19,23,20,19,21,19,22,25,26].forEach((w,i)=>sheet.getColumn(i+1).width=w);
    const views=hvac.pipePlanFrames?.views??[],lengths=new Map(hvac.condensateRoutes?.segments.map(r=>[r.handle,Number(r.meters)])),
      owners=new Map(graph.networks.flatMap(n=>n.routes.map(r=>[r.handle,n] as const)));
    title(sheet,1,12,"冷凝水平面管网与排水去向");
    title(sheet,2,12,"各段按原图几何计长一次。跨线补接只用于追踪去向，断口间距单列。");
    title(sheet,3,12,"圆位外的竖管长度和最终接驳按详图核实。共用平面在本页计一次。");
    title(sheet,4,12,`原图 SHA-256  ${source.sourceSha256}`);
    head(sheet,5,["楼层平面","原图立管圆位","圆缘管段","管段数","图示实长 m","图线连续 m","经圆缘标记 m","经跨线推定 m","接入室内机","可证排水去向","文字句柄","引线句柄"]);
    for(const v of views)for(const n of graph.networks.filter(n=>n.frame===v.frameHandle)){
      const distance=(basis:string)=>n.routes.filter(r=>r.basis===basis).reduce((sum,r)=>sum+(lengths.get(r.handle)??0),0);
      const devices=graph.equipment?.rows.filter(u=>u.contact&&owners.get(u.contact.route)===n);
      const row=sheet.addRow([v.caption,n.circle,n.rimPipe,n.routes.length,Number(n.meters),distance("continuous"),distance("symbol"),distance("inferred_crossing"),
        devices?.length,n.drain?"就近接入地漏":"圆位以外待核",n.drain?.label,n.drain?.leader]);
      for(const k of [5,6,7,8])row.getCell(k).numFmt="0.000000";
    }
    if(graph.openCircles.length)sheet.addRow(["未接圆位",graph.openCircles.join(" / ")]);
    if(graph.unassigned.length)sheet.addRow(["去向待核管段",graph.unassigned.join(" / ")]);
    for(const u of graph.equipment?.rows.filter(u=>!u.contact)??[])
      sheet.addRow([views.find(v=>v.frameHandle===u.frame)?.caption,u.equipment,"设备接管待核"]);
    sheet.addRow([]);
    head(sheet,sheet.rowCount+1,["楼层平面","管段一","管段二","接续依据","图示间距 mm","原图弧标记","横穿冷媒管","追至立管圆位"]);
    const kinds={symbol_rim:"圆心及圆缘",symbol_crossing:"符号处跨线",symmetric_crossing:"对称跨线断口",corner_crossing:"转角处跨线"};
    for(const j of graph.joins){
      const n=owners.get(j.first),v=n&&views.find(v=>v.frameHandle===n.frame);
      sheet.addRow([v?.caption,j.first,j.second,kinds[j.kind],j.gapMm,j.marker,j.crossing,n?.circle]).getCell(5).numFmt="0.000";
    }
  }
  if(hvac?.returnCoordination){
    const positions=hvac.returnCoordination.rows;
    const proof=workbook.addWorksheet("回风协调与开孔",{views:[{state:"frozen",ySplit:4}]});
    [13,14,13,14,15,31,17,26,43,30,20,20,20,20,20].forEach((width,i)=>proof.getColumn(i+1).width=width);
    title(proof,1,15,"本项目回风协调位置与下回开孔方案");
    title(proof,2,15,"云线内唯一室内机逐台定位。每个图框计一处，楼层展开按该图框所列楼层。");
    title(proof,3,15,"批注建议侧回。以下面积用于选用原图下回方案时测算，回风口和检修口分别计量。");
    head(proof,4,["楼层平面","展开处数","室内机句柄","容量 kW","容量标注","云线／引线／批注","批注块插入","下回尺寸来源","尺寸原文句柄","楼层引用句柄","回风口 mm","检修口 mm","图面回风口 m²","图面检修口 m²","楼层平面框"]);
    for(const p of positions){
      const d=p.detail,area=(a:readonly number[])=>a[0]!*a[1]!/1e6;
      const row=proof.addRow([p.caption,p.floors.length||null,p.unit,p.kw,p.capacityLabel,[p.cloud,p.leader,p.note].join(" / "),p.placement,
        d?.sourceCaption??null,d?.textHandles.join(" / ")??null,p.reference?.handles.join(" / ")??null,d?.opening.join("×")??null,
        d?.hatch.join("×")??null,d?area(d.opening):null,d?area(d.hatch):null,p.frame]);
      row.alignment={vertical:"middle",wrapText:true};row.height=34;row.getCell(13).numFmt=row.getCell(14).numFmt="0.0000";
    }
    const end=proof.rowCount;
    if(positions.every(p=>p.detail&&p.floors.length)){
      const total=proof.addRow(["按楼层展开"]);
      total.getCell(2).value={formula:"SUM(B5:B"+end+")",result:positions.reduce((n,p)=>n+p.floors.length,0)};
      for(const [col,key] of [["M","opening"],["N","hatch"]] as const){
        const value=positions.reduce((n,p)=>n+p.floors.length*p.detail![key][0]*p.detail![key][1]/1e6,0);
        total.getCell(col).value={formula:"SUMPRODUCT(B5:B"+end+","+col+"5:"+col+end+")",result:Number(value.toFixed(8))};
        total.getCell(col).numFmt="0.0000";
      }
    }
  }
  if(hvac?.planCoordination){
    const review=hvac.planCoordination,tab=workbook.addWorksheet("移机与裸顶风口",{views:[{state:"frozen",ySplit:4}]});
    [12,16,12,14,29,18,22,40,24,32,33,17,17,53].forEach((w,i)=>tab.getColumn(i+1).width=w);
    title(tab,1,14,"装修移机建议、裸顶区域与现有构件");
    title(tab,2,14,"图中建议位置按平面列示。位移为原机与建议机壳中心的平面距离。设备台数按原有设备图块统计。");
    title(tab,3,14,review.completeUnits&&review.completeOutlets?"已核对全部可见室内机和风口外框，跨越云线的构件单列。":"以下为已取得外框的可见构件，完整覆盖范围待核。");
    head(tab,4,["楼层平面","批注类型","展开处数","批注句柄","云线／引线","建议位置图块","建议外框 mm","云内原机与外框 mm","跨云线机组","云内完整风口","跨云线风口","对应机位移 mm","相对旋转 °","原图依据"]);
    for(const r of review.rows){
      const p=r.proposal,tag=(items:typeof r.outlets,inside:boolean)=>items.filter(v=>(v.relation==="inside")===inside).map(v=>v.handle+(inside?"":" ("+(100*v.coveredFraction).toFixed(2)+"%)")).join(" / ");
      const full=r.units.filter(u=>u.relation==="inside"),size=(d:readonly number[])=>d.map(v=>Number(v.toFixed(2))).join(" × ");
      const reason=p?.match?`建议图块 ${p.insert} 的 ${p.match.lines.length} 条线逐条对应原机 ${p.match.unit}。`:
        p&&full.length===1&&Math.abs(full[0]!.sizeMm[0]-p.sizeMm[0])>.02?"云内原机与建议图块的宽度不同，移机对应及新位置待核。":r.noteText;
      const link=r.rimAlongMm<0?` 引线向云线延长 ${-r.rimAlongMm} mm，区域按空间对应。`:"";
      const row=tab.addRow([r.caption,r.kind==="relocation"?"建议移机":"裸顶风口",r.floors.length||null,r.note,[r.cloud,r.leader].join(" / "),p?"#"+p.insert:null,
        p?size(p.sizeMm):null,full.map(v=>v.handle+" · "+size(v.sizeMm)).join(" / "),tag(r.units,false)||null,tag(r.outlets,true)||null,tag(r.outlets,false)||null,
        p?.match?.displacementMm??null,p?.match?.rotationDegrees??null,reason+link]);
      row.height=42;row.alignment={vertical:"middle",wrapText:true};
    }
    title(tab,tab.rowCount+2,14,"云内机组的原有送风回路。各回路长度和展开面积已计入主表，变更后的工程量待设计确认。");
    head(tab,tab.rowCount+1,["平面","批注","楼层数","原室内机","原风管轴线句柄","原回路风口","图面长 m","展开面积 m²","按楼层管长 m","按楼层面积 m²","批注原文"]);
    for(const r of review.rows)for(const c of cadHvacMarkedCircuits(hvac,r)??[]){
      const n=r.floors.length,row=tab.addRow([r.caption,r.note,n||null,c.ports.map(p=>p.equipment).join(" / "),c.axes.join(" / "),c.outlets.join(" / "),
        c.meters,c.squareMeters,n?n*c.meters:null,n?n*c.squareMeters:null,r.noteText]);
      row.height=54;row.alignment={vertical:"middle",wrapText:true};
      for(const k of [7,8,9,10])row.getCell(k).numFmt="0.000000";
    }
  }
  if(scope&&hvac){
    const proof=workbook.addWorksheet("说明适用范围",{views:[{state:"frozen",ySplit:4}]});
    [24,29,22,24,25,26,23,38,55].forEach((w,i)=>proof.getColumn(i+1).width=w);
    title(proof,1,9,"图签、说明归属与适用条件");
    title(proof,2,9,"本项目图签 "+scope.project.name+"。项目名称栏 "+scope.project.labelHandle+"，项目名 "+scope.project.valueHandle+"，布局图签插入 "+scope.project.placementHandles.join(" / ")+"。");
    title(proof,3,9,"数量按项目平面量取。以下参照图的材料、壁厚、保温及安装做法均须确认采用。");
    head(proof,4,["参照项目","图名","图号","出图日期","外框／内框句柄","图签插入句柄","项目及图集名称句柄","图名／图号／日期句柄","涉及的清单行数"]);
    for(const s of scope.referenceSheets){
      proof.addRow([s.project.value,s.name.value,s.number.value,s.date?.value??null,s.frame+" / "+s.innerFrame,s.titleBlock,
        s.project.handle+" / "+s.drawingSet.handle,[s.name.handle,s.number.handle,s.date?.handle].filter(Boolean).join(" / "),
        hvac.rows.filter(r=>r.referenceSheetFrames?.includes(s.frame)).length]);
    }
    head(proof,proof.rowCount+2,["清单编号","材料或构件","项目图面量","单位","项目局部选径 m","若采用参照图 m","图号","参照图原文句柄","采用条件"]);
    for(const r of hvac.rows.filter(r=>r.referenceSheetFrames)){
      const sheets=scope.referenceSheets.filter(s=>r.referenceSheetFrames!.includes(s.frame));
      const handles=new Set(sheets.flatMap(s=>s.noteHandles));
      const row=proof.addRow([r.id,r.name,r.quantity===null?null:Number(r.quantity),r.unit,r.conditionalDrawingMeters??null,
        r.referenceScenarioMeters??null,sheets.map(s=>s.number.value).join(" / "),r.sources.flatMap(s=>s.handles.filter(h=>handles.has(h))).join(" / "),r.detail]);
      row.height=42;row.alignment={vertical:"middle",wrapText:true};
    }
    const material=pipes?.materialReferences?.join("、");
    if(material)for(const name of ["冷媒管段","末端配管复核","入口与负荷下限","分歧间实测待选径"]){
      const detail=workbook.getWorksheet(name);
      if(!detail)continue;
      const rowNumber=name==="冷媒管段"?2:3;
      const cell=detail.getCell(rowNumber,1);
      cell.value="铜材及保温仅在本项目采用 "+material+" 时适用。"+String(cell.value??"");
      cell.alignment={wrapText:true,vertical:"middle"};detail.getRow(rowNumber).height=37;
    }
  }
  if(hvac?.verticalRisers){
    const risers=workbook.addWorksheet("立管跨层与标高",{views:[{state:"frozen",ySplit:4}]});
    writeCadHvacRiserSheet(risers,hvac.verticalRisers,head,title,drainSchedule);workbook.calcProperties.fullCalcOnLoad=true;
  }
  if(hvac&&drainSchedule){
    const option=cadHvacDrainConnectionScenario(hvac,drainSchedule);
    const range=writeCadDrainPlanSheet(workbook.addWorksheet("冷凝水汇流区间",{views:[{state:"frozen",xSplit:2,ySplit:5}]}),hvac,head,title,drainSchedule,option);
    writeCadDrainSizeSheet(workbook.addWorksheet("冷凝水分径",{views:[{state:"frozen",ySplit:5,showGridLines:false}]}),drainSchedule,range,head,title,option);
    workbook.calcProperties.fullCalcOnLoad=true;
  }
  if(hvac?.ductInsulation)writeCadTakeoffDuctMaterials(workbook,hvac,head,title);
  if(hvac?.englishPlan)writeCadTakeoffEnglishPlanSheet(workbook,hvac.englishPlan);
  if(hvac?.englishPipes){
    const plan=hvac.englishPipes;
    const batched=!!plan.additionalSelections?.length;
    const hasDiameters=plan.sections.some(section=>section.diameter||section.diameterConflict||section.nominalSize);
    const refrigerantDiameters=summarizeCadHvacEnglishPipeDiameters(plan);
    const hasNominalSizes=plan.sections.some(section=>section.nominalSize);
    const hasMaterials=plan.sections.some(section=>section.material);
    const columns=(batched?9:7)+(hasDiameters?6:0)+(hasNominalSizes?2:0)+(hasMaterials?4:0);
    const detail=workbook.addWorksheet("英文管线图面证据",{views:[{state:"frozen",ySplit:3}]});
    [20,34,17,18,12,20,24,...(batched?[30,30]:[]),...(hasDiameters?[16,16,15,19,28,55]:[]),
      ...(hasNominalSizes?[16,19]:[]),...(hasMaterials?[30,18,21,52]:[])].forEach((width,i)=>detail.getColumn(i+1).width=width);
    title(detail,1,columns,"英文暖通管线图证");
    title(detail,2,columns,"原图线长按图层归类，外径采用同编号的原图外径标注。重叠图线和安装工程量待核对。");
    head(detail,3,["管线用途","原图图层","图线句柄","图面量","单位","原图坐标单位长度","核查状态",
      ...(batched?["几何取证快照","工程量取证快照"]:[]),
      ...(hasDiameters?["外径（mm）","外径核对","管线编号","文字句柄","文字取证快照","原图外径标注"]:[]),
      ...(hasNominalSizes?["公称管径","管径标注句柄"]:[]),
      ...(hasMaterials?["图面材质","材质核对","材质标注句柄","原图材质标注"]:[])]);
    const status={measured:"已核图线长度",units_unverified:"原图比例单位待核",overlap:"同用途图线重叠",geometry_unverified:"图线几何待核"};
    for(const section of plan.sections){
      const source=cadHvacEnglishPipeSource(plan,section);
      const {diameter,diameterConflict,nominalSize:nominal,material}=section;
      const diameterNotes=diameter?[diameter]:diameterConflict??[];
      const mark=diameterNotes[0]?.mark??nominal?.mark??material?.declarations[0]?.mark;
      const row=detail.addRow([englishPipeNames[section.role],section.layer,section.handle,section.meters,section.meters===null?null:"m",
        section.raw,status[section.status],...(batched?[source.geometrySnapshotId,source.ledgerSnapshotId]:[]),
        ...(hasDiameters?[diameter?Number(diameter.outerDiameterMm):null,
          diameter?"原图明示":diameterConflict?"标注冲突":nominal?"仅有公称管径":"缺少明确外径",mark??null,
          diameterNotes.map(note=>note.textHandle).join(" / ")||null,
          [...new Set(diameterNotes.map(note=>note.textSnapshotId))].join(" / ")||null,
          diameterNotes.map(note=>note.rawText).join(" / ")||null]:[]),
        ...(hasNominalSizes?[nominal?`${nominal.notation} ${nominal.size}`:null,nominal?.textHandle??null]:[]),
        ...(hasMaterials?[material?.status==="declared"?material.declarations[0].name:null,
          material?.status==="declared"?"原图明示":material?.status==="conflicting"?"标注冲突":"待核",
          material?.declarations.map(note=>note.textHandle).join(" / ")??null,
          material?.declarations.map(note=>note.rawText).join(" / ")??null]:[])]);
      row.getCell(4).numFmt="#,##0.000";
    }
    detail.autoFilter={from:"A3",to:`${String.fromCharCode(64+columns)}${detail.rowCount}`};
    if(refrigerantDiameters.length){
      const grouped=workbook.addWorksheet("英文冷媒管按外径",{views:[{state:"frozen",ySplit:2}]});
      [24,16,16,12,16,16].forEach((width,i)=>grouped.getColumn(i+1).width=width);
      title(grouped,1,6,"冷媒管图面长度按用途及原图外径分组");
      head(grouped,2,["管线用途","外径（mm）","图面量","单位","图线段数","长度待核段数"]);
      for(const group of refrigerantDiameters){
        const row=grouped.addRow([englishPipeNames[group.role],group.diameterMm===null?"待核":Number(group.diameterMm),
          group.meters,group.meters===null?null:"m",group.segments,group.pending]);
        row.getCell(3).numFmt="#,##0.000";
      }
      grouped.autoFilter={from:"A2",to:`F${grouped.rowCount}`};
    }
  }
  const bytes=Buffer.from(await workbook.xlsx.writeBuffer());
  if(!bytes.length||bytes.length>CAD_TAKEOFF_MAX_BYTES)throw Error("CAD takeoff workbook exceeds its delivery budget");
  return {bytes,summary};
}
