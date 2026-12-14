import {Button,ButtonGroup,Callout,HTMLSelect,Icon,InputGroup} from "@blueprintjs/core";
import {useLayoutEffect,useMemo,useRef,useState} from "react";
import type {CadDrawingToolContext} from "../cad-platform/workspace/cadProjectTools";
import {tracePrimary,netKey} from "./primaryGraph";
import {connectionSheet} from "./connectionSheet";
import {PrimaryConnections} from "./PrimaryConnections";
import type {CadProjectDrawing} from "../cad-platform/workspace/cadProjectTools";
import {parsePoint,type Design} from "./circuit";
import {AutomaticDesign} from "./AutomaticDesign";
import type {ExchangeProps} from "./McpDesignExchange";
import {RoutePlot,colors} from "./RoutePlot";
import {readPlan,validateLinks,validateTerminals,type Plan,type Terminal} from "./terminalPlan";

type Props=ExchangeProps&{drawing?:CadDrawingToolContext;stale?:boolean;plan:Plan;design:Design;zh:boolean;projectId:string;canEdit:boolean;change:(plan:Plan)=>void};
export function TerminalWorkflow(props:Props) {
 const {plan,design,files,zh,canEdit,change,drawing,stale}=props;
 const t=(a:string,b:string)=>zh?a:b;
 const [error,warn]=useState(""),[dirty,setDirty]=useState(false);
 const [index,select]=useState(0),[from,setFrom]=useState(""),[to,setTo]=useState("");
 const [view,setView]=useState(0);
 const {terminals,links,stage}=plan;
 const step=stage==="terminals"?0:stage==="links"?1:2;
 const current=terminals[index];
 const selectedTerminal=useRef<HTMLButtonElement>(null);
 useLayoutEffect(()=>{selectedTerminal.current?.scrollIntoView?.({block:"nearest",inline:"nearest"})},[index,step]);
 const [inspect,showGraph]=useState(false),[wireLayer,setLayer]=useState("");
 const doc=drawing?.document;
 const layerId=doc?.layers.find(l=>l.id===wireLayer)?.id??doc?.layers[0]?.id;
 const graph=useMemo(()=>{
  if(!inspect||!doc||!layerId||step!==1||plan.primary)return;
  try{return tracePrimary(doc,layerId)}catch{return null}
 },[doc,layerId,inspect,step,plan.primary]);
 const graphKey=graph&&JSON.stringify([layerId,graph.nets.map(n=>[netKey(n),n.openEnds,n.ambiguous,n.loop])]);
 const used=new Set(links.flatMap(l=>[l.from,l.to]));
 const free=terminals.filter(p=>!used.has(p.id));
 const starts=free.filter(p=>p.side==="from");
 const a=starts.find(p=>p.id===from);
 const ends=free.filter(p=>p.side==="to"&&p.phase===a?.phase);
 const sourceFiles=files.filter(f=>/\.(step|stp|dwg|dxf)$/i.test(f.name)&&!!f.sha256);
 const source=sourceFiles.find(f=>f.sha256===plan.sha256);
 const lookup=new Map(terminals.map(p=>[p.id,p]));
 const template=design.branches.map(b=>({from:b.from.trim(),to:b.to.trim()}));
 const reusable=design.source===plan.source&&plan.sha256===design.sha256&&design.branches.length*2===terminals.length&&
   design.branches.every(b=>[b.from,b.to].every((s,i)=>{
     const pin=lookup.get(s.trim());
     return pin?.phase===b.phase&&pin.side===(i?"to":"from")&&pin.point.join()===(i?b.end:b.start).join();
   }));
 function apply(next:Plan) {
  try{change(readPlan(next));showGraph(false);warn("");select(0);setDirty(false);setFrom("");setTo("")}
  catch{warn(plan.solid?t("孔位或配对与已测实体不一致，请核对或解除实体绑定。","Landings or pairs differ from the measured solids. Review or detach first."):t("连接无效，请检查端子编号、相别和孔位占用。","Invalid connection. Check identities, phases and occupied ports."))}
 }
 function advance() {
  try{
   if(step===0)validateTerminals(terminals,true);
   else validateLinks(plan,true);
   apply({...plan,stage:step===0?"links":"design",selected:undefined});
  }catch{warn(step===0?t("请为每相配置数量相等的起点和终点。","Balance starts and ends for each phase."):
    t("请先连接全部端子。","Connect every terminal before confirming."))}
 }
 function choose(i:number){select(i);warn("");setDirty(false)}
 function updateTerminals(rows:Terminal[]){
  validateTerminals(rows,false);
  apply({...plan,primary:undefined,terminals:rows,links:[],selected:undefined});
 }
 const coord=(pin:Terminal)=>pin.point.map(v=>Number(v.toFixed(3))).join(", ")+" mm";
 return <>
  <div className="ed-stages">
   <div className="ed-flow-steps">
   {[t("定端子","Terminals"),t("确认连线","Connections"),t("自动设计","Automatic design")].map((name,i)=>
    <Button key={i} minimal active={i===step} aria-current={i===step?"step":undefined} disabled={i>=step||!canEdit}
      onClick={()=>apply({...plan,stage:i===0?"terminals":"links",selected:undefined})}>
     {i+1} {name}
    </Button>)}
   </div>
   <span title={plan.sha256?plan.source+" · SHA-256 "+plan.sha256:plan.source}>
    <Icon icon={plan.solid?"cube":"document"} size={13}/>
    <span>{plan.source==="DEMO"?t("三相示例","Three-phase example"):plan.source}</span>
   </span>
  </div>
  {error&&<Callout role="alert" intent="warning">{error}</Callout>}
  {plan.primary&&<div className="ed-binding" data-stale={!!stale} role={stale?"alert":"status"}>
   <Icon icon={stale?"warning-sign":"tick-circle"} size={14}/><span>
   {stale?t("一次图缺失、接点已变或分支不完整。已暂停试排和保存，请恢复对应图纸或重新配对。","Primary drawing missing or changed. Routing and saving paused. Restore the drawing or remap."):
    t("一次图配对一致","Drawing pairs match")+" · "+links.length+t(" 条连接，仍需核对实物孔位。"," pairs. Verify the physical landings.")}
   </span>{canEdit&&step!==0&&<Button small minimal icon="unlink" onClick={()=>apply({...plan,stage:"links",primary:undefined,links:[],selected:undefined})}
    text={t("清空配对并重新核对","Clear pairs and remap")}/>}
  </div>}
  {step===2?(stale?null:<AutomaticDesign {...props}/>):<div className="ed-work ed-setup">
   <aside className="ed-manager">
    {step===0?<div className="ed-link-panel">
     <div className="ed-list-title">
      <h3>{t("端子清单","Terminal list")} · {terminals.length}</h3>
      {canEdit&&!plan.solid&&<Button small minimal icon="plus" onClick={()=>choose(-1)} text={t("新增端子","New terminal")}/>}
     </div>
     <div className="ed-rows" role="group" aria-label={t("端子","Terminals")}>
      {terminals.map((p,i)=><Button key={p.id} ref={index===i?selectedTerminal:undefined} className="ed-terminal" fill alignText="left" minimal active={i===index} aria-pressed={i===index} onClick={()=>choose(i)}>
       <strong style={{backgroundColor:colors[p.phase]}}>{p.phase}</strong>
       <span title={p.id}>{p.id}</span>
       <span>{p.side==="from"?t("● 起点","● Start"):t("■ 终点","■ End")}</span>
      </Button>)}
     </div>
     <div className="ed-properties">
      {plan.solid||!canEdit?<>{current&&<>
       <h3>{t("端子详情","Terminal details")}<Icon icon={plan.solid?"lock":"eye-open"} size={13}/></h3>
       <div className="ed-id">{current.id}</div>
       <div className="ed-points">{current.point.map((x,i)=><div key={i}><span>{"XYZ"[i]}</span><b>{Number(x.toFixed(3))} mm</b></div>)}</div>
      </>}
    {canEdit&&plan.solid&&<Button small minimal icon="unlink" disabled={dirty} onClick={()=>apply({...plan,solid:undefined,selected:undefined,
       rules:{...plan.rules,minimum:plan.rules.minimum+Math.max(...plan.solid!.rows.flatMap(r=>r.choices.map(c=>c.diameter)))}})}
      text={t("解除绑定，转中心线试排","Detach and switch to centrelines")}/>}

      </>:<form key={index+":"+(current?.id??"new")+":"+current?.point.join()} onChange={()=>setDirty(true)}
      onSubmit={e=>{
       e.preventDefault();const f=new FormData(e.currentTarget);
       try{
        const p:Terminal={id:String(f.get("id")).trim(),phase:f.get("phase") as Terminal["phase"],
          point:parsePoint(String(f.get("point"))),side:f.get("side") as Terminal["side"]};
        const rows=current?terminals.map((v,i)=>i===index?p:v):[...terminals,p];
        updateTerminals(rows);choose(rows.indexOf(p));
       }catch{warn(t("请输入唯一的端子编号、孔位和有效的 XYZ 坐标。","Enter a unique ID, distinct landing and valid XYZ coordinates."))}
      }}>
      <h3>{current?t("端子详情","Terminal details"):t("新增端子","New terminal")}</h3>
      <label>{t("设备和孔位编号","Device and port ID")}<InputGroup required maxLength={256} name="id" defaultValue={current?.id??""} title={current?.id}/></label>
      <div className="ed-pair">
       <label>{t("相别","Phase")}<HTMLSelect fill aria-label={t("相别","Phase")} name="phase" options={["A","B","C"]} defaultValue={current?.phase}/></label>
       <label>{t("方向","Side")}<HTMLSelect fill aria-label={t("方向","Side")} name="side" defaultValue={current?.side??"from"}>
        <option value="from">{t("起点","Start")}</option><option value="to">{t("终点","End")}</option>
       </HTMLSelect></label>
      </div>
      <label>XYZ (mm)<InputGroup required name="point" defaultValue={current?.point.join(", ")??""}/></label>
      <Button type="submit" disabled={!!current&&!dirty} text={t("保存端子","Save terminal")}/>
      {current&&<Button minimal intent="danger" onClick={()=>updateTerminals(terminals.filter((_,i)=>i!==index))} text={t("移除端子","Remove terminal")}/>}
     </form>}
     </div>
    </div>:<div className="ed-pane">
     <h3>{t("连线核对","Pair review")}</h3>
     <div className="ed-points">
      <div><span>{t("已配对","Connected pairs")}</span><b>{links.length} / {terminals.length/2}</b></div>
      <div><span>{t("未配对端子","Unpaired terminals")}</span><b>{free.length}</b></div>
     </div>
     {canEdit&&<>
      {doc&&!!doc.blocks?.length&&!plan.primary&&<Button fill icon="diagram-tree" active={inspect} aria-expanded={inspect} onClick={()=>showGraph(!inspect)}
       text={t("按一次图配对","Map primary drawing")}/>}
      {drawing?.seedEmpty&&!plan.primary&&links.length*2===terminals.length&&!!links.length&&<Button fill icon="new-drawing" onClick={()=>{
       try{
        const seed=connectionSheet(drawing.document,plan,zh);
        if(!drawing.seedEmpty?.(seed,t("生成端子连接核对图","Create pair check sheet")))throw Error();
        setLayer(seed.layers.find(l=>l.visible&&!l.locked)!.id);showGraph(true);warn("");
       }catch{warn(t("请在空白可编辑图层生成核对图，并检查端子编号长度。","Use an empty editable drawing and check terminal ID lengths."))}
      }} text={t("由配对表生成核对图","Draw pair check sheet")}/>}
      {plan.primary?<small>{t("连线已绑定图上接点。改线时请先重新核对。","These links are bound to drawing ports.")}</small>:inspect&&doc?<>
       <label>{t("导线图层","Wire layer")}<HTMLSelect fill value={layerId} onChange={e=>setLayer(e.target.value)}>
        {doc.layers.map(l=><option value={l.id} key={l.id}>{l.name}</option>)}
       </HTMLSelect></label>
       {graph?<PrimaryConnections key={graphKey} graph={graph} plan={plan} zh={zh} apply={apply}/>:<Callout intent="warning">{t("图形超出核对范围或含退化线段，请检查导线图层。","Check the wire layer for degenerate or oversized geometry.")}</Callout>}
      </>:free.length>0?<>
      <h3>{t("连接两个端子","Connect terminals")}</h3>
      {reusable&&!links.length&&<Button fill icon="exchange" onClick={()=>apply({...plan,links:template})}
       text={t("复用原方案连接","Reuse existing links")}/>}
      <label>{t("起点端子","Start terminal")}<HTMLSelect fill value={from} onChange={e=>{setFrom(e.target.value);setTo("")}}>
       <option value="">{t("选择起点","Choose start")}</option>
       {starts.map(p=><option key={p.id} value={p.id}>{p.id} · {p.phase}</option>)}
      </HTMLSelect></label>
      <label>{t("终点端子","End terminal")}<HTMLSelect fill value={to} disabled={!a} onChange={e=>setTo(e.target.value)}>
       <option value="">{t("选择同相终点","Choose same-phase end")}</option>
       {ends.map(p=><option key={p.id} value={p.id}>{p.id} · {p.phase}</option>)}
      </HTMLSelect></label>
      <Button fill icon="add" disabled={!a||!to} onClick={()=>{apply({...plan,links:[...links,{from,to}]});select(links.length)}}
       text={t("添加连接","Add link")}/>
      </>:null}
     </>}
     {links[index]&&!inspect&&<>
      <h3>{t("所选连接","Selected link")}</h3>
      {[links[index].from,links[index].to].map(id=><div key={id} className="ed-port">
       <b>{id}</b><small>{coord(lookup.get(id)!)}</small>
      </div>)}
      {canEdit&&!plan.primary&&<Button small minimal intent="danger" icon="cross" onClick={()=>apply({...plan,links:links.filter((_,i)=>i!==index)})}
       text={t("移除所选连接","Remove selected link")}/>}
     </>}
     {!!free.length&&!inspect&&<details><summary>{t("未配对","Unpaired")} · {free.length}</summary>
       {free.map(p=><div key={p.id}>{p.side==="from"?"●":"■"} {p.id}</div>)}
     </details>}
    </div>}
   </aside>
   <section className="ed-viewport">
    {step===0?<><div className="ed-view-tools">
      <ButtonGroup variant="minimal" size="small">{[t("轴测","ISO"),"XZ","XY","YZ"].map((label,i)=>
       <Button key={i} active={view===i} aria-pressed={view===i} onClick={()=>setView(i)} text={label}/>)}</ButtonGroup>
      {canEdit&&<div className="ed-view-position">
      <Button minimal small icon="document" disabled={dirty} onClick={()=>apply({...plan,solid:undefined,primary:undefined,terminals:[],links:[],source:t("新方案","New plan"),sha256:undefined})}
       text={t("新建空白方案","Start empty plan")}/>
      {!!sourceFiles.length&&<HTMLSelect aria-label={t("关联项目图纸","Bind project drawing")} value={source?.sha256??""}
       disabled={dirty} onChange={e=>{
        const file=sourceFiles.find(f=>f.sha256===e.target.value);
        if(file)apply({...plan,primary:undefined,source:file.name,sha256:file.sha256,links:[]})
       }}>
       <option value="" disabled>{t("关联项目图纸","Bind project drawing")}</option>
       {sourceFiles.map(f=><option key={f.fileId} value={f.sha256}>{f.name}</option>)}
      </HTMLSelect>}
      </div>}
     </div>
     {terminals.length?<div className="ed-plot"><RoutePlot paths={terminals.map(p=>({points:[p.point],label:p.id,phase:p.phase,side:p.side}))}
       index={index} view={view} select={choose}/></div>:
      <div className="ed-empty"><Icon icon="locate" size={30}/>{t("添加起点和终点，在这里查看位置。","Add start and end terminals to view their positions.")}</div>}
     <div className="ed-readout">
      <span>{t("● 起点","● Start")}</span><span>{t("■ 终点","■ End")}</span>
      {current&&<span>{current.id}　{coord(current)}</span>}
     </div>
    </>:<>
     <div className="ed-view-tools"><strong>{t("端子连接图","Terminal connections")}</strong>
      <span>{t("按一次图核对回路，按装配图核对孔位。","Check the circuit and physical landings.")}</span></div>
     {!links.length?<div className="ed-empty"><Icon icon="flow-branch" size={30}/>{t("选择同相端子，或按一次图配对。","Pair same-phase terminals or map a primary drawing.")}</div>:
      <div className="ed-net">{links.map((l,i)=><Button minimal key={l.from} aria-pressed={index===i} onClick={()=>choose(i)}>
       <span>{l.from}</span><strong style={{color:colors[lookup.get(l.from)!.phase]}}>{lookup.get(l.from)!.phase}</strong><span>{l.to}</span>
      </Button>)}</div>}
    </>}
   </section>
   <div className="ed-review">
    <div className="ed-notice">
     <strong>{plan.solid?t("实体已绑定，修改孔位前请解除绑定。","Detach the solids before editing landings."):
      step===0?t("端子坐标使用同一装配坐标系，改动会清空连线。","Use assembly coordinates. Edits clear existing links."):
       t("每个孔位限用一次，请逐相确认。","Check each phase. Each landing can only be used once.")}</strong>
     {plan.sha256&&<small>{source?t("项目源文件匹配","Source matched"):t("项目未匹配源文件","Source not matched")} · SHA-256 {plan.sha256.slice(0,12)}…</small>}
    </div>
    {canEdit?<Button intent="primary" rightIcon="arrow-right" disabled={dirty||!terminals.length||(step===1&&(!!free.length||stale||inspect))} onClick={advance}
       text={step===0?t("确认端子，开始连线","Confirm terminals"):t("确认连线，进入设计","Confirm connections")}/>:<small>{t("只读方案","Read-only plan")}</small>}
   </div>
  </div>}
 </>;
}
