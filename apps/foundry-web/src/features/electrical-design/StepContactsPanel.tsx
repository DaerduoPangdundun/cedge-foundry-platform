import {StudyLayout} from "./StudyLayout";
import {Button, Callout} from "@blueprintjs/core";
import {useMemo,useState} from "react";
import {CadStepAssemblyView} from "../cad-platform/workspace/cadProjectTools";
import type {ContactStudy} from "./cabinetStudy";

const annotations:never[]=[];
export function StepContactsPanel({study,zh}:{study:ContactStudy;zh:boolean}){
 const t=(a:string,b:string)=>zh?a:b;
 const c=study.record;
 const [mode,show]=useState(0),[index,select]=useState(0);
 const row=c.connections[index];
 const parts=useMemo(()=>{
  const ids=new Set<number>();
  for(const r of c.connections){
   if(mode===1&&r.phase===null || mode===2&&r.phase!==null || mode===4&&r!==row) continue;
   ids.add(r.bar);
   if(mode!==3){
    ids.add(r.bushing);
    if(r.housing!==null) ids.add(r.housing);
   }
  }
  return study.meshes.filter((_,i)=>ids.has(c.parts[i].originalId));
 },[mode,row,c,study.meshes]);
 const name=(id:number)=>c.parts.find(p=>p.originalId===id)!.name;
 return <StudyLayout zh={zh} title={c.source}
  list={<>
   <h3>{t("原图排件","Source bars")} · {c.connections.length}</h3>
   <div className="ed-study-list">{c.connections.map((r,i)=><Button key={r.bar} fill minimal alignText="left" active={i===index}
     onClick={()=>{select(i);show(4)}}>{r.phase??t("侧扩","Side")}　#{r.bar} · {t("套管","Bushing")} #{r.bushing}</Button>)}</div>
  </>}
  properties={<>
   <h3>#{row.bar} · {name(row.bar)}</h3>
   <strong>{t("套管端贴合","Bushing contact")} · #{row.bushing}</strong>
   <p>{row.area.toFixed(2)} mm²</p>
   <small>{name(row.bushing)}</small>
   <h3>{t("其余实体","Other solids")}</h3>
   {row.housing!==null?<p>{t("到半固封实体","To housing")} #{row.housing} · {row.distance.toFixed(3)} mm</p>:
     <p>{t("除套管外最近实体距离","Nearest solid excluding bushing")} · {row.distance.toFixed(3)} mm</p>}
   {row.near.map(n=><p key={n.body}>#{n.body} · {n.volume>0?t("交叠","Overlap")+" "+n.volume.toFixed(2)+" mm³":t("零距","Zero gap")}</p>)}
   <Callout intent="warning">{row.near.length?t("交叠和零距需结合装配图核实。","Check overlaps and touching parts against assembly drawings."):
     t("除套管外未检出接触。","No other contacting solid was found.")}</Callout>
   <small>{t("几何检查不能证明电气导通。局部视图隐藏其余实体，交叠计算仅对以下实体使用修复副本","Geometry cannot prove continuity. Other solids are hidden. Overlap tests used a repaired copy only for")} #{c.repaired}。</small>
  </>}
  tools={<>
    {[t("全部选件","All selected parts"),t("三相母线","Phase bars"),t("侧扩排","Side links"),
      t("只看铜排","Bars only"),t("选中端部","Selected pair")].map((v,i)=>
      <Button key={v} small active={mode===i} onClick={()=>show(i)} text={v}/>)}
  </>}
  footer={<>
   <div className="ed-notice"><strong>{t("原始 STEP 局部视图","Original STEP selection")} · {parts.length} / {c.total}</strong>
    <small title={c.sha256}>{t("相别取自零件名。棕色侧扩排未标相别，几何接触不能证明电气导通。","Phases from part names. Side links in brown have no phase. Geometry cannot prove continuity.")}</small>
   </div>
  </>}>
  <div className="ed-model"><CadStepAssemblyView parts={parts} annotations={annotations} meshUnits="m"/></div>
 </StudyLayout>;
}
