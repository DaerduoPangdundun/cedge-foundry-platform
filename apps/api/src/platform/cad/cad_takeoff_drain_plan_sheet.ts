import type {Worksheet} from "exceljs";
import type {CadHvacTakeoff} from "./quantities/cad_hvac_takeoff.js";
import {drainBasisNames,drainRoleNames,drainSizingManual,type CadDrainSchedule} from "./quantities/cad_hvac_drain_schedule.js";
import type {CadDrainConnectionScenario} from "./quantities/cad_hvac_drain_connections_scenario.js";

type Header=(s:Worksheet,row:number,values:string[])=>void;
type Title=(s:Worksheet,row:number,columns:number,label:string)=>void;
export function writeCadDrainPlanSheet(ws:Worksheet,t:CadHvacTakeoff,head:Header,title:Title,schedule:CadDrainSchedule,option?:CadDrainConnectionScenario){
  const net=t.condensateNetwork!;
  const {floors}=schedule;
  const marks=new Map(net.joins.map(j=>[j.first+"/"+j.second,j])),num="0.000000";
  [16,18,20,19,20,19,22,20,22,22,22,20,25,24,65,65,18,18,24,20,23,16,20,20].forEach((width,i)=>ws.getColumn(i+1).width=width);
  title(ws,1,16,"冷凝水水平管网 · 从室内机管端追到立管圆缘");
  title(ws,2,16,"原图直管按几何量测。连续长度按断口两端在平面内接续，扣除已画出的重合管段。楼层倍数取自图框，竖向长度、实际坡长及安装余量另核。");
  title(ws,3,16,"逐段制冷量取自接入室内机的 QL 文字。分径汇总及试算条件见「冷凝水分径」。未归机管端及本平面待接设备各自列示。");
  title(ws,4,16,"原图 SHA-256  "+t.sourceSha256);
  head(ws,5,["楼层平面","立管圆位","原图直管 m","断口原端距 m","已绘重叠 m","断口净补 m","接续平面长 m","图框层数","原图展开 m","净补展开 m","接续展开 m","接入室内机","接入制冷量 kW","未归机管端数","本平面待接设备"]);
  for(const {n,flow:f,label,floors:levels} of floors){
    const copies=levels?.length,row=ws.addRow([label,n.circle,f.drawn,f.gapGross,f.overlap,null,null,copies,null,null,null,f.paths.length,f.knownKw,f.openEnds.length,f.unplaced.join(" / ")||null]);
    const k=row.number;
    row.getCell(6).value={formula:`D${k}-E${k}`,result:f.gaps};
    row.getCell(7).value={formula:`C${k}+F${k}`,result:f.projected};
    if(copies)for(const [c,src,q] of [[9,"C",f.drawn],[10,"F",f.gaps],[11,"G",f.projected]] as const)row.getCell(c).value={formula:`${src}${k}*H${k}`,result:q*copies};
    for(const c of [3,4,5,6,7,9,10,11])row.getCell(c).numFmt=num;
  }
  const sum=ws.addRow(["所列管网合计"]),last=sum.number-1;sum.font={bold:true};
  for(const c of [3,4,5,6,7,9,10,11,12,13,14]){
    const cells=Array.from({length:floors.length},(_,i)=>ws.getCell(6+i,c));
    if(!cells.every(cell=>cell.formula?typeof cell.result==="number":typeof cell.value==="number"))continue;
    const v=cells.reduce((s,cell)=>s+Number(cell.formula?cell.result:cell.value),0),column=ws.getColumn(c).letter;
    sum.getCell(c).value={formula:`SUM(${column}6:${column}${last})`,result:Number(v.toFixed(9))};
    if(c<=11)sum.getCell(c).numFmt=num;
  }
  title(ws,sum.number+2,16,"设备管端至立管圆缘的路径长度。不同室内机可以共用下游管段，管网总长按上表计算。");
  head(ws,sum.number+3,["楼层平面","室内机","平面接管","机壳边","制冷量文字","标注 kW","立管圆位","路径原图 m","路径净补 m","接续路径 m"]);
  for(const {n,flow,label} of floors)for(const p of flow.paths){
    const row=ws.addRow([label,p.unit,p.route,p.face,p.label,p.kw,n.circle,p.drawn,p.gaps,p.meters]);
    for(const c of [8,9,10])row.getCell(c).numFmt=num;
  }
  title(ws,ws.rowCount+2,16,"逐区间汇流与原图里程。由靠立管一端向上游列示。断口里程从第一根管的断口端起算，绘制管段的里程从原线起点起算。");
  const sectionHead=ws.rowCount+1;
  head(ws,sectionHead,["楼层平面","立管圆位","依据","管段／断口第一端","断口第二端","近立管里程 m","远立管里程 m","区间长度 m","远端至圆缘 m","上游已定位设备","已定位制冷量 kW","未归机管端数","弧标记","横穿冷媒管","上游设备句柄","未归机管端句柄","排水用途","试算规格","选径依据","已接流量 L/h","本层流量上限 L/h","图示层数","展开原图 m","展开净补 m"]);
  if(option){
    for(const [i,value] of ["近接修剪后规格","近接修剪后段长 m","采用的图面接法"].entries()){
      const cell=ws.getCell(sectionHead,25+i);cell.value=value;cell.style={...ws.getCell(sectionHead,24).style};
      ws.getColumn(25+i).width=i===2?63:25;
    }
  }
  for(const {n,flow,label,sizes,floors:levels} of floors)for(const [index,e] of flow.sections.entries()){
    const j=e.joinTo?marks.get(e.route+"/"+e.joinTo):undefined;
    const v=sizes[index]!,copies=levels?.length;
    const row=ws.addRow([label,n.circle,e.joinTo?"平面接续":"原图直管",e.route,e.joinTo,e.nearMeters,e.farMeters,e.length,e.toRiser,e.units.length,e.kw,e.open.length,j?.marker,j?.crossing,
      [...e.units].sort().join(" / ")||null,[...e.open].sort().join(" / ")||null,drainRoleNames[v.role],v.size?"PVC"+v.size:"待核",drainBasisNames[v.basis],v.flow,v.upperFlow,copies]);
    if(copies){
      const k=row.number;
      row.getCell(23).value={formula:'IF(C'+k+'="原图直管",H'+k+'*V'+k+',0)',result:e.joinTo?0:e.length*copies};
      row.getCell(24).value={formula:'IF(C'+k+'="平面接续",H'+k+'*V'+k+',0)',result:e.joinTo?e.length*copies:0};
    }
    for(const c of [20,21,23,24])row.getCell(c).numFmt=num;
    const alt=option?.intervals.get(n.circle)?.get(index);
    if(alt){
      row.getCell(25).value=alt.meters===0?"修剪":alt.size?"PVC"+alt.size:"待核";
      row.getCell(26).value=alt.meters;row.getCell(26).numFmt=num;row.getCell(27).value=alt.reason;
    }
    for(const c of [6,7,8,9])row.getCell(c).numFmt=num;
    row.getCell(15).alignment={wrapText:true,vertical:"middle"};row.height=Math.max(17,16*Math.ceil(e.units.length/8));
  }
  const end=ws.rowCount;
  ws.autoFilter=`A${sectionHead}:${option?"AA":"X"}${end}`;
  const overlaps=floors.flatMap(f=>f.n.plan!.overlaps.map(v=>({...v,label:f.label})));
  if(overlaps.length){
    title(ws,ws.rowCount+2,16,"断口内已画出的管线。这一段已计在原图直管中，从断口净补量扣除。");
    head(ws,ws.rowCount+1,["楼层平面","断口第一端","断口第二端","已绘管段","断口起里程 m","断口止里程 m","已绘重叠 m"]);
    for(const o of overlaps){
      const row=ws.addRow([o.label,o.first,o.second,o.route,o.fromMeters,o.toMeters,o.toMeters-o.fromMeters]);
      for(const c of [5,6,7])row.getCell(c).numFmt=num;
    }
  }
  return {first:sectionHead+1,end};
}

export function writeCadDrainSizeSheet(ws:Worksheet,schedule:CadDrainSchedule,range:{first:number;end:number},head:Header,title:Title,option?:CadDrainConnectionScenario){
  const {plan,expanded,groups,definition}=schedule,num="#,##0.000000";
  [18,19,24,20,19,22,20,20,22,20].forEach((w,i)=>ws.getColumn(i+1).width=w);
  title(ws,1,10,"冷凝水水平排水管工程量");
  title(ws,2,10,"同一管段只计一次。原线取图上几何，接续长度加回跨线断口并扣除重叠。竖向另见「立管跨层与标高」。");
  title(ws,3,10,definition?"管径为美的 VC Pro 工况试算。设备块 "+definition.handle+"（"+definition.name+"）标有品牌，最终系列和机口尺寸待核。":"用途按图示设备与汇流接点划分，实际规格待设备及设计资料。");
  title(ws,4,10,definition?"试算采用水平坡度 1%，图注 QL 暂按每匹 2.8 kW 折算，按每匹每小时 2 L 估水量。规格沿用厂家 PVC 标法，须容纳所选机型排水口。":"原图接续、各段上游设备、图框层数及来源句柄见「冷凝水汇流区间」。");
  head(ws,5,["范围","原图直管 m","断口净补 m","接续水平长 m","平面区间数","图示楼层数"]);
  const detailRange=(col:string)=>"'冷凝水汇流区间'!$"+col+"$"+range.first+":$"+col+"$"+range.end;
  const groupStart=10,last=groupStart+groups.length-1;
  const numberCell=(row:number,c:number,formula:string,result:number)=>{
    const cell=ws.getCell(row,c);cell.value={formula,result};cell.numFmt=num;
  };
  const count=groups.reduce((a,g)=>a+g.count,0);
  ws.getRow(6).values=[schedule.complete?"各平面计一次":"已追通平面",null,null,null,count];
  ws.getRow(7).values=["按图示楼层展开",null,null,null,null,expanded?schedule.floorCount:null];
  const totalRow=last+1;
  for(const [row,a,columns] of [[6,plan,["D","E","F"]],[7,expanded,["G","H","I"]]] as const){
    if(a)for(const [i,v] of [a.drawn,a.gap,a.total].entries())numberCell(row,i+2,columns[i]+totalRow,v);
  }
  head(ws,9,["用途","试算规格","选径依据","原图直管 m","断口净补 m","每图计一次 m","展开直管 m","展开净补 m","展开接续量 m","平面区间数"]);
  for(const [i,g] of groups.entries()){
    const k=groupStart+i,w=ws.getRow(k);w.values=[drainRoleNames[g.role],g.size?"PVC"+g.size:"待核",drainBasisNames[g.basis]];
    const match=[detailRange("Q"),"A"+k,detailRange("R"),"B"+k,detailRange("S"),"C"+k].join(",");
    const sum=(col:string,condition="")=>"SUMIFS("+detailRange(col)+","+match+condition+")";
    numberCell(k,4,sum("H",","+detailRange("C")+',"原图直管"'),g.plan.drawn);
    numberCell(k,5,sum("H",","+detailRange("C")+',"平面接续"'),g.plan.gap);
    numberCell(k,6,"D"+k+"+E"+k,g.plan.total);
    if(g.expanded){
      numberCell(k,7,sum("W"),g.expanded.drawn);numberCell(k,8,sum("X"),g.expanded.gap);
      numberCell(k,9,"G"+k+"+H"+k,g.expanded.total);
    }
    w.getCell(10).value={formula:"COUNTIFS("+match+")",result:g.count};
  }
  const total=ws.getRow(totalRow);total.values=["合计"];total.font={bold:true};
  for(const [i,v] of [plan.drawn,plan.gap,plan.total,expanded?.drawn,expanded?.gap,expanded?.total,count].entries()){
    if(v===undefined)continue;
    const col=ws.getColumn(i+4).letter;numberCell(totalRow,i+4,"SUM("+col+groupStart+":"+col+last+")",v);
  }
  total.getCell(10).numFmt="0";
  let next=totalRow+2;
  if(definition){
    title(ws,next++,10,"单机支管按该机流量选档，共用管从 PVC40 起选。若尚有未归机管端，只有已知负荷与整层负荷上限落在同档时才给出共用管规格。");
    title(ws,next++,10,"楼层上限假定只收集本层所画设备的排水。设备接管、实际使用的坡度、跨层来水或最终系列有变化时须复核。");
    const link=ws.getCell(next++,1);link.value={text:"美的 VC Pro 工程手册 · 第 3 部分 §6.3 表 3-6.1",hyperlink:drainSizingManual};link.font={color:{argb:"FF155B85"},underline:true};
  }
  const pending=schedule.floors.flatMap(f=>f.flow.sections.flatMap((e,i)=>f.sizes[i]!.size===null?[{f,e}]:[]));
  if(pending.length){
    title(ws,++next,10,"待确认规格的区间");
    head(ws,++next,["楼层","管段第一端","断口第二端","近端里程 m","远端里程 m","水平长度 m","图示层数","展开长度 m","上游已接设备","待归机管端"]);
    for(const {f,e} of pending){
      const k=++next,copies=f.floors?.length;ws.getRow(k).values=[f.label,e.route,e.joinTo,e.nearMeters,e.farMeters,e.length,copies,null,e.units.join(" / "),e.open.join(" / ")];
      for(const c of [4,5,6])ws.getCell(k,c).numFmt=num;
      if(copies)numberCell(k,8,"F"+k+"*G"+k,e.length*copies);
    }
  }
  if(option){
    title(ws,next+=2,10,"若补接邻近机壳并修剪交点外伸");
    title(ws,++next,10,"按上表同一坡度和选径规则复算。补接只取与机壳边垂直、唯一对应的短距。修剪只取同一直管越过已接管交点的短尾。");
    head(ws,++next,["楼层","处理假设","原管段","管端","设备或相接原线","机壳边","图示差额 m","图示层数","展开差额 m"]);
    const first=next+1;
    for(const {floor,edit,copies} of option.changes){
      const k=++next,diff=edit.kind==="bridge"?edit.meters:-edit.meters;
      ws.getRow(k).values=[floor,edit.kind==="bridge"?"补接机壳":"修剪越接点管尾",edit.route,edit.end===0?"起点":"终点",
        edit.unit?.equipment??edit.proof.join(" / "),edit.unit?.nearContact?.face??null,diff,copies];
      ws.getCell(k,7).numFmt=num;if(copies)numberCell(k,9,"G"+k+"*H"+k,diff*copies);
    }
    const lastEdit=next,compare=++next;ws.getRow(compare).values=["调整后水平总长"];
    numberCell(compare,7,"D6+SUM(G"+first+":G"+lastEdit+")",option.plan);
    if(option.expanded!==null)numberCell(compare,9,"D7+SUM(I"+first+":I"+lastEdit+")",option.expanded);
    ws.getCell("A8").value=option.expanded!==null?"近接修剪后 · 展开":"近接修剪后 · 各图";
    numberCell(8,4,(option.expanded!==null?"I":"G")+compare,option.expanded??option.plan);
    head(ws,next+=2,["用途","条件规格","各平面计一次 m","按图示楼层展开 m"]);
    for(const g of option.groups){
      const k=++next;ws.getRow(k).values=[drainRoleNames[g.role],g.size?"PVC"+g.size:"待核",g.plan,g.expanded];
      for(const c of [3,4])ws.getCell(k,c).numFmt=num;
    }
    const leftover=option.remaining.map(r=>r.floor+" "+r.unit).join("、");
    if(leftover)title(ws,++next,10,"仍缺排水接点的室内机："+leftover+"。如需另敷支管，应按设计接点及新增路径另计。");
    title(ws,++next,10,"逐区间的改动量和对应句柄见「冷凝水汇流区间」最后三列。");
  }
}
