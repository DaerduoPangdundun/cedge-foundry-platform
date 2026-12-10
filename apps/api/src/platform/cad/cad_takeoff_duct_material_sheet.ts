import type {Workbook,Worksheet} from "exceljs";
import {cadHvacDuctMaterialPieces,cadDuctPieceNames} from "./quantities/cad_hvac_duct_materials.js";
import {cadHvacSheetLabel} from "./quantities/cad_hvac_sheet_scope.js";
import type {CadHvacTakeoff} from "./quantities/cad_hvac_takeoff.js";

type Header=(sheet:Worksheet,n:number,labels:string[])=>void;
type Title=(sheet:Worksheet,n:number,cols:number,text:string)=>void;
const round=(v:number)=>Number(v.toFixed(9));
export function writeCadTakeoffDuctMaterials(book:Workbook,t:CadHvacTakeoff,head:Header,title:Title){
  const profile=t.ductInsulation,pieces=cadHvacDuctMaterialPieces(t);
  if(!pieces?.length)return;
  const sheet=book.addWorksheet("风管材料与保温",{views:[{state:"frozen",xSplit:2,ySplit:14}]});
  [15,17,19,26,17,18,22,19,20,18,22,19,20,36,23,36,17,22,40,34,25].forEach((v,i)=>sheet.getColumn(i+1).width=v);
  const sets=(id:string)=>t.sheetScope?.referenceSheets.filter(s=>t.rows.find(r=>r.id===id)?.referenceSheetFrames?.includes(s.frame)).map(cadHvacSheetLabel).join("、");
  const materialRefs=t.rows.find(r=>r.id==="note:phenolic-duct")?.sources.filter(s=>s.table==="texts").flatMap(s=>s.handles).join(" / ");
  title(sheet,1,12,"送风管逐件材料与保温量");
  title(sheet,2,12,(profile?`镀锌及保温条款 ${profile.note}（${sets("note:duct-insulation")||"图内说明"}）。`:"保温厚度及范围待核。")+(materialRefs?`酚醛详图 ${materialRefs}（${sets("note:phenolic-duct")||"图内详图"}）。`:"")+"适用构件按项目确认文件填写。");
  title(sheet,3,12,profile?`若依图注采用 ${profile.thicknessMm} mm 橡塑等厚满包，矩形外角按直角，弯头按同心弧，三通侧壁斜接至原端口平面。展开仅计纵向管壁和上下两面。`:"按原尺寸计算管壁净展开，保温外表面与净体积待明确厚度。");
  title(sheet,4,12,"蓝底列填写材质、保温及各自依据。逐框计件，共用平面按图注楼层展开。填写做法时请核实依据覆盖该行所列楼层。");
  head(sheet,5,["几何范围","构件数","管壁展开 m²","可试算件数","保温贴面 m²","保温外表面 m²","保温材料体积 m³"]);
  const first=15,last=first+pieces.length-1,range=(c:string)=>`$${c}$${first}:$${c}$${last}`;
  const formula=(f:string,result:number|string="")=>({formula:f,result});
  const frames=new Map(t.floorScenario?.views.map(v=>[v.frame,v.caption]));
  head(sheet,14,["平面","构件主句柄","构件","宽 × 高 mm","中心线 m","管壁展开 m²","层数","按层管壁 m²","若包覆外表面 m²","若包覆体积 m³","按层外表面 m²","按层体积 m³","核实材质（填写）","材质依据（填写）","保温选择（填写）","保温依据（填写）","已核材质","已核包覆条件","原管壁及端线","规格标注／邻段","本件全部中心线"]);
  for(const [i,p] of pieces.entries()){
    const n=first+i,row=sheet.getRow(n),widths=p.kind==="reducing_tee"?p.widths.join(" / "):String(p.widths[0]);
    row.values=[p.frame?frames.get(p.frame)??p.frame:null,p.axes[0],cadDuctPieceNames[p.kind],widths+" × "+p.heightMm,p.meters,p.bare,p.copies,
      p.copies?formula(`F${n}*G${n}`,round(p.bare*p.copies)):null,p.insulation?.outer??null,p.insulation?.volume??null,
      p.insulation&&p.copies?formula(`I${n}*G${n}`,round(p.insulation.outer*p.copies)):null,p.insulation&&p.copies?formula(`J${n}*G${n}`,round(p.insulation.volume*p.copies)):null,
      null,null,null,null,formula(`IF(AND(OR(M${n}="镀锌铁皮",M${n}="酚醛"),LEN(TRIM(N${n}))>0),M${n},"")`),
      formula(`IF(AND(OR(O${n}="不包覆",AND(O${n}="采用图注厚度",ISNUMBER(I${n}))),LEN(TRIM(P${n}))>0),O${n},"")`),[...p.outline,...p.openings].join(" / "),p.dimensionRefs.join(" / "),p.axes.join(" / ")];
    row.height=p.axes.length>1?44:28;
    for(const c of [13,14,15,16])row.getCell(c).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFE1F1FB"}};
    for(const [c,options] of [[13,"镀锌铁皮,酚醛"],[15,"采用图注厚度,不包覆"]] as const){
      row.getCell(c).dataValidation={type:"list",formulae:['"'+options+'"'],allowBlank:true,showErrorMessage:true,error:"请选取本列列出的做法。"};
    }
    for(const c of [19,20,21])row.getCell(c).alignment={wrapText:true,vertical:"middle"};
  }
  const modeled=pieces.filter(p=>p.insulation);
  for(const [n,expand] of [[6,false],[7,true]] as const){
    const allFloors=pieces.every(p=>p.copies),modeledFloors=modeled.every(p=>p.copies);
    const piecesWithFactor=(items:NonNullable<typeof pieces>,metric:(p:NonNullable<typeof pieces>[number])=>number)=>round(items.reduce((v,p)=>v+metric(p)*(expand?p.copies!:1),0));
    const total=(items:NonNullable<typeof pieces>,ok:boolean,f:string,metric:(p:NonNullable<typeof pieces>[number])=>number)=>ok?formula(f,piecesWithFactor(items,metric)):null;
    const all=!expand||allFloors,coated=modeled.length>0&&(!expand||modeledFloors);
    sheet.getRow(n).values=[expand?"按标注楼层展开":"每张图框计一次",total(pieces,all,expand?`SUM(${range("G")})`:`COUNTA(${range("B")})`,()=>1),
      total(pieces,all,`SUM(${range(expand?"H":"F")})`,p=>p.bare),
      total(modeled,coated,expand?`SUMIF(${range("I")},">0",${range("G")})`:`COUNT(${range("I")})`,()=>1),
      total(modeled,coated,`SUMIF(${range("I")},">0",${range(expand?"H":"F")})`,p=>p.bare),
      total(modeled,coated,`SUM(${range(expand?"K":"I")})`,p=>p.insulation!.outer),total(modeled,coated,`SUM(${range(expand?"L":"J")})`,p=>p.insulation!.volume)];
  }
  head(sheet,9,["已核做法","图面已核件数","已核图面 m²","已核展开 m²","已核图面 m³","已核展开 m³"]);
  for(const [i,choice] of ["镀锌铁皮","酚醛","采用图注厚度"].entries()){
    const n=10+i,coat=i===2,col=range(coat?"R":"Q"),count=`COUNTIF(${col},A${n})`;
    const result=(f:string)=>formula(`IF(${count}=0,"",${f})`);
    const sum=(c:string)=>result(`SUMIF(${col},A${n},${range(c)})`);
    const byFloor=(c:string)=>result(`IF(COUNTIFS(${col},A${n},${range("G")},"")>0,"",SUMIF(${col},A${n},${range(c)}))`);
    sheet.getRow(n).values=[choice,result(count),sum(coat?"I":"F"),byFloor(coat?"K":"H"),coat?sum("J"):null,coat?byFloor("L"):null];
  }
  for(const col of [5,6,8,9,10,11,12])sheet.getColumn(col).numFmt="#,##0.000000";
  for(const n of [6,7,10,11,12])for(const c of [3,4,5,6,7])sheet.getRow(n).getCell(c).numFmt=c===4&&n<=7?"0":"#,##0.000000";
  sheet.autoFilter=`A14:U${last}`;book.calcProperties.fullCalcOnLoad=true;
}
