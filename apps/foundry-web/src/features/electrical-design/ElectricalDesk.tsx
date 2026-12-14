import {tracePrimary} from "./primaryGraph";
import {checkPrimary} from "./primaryBinding";
import {primarySymbols} from "#shared/electrical-primary-symbols";
import {CadSymbolLibraryPanel,type CadBlockInsert,type CadDrawingToolContext} from "../cad-platform/workspace/cadProjectTools";
import {HiddenFilePicker} from "../../components/HiddenFilePicker";
import {RoundStudyPanel} from "./RoundStudyPanel";
import {CabinetPanel} from "./CabinetPanel";
import {readCabinet,readContacts,type CabinetStudy,type ContactStudy} from "./cabinetStudy";
import {StepContactsPanel} from "./StepContactsPanel";
import {electricalFile,readElectricalJson,limitLabel,transferBytes} from "./electricalFile";
import {Button, Callout, HTMLSelect, InputGroup} from "@blueprintjs/core";
import {CadRecipeStepEditor, CadStepWorkbench, readCadMcpProjectFile, type CadProjectDrawing} from "../cad-platform/workspace/cadProjectTools";
import {arrange,inspect} from "./layout";
import {useMemo,useEffect, useRef, useState} from "react";
import {candidates, example, parsePoint, validate, type Branch, type Design} from "./circuit";
import {colors, RoutePlot} from "./RoutePlot";
import {StudyLayout} from "./StudyLayout";
import {LinkNavigator} from "./LinkNavigator";
import {TerminalWorkflow} from "./TerminalWorkflow";
import {readPlan,terminalPlan,type Plan} from "./terminalPlan";
import {bindTask,isElectricalDesignFile,isResult,type Binding} from "./mcpRouting";
import "./electrical.css";

type Props={insert?:CadBlockInsert;drawing?:CadDrawingToolContext;projectId:string;zh:boolean;files:CadProjectDrawing[];canEdit:boolean;busy:boolean;
  onDrawing:(f:CadProjectDrawing)=>void;onRefresh:()=>void;onUpload:()=>void;onSave:(file:File)=>Promise<CadProjectDrawing|undefined>};
export function ElectricalDesk(p:Props){
 const t=(zh:string,en:string)=>p.zh?zh:en;
 const [d,set]=useState<Design>(example),[index,select]=useState(0),[view,project]=useState(0);
 const [library,openLibrary]=useState<boolean>();
 const [error,warn]=useState(""),[reading,read]=useState(false),[editing,edit]=useState(false);
 const [saved,receipt]=useState("");
 const [cabinet,setCabinet]=useState<CabinetStudy|ContactStudy|null>(null);
 const [plan,setPlan]=useState<Plan|null>(()=>p.canEdit?terminalPlan(example()):null);
 const [planning,setPlanning]=useState(p.canEdit),[revision,reload]=useState(0);
 const active=planning?plan:null;
 const primaryStatus=useMemo(()=>{
  if(!active?.primary)return "manual";
  try{return checkPrimary(active,p.drawing&&tracePrimary(p.drawing.document,active.primary.layerId))}
  catch{return "invalid"}
 },[active,p.drawing?.document]);
 const stale=primaryStatus!=="ok"&&primaryStatus!=="manual";
 const [binding,bind]=useState<Binding|null>(null);
 const file=useRef<HTMLInputElement>(null),flight=useRef<AbortController|null>(null);
 useEffect(()=>()=>flight.current?.abort(),[]);
 const b=d.branches[index],options=candidates(b),current=options.find(c=>c.mode===b.mode)!;
 const [previous,undo]=useState<Design|null>(null);
 const summary=useMemo(()=>inspect(d),[d]);
 const linkedStep=d.sha256?p.files.find(f=>f.sha256===d.sha256&&/\.(step|stp)$/i.test(f.name)):undefined;
 const planFiles=p.files.filter(f=>isElectricalDesignFile(f)&&!isResult(f)),drawings=p.files.filter(f=>/\.(dwg|dxf)$/i.test(f.name));
 function update(branch:Branch){undo(null);set({...d,branches:d.branches.map((v,i)=>i===index?branch:v)})}
 async function load(f:File|CadProjectDrawing){
  flight.current?.abort();const ctrl=new AbortController();flight.current=ctrl;read(true);warn("");receipt("");
  try{
   const parsed=await readElectricalJson(f,()=>readCadMcpProjectFile(p.projectId,f as CadProjectDrawing,ctrl.signal,transferBytes),ctrl.signal);
   if(ctrl.signal.aborted)return;
   if(parsed?.format==="foundry.electrical-request.v1"&&!(f instanceof File)){
    const task=bindTask(parsed,f,p.projectId);
    setPlan(task.task.plan);bind(task);setPlanning(true);setCabinet(null);reload(n=>n+1);return;
   }
   if(parsed?.format==="foundry.terminal-plan.v1"){
    setPlan(readPlan(parsed));bind(null);setPlanning(true);setCabinet(null);reload(n=>n+1);return;
   }
   if(parsed?.format==="foundry.step-contacts.v1"){setCabinet(readContacts(parsed));setPlanning(false);return}
   if(parsed?.format==="foundry.cabinet.v1"){setCabinet(readCabinet(parsed));setPlanning(false);return}
   const loaded=validate(parsed);setCabinet(null);set(loaded);setPlanning(false);setPlan(null);bind(null);project(loaded.study?5:0);undo(null);select(0);edit(false);
  }catch{if(!ctrl.signal.aborted)warn(t("读取失败，请选择有效的电气设计 JSON（≤"+limitLabel+"）。","Choose a valid electrical design JSON (≤"+limitLabel+")."))}
  finally{if(!ctrl.signal.aborted)read(false)}
 }
 function exportFile(){
  try{return electricalFile(active??cabinet?.record??d,"layout-"+Date.now()+".electrical.json")}
  catch{warn(t("无法生成方案文件，请检查内容和文件大小上限 "+limitLabel+"。","Cannot create design. Check the data and "+limitLabel+" file limit."))}
 }
 function download(){
  const f=exportFile();if(!f)return;
  const a=document.createElement("a");a.href=URL.createObjectURL(f);a.download=f.name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
 }
 const choose=(i:number)=>{select(i);edit(false);warn("")};
 return <div className="ed-body">
   <div className="ed-files" role="group" aria-label={t("方案工具","Design tools")}>
    <div className="ed-actions" hidden={!!library}>
     <HiddenFilePicker inputRef={file} accept=".json" disabled={reading} onFile={load} />
     <Button minimal icon="folder-open" className="ed-file-tool" title={t("导入方案","Import design")} aria-label={t("导入方案","Import design")} loading={reading} onClick={()=>file.current?.click()} text={t("导入方案","Import design")}/>
     <HTMLSelect aria-label={t("项目方案","Project designs")} value="" disabled={!planFiles.length||reading} onChange={e=>{if(e.target.value)void load(planFiles[Number(e.target.value)])}}>
      <option value="">{t("项目方案","Project designs")} ({planFiles.length})</option>{planFiles.map((f,i)=><option key={i} value={i}>{f.name}</option>)}
     </HTMLSelect>

     <Button minimal icon="download" className="ed-file-tool" title={t("导出方案","Export design")} aria-label={t("导出方案","Export design")} disabled={reading||stale} onClick={download} text={t("导出方案","Export design")}/>

    </div>
    <div className="ed-actions">
    <Button minimal icon={library?"arrow-left":"grid-view"} className="ed-file-tool" title={t("一次符号库","Primary symbols")} aria-label={library?t("返回铜排设计","Back to busbars"):t("一次符号库","Primary symbols")} text={library?t("返回铜排设计","Back to busbars"):t("一次符号库","Primary symbols")} aria-expanded={!!library} active={!!library} onClick={()=>{if(library)p.insert?.();openLibrary(!library);}}/>
    {!library&&!cabinet&&(p.canEdit||plan)&&<Button minimal className="ed-file-tool" title={active?t("快速试排","Quick routing"):t("端子与自动设计","Terminal planning")} aria-label={active?t("快速试排","Quick routing"):t("端子与自动设计","Terminal planning")} icon={active?"layout":"flow-branch"} disabled={reading} onClick={()=>{
     warn("");receipt("");
     if(active){setPlanning(false);return}
     try{if(!plan)setPlan(terminalPlan(d));setPlanning(true)}
     catch{warn(t("原方案含重复孔位，请先核实端子。","Check duplicate landings before planning."))}
    }} text={active?t("快速试排","Quick routing"):t("端子与自动设计","Terminal planning")}/>}

     {!library&&cabinet&&<Button minimal icon="undo" disabled={reading} onClick={()=>{setCabinet(null);warn("");receipt("")}} text={t("返回原方案","Back to previous design")}/>}
     {!library&&p.canEdit&&<Button minimal icon="floppy-disk" className="ed-save" title={t("另存到项目","Save copy to project")} aria-label={t("另存到项目","Save copy to project")} disabled={p.busy||reading||stale} onClick={async()=>{receipt("");const copy=exportFile();if(!copy)return;const result=await p.onSave(copy);if(result)receipt(result.name)}} text={t("另存到项目","Save copy to project")}/>}

    </div>
   </div>
   {library!==undefined&&<div className="ed-library" hidden={!library}><CadSymbolLibraryPanel {...p} builtin={primarySymbols}/></div>}
   {saved&&<div className="ed-message" role="status">{t("已另存副本","Saved copy")} · {saved}</div>}
   {error&&<Callout intent="danger">{error}</Callout>}
   <div className="ed-document" hidden={!!library}>
   {active?<div className="ed-flow" ref={node=>{if(node)node.inert=reading}}>
    <TerminalWorkflow key={revision} drawing={p.drawing} stale={stale} plan={active} design={d} projectId={p.projectId} canEdit={p.canEdit} files={p.files}
      binding={binding} bind={bind} onRefresh={p.onRefresh} onSave={p.onSave}
      zh={p.zh} change={next=>{bind(null);setPlan(next);warn("");receipt("")}}/>
   </div>:cabinet?("connections" in cabinet.record?
    <StepContactsPanel key={cabinet.record.sha256} study={{record:cabinet.record,meshes:cabinet.meshes}} zh={p.zh}/>:
    <CabinetPanel key={cabinet.record.sha256} study={{record:cabinet.record,meshes:cabinet.meshes}} zh={p.zh}/>):
   <StudyLayout zh={p.zh} title={d.source==="DEMO"?t("示例 · 三相连接","Demo · Three phases"):d.source} locked={reading}
    list={<>
     <h3>{t("连接清单","Connections")} · {d.branches.length}</h3>
     <LinkNavigator links={d.branches} phases={d.branches.map(r=>r.phase)} index={index} select={choose} zh={p.zh}/>
     {!d.study&&<>
     <h3>{t("路径比较","Route comparison")} · mm</h3>
     <div className="ed-compare">{options.map(o=><Button key={o.mode} fill minimal active={b.mode===o.mode} onClick={()=>update({...b,mode:o.mode})}>
      {o.mode==="direct"?t("直连","Direct"):o.mode}　{o.length.toFixed(1)}　{o.hits?t("交点 ","Hits ")+o.hits.length:t("未检","Unchecked")}
     </Button>)}</div>
     {current.hits?.map(([name,id,pos],j)=><p key={j} style={{color:"#b34723"}}>{name} #{id}<br/>{pos.join(", ")}</p>)}

     </>}
    </>}
    properties={<>
     {!d.study&&p.canEdit&&<Button small icon="plus" disabled={d.branches.length>=100} text={t("添加连接","Add connection")} onClick={()=>{
      undo(null);const n=d.branches.length+1;set({...d,branches:[...d.branches,{...example().branches[0],from:"Q"+n+":A",to:"X"+n+":A"}]});choose(n-1);edit(true)}}/>}

     <h3>{b.phase} · {b.from} → {b.to}</h3>
     {d.study?<><div>● {b.start.join(", ")}<br/>■ {b.end.join(", ")} mm</div>
       <h3>{t("端部交叠 · 待复核","Terminal overlaps · review")}</h3>
       <small>body-164 · {t("原排与试排相同，单位 mm³","Unchanged from original · mm³")}</small>
       {d.study.templates.map((r,i)=><Button key={r.body} minimal fill alignText="left"
          onClick={()=>{choose(d.study!.instances.findIndex(v=>v.body===r.body));project(5)}}>
          {"ABC"[i]} · body-{r.body}　{r.overlapMm3.toFixed(2)}</Button>)}
       <small>{t("仅复核以上三对接头。连接意图、相别与装配状态待确认。","Only the three listed pairs were checked. Verify intent, phases and assembly state.")}</small>
       <h3>{t("方案来源","Study source")}</h3>
       <small>{t("导入记录为只读。中心线试排不会重算实体。","Imported study is read-only. Line routing does not recompute solids.")}</small>
       <small title={d.study.outputSha256}>{t("候选母线 STEP","Routed bars STEP")} · SHA-256 {d.study.outputSha256.slice(0,16)}…</small>
     </>:<>{editing&&p.canEdit?<form key={index} onSubmit={e=>{
      e.preventDefault();const data=new FormData(e.currentTarget),get=(k:string)=>String(data.get(k)).trim();
      try{
       const branch:Branch={phase:get("phase") as Branch["phase"],mode:b.mode,from:get("from"),to:get("to"),start:parsePoint(get("start")),end:parsePoint(get("end"))};
       validate({...d,branches:[branch]});update(branch);edit(false);warn("");
      }catch{warn(t("检查端子和三维坐标，起终点须不同。","Check distinct terminals and XYZ coordinates."))}
     }}>
      <HTMLSelect name="phase" options={["A","B","C"]} defaultValue={b.phase}/>
      {(["from","start","to","end"] as const).map((key,i)=><label key={key}>{[t("起点端子","From"),"XYZ (mm)",t("终点端子","To"),"XYZ (mm)"][i]}<InputGroup name={key} required defaultValue={String(b[key])}/></label>)}
      <small>{t("修改后将移除该支路的原始直边和预检数据。","Editing clears this branch’s reference edges and checks.")}</small>
      <Button type="submit" intent="primary" text={t("应用","Apply")}/><Button onClick={()=>choose(index)} text={t("取消","Cancel")}/>
     </form>:<>
      <p>● {b.start.join(", ")}<br/>■ {b.end.join(", ")} mm</p>
      {p.canEdit&&<><Button small icon="edit" onClick={()=>edit(true)} text={t("编辑端子","Edit terminals")}/> <Button small disabled={d.branches.length===1} onClick={()=>{undo(null);set({...d,branches:d.branches.filter((_,i)=>i!==index)});choose(0)}} text={t("移除","Remove")}/></>}
     </>}

     </>}
    </>}
    drawings={<>
     <h3>{t("项目图纸","Project drawings")}</h3>
     {p.canEdit&&<div className="ed-step">
      <CadStepWorkbench key={linkedStep?.fileId??"unbound"} projectId={p.projectId} zh={p.zh} files={p.files} selectedFile={linkedStep} onRefresh={p.onRefresh}/>
      <CadRecipeStepEditor key={p.projectId+":"+linkedStep?.fileId} selectedFile={linkedStep} projectId={p.projectId} zh={p.zh}/>
      {linkedStep&&<small>{linkedStep.name}</small>}
     </div>}
     {drawings.map((f,i)=><Button key={i} minimal fill alignText="left" icon="document" onClick={()=>p.onDrawing(f)} text={f.name}/>)}
     {p.canEdit&&<Button small icon="upload" disabled={p.busy} text={t("上传文件","Upload file")} onClick={p.onUpload}/>}

     {d.sha256&&<small title={d.sha256}>{linkedStep?t("项目源文件匹配","Project source matched"):t("项目未匹配源文件","Source not matched in project")} · SHA256 {d.sha256.slice(0,12)}</small>}
    </>}
    tools={<>{d.study?<><Button small active={view===5} onClick={()=>project(5)} text={t("原生三维试排","3D routing study")}/>
       <Button small active={view===4} onClick={()=>project(4)} text={t("连接图","Connections")}/></>:[t("轴测","ISO"),"XZ","XY","YZ",t("连接图","Connections")].map((name,i)=><Button key={i} small active={view===i} onClick={()=>project(i)} text={name}/>)}</>}
    footer={<>
     <div className="ed-notice">
      <strong>{b.phase} · {b.from} → {b.to}</strong>
      <small>{view===4?t("按端子名显示连接，未推断开关状态。","Terminal pairs only. Switch states unknown."):
       d.study?t("沿用原图接头和孔位。端部交叠、绝缘、载流及加工条件待核。","Original terminal fittings. Review overlaps, insulation, current and fabrication."):
       t("仅比较中心线。未校验实体及电气条件，不可下料。","Centrelines only. Solid and electrical checks are pending. Not for production.")}</small>
     </div>
     {!d.study&&<div className="ed-actions">
       <Button small intent="primary" disabled={editing} icon="layout" text={t("多相试排","Route phases")} onClick={()=>{undo(d);set(arrange(d))}}/>
       {previous&&<Button small disabled={editing} icon="undo" text={t("撤回试排","Undo routing")} onClick={()=>{set(previous);undo(null)}}/>}

     </div>}
    </>}>
    {d.study&&view===5&&<RoundStudyPanel key={d.study.stepSha256+d.study.outputSha256} design={d} index={index} zh={p.zh}/>}
     {view===4?<div className="ed-net">{d.branches.map((row,i)=>
      <Button minimal key={i} aria-pressed={i===index} onClick={()=>choose(i)}>
       <span>{row.from}</span><strong style={{color:colors[row.phase]}}>{row.phase}</strong><span>{row.to}</span>
      </Button>)}</div>:!d.study&&<div className="ed-plot"><RoutePlot paths={d.branches.map(r=>({...candidates(r).find(c=>c.mode===r.mode)!,phase:r.phase,edges:r.edges}))} index={index} view={view} select={choose}/></div>}

    {!d.study&&<div className="ed-readout">
     <span>{t("总中心线","Total length")} <b>{summary.length.toFixed(1)} mm</b></span>
     {summary.pair&&<span title={summary.pair}>{t("异相最小中心距","Min. interphase axis gap")} <b style={{color:summary.gap<1e-6?"#ae3022":undefined}}>{summary.gap.toFixed(2)} mm</b></span>}
     {view!==4&&d.branches.some(row=>row.edges?.length)&&<span>{t("灰线为原始直边，红圈为导入交点","Grey source edges · red hit markers")}</span>}
     <span>{t("导入交点","Imported hits")} <b>{summary.hits}</b></span><span>{t("未检支路","Unchecked")} <b>{summary.unknown}</b></span>
    </div>}
   </StudyLayout>}
   </div>
 </div>
}
