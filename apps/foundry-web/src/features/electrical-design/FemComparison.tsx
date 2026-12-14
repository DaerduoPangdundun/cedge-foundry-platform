import {Button,HTMLSelect} from "@blueprintjs/core";
import {useEffect,useRef,useState} from "react";
import {femSource,readResistance,type FemSource} from "./fem";
import type {SolidStudy} from "./solidRouting";
import {solveRoutes,type Options,type Path,type Selection} from "./terminalPlan";

type Props={projectId:string;study:SolidStudy;options:Options;paths:Path[];index:number;zh:boolean;
  disabled:boolean;canEdit:boolean;preview:(value:Selection)=>void};

export function FemComparison({projectId,study,options,paths,index,zh,canEdit,disabled,preview}:Props){
 const t=(a:string,b:string)=>zh?a:b;
 const [sources,setSources]=useState<FemSource[]>([]),[error,warn]=useState(""),[busy,setBusy]=useState(false);
 const [result,setResult]=useState<Awaited<ReturnType<typeof readResistance>>>();
 const token=useRef(0);
 useEffect(()=>()=>{token.current++},[]);
 async function load(source?:FemSource){
  const flight=++token.current;
  setBusy(true);warn("");setResult(undefined);
  try{
   if(!source){
    const {loadDataConnectionRegistry}=await import("../data-connection/shared/services/dataConnectionClient");
    const registry=await loadDataConnectionRegistry(projectId);
    if(flight!==token.current)return;
    const list=registry.sources.flatMap(s=>femSource(s,projectId)??[]);
    setSources(list);
    if(!list.length)warn(t("请在本项目的数据连接中添加 Gmsh / Elmer FEM 并运行同步。","Add a Gmsh / Elmer FEM source to this project and run a sync."));
    if(list.length!==1)return;
    source=list[0];
   }
   const values=await readResistance(projectId,source,study);
   if(flight===token.current)setResult(values);
  }catch{
   if(flight===token.current)warn(t("未读到本装配的完整仿真，请核对数据源和同步记录。","No matching complete simulation. Check the source and sync history."));
  }finally{if(flight===token.current)setBusy(false)}
 }
 function propose(){
  if(!result)return;
  const solve=solveRoutes(options,{microOhm:result.microOhm});
  if(!solve.complete){warn(t("组合超过搜索上限，保留当前方案。","Search limit reached. Kept the current selection."));return}
  preview({origin:"fem",runId:result.runId,picks:solve.picks});
 }
 const current=paths[index].solid!,row=study.rows.find(r=>r.choices.some(c=>c.key===current.key))!;
 const body=row.originalBody;
 const old=result?.original.get(body),trial=result?.microOhm.get(current.key);
 return <>
  <h3>{t("直流仿真","DC simulation")}</h3>
  <div className="ed-port">{row.from} → {row.to}</div>
  <Button fill small icon="database" loading={busy} disabled={disabled} onClick={()=>void load()}
    text={t("从数据连接读取","Read from Data Connection")}/>
  {sources.length>1&&<HTMLSelect fill disabled={busy||disabled} value="" onChange={e=>{if(e.target.value)void load(sources[Number(e.target.value)])}}>
   <option value="">{t("选择仿真数据源","Choose a simulation source")}</option>
   {sources.map((s,i)=><option key={s.id} value={i}>{s.name}</option>)}
  </HTMLSelect>}
  {error&&<small role="alert">{error}</small>}
  {result&&old&&trial?<div className="ed-fem">
   <h3>{t("所选铜排","Selected bar")}</h3>
   <div className="ed-points">
    <div><span>{t("原排","Original")} #{body}</span><b>{old.toFixed(3)} μΩ</b></div>
    <div><span title={current.key}>{t("试排","Trial")}</span><b>{trial.toFixed(3)} μΩ</b></div>
    <div><span>{t("电阻变化","Resistance change")}</span><b>{trial>old?"+":""}{((trial/old-1)*100).toFixed(2)}%</b></div>
   </div>
   <h3>{t("整组比较","Group comparison")}</h3>
   <div className="ed-points">
    <div><span>{t("电阻之和","Sum of resistances")}</span><b>{paths.reduce((n,p)=>n+result.microOhm.get(p.solid!.key)!,0).toFixed(3)} μΩ</b></div>
    <div><span>{t("总折弯","Total bends")}</span><b>{paths.reduce((n,p)=>n+p.solid!.angles.length,0)}</b></div>
   </div>
   {canEdit&&<Button intent="primary" fill disabled={disabled} onClick={propose} text={t("按电阻之和试排","Minimize summed resistance")}/>}
   <small>{t("按等电流、端面等电位比较，未计接触电阻和温升。","Equal currents and ideal terminal faces. Contact resistance and heating excluded.")}</small>
   <details><summary>{t("仿真记录","Simulation record")}</summary>
    <small>{result.tools} · {result.meshMm} mm</small>
    <small>{result.runId}</small>
   </details>
  </div>:!error&&<small>{t("读取本项目已同步的直流仿真结果，比较原排和试排的电阻。","Read the project’s synced DC results to compare the original and trial bars.")}</small>}
 </>;
}
