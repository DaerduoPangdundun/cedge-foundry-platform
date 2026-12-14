import {StudyLayout} from "./StudyLayout";
import {Button,Callout,HTMLSelect} from "@blueprintjs/core";
import {useMemo,useState} from "react";
import {CadStepAssemblyView} from "../cad-platform/workspace/cadProjectTools";
import {cabinetParts,type CabinetStudy,type CabinetView} from "./cabinetStudy";

const annotations:never[]=[];
export function CabinetPanel({study,zh}:{study:CabinetStudy;zh:boolean}){
 const t=(a:string,b:string)=>zh?a:b;
 const [view,setView]=useState<CabinetView>("assembly");
 const [index,select]=useState(0),[issue,pick]=useState(0),[door,setDoor]=useState(false);
 const c=study.record,r=c.routes[index],hit=c.issues[issue];
 const parts=useMemo(()=>cabinetParts(study,view,index,door,issue),[study,view,index,door,issue]);
 const name=(id:number)=>c.parts[id-1].name;
 const label=(tag:string)=>c.devices.find(d=>d.tag===tag)?.model??t("横母排","Collector");
 const switches=c.devices.filter(d=>d.routed).length;
 return <StudyLayout zh={zh} title={c.source}
  list={<>
   <h3>{t("铜排连接","Copper links")} · {c.routes.length}</h3>
   <div className="ed-study-list">{c.routes.map((link,i)=><Button key={link.body} alignText="left" fill minimal
    active={view==="route"&&index===i} onClick={()=>{select(i);setView("route")}}>
    <strong>P{link.pole}</strong>　{link.start} → {link.end}
   </Button>)}</div>
  </>}
  properties={<>
   <h3>{t("连接详情","Link details")} · P{r.pole}</h3>
   <p>{r.start} · {label(r.start)}<br/>{r.end} · {label(r.end)}</p>
   <p>{t("连接排孔数","Link bores")} · {r.holes}<br/>{t("两端贴合面积","Contact areas")}<br/>{r.areas.map(n=>n.toFixed(2)).join(" / ")} mm²</p>
   <small>{t("选中连接时端盖半透明，便于检查端子。","Terminal covers become translucent in the selected link view.")}</small>
   <h3>{t("装配记录","Assembly record")}</h3>
   <small>{t("仅用于几何试装。辅助器件只验证安装位置，接线、额定值、紧固和绝缘条件尚未核定。","Geometry trial only. Auxiliary placement, no wiring. Ratings, fastening and insulation require review.")}</small>
   <small title={c.sha256}>STEP SHA-256 · {c.sha256.slice(0,16)}…</small>
  </>}
  tools={<>
    <Button small active={view==="assembly"} onClick={()=>setView("assembly")} text={t("整柜","Assembly")}/>
    <Button small active={view==="copper"} onClick={()=>setView("copper")} text={t("仅铜排","Copper only")}/>
    <Button small active={view==="route"} onClick={()=>setView("route")} text={t("选中连接","Selected link")}/>
    {view==="assembly"&&c.parts.some(p=>p.hide)&&<Button small active={door} onClick={()=>setDoor(!door)}
      text={door?t("隐藏门组件","Hide door group"):t("显示门组件","Show door group")}/>}
    {hit&&<Button small intent="warning" active={view==="issues"} onClick={()=>setView("issues")}
       text={t("交叠复核","Review overlaps")+" · "+c.issues.length}/>}
  </>}
  footer={<>
   <div className="ed-notice"><strong>{t("已接器件","Connected components")} {switches} · {t("接触面","Contact pairs")} {c.contacts} · {t("可见实体","Visible solids")} {parts.length} / {c.parts.length}</strong>
    <small>{t("原生 STEP 只读视图。P1–P4 为孔位顺序，未指定相序或中性极。","Read-only STEP. P1–P4 indicate landing order. Phase assignments are unverified.")}</small>
   </div>
  </>}>
   {hit&&view==="issues"&&<Callout className="ed-overlap" intent="warning">
     <strong>{t("待复核的交叠","Overlaps to review")} · {c.issues.length}</strong>
     <HTMLSelect aria-label={t("选择交叠","Select overlap")} value={issue}
       onChange={e=>{pick(Number(e.target.value));setView("issues")}}>
       {c.issues.map((h,i)=><option key={i} value={i}>{name(h.a)} / {name(h.b)}</option>)}
     </HTMLSelect>
     <div>{hit.mm3.toFixed(3)} mm³</div>
   </Callout>}
  <div className="ed-model"><CadStepAssemblyView parts={parts} annotations={annotations} meshUnits="m"/></div>
 </StudyLayout>;
}
