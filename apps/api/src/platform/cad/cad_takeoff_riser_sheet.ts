import type {Worksheet} from "exceljs";
import {cadHvacRiserSchedule} from "./quantities/cad_hvac_vertical_risers.js";
import type {CadHvacTakeoff} from "./quantities/cad_hvac_takeoff.js";
import {cadHvacDrainStackScenario} from "./quantities/cad_hvac_drain_stack.js";
import {drainSizingManual,type CadDrainSchedule} from "./quantities/cad_hvac_drain_schedule.js";

type Risers=NonNullable<CadHvacTakeoff["verticalRisers"]>;
type Header=(sheet:Worksheet,row:number,labels:string[])=>void;
type Title=(sheet:Worksheet,row:number,last:number,label:string)=>void;

export function writeCadHvacRiserSheet(sheet:Worksheet,r:Risers,head:Header,title:Title,drain?:CadDrainSchedule){
  const schedule=cadHvacRiserSchedule(r),views=new Map(r.views.map(v=>[v.frame,v]));
  const levels:(number|"RF")[]=[...schedule.floors,"RF"],first=5,last=first+levels.length-2,total=last+2;
  const levelRow=new Map(levels.map((l,i)=>[l,first+i])),gap=new Map(schedule.gaps.map(g=>[g.from,g]));
  const name=(level:number|"RF")=>level==="RF"?"屋面":level+"F";
  [22,20,30,19,21,18,22,21,24,66,26].forEach((width,index)=>sheet.getColumn(index+1).width=width);
  title(sheet,1,11,"立管跨层区间与标高测算");
  title(sheet,2,11,"蓝色单元格可录入同一基准的楼层标高（m）和来源。上下两层标高齐全且递增时计算净高。");
  title(sheet,3,11,"冷媒按同一系统的竖向路径计一次。冷凝水需确认同位圆之间竖向连续。接管偏移、安装长度和分管规格另核。");
  head(sheet,4,["楼层","楼层标高 m（填）","标高依据（填）","至楼层","区间净高 m","冷媒系统数","冷媒路径净高合计 m","冷凝水同位组数","冷凝水条件净高 m","冷媒系统编号","冷凝水组首圆句柄"]);
  for(const [i,l] of levels.entries()){
    const n=first+i,g=l==="RF"?undefined:gap.get(l),row=sheet.getRow(n);
    row.getCell(1).value=name(l);
    for(const col of [2,3])row.getCell(col).fill={type:"pattern",pattern:"solid",fgColor:{argb:"FFE6F3FD"}};
    row.getCell(2).numFmt="0.000";
    if(!g)continue;
    const next=levelRow.get(g.to);
    if(next===undefined)continue;
    row.getCell(4).value=name(g.to);
    row.getCell(5).value={formula:`IF(COUNT(B${n},B${next})=2,IF(B${next}>B${n},B${next}-B${n},""),"")`};
    row.getCell(6).value=g.cold.length;
    row.getCell(8).value=g.water.length;
    for(const [count,amount,ref] of [[g.cold.length,7,"F"],[g.water.length,9,"H"]] as const)
      if(count)row.getCell(amount).value={formula:`IF(ISNUMBER(E${n}),E${n}*${ref}${n},"")`};
    for(const c of [5,7,9])row.getCell(c).numFmt="0.000";
    row.getCell(10).value=g.cold.join(" / ");row.getCell(11).value=g.water.join(" / ")||null;
    row.getCell(10).alignment={wrapText:true,vertical:"middle"};row.height=Math.max(26,Math.ceil(g.cold.length/3)*15);
  }
  const sum=sheet.getRow(total);sum.getCell(1).value="所列跨层区间合计";sum.font={bold:true};
  for(const [count,countLetter,amount,amountLetter,items] of [[6,"F",7,"G",schedule.cold],[8,"H",9,"I",schedule.water]] as const){
    const range=countLetter+first+":"+countLetter+last,values=amountLetter+first+":"+amountLetter+last;
    sum.getCell(count).value={formula:"SUM("+range+")",result:items.reduce((n,v)=>n+v.floors.length,0)};
    sum.getCell(amount).value={formula:`IF(AND(COUNTIF(${range},">0")>0,COUNT(${values})=COUNTIF(${range},">0")),SUM(${values}),"")`};
    sum.getCell(amount).numFmt="0.000";
  }
  title(sheet,total+2,11,`外机点位图框 ${r.roof.frame}，标题 ${r.roof.label}。屋面大图框 ${r.roof.levelFrame}，屋面楼层文字 ${r.roof.levelLabel}。`);
  head(sheet,total+3,["冷媒系统","服务楼层","屋面圆位","屋面编号文字","屋面引线","屋面基线","跨层区间数","所跨区间的起层",""]);
  for(const [i,sys] of r.refrigerant.entries()){
    const t=sys.top.tag!,part=schedule.cold[i]!;
    sheet.addRow([sys.identifier,sys.serving.map(name).join(" / "),sys.top.circles.join(" / "),t.label,t.leader,t.baseline,
      part.floors.length,part.floors.map(name).join(" / ")]).getCell(8).alignment={wrapText:true};
    sheet.lastRow!.height=42;
  }
  title(sheet,sheet.rowCount+2,11,"每个圆位保留重合图元的全部句柄。平面同位对应、具名引线及可见接管逐处列示。");
  head(sheet,sheet.rowCount+1,["图面位置","楼层平面","系统或组首圆","原图圆句柄","平面内相对 X mm","平面内相对 Y mm","原图圆心 Z m","接管图元","编号文字","引线 / 基线","对应依据"]);
  const station=(kind:string,system:string,p:Risers["refrigerant"][number]["top"],basis:string)=>{
    const row=sheet.addRow([kind,p.frame===r.roof.frame?"屋面":views.get(p.frame)?.caption,system,p.circles.join(" / "),...p.localMm,
      p.modelElevationMeters,p.route??null,p.tag?.label??null,p.tag?p.tag.leader+" / "+p.tag.baseline:null,basis]);
    for(const i of [5,6,7])row.getCell(i).numFmt="0.000";
    row.alignment={wrapText:true,vertical:"middle"};row.height=30;
  };
  for(const sys of r.refrigerant){
    for(const p of sys.plans)station("冷媒平面圆位",sys.identifier,p,p.tag?"原图具名引线":"按已标系统的同位圆心推定");
    station("冷媒屋面圆位",sys.identifier,sys.top,"原图具名引线");
  }
  for(const group of r.condensate)for(const p of group.plans)
    station("冷凝水连接圆位",group.plans[0]!.circles[0]!,p,p.route?"平面管端与圆缘相接":"接管待核");
  for(const p of r.openDrain)station("冷凝水待核圆位","",p,"可见排水直管连接待核");
  const stacks=drain?cadHvacDrainStackScenario(r,drain):[];
  for(const stack of stacks){
    const start=sheet.rowCount+2;
    title(sheet,start,11,`冷凝水立管分径试算 · 同位圆组 ${stack.id} · ${stack.sections.length} 个跨层区间`);
    title(sheet,start+1,11,"假定图示同位圆上下连通，重力向下。只计上端楼层及以上汇入的负荷，不计下端楼层的接入。");
    title(sheet,start+2,11,"下限：图中已追通设备；上限：假设该范围内未接设备也接入同一立管。按 2 L/(HP·h)、2.8 kW/HP 试算。");
    title(sheet,start+3,11,"管径仅按美的 VC Pro §6.3 表 3-6.2 竖管参考表推算，不代替本项目系统图；下表不计立管底部出管。");
    sheet.getCell(start+4,1).value={text:"查看厂家手册",hyperlink:drainSizingManual};
    head(sheet,start+5,["上端","下端","上端原图圆位","已追通台数","已接容量 kW","上限容量 kW","下限 L/h","上限 L/h","推算管径","接点未确认的图块（共用楼层为同一图块）","净高 m（需录标高）"]);
    const inlets=new Map(stack.inletLoads.map(inlet=>[inlet.level,inlet]));
    for(const s of [...stack.sections].reverse()){
      const row=sheet.addRow([name(s.upper),name(s.lower),inlets.get(s.upper)?.circle,s.tracedUnits,s.knownKw,s.boundKw,
        s.lowerLph,s.upperLph,s.sizing?`PVC${s.sizing.size}（推算）`:"待核",s.unplaced.join(" / ")||null]);
      const height=levelRow.get(s.lower);
      if(s.sizing&&height!==undefined)row.getCell(11).value={formula:`IF(ISNUMBER(E${height}),E${height},"")`};
      for(const c of [5,6,7,8,11])row.getCell(c).numFmt="0.000";
      row.alignment={vertical:"middle",wrapText:true};row.height=27;
    }
  }
}
