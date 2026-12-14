import {Button,ButtonGroup,Callout,HTMLSelect,Icon,InputGroup} from "@blueprintjs/core";
import {useEffect,useMemo,useRef,useState} from "react";
import type {ProjectDesignAgent} from "../agent-studio/services/projectDesignAgent";
import {designRequest,evaluate,parseSelection,readPlan,routeOptions,solveRoutes,type Plan,type Rules,type Selection} from "./terminalPlan";
import {FemComparison} from "./FemComparison";
import {LinkNavigator} from "./LinkNavigator";
import {ToolInspection} from "./ToolInspection";
import {toolLimits,type Side} from "./toolAccess";
import {SolidPreview} from "./SolidPreview";
import {colors,RoutePlot} from "./RoutePlot";
import {McpDesignExchange,type ExchangeProps} from "./McpDesignExchange";

type Props=ExchangeProps&{plan:Plan; projectId:string; canEdit:boolean; zh:boolean; change:(p:Plan)=>void};
export function AutomaticDesign({plan,projectId,canEdit,zh,change,...exchange}:Props) {
 const t=(a:string,b:string)=>zh?a:b;
 const [agents,setAgents]=useState<ProjectDesignAgent[]|null>(null);
 const [agentId,choose]=useState(""),[priority,prefer]=useState<"length"|"standard">(exchange.binding?.task.objective??(plan.solid?"standard":"length"));
 const [exchanging,setExchanging]=useState(false);
 const [activity,setBusy]=useState<"list"|"agent"|null>(null),[error,warn]=useState("");
 const busy=activity??(exchanging?"mcp":null);
 const {solid}=plan,obstacle=solid?.obstruction,access=solid?.access;
 const limits=useMemo(()=>access&&solid?toolLimits(solid):undefined,[solid,access]);
 const [side,focus]=useState<Side>(limits?.stops[0]?.side??"end"),[locate,center]=useState(0);
 const [panel,open]=useState(exchange.binding?"exchange":limits?.stopped?"tools":"links");
 const [manual,setManual]=useState<Selection>(),[index,select]=useState(()=>Math.max(0,plan.links.findIndex(l=>l.from===limits?.stops[0]?.from))),[view,setView]=useState(0);
 const [auto,setAuto]=useState(!plan.selected&&!exchange.binding&&canEdit);
 function preview(selection?:Selection){setAuto(false);setManual(selection)}
 const [dirty,setDirty]=useState(false);
 const flight=useRef<AbortController|null>(null);
 useEffect(()=>()=>flight.current?.abort(),[plan,projectId,canEdit]);
 const options=useMemo(()=>{try{return routeOptions(plan)}catch{return null}},[plan]);
 const blocked=obstacle?.enabled?solid!.rows.filter(r=>r.choices.every(c=>c.overlap>0)):[];
 const search=useMemo(()=>{
  if(!auto||!options||dirty||!canEdit)return;
  try{return {solution:solveRoutes(options,priority)}}catch(e){return {issue:e instanceof Error?e.message:"failed"}}
 },[auto,options,priority,dirty,canEdit]);
 const solution=search?.solution;
 const proposal:Selection|undefined=solution?{origin:"rules",picks:solution.picks}:manual;
 const selection=proposal??plan.selected;
 const picks=selection?.picks;
 const result=useMemo(()=>options&&picks?evaluate(options,picks):null,[options,picks]);
 const agent=agents?.find(a=>a.agentId===agentId&&a.projectId===projectId);
 const stop=()=>{flight.current?.abort();flight.current=null;setBusy(null)};
 const conflict=t("没有找到满足当前间距的组合，请复核端子和折弯参数。","No combination met the spacing constraint. Review the terminals and bends.");
 async function run(action:"list"|"agent") {
  if(!canEdit||flight.current||(action==="agent"&&(!agent||!options||dirty)))return;
  const controller=new AbortController(),{signal}=controller;
  flight.current=controller;setBusy(action);warn("");
  if(action==="agent")preview(undefined);
  try {
   const client=await import("../agent-studio/services/projectDesignAgent");
   if(signal.aborted)return;
   if(action==="list"){
    const items=await client.listProjectDesignAgents(projectId,signal);
    if(!signal.aborted){setAgents(items);choose("")}
   }else{
    const id=crypto.randomUUID();
    const prompt=designRequest(options!,id,priority);
    const reply=await client.runProjectDesignAgent(agent!,prompt,signal);
    if(signal.aborted)return;
    const body=reply.structuredOutput&&Object.keys(reply.structuredOutput).length?reply.structuredOutput:reply.answer;
    const picks=parseSelection(options!,id,body);
    preview({origin:"agent",runId:reply.runId,picks});
   }
  }catch(e){
   if(signal.aborted)return;
   if(action==="agent"&&!plan.selected)setAuto(true);
   const message=e instanceof Error?e.message:"";
   warn(action==="list"?t("读取项目智能体失败，请检查项目权限后重试。","Could not load project agents. Check access and retry."):
     message==="budget"?t("候选组合超过模型输入预算，可先用规则试排。","Too many candidates for this request. Try the rule solver."):
     message==="conflict"?t("模型方案有交叉或间距不足，已拒绝采用。","Rejected a model plan with crossings or insufficient spacing."):
     t("模型调用失败或结果不完整。已保留原方案，可重试或用规则试排。","The agent failed or returned an invalid selection. The saved plan is unchanged."));
  }finally{if(flight.current===controller){flight.current=null;setBusy(null)}}
 }
 const routes=result?.paths.map((p,i)=>({...p,label:plan.links[i].from+" → "+plan.links[i].to}));
 const selected=result?.paths[index];
 const choice=selected?.solid;
 const active=plan.links[index];
 const phases=new Map(plan.terminals.map(t=>[t.id,t.phase]));
 const row=solid?.rows.find(r=>r.from===active.from);
 const nav=[["links",t("连接","Links")],["rules",t("参数","Settings")]];
 if(access)nav.push(["tools",t("工具","Tools")]);
 if(solid)nav.push(["fem",t("仿真","FEM")]);
 if(canEdit)nav.push(["exchange",t("协作","AI / MCP")]);
 const tab=nav.some(([key])=>key===panel)?panel:"links";
 const origin=selection?.origin==="fem"?t("仿真试排","Simulation proposal"):selection?.origin==="mcp"?t("MCP 回件","MCP response"):
  selection?.origin==="agent"?t("模型方案","Agent proposal"):t("规则方案","Rule proposal");
 const picked=active.from+" → "+active.to;
 const parts=solid&&result?result.paths.reduce((data,p)=>{
  data.volume+=p.solid!.volume;data.bends+=p.solid!.angles.length;return data;
 },{volume:0,bends:0}):undefined;
 const original=solid?.rows.reduce((sum,r)=>sum+r.originalVolume,0);
 const check=solid?t("配对及排间净距通过","Solid pairing and bar gaps passed"):t("中心线规则复核通过","Centreline checks passed");
 const selectLink=(i:number)=>{select(i);if(tab!=="fem"&&tab!=="tools")open("links")};
 return <div className="ed-work ed-routing">
  <aside className="ed-manager">
   <ButtonGroup className="ed-tabs" variant="minimal" fill aria-label={t("设计面板","Design panel")}>
    {nav.map(([key,label])=><Button minimal key={key} active={tab===key} aria-pressed={tab===key}
     onClick={()=>open(key)} text={label}/>)}
   </ButtonGroup>
   <div className="ed-link-panel" hidden={tab!=="links"}>
    <LinkNavigator links={plan.links} phases={plan.links.map(l=>phases.get(l.from)!)} index={index} select={select} zh={zh}/>
    <div className="ed-properties">
     <h3>{t("所选连接","Selected link")}<span>{index+1} / {plan.links.length}</span></h3>
     <div className="ed-id">{picked}</div>
     {selected&&<div className="ed-points">
      <div><span>{choice?t("切面间展开长","Developed length"):t("中心线长度","Length")}</span><b>{selected.length.toFixed(1)} mm</b></div>
      <div><span>{t("折弯内角","Bend angles")}</span><b>{choice?choice.angles.join("° / ")+"°":selected.angle===180?t("直排","Straight"):selected.angle+"° × 2"}</b></div>
      {choice&&row&&<>
       <div><span>{t("原排","Original")} #{row.originalBody}</span><b>Ø{choice.diameter} · R{choice.radius} mm</b></div>
       <div><span>{t("孔心至起弯点","Bore to bend")}</span><b>{choice.leads.map(n=>n.toFixed(1)).join(" / ")} mm</b></div>
       <div><span>{t("两端贴合面积","Contact areas")}</span><b>{choice.areas.map(n=>n.toFixed(1)).join(" / ")} mm²</b></div>
      </>}
      {!solid&&selected.points.map((p,i)=><div key={i}>
       <span style={{color:colors[selected.phase]}}>{i===0?t("起点","Start"):i===selected.points.length-1?t("终点","End"):t("折点","Bend")+" "+i}</span>
       <b>{p.map(v=>Number(v.toFixed(3))).join(", ")} mm</b></div>)}
     </div>}
    </div>
   </div>
   <div className="ed-pane" hidden={tab!=="rules"}>
   {canEdit&&<form key={JSON.stringify(plan.rules)} onChange={()=>{setDirty(true);warn("");preview(undefined)}}
     onSubmit={e=>{
      e.preventDefault();const f=new FormData(e.currentTarget);
      const rules:Rules=solid?{...plan.rules,minimum:Number(f.get("minimum"))}:
        {axis:String(f.get("axis")) as Rules["axis"],lead:Number(f.get("lead")),minimum:Number(f.get("minimum")),angle:Number(f.get("angle"))};
      try{change(readPlan({...plan,rules,selected:undefined}));setDirty(false);setAuto(true);setManual(undefined);warn("")}
      catch{warn(t("检查直段、间距和内角。","Check straight lengths, spacing and angle."))}
     }}>
    <h3>{t("试排参数","Routing parameters")}</h3>
    <fieldset disabled={!!busy} className="ed-fields">
     {!solid&&<label>{t("两端直段轴向","End runs")} <HTMLSelect name="axis" defaultValue={plan.rules.axis} options={["X","Y","Z"]}/></label>}
     {(["lead","minimum","angle"] as const).map((key,i)=>(!solid||key==="minimum")&&<label key={key}>
      {[t("两端最短直段","Min. end run")+" (mm)",(solid?t("排间最小净距","Min. bar gap"):t("最小中心距","Min. axis gap"))+" (mm)",t("可选内角","Optional angle")+" (°)"][i]}
      <InputGroup type="number" name={key} required step="any" min={[.001,0,90][i]} max={i===2?179.999:1e7} defaultValue={String(plan.rules[key])}/>
     </label>)}
     {dirty&&<Button small type="submit" text={t("更新参数并清除旧结果","Update and clear result")}/>}
    </fieldset>
   </form>}
   {!solid&&<small>{t("每条排两端沿所选轴直出，中间可选直角或斜段。中心距为 0 仍禁止交叉。","Parallel end runs with square or oblique offsets. Zero spacing still disallows crossings.")}</small>}

    {canEdit?<>
   <label>{t("优化目标","Objective")}<HTMLSelect fill value={priority} disabled={!!busy} onChange={e=>{prefer(e.target.value as typeof priority);exchange.bind(null);setAuto(true);setManual(undefined);warn("")}}>
    <option value="length">{t("优先缩短总长度","Shorter total length")}</option>
    <option value="standard">{t("少折弯、统一定位","Fewer tooling settings")}</option>
   </HTMLSelect></label>

   <Button intent="primary" icon="layout" fill disabled={!!busy||!options||dirty} onClick={()=>{
    warn("");setManual(undefined);setAuto(true);
   }} text={t("规则试排","Run rules")}/>
    </>:<small>{t("只读方案","Read-only plan")}</small>}
   {solid&&<>
    <h3>{t("装配范围","Assembly scope")}</h3>
    <small>{t("原装配","Source")} {solid.total} · {t("保留","Retained")} {solid.retained} · {t("替换","Replaced")} {solid.rows.length}</small>
    {obstacle&&<Button small active={obstacle.enabled} disabled={!!busy||!canEdit||dirty} fill
      icon={obstacle.enabled?"tick-circle":"circle"} onClick={()=>{
       change({...plan,solid:{...solid,obstruction:{...obstacle,enabled:!obstacle.enabled}},selected:undefined});
       setAuto(true);setManual(undefined);warn("");
      }} text={(obstacle.enabled?t("已计入试验件","Including test body"):t("计入试验件","Include test body"))+" #"+obstacle.body}/>}
   </>}

    {solution&&<small>{solution.complete?t("可行组合","Feasible combinations")+" "+solution.feasible+" / "+solution.possible:
      t("搜索达到上限，当前仅展示已找到的最优候选。","Search capped. Best proposal found so far.")}</small>}
    {selection?.runId&&<small>{t("运行记录","Run record")} · {selection.runId}</small>}
   </div>
   {solid&&access&&tab==="tools"&&<div className="ed-pane">
    <ToolInspection study={solid} links={plan.links} paths={result?.paths} index={index} select={select}
     side={side} focus={focus} locked={!!busy||!canEdit||dirty} zh={zh} choose={next=>{
      change({...plan,solid:{...solid,access:{...access,[side]:next}},selected:undefined});
      setAuto(true);setManual(undefined);warn("");
     }}/>
   </div>}
   {solid&&<div className="ed-pane" hidden={tab!=="fem"}>
   {options&&result?<FemComparison key={projectId+":"+solid.sourceSha256} study={solid} projectId={projectId}
     paths={result.paths} index={index} options={options} disabled={!!busy||dirty} canEdit={canEdit} zh={zh}
     preview={value=>{warn("");preview(value)}}/>:<small>{t("请先试排，再比较仿真结果。","Run routing to compare simulation results.")}</small>}
   </div>}
   {canEdit&&<div className="ed-pane" hidden={tab!=="exchange"}>
   <h3>{t("项目智能体","Project agent")}</h3>
   <Button small loading={busy==="list"} disabled={!!busy} icon="refresh" onClick={()=>void run("list")} text={t("获取已发布智能体","Load published agents")}/>
   {agents?.length===0&&<small>{t("本项目尚无可用的已发布智能体。仍可用规则试排。","No published agent available in this project. Rule routing is available.")}</small>}
   {!!agents?.length&&<label>{t("智能体","Agent")}<HTMLSelect fill value={agentId} disabled={!!busy} onChange={e=>{choose(e.target.value);warn("")}}>
    <option value="">{t("选择项目智能体","Choose a project agent")}</option>
    {agents.map(a=><option value={a.agentId} key={a.agentId}>{a.name}</option>)}</HTMLSelect></label>}
   <small>{t("只发送候选编号、尺寸和冲突对。图纸与端子坐标保留在本地。","Sends candidate IDs, dimensions and conflicts. Drawing and terminal coordinates stay here.")}</small>
   <Button fill intent="primary" icon="flash" loading={busy==="agent"} disabled={!!busy||!agent||!options||dirty} text={t("LLM 自动设计","Design with LLM")} onClick={()=>void run("agent")}/>
   {activity&&<Button small onClick={stop} text={t("停止等待","Stop waiting")}/>}
   <McpDesignExchange {...exchange} zh={zh} projectId={projectId} plan={plan} priority={priority} onBusy={setExchanging}
     disabled={!!busy||!options||dirty} preview={value=>{warn("");preview(value)}}/>
   </div>}
  </aside>
  <section className="ed-viewport" aria-label={t("布排预览","Routing preview")}>
   {!options&&<Callout role="alert" intent="warning">{blocked.length?<>#{obstacle!.body} {t("与以下连接的全部候选干涉，已停止整组试排。","blocks every alternative for the following links. Batch stopped.")}<br/>{blocked.map(r=>r.from+" → "+r.to).join(" · ")}</>:limits?.stopped?<>
     <span className="ed-blocked-label">{zh?`${limits.stops.length} 处工具空间不足，已暂停试排`:`Tool clearance blocked at ${limits.stops.length} seats. Routing stopped.`}</span>
     <Button minimal small icon="locate" text={t("定位受阻端子","Locate blocked seat")} onClick={()=>{
      const now=limits.stops.findIndex(x=>x.side===side&&x.from===active.from);
      const first=limits.stops[locate&&tab==="tools"?(now+1)%limits.stops.length:0];
      select(Math.max(0,plan.links.findIndex(l=>l.from===first?.from)));focus(first?.side??side);
      center(v=>v+1);open("tools");
     }}/>
    </>:solid?t("实体候选与端子不匹配，请重新核对。","Solid candidates no longer match the terminals."):t("两端直段空间不足。请核对轴向或最短直段。","Insufficient room for the end runs. Check the axis or minimum lead.")}</Callout>}
   {dirty&&<Callout intent="warning">{t("参数尚未应用，请在参数中更新。","Unsaved parameters. Apply the changes in Settings.")}</Callout>}
   {search?.issue&&<Callout role="alert" intent="warning">{search.issue==="limit"?t("已到搜索上限，未找到可行组合。","Search limit reached before a feasible solution."):conflict}</Callout>}
   {error&&<Callout role="alert" intent="danger">{error}</Callout>}
   {solid?(options||blocked.length||limits?.stopped?<SolidPreview study={solid} locate={locate} toolSide={tab==="tools"?side:undefined} connections={plan.links} paths={result?.paths} index={index} select={selectLink} zh={zh}/>:
    <div className="ed-empty"><Icon icon="cube" size={30}/>{t("请返回连线核对","Review the connections")}</div>):<>
    <div className="ed-view-tools"><ButtonGroup variant="minimal" size="small">
     {[t("轴测","ISO"),"XZ","XY","YZ"].map((label,i)=>
      <Button key={i} active={view===i} aria-pressed={view===i} onClick={()=>setView(i)} text={label}/>)}
    </ButtonGroup></div>
    <div className="ed-plot"><RoutePlot paths={routes??plan.links.map(l=>{
     const a=plan.terminals.find(p=>p.id===l.from)!,b=plan.terminals.find(p=>p.id===l.to)!;
     return {points:[a.point,b.point],phase:a.phase,intent:true};
    })} index={index} view={view} select={selectLink}/></div>
   </>}
   {result?<div className="ed-readout">
    <span>{solid?t("试排展开总长","Trial developed length"):t("总中心线","Total length")} <b>{result.length.toFixed(1)} mm</b></span>
    {Number.isFinite(result.gap)&&<span>{solid?t("最小净距","Min. gap"):t("最小中心距","Min. axis gap")} <b>{result.gap.toFixed(2)} mm</b></span>}
    {parts&&original&&<>
     <span>{t("折弯","Bends")} <b>{parts.bends}</b></span>
     <span title={t("原排体积","Original volume")+" "+(original/1000).toFixed(1)+" cm³"}>{t("铜体积","Copper volume")} <b>{(parts.volume/1000).toFixed(1)} cm³</b> ({((parts.volume/original-1)*100).toFixed(2)}%)</span>
    </>}
   </div>:!solid&&<small>{t("虚线表示已确认的连接。试排后可看实际路径。","Dashed lines indicate confirmed pairs. Route to preview paths.")}</small>}
  </section>
  <div className="ed-review">
   <div className="ed-notice">
    {result&&selection&&<div><strong>{origin} · {proposal?t("待采用","Preview"):t("已采用","Applied")}</strong>
     <span>{check}</span></div>}
    <small><Icon icon="warning-sign" size={13}/>{access?t("量规仅供试排，实际工装和电气条件待核，不可下料。","Gauge trial only. Confirm tooling and electrical conditions before fabrication."):solid?t("仅作试排，工具空间和电气条件待核，不可下料。","Trial only. Verify tool access and electrical requirements before fabrication."):
     t("仅检查中心线，实体、工具空间和电气条件待核，不可下料。","Centreline only. Check solids, tool access and electrical requirements before fabrication.")}</small>
   </div>
   {proposal&&result&&<div className="ed-actions">
    <Button minimal disabled={!!busy} onClick={()=>{preview(undefined);if(!plan.selected)open("rules")}} text={t("放弃预览","Discard preview")}/>
    <Button intent="primary" icon="tick" disabled={!!busy||dirty} onClick={()=>{change({...plan,selected:proposal});preview(undefined)}}
     title={t("采用后可另存到项目。","Apply before saving a copy.")} text={t("采用方案","Apply proposal")}/>
   </div>}
  </div>
 </div>;
}
