import type {CadHvacTakeoff,HvacSourceSelection,HVAC_LAYERS} from "./cad_hvac_takeoff.js";

type Row = Record<string,string>;
type Line = CadHvacTakeoff["rows"][number];
const label=(row:Row)=>row.plainText?.trim()??"";
const at=(row:Row)=>[Number(row.insertX),Number(row.insertY)] as const;
const isNumeric=(row:Row)=>/^\d+(?:\.\d+)?$/u.test(label(row));

/** Recover only a complete, geometrically aligned pipe-diameter/thickness table. */
function copperTable(notes:Row[]){
  const titles=notes.filter(row=>/管径及最小壁厚选择表/u.test(label(row)));
  if(titles.length!==1)return {found:titles.length>0,rows:[]};
  const title=titles[0]!,[x,y]=at(title),h=Number(title.height);
  if(!Number.isFinite(x)||!Number.isFinite(y)||!(h>0))return {found:true,rows:[]};
  const below=(depth:number)=>(row:Row)=>{
    const [rx,ry]=at(row);
    return Math.abs(rx-x)<12*h&&ry<y&&ry>y-depth*h&&Number(row.rotation)===0;
  };
  const header=notes.filter(below(5));
  const diameters=header.filter(row=>/^铜管外径/u.test(label(row)));
  const thicknesses=header.filter(row=>/^铜管壁厚/u.test(label(row)));
  if(diameters.length!==1||thicknesses.length!==1)return {found:true,rows:[]};
  const rows=notes.filter(below(22)).filter(isNumeric);
  const column=(head:Row,low:number,high:number)=>rows.filter(row=>{
    const [rx,ry]=at(row),[hx,hy]=at(head);
    return ry<hy-0.35*h&&rx>hx-0.3*h&&rx<hx+2*h&&Number(label(row))>=low&&Number(label(row))<=high;
  });
  const sizes=column(diameters[0]!,3,150),walls=column(thicknesses[0]!,0.3,5);
  if(sizes.length<3||sizes.length!==walls.length||new Set(sizes.map(label)).size!==sizes.length)return {found:true,rows:[]};
  const used=new Set<Row>();
  const matches:Array<{diameter:Row;wall:Row}>=[];
  for(const diameter of sizes){
    const possible=walls.filter(row=>Math.abs(at(row)[1]-at(diameter)[1])<=0.25*h);
    if(possible.length!==1||used.has(possible[0]!))return {found:true,rows:[]};
    used.add(possible[0]!);
    matches.push({diameter,wall:possible[0]!});
  }
  return {found:true,rows:matches.sort((a,b)=>Number(label(a.diameter))-Number(label(b.diameter)))};
}

type DrainRow=Pick<Line,"id"|"unit"|"quantity"|"basis"|"sources">;

export function readHvacDesignNotes(texts:HvacSourceSelection,layers:typeof HVAC_LAYERS,condensate?:DrainRow,groups=[texts]){
  const all=readDesignNotes(texts,layers,condensate);
  if(groups.length===1)return all;
  const [project,...references]=groups.map(s=>readDesignNotes(s,layers,condensate));
  const ids=new Set([...all.rows,...project!.rows,...references.flatMap(s=>s.rows)].map(r=>r.id));
  const rows=[...ids].flatMap(id=>{
    const own=project!.rows.find(r=>r.id===id);
    if(own)return [own];
    const matching=references.flatMap(s=>s.rows.filter(r=>r.id===id));
    if(!matching.length)return [];
    const first=matching[0]!;
    if(matching.length===1)return [first];
    const sources=matching.flatMap(r=>r.sources.filter(s=>s.table==="texts")).slice(0,4);
    return [{...first,sources,basis:"design_note" as const,quantity:null,
      specification:"多个参照图涉及此分项",detail:"请核对本项目采用的图号和对应条款。"}];
  });
  const material=project!.terminalMaterialNotes?project:references.filter(s=>s.terminalMaterialNotes).length===1?
    references.find(s=>s.terminalMaterialNotes):undefined;
  return {rows,openItems:[...new Set([project!,...references].flatMap(n=>n.openItems))],
    copperInsulationThresholdMm:material?.copperInsulationThresholdMm,terminalMaterialNotes:material?.terminalMaterialNotes};
}

function readDesignNotes(texts:HvacSourceSelection,layers:typeof HVAC_LAYERS,condensate?:DrainRow){
  const notes=texts.rows.filter(row=>row.layer===layers.notes),rows:Line[]=[],openItems:string[]=[];
  const find=(candidates:Row[],pattern:RegExp)=>candidates.find(row=>pattern.test(label(row)));
  function add(id:string,family:Line["family"],name:string,specification:string,unit:Line["unit"],detail:string,evidence:Row[]){
    const handles=[...new Set(evidence.map(row=>row.handle).filter((value):value is string=>!!value&&/^[0-9a-f]{1,24}$/iu.test(value)))].slice(0,4);
    if(!handles.length)return;
    rows.push({id,family,name,specification,unit,quantity:null,basis:"design_note",detail,
      sources:[{table:"texts",snapshotId:texts.snapshotId,handles}]});
  }
  const copper=copperTable(notes);
  if(copper.found&&!copper.rows.length)openItems.push("copper_wall_table_unreconciled");
  for(const {diameter,wall} of copper.rows){
    add(`pipe:copper:${label(diameter)}`,"pipe","冷媒紫铜管",`Φ${label(diameter)} mm，最小壁厚 ${label(wall)} mm`,"m",
      "来源为原图配管选型表，各管径实际装用长度待核",[diameter,wall]);
  }
  const detailLayers=new Set<string>([layers.details,layers.fanCoilDetail,layers.outdoorDetail,layers.condensateRisers]);
  const designEvidence=texts.rows.filter(row=>row.layer===layers.notes||detailLayers.has(row.layer??""));
  const supported=[
    {id:"note:flexible",name:"帆布软接头",pattern:/帆布软接头/u,unit:"件",specification:"尺寸随接管截面"},
    {id:"note:return-air",name:"空调回风口",pattern:/^空调回风口$/u,unit:"件",specification:"原图回风构造"},
    {id:"note:supply-air",name:"空调送风口",pattern:/^空调送风口$/u,unit:"件",specification:"原图送风构造"},
    {id:"note:phenolic-duct",name:"酚醛风管",pattern:/^酚醛风管$/u,unit:"m²",specification:"适用管段按接管详图"},
    {id:"note:indoor-isolator",name:"室内机减振垫片",pattern:/室内机.*减振垫片/u,unit:"件",specification:"厂商隔振要求待核"},
    {id:"note:outdoor-pad",name:"室外机减震垫",pattern:/^减震垫$/u,unit:"件",specification:"屋面设备大样"},
    {id:"note:foundation",name:"室外机条形基础",pattern:/C30.*混凝土.*条形基础/u,unit:"m³",specification:"C30 混凝土"},
    {id:"note:anchors",name:"设备地脚螺栓",pattern:/设备基础.*地脚螺栓/u,unit:"套",specification:"按设备到货尺寸核定"},
    {id:"note:brackets",name:"管道及风管支吊架",pattern:/送风管.*支吊架/u,unit:"套",specification:"布置及型式待核"},
    {id:"note:drain-tie-in",name:"冷凝水接驳",pattern:/冷凝水.*地漏/u,unit:"处",specification:"就近接入地漏"},
  ] as const;
  const needed:Record<(typeof supported)[number]["id"],string>={
    "note:flexible":"详图标软接头，需逐台确定接管型式、数量及尺寸。",
    "note:return-air":"需将实际回风点位与回风构造、规格逐一对应。",
    "note:supply-air":"需将风口平面位置与送风用途及详图逐一对应。同一风口只计一次。",
    "note:phenolic-duct":"详图示酚醛风管，需确定各楼层采用此做法的接管及起止边界。",
    "note:indoor-isolator":"需厂家吊点及隔振件配置，按每台适用设备统计。",
    "note:outdoor-pad":"需屋面机组布点、机型和各机隔振垫数量。",
    "note:foundation":"需条基平面与大样对应、底标高和完整断面计算混凝土体积。",
    "note:anchors":"需设备底座样本、螺栓间距及逐台锚固套数。",
    "note:brackets":"需按路线核对支吊点、端距、共用支架和各型式数量。",
    "note:drain-tie-in":"需核对引线标注的排水接收点及实际接驳位置。",
  };
  for(const item of supported){
    const row=find(designEvidence,item.pattern);
    if(row)add(item.id,"accessory",item.name,item.specification,item.unit,needed[item.id],[row]);
  }
  const refrigerant=find(notes,/^\(?R410A\)?$/iu);
  if(refrigerant)add("note:refrigerant","insulation","制冷剂","R410A","kg","原图配管附表注明，按设备与管路确认充注量",[refrigerant]);
  const galvanized=find(notes,/镀锌铁皮风管.*橡塑保温厚度/u);
  if(galvanized)add("note:galvanized-duct","duct","镀锌铁皮风管","设计总说明","m²",
    "分材质面积按适用管段和局部详图核定",[galvanized]);
  const ductInsulation=galvanized&&/橡塑保温厚度\s*([≥>])\s*(\d+(?:\.\d+)?)\s*mm/iu.exec(label(galvanized));
  if(ductInsulation)add("note:duct-insulation","insulation","风管保温",`橡塑，厚度 ${ductInsulation[1]}${ductInsulation[2]} mm`,"m²",
    "保温面积按经确认适用的管段及其计量规则核定",[galvanized]);
  const sameLine=(anchor:Row,span:number)=>notes.filter(row=>Math.abs(at(anchor)[1]-at(row)[1])<=0.01&&
    Math.abs(at(anchor)[0]-at(row)[0])<=span*Number(anchor.height)).sort((a,b)=>at(a)[0]-at(b)[0]);
  const drainSubjects=notes.filter(row=>/^所有冷凝排水管应选用/u.test(label(row)));
  const drain=drainSubjects[0];
  const drainLine=drain?sameLine(drain,36):[];
  const b1=find(drainLine,/^B1$/iu),min=find(drainLine,/^\d+(?:\.\d+)?mm$/iu);
  const insulationRequired=find(drainLine,/保温用不低于/u);
  if(drain&&b1&&min&&insulationRequired){
    const finish=find(drainLine,/^级发泡橡塑隔热材料保温[。.]?$/u);
    const reconstructed=drainLine.map(label).join("").replace(/\s+/gu,"");
    const appliesToAll=drainSubjects.length===1&&finish&&
      /^(?:\d+[.．、])?所有冷凝排水管应选用U-?PVC管[,，]安装斜度至少为\d+\/\d+[,，]保温用不低于\d+(?:\.\d+)?mm厚的难燃B1级发泡橡塑隔热材料保温[。.]?$/iu.test(reconstructed);
    add("note:drain-insulation","insulation","冷凝水管保温",`B1 级发泡橡塑，厚度≥${label(min)}`,"m",
      "原图冷凝排水说明，按最终管径和实长核算",[drain,insulationRequired,min,b1]);
    const row=rows.find(row=>row.id==="note:drain-insulation");
    const ledger=condensate?.sources.find(source=>source.table==="quantity_primitives"&&source.handles.length);
    const geometry=condensate?.sources.find(source=>source.table==="entities"&&source.handles.length);
    if(row&&appliesToAll&&condensate?.id==="pipe:condensate"&&condensate.basis==="source_pipe_route_length"&&
      condensate.unit==="m"&&condensate.quantity!==null&&ledger&&geometry){
      row.quantity=condensate.quantity;
      row.basis="source_insulation_covered_length";
      row.detail="按原图全覆盖条款计已识别路由的保温长度。立管高差和实际坡长待核。";
      row.sources.push(geometry,ledger);
    }
  }
  const copperInsulation=find(notes,/冷媒管采用.*难燃.*橡塑.*保温/u);
  const pairNotes=notes.filter(r=>/冷媒气液管.*(?:采用|使用).*紫铜管/u.test(label(r)));
  const pairHandle=pairNotes.length===1?pairNotes[0]!.handle:undefined;
  let copperInsulationThresholdMm:number|undefined;
  let copperBands:{thresholdMm:number;lowerMm:number;upperMm:number;handles:string[]}|undefined;
  const sizeRule=find(notes,/^小于等于$/u);
  if(copperInsulation&&sizeRule&&Math.abs(at(copperInsulation)[1]-at(sizeRule)[1])<8*Number(sizeRule.height)){
    const line=sameLine(sizeRule,32),mm=line.filter(row=>/^\d+(?:\.\d+)?mm[,，]?$/iu.test(label(row)));
    const bigger=find(line,/铜管外径大于/u);
    if(bigger&&mm.length===4&&label(mm[0]!).replace(/[,，]/u,"")===label(mm[2]!)){
      const threshold=label(mm[2]!);
      copperInsulationThresholdMm=Number.parseFloat(threshold);
      const handles=[copperInsulation,sizeRule,mm[0]!,mm[1]!,bigger,mm[2]!,mm[3]!].map(r=>r.handle);
      if(handles.every((h):h is string=>!!h&&/^[a-f0-9]{1,24}$/iu.test(h))&&copperInsulationThresholdMm>0){
        const lowerMm=Number.parseFloat(label(mm[1]!)),upperMm=Number.parseFloat(label(mm[3]!));
        if(lowerMm>0&&upperMm>0)copperBands={thresholdMm:copperInsulationThresholdMm,lowerMm,upperMm,handles};
      }
      add("note:copper-insulation-lower","insulation","冷媒管保温",`难燃橡塑 ${label(mm[1]!)}（铜管外径≤${threshold}）`,"m",
        "按原图外径和保温厚度分档，分管径数量待核",[copperInsulation,sizeRule,mm[0]!,mm[1]!]);
      add("note:copper-insulation-upper","insulation","冷媒管保温",`难燃橡塑 ${label(mm[3]!)}（铜管外径>${threshold}）`,"m",
        "按原图外径和保温厚度分档，分管径数量待核",[copperInsulation,bigger,mm[2]!,mm[3]!]);
    }
  }
  const abs=find(notes,/^ABS[,，]?$/iu);
  const diffuser=abs&&find(sameLine(abs,24),/散流器及百叶/u);
  if(abs&&diffuser)add("note:diffuser","accessory","散流器及百叶","ABS，另有说明者按原图","件",
    "原图总说明，核对具体风口图块和实际部位",[diffuser,abs]);
  const terminalMaterialNotes=pairHandle&&/^[a-f0-9]{1,24}$/iu.test(pairHandle)?
    {copperNote:pairHandle,...(copperBands?{insulation:copperBands}:{})}:undefined;
  return {rows,openItems,copperInsulationThresholdMm,terminalMaterialNotes};
}
