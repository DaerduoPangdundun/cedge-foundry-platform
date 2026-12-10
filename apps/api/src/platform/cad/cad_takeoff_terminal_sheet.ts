import type {Workbook,Worksheet} from "exceljs";
import type {CadHvacTakeoff} from "./quantities/cad_hvac_takeoff.js";
import {cadHvacTerminalJunctionRuns,cadHvacTerminalMaterials,cadHvacTerminalModelRules,cadHvacTerminalRuns,cadHvacTracedTerminalMeters} from "./quantities/cad_hvac_terminal_materials.js";
import {terminalAlignmentMeters,terminalAlignmentText} from "./quantities/cad_hvac_terminal_route_alignment.js";
import {cadHvacTerminalJunctionText,cadHvacTerminalSingleLoad} from "./quantities/cad_hvac_terminal_junctions.js";

type Header=(sheet:Worksheet,row:number,labels:string[])=>void;
type Title=(sheet:Worksheet,row:number,columns:number,label:string)=>void;

/** Keep project model confirmation editable and separate from measurements taken from the DWG. */
export function writeCadTakeoffTerminalSheet(book:Workbook,t:CadHvacTakeoff,head:Header,title:Title){
  const runs=cadHvacTerminalRuns(t),m=cadHvacTerminalMaterials(t,runs),rules=cadHvacTerminalModelRules(t),units=t.terminalContacts?.rows;
  if(!m||!rules.length||!units?.length)return;
  const diameters=[...new Set(rules.flatMap(r=>[r.gasMm,r.liquidMm]))].sort((a,b)=>a-b);
  const header=7+Math.max(rules.length,diameters.length),first=header+1,last=header+units.length;
  const sheet=book.addWorksheet("末端配管复核",{views:[{state:"frozen",xSplit:2,ySplit:header}]});
  const joined=cadHvacTerminalJunctionRuns(t),aligned=new Map(t.branchSizing?.terminalRouteLinks?.map(c=>[c.equipment,c]));
  const hasEvidence=!!(joined.size||aligned.size);
  [14,19,15,23,22,20,20,42,19,18,34,19,15,15,18,18,24,16,23,...(hasEvidence?[20,20,21,76,21]:[])].forEach((w,i)=>sheet.getColumn(i+1).width=w);
  title(sheet,1,9,"末端配管 · 原图实测与逐台机型选径");
  title(sheet,2,9,`每张楼层平面计一次。直接量得每侧 ${m.gasMeters.toFixed(6)} m，含 ${m.partialCount} 台局部接管。`+
    (hasEvidence?`计入接点及平面对照推定的端口侧区间后，气管、液管各 ${cadHvacTracedTerminalMeters(m).toFixed(6)} m。`:""));
  const ins=m.modelTableInsulation,notes=t.branchSizing!.materialNotes!,table=t.pipeSizing!.tables[0]!;
  title(sheet,3,9,ins?`若设备均采用原表所列 ${rules.length} 档中的机型，已量区间的 ${ins.thicknessMm} mm 气液管保温共 ${ins.meters.toFixed(6)} m。`+(m.junctionExtension?.modelTableInsulationMeters?`按末端弧线接续可另计 ${m.junctionExtension.modelTableInsulationMeters.toFixed(6)} m。`:"")+(m.closedTipExtension?.modelTableInsulationMeters?`按平面核对另计 ${m.closedTipExtension.modelTableInsulationMeters.toFixed(6)} m。`:""):
    "保温厚度按实际选用的气、液管外径及原图材料说明核定。");
  title(sheet,4,9,`蓝底两列填写已核实的机型指数和选型依据。紫铜气液管说明 ${notes.copperNote}。${notes.insulation?"保温说明 "+notes.insulation.handles.join(" / ")+"。":""}`);
  head(sheet,5,["机型指数下限","机型指数上限","气管外径 mm","液管外径 mm","条件句柄","原表条件","原表放置句柄","铜管外径 mm","已填机型的管长 m"]);
  const formula=(f:string,result:string|number="")=>({formula:f,result});
  for(const [i,r] of rules.entries())sheet.getRow(i+6).values=[r.low,r.high,r.gasMm,r.liquidMm,r.conditionHandle,r.condition,table.placementHandles.join(" / ")];
  for(const [i,mm] of diameters.entries()){
    const n=6+i;
    sheet.getCell("H"+n).value=mm;
    sheet.getCell("I"+n).value=formula(`IF(COUNT($O$${first}:$O$${last})=0,"",SUMIF($M$${first}:$M$${last},H${n},$O$${first}:$O$${last})+SUMIF($N$${first}:$N$${last},H${n},$P$${first}:$P$${last}))`);
    sheet.getCell("I"+n).numFmt="#,##0.000000";
  }
  head(sheet,header,["图框","室内机句柄","图示容量 kW","支路范围","完整末端支路 m","局部接管 m","起点分歧件 / 出口","管线句柄 · 沿支路","制冷量标注",
    "核实机型指数","依据文件及设备编号","选型表条件句柄","气管外径 mm","液管外径 mm","已选径气管 m","已选径液管 m","机型核对状态","共用楼层倍数","展开每侧已量 m",...(hasEvidence?["接续增加每侧 m","全支路每侧 m","分歧件 / 出口","末端接点依据","各层按机型可增每侧 m"]:[])]);
  const frames=new Map(t.pipePlanFrames?.views.map(v=>[v.frameHandle,v.caption])),floorCount=new Map(t.floorScenario?.views.map(v=>[v.frame,v.floors.length]));
  const bounds=`$A$6:$E$${5+rules.length}`;
  for(const [i,u] of units.entries()){
    const n=first+i,run=runs.get(u.equipment),copies=u.frame?floorCount.get(u.frame):undefined;
    const row=sheet.getRow(n),link=joined.get(u.equipment),match=aligned.get(u.equipment),singleLoad=!!link&&cadHvacTerminalSingleLoad(link.junction),extension=singleLoad||match?`+T${n}`:"";
    const measured=match?`COUNT(E${n}:F${n},T${n})`:`COUNT(E${n}:F${n})`;
    row.values=[u.frame?frames.get(u.frame):null,u.equipment,u.capacityKw,match?"按末端支路复核推定":run?(run.whole?"整条支路":"局部接管"):(u.contact?"整支待核":"接点待核"),
      run?.whole?run.meters:null,run&&!run.whole?run.meters:null,run?.fromFitting?`${run.fromFitting} / ${run.outlet}`:null,
      match?match.spans.map(p=>p.route).join(" / "):run?[...new Set(run.spans.map(s=>s.route))].join(" / "):null,u.capacityLabel,null,null,
      formula(`IFERROR(IF(AND(ISNUMBER(J${n}),J${n}=INT(J${n}),LEN(TRIM(K${n}))>0,J${n}<=VLOOKUP(J${n},${bounds},2,TRUE)),VLOOKUP(J${n},${bounds},5,TRUE),""),"")`),
      formula(`IF(L${n}="","",VLOOKUP(J${n},${bounds},3,TRUE))`),formula(`IF(L${n}="","",VLOOKUP(J${n},${bounds},4,TRUE))`),
      formula(`IF(AND(ISNUMBER(M${n}),${measured}>0),SUM(E${n}:F${n})${extension},"")`),
      formula(`IF(AND(ISNUMBER(N${n}),${measured}>0),SUM(E${n}:F${n})${extension},"")`),
      formula(`IF(J${n}="","待填机型",IF(LEN(TRIM(K${n}))=0,"待补选型依据",IF(L${n}="","机型未匹配",IF(${measured}=0,"已匹配，长度待核","已按原表匹配"))))`,"待填机型"),copies??null,
      run&&copies?Number((run.meters*copies).toFixed(9)):null,...(link?[link.portMeters,link.meters,link.junction.from+" / "+link.junction.outlet,
        cadHvacTerminalJunctionText(link.junction)+(!singleLoad?"交点后还有原线，按机型选径时仅取机壳侧区间。":"端口侧按本机型号选径。"),
        singleLoad&&copies?Number((link.portMeters*copies).toFixed(9)):null]:match?[terminalAlignmentMeters(match,true),terminalAlignmentMeters(match),match.from+" / "+match.outlet,
         terminalAlignmentText(match),copies?Number((terminalAlignmentMeters(match,true)*copies).toFixed(9)):null]:[])];
    if(link||match){row.getCell(23).alignment={wrapText:true,vertical:"middle"};row.height=match||link?.junction.kind==="tee"&&link.junction.closedPlan?90:54;}
    for(const c of [5,6,15,16,19,...(link||match?[20,21,24]:[])])row.getCell(c).numFmt="#,##0.000000";
    for(const c of [10,11])row.getCell(c).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFE1F1FB"}};
    row.getCell(10).dataValidation={type:"whole",operator:"greaterThan",formulae:[0],allowBlank:true,showErrorMessage:true,
      errorTitle:"机型指数",error:"请按设备选型依据填写正整数。"};
  }
  sheet.autoFilter=`A${header}:${hasEvidence?"X":"S"}${last}`;
  book.calcProperties.fullCalcOnLoad=true;
}
