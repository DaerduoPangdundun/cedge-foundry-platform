import {Button,ButtonGroup,HTMLSelect} from "@blueprintjs/core";
import {useMemo,useState} from "react";
import {CadStepAssemblyView,type BufferedStepPart} from "../cad-platform/workspace/cadProjectTools";
import {phaseColors} from "./roundStudy";
import {partFor,type SolidStudy} from "./solidRouting";
import type {Connection,Path} from "./terminalPlan";
import {stationary,type Side} from "./toolAccess";
import type {Point} from "./circuit";

const annotations:never[]=[];
type View="iso"|"front"|"right"|"top";
type Props={study:SolidStudy;toolSide?:Side;locate?:number;connections:Connection[];paths?:Path[];index:number;select:(i:number)=>void;zh:boolean};

export function SolidPreview({study,connections,paths,index,select,zh,toolSide,locate=0}:Props){
 const [comparison,setMode]=useState(0),[single,focus]=useState(false),[hideSeats,hide]=useState(false);
 const [view,setView]=useState<View>("iso"),[revision,reset]=useState(0);
 const t=(a:string,b:string)=>zh?a:b;
 const [overview,zoomOut]=useState<number>();
 const detail=overview!==locate;
 const mode=paths?comparison:1;
 const access=study.access;
 const probe=toolSide&&access?.gauges[access[toolSide]].probes.find(p=>p.from===connections[index].from);
 const close=!!probe&&detail,isolate=(probe?close:single)?index:-1;
 const {parts,links}=useMemo(()=>{
  const items:BufferedStepPart[]=[],seats=new Set<number>(),links=new Map<string,number>();
  function add(m:Parameters<typeof partFor>[0],name:string,color:Point,opacity=1,link?:number,surfaceOverlay=false){
   const part=partFor(m);
   if(link!==undefined)links.set(name,link);
   items.push({...part,name,color,opacity,surfaceOverlay,mesh:{...part.mesh,id:name}});
  }
  const rows=new Map(study.rows.map(row=>[row.from,row]));
  connections.forEach(({from,to},i)=>{
   if(isolate!==-1&&i!==isolate)return;
   const r=rows.get(from),c=paths?.[i].solid;
   if(!r||r.to!==to)return;
   const color:Point=[...phaseColors[r.phase]];
   seats.add(r.startBody);seats.add(r.endBody);
   if(mode!==0)add(r.originalMesh,"original-"+r.originalBody,mode===2?[.42,.48,.55]:color,mode===2 ? .3 : 1,i);
   if(c&&mode!==1)add(c.mesh,"trial-"+c.key,color,1,i);
  });
  const nearby=new Set<number>();
  if(probe&&access){
   for(const [body,mm] of stationary(probe,!!study.obstruction?.enabled))if(mm<3)nearby.add(body);
   for(const hit of probe.interferences??[])if(nearby.has(hit.body)){
    add(hit.mesh,"overlap-"+hit.body,[1,.06,.04],1,undefined,true);
   }
   add(probe.mesh,"gauge-"+probe.seat,[.76,.04,.56],.63);
   if(!hideSeats)for(const s of access.context)if(nearby.has(s.body))s.meshes.forEach((m,i)=>add(m,"fixture-"+s.body+"-"+i,[.52,.60,.68],.53));
  }
  if(!hideSeats)for(const s of study.seats)if(seats.has(s.body)||nearby.has(s.body)){
   const inspect=probe&&(probe.seat===s.body||nearby.has(s.body));
   add(s.mesh,"seat-"+s.body,[.57,.65,.72],inspect ? .10 : 1);
  }
  return {parts:items,links};
 },[study,connections,paths,mode,isolate,hideSeats,probe,access]);
 const highlight=useMemo(()=>[...links].filter(([,i])=>i===index).map(([name])=>name),[links,index]);
 const seats=t("隐藏端座","Hide seats"),only=probe?t("端子特写","Close-up"):t("仅选中连接","Isolate link"),fit=t("适合窗口","Fit view");
 return <>
  <div className="ed-view-tools">
   {paths?<ButtonGroup variant="minimal" size="small" aria-label={t("对比方式","Compare")}>
    {[t("试排","Trial"),t("原排","Original"),t("叠加","Overlay")].map((label,i)=>
     <Button key={i} active={mode===i} aria-pressed={mode===i} onClick={()=>setMode(i)} text={label}/>)}
   </ButtonGroup>:<strong>{t("原排参考","Original only")}</strong>}
   <ButtonGroup variant="minimal" size="small">
    <Button icon={hideSeats?"eye-off":"eye-open"} active={hideSeats} aria-pressed={hideSeats} aria-label={seats}
     title={seats} text={seats} onClick={()=>hide(!hideSeats)}/>
    <Button icon="locate" active={probe?detail:single} aria-pressed={probe?detail:single} aria-label={only} title={only} text={only} onClick={()=>probe?zoomOut(detail?locate:undefined):focus(!single)}/>
   </ButtonGroup>
   <div className="ed-view-position">
    <HTMLSelect minimal aria-label={t("模型视角","Model view")} value={view} onChange={e=>setView(e.target.value as View)}>
     <option value="iso">{t("轴测","ISO")}</option><option value="front">{t("正视","Front")}</option>
     <option value="right">{t("右视","Right")}</option><option value="top">{t("俯视","Top")}</option>
    </HTMLSelect>
    <Button minimal small icon="zoom-to-fit" title={fit} aria-label={fit} onClick={()=>reset(v=>v+1)}/>
   </div>
  </div>
  <div className="ed-model">
   <CadStepAssemblyView key={revision} parts={parts} annotations={annotations} meshUnits="m" view={view}
    fitPart={close&&probe?"gauge-"+probe.seat:undefined} highlight={highlight} onPickPart={name=>{const i=links.get(name);if(i!==undefined)select(i)}}/>
  </div>
  {!paths&&<div className="ed-readout"><span>{probe?t("原排参考 · 以指定端座为基准。","Original bars · Assigned seat datum."):study.obstruction?.enabled?t("暂无试排结果。仅显示原排和端座，试验件未显示。","No trial. Reference bars and seats only. Test body not shown."):t("暂无试排结果。当前为原排参考视图。","No trial. Showing original geometry for reference.")}</span></div>}
 </>;
}
