import type {Worksheet} from "exceljs";
import {cadHvacRoofRouteSchedule} from "./quantities/cad_hvac_roof_common_route.js";
import type {CadHvacTakeoff} from "./quantities/cad_hvac_takeoff.js";

type Header=(sheet:Worksheet,row:number,values:string[])=>void;
type Title=(sheet:Worksheet,row:number,last:number,text:string)=>void;
export function writeCadTakeoffRoofRouteSheet(sheet:Worksheet,t:CadHvacTakeoff,head:Header,title:Title){
  const a=cadHvacRoofRouteSchedule(t);if(!a)return;
  const start=sheet.rowCount+2,first=start+4,last=first+a.rows.length-1;
  const formula=(f:string,result:number|string="")=>({formula:f,result});
  [26,40,26,20,65].forEach((w,i)=>sheet.getColumn(16+i).width=w);
  title(sheet,start,15,"屋面冷媒管 · 立管圆、共用线与外机之间的平面路径");
  title(sheet,start+1,15,`共用线 ${a.common} 在原线里程 ${a.exitMeters.toFixed(6)} m 穿出立管围框 ${a.enclosure}。管线起点、圆缘出边和围框出边分别量测。`);
  title(sheet,start+2,15,"若某系统两根管从围框出边沿共用线并维持支线标注的双径，可在蓝底两列填写做法和项目依据。屋面点位图量至机壳边或示意线端点，实际连接及竖向高差另核。");
  head(sheet,start+3,["系统编号","屋面立管圆","示意支线","外机图块","分支里程 m","围框出边里程 m","框外共用线 m","支线取量 m","量至位置","框外路径 m","圆与共线净距 mm","出圆里程 m","同号圆缘至终点 m","标注外径一 mm","标注外径二 mm","采用做法（填写）","项目依据（填写）","已核框外平面 m","壳外净距 mm","几何及编号原图句柄"]);
  for(const [i,b] of a.rows.entries()){
    const n=first+i,row=sheet.getRow(n);
    row.values=[b.system,b.circles.join(" / "),b.branch,b.equipment,b.commonStationMeters,a.exitMeters,formula(`E${n}-F${n}`,b.commonMeters),
      b.branchMeters,b.endpoint==="casing"?"机壳投影边":"原图支线端点",formula(`G${n}+H${n}`,b.outsideMeters),b.rimGapMm,b.exitRimMeters??null,
      b.fromRimMeters!==undefined?formula(`E${n}-L${n}+H${n}`,b.fromRimMeters):null,b.diameter?.firstMm??null,b.diameter?.secondMm??null,null,null,
      formula(`IF(AND(P${n}="沿共用线且同径",LEN(TRIM(Q${n}))>0,ISNUMBER(N${n}),ISNUMBER(O${n})),J${n},"")`),b.tipGapMm??null,
      [a.enclosure,a.common,b.tag.label,b.tag.leader,b.tag.baseline,b.equipmentLabel,...(b.diameter?[b.diameter.label]:[]),b.definition,...b.faces].join(" / ")];
    row.getCell(16).dataValidation={type:"list",formulae:['"沿共用线且同径,另有做法"'],allowBlank:true,showErrorMessage:true,error:"请选取所列做法。"};
    for(const c of [16,17])row.getCell(c).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFE1F1FB"}};
    for(const c of [5,6,7,8,10,12,13,18])row.getCell(c).numFmt="0.000000";
    for(const c of [11,19])row.getCell(c).numFmt="0.000";
    row.getCell(20).alignment={wrapText:true,vertical:"middle"};row.height=38;
  }
  const total=last+1,range=(c:string)=>`$${c}$${first}:$${c}$${last}`;
  const totalRow=sheet.getRow(total);
  totalRow.getCell(1).value="按系统试算合计";
  for(const [col,value] of [["G",a.allocatedMeters],["H",a.branchMeters],["J",a.outsideMeters]] as const){
    const cell=sheet.getCell(col+total);cell.value=formula("SUM("+range(col)+")",value);cell.numFmt="0.000000";
  }
  sheet.getCell("R"+total).value=formula(`IF(COUNT(${range("R")})=0,"",SUM(${range("R")}))`);
  totalRow.font={bold:true};
  const sizes=total+3;
  title(sheet,sizes-1,15,"分径试算从围框出边起算。两根管各取自己的路径，可核实范围只包含已填写做法和项目依据的行。");
  head(sheet,sizes,["外径 mm","按此径试算根数","框外试算 m","已核框外 m"]);
  for(const [i,group] of a.bySize.entries()){
    const n=sizes+1+i,add=(col:string)=>["N","O"].map(d=>`SUMIF(${range(d)},A${n},${range(col)})`).join("+");
    const count=["N","O"].map(d=>`COUNTIFS(${range(d)},A${n},${range("R")},">0")`).join("+");
    sheet.getRow(n).values=[group.mm,group.branches,formula(add("J"),group.meters),formula(`IF(${count}=0,"",${add("R")})`)];
    for(const c of ["C","D"])sheet.getCell(c+n).numFmt="0.000000";
  }
  const spans=sheet.rowCount+3;
  title(sheet,spans-1,15,"共用线按相邻分支点切段。图线长度每段计一次，单侧累计列按假设沿该段的系统数加权。");
  head(sheet,spans,["共用线起里程 m","止里程 m","框外原线 m","经过系统数","单侧累计 m","对应支线句柄"]);
  for(const [i,s] of a.spans.entries()){
    const n=spans+i+1;
    sheet.getRow(n).values=[s.start,s.stop,formula(`B${n}-A${n}`,s.meters),s.branches.length,formula(`C${n}*D${n}`,s.allocated),s.branches.join(" / ")||null];
    sheet.mergeCells(n,6,n,12);
    for(const c of ["A","B","C","E"])sheet.getCell(c+n).numFmt="0.000000";
  }
  const end=spans+a.spans.length+1;
  sheet.getRow(end).values=["共用线合计",null,formula(`SUM(C${spans+1}:C${end-1})`,a.lineMeters),null,formula(`SUM(E${spans+1}:E${end-1})`,a.allocatedMeters)];
  for(const c of ["C","E"])sheet.getCell(c+end).numFmt="0.000000";
  sheet.getRow(end).font={bold:true};
}
