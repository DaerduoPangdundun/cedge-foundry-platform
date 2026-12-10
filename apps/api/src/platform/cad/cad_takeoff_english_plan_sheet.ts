import type {Workbook} from "exceljs";
import type {CadHvacTakeoff} from "./quantities/cad_hvac_takeoff.js";
import {airRoleNames} from "./quantities/cad_hvac_plan_layer_roles.js";
import {englishBlockNames} from "./quantities/cad_hvac_english_blocks.js";

export function writeCadTakeoffEnglishPlanSheet(workbook:Workbook,plan:NonNullable<CadHvacTakeoff["englishPlan"]>){
  const sheet=workbook.addWorksheet("英文暖通构件",{views:[{state:"frozen",xSplit:2,ySplit:4,showGridLines:false}]});
  [17,21,18,17,11,18,28,13,24,27].forEach((width,index)=>sheet.getColumn(index+1).width=width);
  const title=(row:number,value:string)=>{
    sheet.mergeCells(row,1,row,10);
    const cell=sheet.getCell(row,1);
    cell.value=value;
    cell.alignment={vertical:"middle",wrapText:true};
    sheet.getRow(row).height=25;
  };
  title(1,"英文暖通 · 图面构件与原图证据");
  sheet.getCell("A1").font={size:15,bold:true,color:{argb:"FF174375"}};
  title(2,"风管图面量按成对管边推算。图示宽度与标注尺寸分别列示，安装数量待核对。");
  title(3,plan.unpairedDuctLines?"待核查图线 "+plan.unpairedDuctLines+" 条。请结合管段、管件和系统图复核。":"双线风管按下列直段列示。弯头、变径和竖向段待核对。");
  sheet.getRow(4).values=["构件","原图图层","原图句柄","图面量","图面单位","图示尺寸 mm","原图标注","标注句柄","连接或符号句柄","核查状态"];
  sheet.getRow(4).height=27;
  sheet.getRow(4).eachCell(cell=>{
    cell.font={color:{argb:"FFFFFFFF"},bold:true};
    cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF174375"}};
    cell.alignment={vertical:"middle"};
  });
  const hasSchedule=plan.equipment.some(item=>item.schedule);
  const scheduleColumn=plan.blocks?.nested?12:11;
  if(hasSchedule){
    ["设备表型号","设备表列数量","设备表句柄及行号","设备表核对状态"].forEach((label,index)=>{
      const column=index+scheduleColumn;
      sheet.getColumn(column).width=index===2?30:20;
      const header=sheet.getCell(4,column);
      header.value=label;
      header.style={...sheet.getCell("J4").style};
    });
  }
  for(const item of plan.equipment){
    const row=sheet.addRow(["设备",item.layer,item.boundary,1,"处",item.planSizeMm.join(" × "),item.tag,item.label,null,"编号和外框一一对应"]);
    if(item.schedule){
      const review=item.schedule;
      if(review.status==="matched"){
        row.getCell(scheduleColumn).value=review.rows[0]?.model?.declaredValue??null;
        const count=review.rows.find(source=>source.declaredCount)?.declaredCount?.declaredValue;
        row.getCell(scheduleColumn+1).value=count?Number(count):null;
      }
      row.getCell(scheduleColumn+2).value=review.rows.map(source=>source.handle+" / "+source.row).join(", ");
      row.getCell(scheduleColumn+3).value={matched:"已匹配",conflicting:"声明冲突",incomplete:"声明不完整"}[review.status];
    }
  }
  if(plan.blocks?.nested){
    sheet.getColumn(11).width=49;
    sheet.getCell("K4").value="原生计数记录";
    sheet.getCell("K4").style={...sheet.getCell("J4").style};
  }
  for(const item of plan.blocks?.symbols??[]){
    const label=item.alias?item.name+" / "+item.alias.name:item.name;
    const base=[englishBlockNames[item.kind],item.layer,item.insert,1,"处",null,label,null];
    sheet.addRow("nesting" in item?[...base,item.nesting.root+" / "+item.definition,"根插入 / 图块定义",item.nesting.count]:
      [...base,item.definition+" / "+item.member,"图块定义 / 可见成员"]);
  }
  for(const item of plan.terminals)sheet.addRow([airRoleNames[item.role]+"端口",item.layer,item.outline,1,"处",
    (item.form==="round"?"Ø ":"")+item.planSizeMm.join(" × "),null,null,[...item.marks,...item.ductRails].join(" / "),
    item.form==="round"?"圆形端口与管端相接":"带对角线的矩形外框与管端相接"]);
  for(const item of plan.ducts){
    const conflict=item.section?.check==="plan_width_differs";
    const row=sheet.addRow([airRoleNames[item.role]+"直风管",item.layer,item.rails.join(" / "),item.meters,"m",item.planWidthMm,
      item.section?.text??null,item.section?.label??null,null,
      conflict?"图示宽度与标注不符":item.section?"图示宽度与标注首值吻合":"标注尺寸待核"]);
    row.getCell(4).numFmt='#,##0.000"（推算）"';
    if(conflict)for(const column of [6,7,8,10]){
      row.getCell(column).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFFFE9BD"}};
    }
  }
  for(let index=5;index<=sheet.rowCount;index++){
    const row=sheet.getRow(index);
    row.alignment={vertical:"middle",wrapText:true};
    row.height=37;
    for(const column of [3,8,9])row.getCell(column).alignment={horizontal:"left",vertical:"middle",wrapText:true};
    row.getCell(5).alignment={horizontal:"center",vertical:"middle"};
  }
  const lastColumn=hasSchedule?scheduleColumn+3:scheduleColumn-1;
  sheet.autoFilter={from:"A4",to:sheet.getColumn(lastColumn).letter+sheet.rowCount};
}
