import {Button,Callout,HTMLSelect} from "@blueprintjs/core";
import {useState} from "react";
import {bindingFor,checkPrimary,linksFromTags,terminalBundles,type MappedLink} from "./primaryBinding";
import {usableNet,type PrimaryGraph} from "./primaryGraph";
import type {Plan,Terminal} from "./terminalPlan";

export function PrimaryConnections({plan,graph,zh,apply}:{plan:Plan;graph:PrimaryGraph;zh:boolean;apply:(plan:Plan)=>void}){
 const t=(a:string,b:string)=>zh?a:b;
 const [pending,setPending]=useState<MappedLink[]>([]);
 const [index,select]=useState(()=>Math.max(0,graph.nets.findIndex(usableNet)));
 const [a,source]=useState(""),[b,target]=useState(""),[left,start]=useState(""),[right,end]=useState("");
 const net=graph.nets[index],valid=graph.nets.filter(usableNet);
 const tagged=linksFromTags(graph,plan.terminals);
 const used=new Set(pending.flatMap(l=>[l.from,l.to]));
 const free=plan.terminals.filter(p=>!used.has(p.id));
 const starts=terminalBundles(free.filter(p=>p.side==="from"));
 const first=left?starts[Number(left)]:undefined;
 const ends=terminalBundles(free.filter(p=>p.side==="to")).filter(g=>g.map(t=>t.phase).join()===first?.map(t=>t.phase).join());
 const last=right?ends[Number(right)]:undefined;
 const startPort=net?.ports.length===2?(a||net.ports[0].key):a;
 const endPort=net?.ports.length===2?net.ports.find(p=>p.key!==startPort)!.key:b;
 const reset=()=>{source("");target("");start("");end("")};
 function stage(rows:MappedLink[],mode:"manual"|"tags"){
  const candidate={...plan,stage:"links" as const,selected:undefined,links:rows.map(({from,to})=>({from,to})),primary:bindingFor(rows,graph.layerId,mode)};
  return checkPrimary(candidate,graph)==="ok"?candidate:undefined;
 }
 const auto=stage(tagged,"tags"),manual=stage(pending,"manual");
 const labels=(row:Terminal[])=>row.map(t=>t.id).join(" · ");
 const ports=new Map(graph.nets.flatMap(n=>n.ports.map(p=>[p.key,p.label] as const)));
 const issue=(n:typeof net)=>n.ambiguous?t("交点待确认","Ambiguous"):n.loop?t("器件两端同网","Both pins on one net"):
   n.openEnds?t("线端悬空","Open wire"):n.ports.length<2?t("缺少器件接点","Missing pins"):n.ports.length>2?t("分支","Branch"):t("直连","Pair");
 const netTitle=(n:typeof net,i:number)=>"#"+(i+1)+" · "+issue(n)+" · "+n.ports.length+t(" 个接点"," ports");
 return <div className="ed-primary">
  <div className="ed-points">
   <div><span>{t("可配对网络","Usable nets")}</span><b>{valid.length} / {graph.nets.length}</b></div>
   <div><span>{t("未接线的图上引脚","Unused symbol pins")}</span><b>{graph.loose.length}</b></div>
   {graph.ignored>0&&<div><span>{t("未作为导线的图元","Other objects ignored")}</span><b>{graph.ignored}</b></div>}
  </div>
  {auto&&!pending.length&&<Button fill intent="primary" icon="exchange" text={t("按图上编号读入 ","Read tagged pairs · ")+tagged.length}
    onClick={()=>apply(auto)}/>}
  <small>{t("读入后将替换现有配对。确认连线后再试排。","Applying replaces the pair list. Confirm the links before routing.")}</small>
  <details open={!auto}>
   <summary>{t("手动指定接点","Map ports manually")}</summary>
   <div className="ed-map-fields">
    {!!graph.nets.length&&<label>{t("选择网络","Choose net")}
     <HTMLSelect fill value={index} onChange={e=>{select(Number(e.target.value));reset()}}>
      {graph.nets.map((n,i)=><option key={i} value={i}>{netTitle(n,i)}</option>)}
     </HTMLSelect>
    </label>}
    {net&&<div className="ed-primary-ports">{net.ports.map(p=><div key={p.key}>{p.label} mm</div>)}</div>}
    {!net||!usableNet(net)?<small>{t("请核对图层、接点与悬空线端。","Review layers, ports and open ends.")}</small>:<>
     <label>{t("图上起点","Start port")}<HTMLSelect fill value={startPort} onChange={e=>{source(e.target.value);target("")}}>
      {net.ports.length>2&&<option value="">{t("选择接点","Choose port")}</option>}
      {net.ports.map(p=><option value={p.key} key={p.key}>{p.label}</option>)}
     </HTMLSelect></label>
     {net.ports.length>2&&<label>{t("图上终点","End port")}<HTMLSelect fill value={endPort} onChange={e=>target(e.target.value)}>
      <option value="">{t("选择接点","Choose port")}</option>
      {net.ports.filter(p=>p.key!==a).map(p=><option value={p.key} key={p.key}>{p.label}</option>)}
     </HTMLSelect></label>}
     <label>{t("对应起点孔位","Start landings")}<HTMLSelect fill value={left} onChange={e=>{start(e.target.value);end("")}}>
      <option value="">{t("选择单孔或三相组","Choose one or three phases")}</option>
      {starts.map((g,i)=><option key={i} value={i}>{labels(g)}</option>)}
     </HTMLSelect></label>
     <label>{t("对应终点孔位","End landings")}<HTMLSelect fill disabled={!first} value={right} onChange={e=>end(e.target.value)}>
      <option value="">{t("选择对应孔位","Choose matching landings")}</option>
      {ends.map((g,i)=><option key={i} value={i}>{labels(g)}</option>)}
     </HTMLSelect></label>
     <Button fill icon="plus" disabled={!first||!last||!startPort||!endPort} text={t("加入待核对","Stage pairs")} onClick={()=>{
      if(first&&last)setPending([...pending,...first.map((p,i)=>({from:p.id,to:last[i].id,start:startPort,end:endPort}))]);
      reset();
     }}/>
    </>}
    {!!pending.length&&<>
     <h3>{t("待核对","Staged")} · {pending.length} / {plan.terminals.length/2}</h3>
     {pending.map((p,i)=><Button key={p.from} minimal fill alignText="left" icon="cross" title={ports.get(p.start)+" → "+ports.get(p.end)}
      text={p.from+" → "+p.to} onClick={()=>{setPending(pending.filter((_,j)=>j!==i));reset()}}/>)}
     {!manual&&!free.length&&<Callout intent="warning">{t("分支尚未完整覆盖，请逐相核对所有接点。","Each phase must span every port on its selected net.")}</Callout>}
     <Button fill disabled={!manual} text={t("采用图上配对","Use mapped pairs")} onClick={()=>manual&&apply(manual)}/>
    </>}
    <small>{t("只布已选网络，每相分支需要独立孔位。","Only selected nets are routed. Use separate holes per branch.")}</small>
   </div>
  </details>
  <details>
   <summary>{t("如何识别导线","How wires are traced")}</summary>
   <small>{t("只核对所选图层的直线、开放直折线与图块接点。线端落在另一条线上形成分支，普通交叉不相连。","Only straight wires and open straight paths on the selected layer are traced. Wire ends form taps. Plain crossings stay separate.")}</small>
  </details>
 </div>;
}
