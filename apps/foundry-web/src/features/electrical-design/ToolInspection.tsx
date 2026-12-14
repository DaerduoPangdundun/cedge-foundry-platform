import {Button,ButtonGroup,HTMLSelect} from "@blueprintjs/core";
import type {SolidStudy} from "./solidRouting";
import type {Connection,Path} from "./terminalPlan";
import {stationary,type Side,type Gauge} from "./toolAccess";

type Props={study:SolidStudy;links:Connection[];paths?:Path[];index:number;select:(i:number)=>void;
 side:Side;focus:(side:Side)=>void;choose:(i:number)=>void;locked:boolean;zh:boolean};

function size(g:Gauge,zh:boolean) {
 const direction=g.travel.map((n,i)=>n?(n>0?"+":"−")+"XYZ"[i]:"").join("");
 return (direction||(zh?"轴向":"Axial"))+"  Ø"+g.diameter+" × "+g.depth+" mm";
}

export function ToolInspection({study,links,paths,index,select,side,focus,choose,locked,zh}:Props){
 const t=(a:string,b:string)=>zh?a:b;
 const a=study.access!,g=a.gauges[a[side]],probe=g.probes.find(p=>p.from===links[index].from)!;
 const candidates=new Set(paths?.map(p=>p.solid!.key));
 const fixed=stationary(probe,!!study.obstruction?.enabled);
 const asGap=(v:number)=>v>=3?"≥ 3 mm":v.toFixed(3)+" mm";
 const clearance=(rows:[string|number,number,number][])=>asGap(Math.min(3,...rows.map(r=>r[1])));
 const trials=probe.choices.filter(([key])=>candidates.has(key));
 const nearest=[...fixed].sort((a,b)=>a[1]-b[1]||b[2]-a[2])[0];
 const denied=probe.choices.filter(([,v])=>v<=a.margin);
 const stroke=Math.hypot(...g.travel);
 const sides=["start","end"] as const;
 return <>
  <h3>{t("工具空间","Tool clearance")}</h3>
  <HTMLSelect fill aria-label={t("检查连接","Inspect link")} value={index} onChange={e=>select(Number(e.target.value))}>
   {links.map((l,i)=><option key={l.from} value={i}>{l.from} → {l.to}</option>)}
  </HTMLSelect>
  <ButtonGroup fill size="small" className="ed-gauge-side">
   {sides.map((key,i)=><Button key={key} active={side===key} aria-pressed={side===key} onClick={()=>focus(key)}
    text={[t("起点","Start"),t("终点","End")][i]+" #"+a.gauges[a[key]].probes.find(p=>p.from===probe.from)!.seat}/>)}
  </ButtonGroup>
  <label>{t("整组量规","Gauge for all links")}
   <HTMLSelect fill value={a[side]} disabled={locked||a.gauges.filter(x=>x.side===side).length===1}
    onChange={e=>choose(Number(e.target.value))}>
    {a.gauges.map((x,i)=>x.side===side&&<option key={i} value={i}>{size(x,zh)}</option>)}
   </HTMLSelect>
  </label>
  <small>{t("端面偏移","Face offset")} {g.offset} mm · {t("余量","Margin")} &gt; {a.margin} mm
   {!!stroke&&<> · {t("侧移","Stroke")} {Number(stroke.toFixed(3))} mm</>}</small>
  <div className="ed-gauge-key"><span>{t("量规范围","Gauge")}</span>
   {probe.interferences?.some(x=>fixed.some(([body])=>x.body===body))&&<span>{t("固定件交叠","Fixed overlap")}</span>}
  </div>
  <h3>{t("当前位置","Selected seat")} · #{probe.seat}</h3>
  <div className="ed-points">
   <div><span>{t("固定件","Fixed body")} {nearest&&"#"+nearest[0]}</span><b>{clearance(fixed)}</b></div>
   {nearest?.[2]>0&&<div><span>{t("交叠体积","Overlap")}</span><b>{nearest[2].toFixed(2)} mm³</b></div>}
   <div><span>{t("量规到原排","To original bars")}</span><b>{clearance(probe.original)}</b></div>
   <div><span>{t("量规到试排","To trial bars")}</span><b>{paths?clearance(trials):"—"}</b></div>
  </div>
  {!!denied.length&&<small>{t("此处排除","Excluded here")} · {denied.map(([key])=>key).join(", ")}</small>}
  <small>{t("按同一端座基准比较，未模拟扳手摆动。","Same seat datum for both checks. Wrench swing is untested.")}</small>
 </>;
}
