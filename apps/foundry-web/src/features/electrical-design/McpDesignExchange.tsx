import {Button,Callout,HTMLSelect,TextArea} from "@blueprintjs/core";
import {useEffect,useRef,useState} from "react";
import {readCadMcpProjectFile,type CadProjectDrawing} from "../cad-platform/workspace/cadProjectTools";
import {bindTask,externalInstructions,makeTask,readSubmission,requestName,responseName,type Binding,type Task} from "./mcpRouting";
import {electricalFile,limitLabel} from "./electricalFile";
import type {Plan,Selection} from "./terminalPlan";

export type ExchangeProps={
 binding:Binding|null;bind:(binding:Binding|null)=>void;files:CadProjectDrawing[];
 onSave:(file:File)=>Promise<CadProjectDrawing|undefined>;onRefresh:()=>void;
};

type Props=ExchangeProps&{plan:Plan;projectId:string;zh:boolean;disabled:boolean;priority:Task["objective"];onBusy:(value:boolean)=>void;preview:(r?:Selection)=>void};

export function McpDesignExchange({plan,projectId,files,binding,bind,zh,disabled,priority,onSave,onRefresh,onBusy,preview}:Props) {
 const t=(a:string,b:string)=>zh?a:b;
 const pending=useRef<AbortController|null>(null);
 const [loading,busy]=useState(false),[error,warn]=useState(""),[details,show]=useState(false);
 const [chosen,choose]=useState("");
 useEffect(()=>{
  busy(false);
  return ()=>{
   if(pending.current){pending.current.abort();pending.current=null;onBusy(false)}
  };
 },[plan,projectId,onBusy]);
 const replies=binding?files.filter(file=>file.name===responseName(binding.task.options.requestId)):[];
 const selected=replies.find(f=>f.fileId===chosen)??(replies.length===1?replies[0]:null);
 async function act(reply?:CadProjectDrawing){
  if(pending.current||disabled)return;
  const ctrl=new AbortController();pending.current=ctrl;busy(true);onBusy(true);warn("");preview();
  try{
   if(!reply){
    const id=crypto.randomUUID(),task=makeTask(plan,projectId,priority,id);
    const file=await onSave(electricalFile(task,requestName(id)));
    if(!file)throw Error("file");
    if(!ctrl.signal.aborted){bind(bindTask(task,file,projectId));choose("");show(true)}
   }else if(binding){
    if((reply.sizeBytes??Infinity)>16_384)throw Error("size");
    const bytes=await readCadMcpProjectFile(projectId,reply,ctrl.signal);
    const body=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));
    if(!ctrl.signal.aborted)preview(readSubmission(body,reply,binding,plan,projectId));
   }
  }catch{
   if(!ctrl.signal.aborted)warn(reply?
    t("回件不匹配或违反规则，原方案保持不变。","The response did not match the request or satisfy the rules. The plan is unchanged."):
    t("任务未发布，请检查项目写入权限和文件上限 "+limitLabel+"。","Could not publish. Check project access and the "+limitLabel+" file limit."));
  }finally{if(pending.current===ctrl){pending.current=null;busy(false);onBusy(false)}}
 }
 return <>
  <h3>{t("外部客户端","External client")} · MCP</h3>
  <small>{t("在当前项目另存任务，包含图纸标识、端子坐标、连线和候选尺寸。实体方案还包含预览网格。仅向已获授权的客户端提供任务说明。","Save a project request with source identity, terminals, links, options and any solid preview meshes. Share instructions only with authorized clients.")}</small>
  <Button fill icon="cloud-upload" disabled={disabled||loading} loading={loading&&!binding}
   text={binding?t("发布新 MCP 任务","Publish new MCP request"):t("发布 MCP 任务","Publish MCP request")} onClick={()=>void act()}/>
  {binding&&<>
   <small>{binding.file.name}</small>
   <Button small onClick={()=>show(!details)} text={t("客户端调用说明","Client instructions")}/>
   {details&&<TextArea fill readOnly rows={6} aria-label={t("MCP 调用说明","MCP instructions")} onFocus={e=>e.currentTarget.select()}
    value={externalInstructions(binding,window.location.origin)}/>}
   <Button small icon="refresh" disabled={disabled||loading} onClick={onRefresh} text={t("刷新回件","Refresh replies")}/>
   {!replies.length?<small>{t("等待回件","Waiting for")} · {responseName(binding.task.options.requestId)}</small>:<>
    {replies.length>1&&<HTMLSelect aria-label={t("选择回件","Select response")} value={chosen} disabled={disabled||loading} fill onChange={e=>{choose(e.target.value);preview()}}>
     <option value="">{t("选择回件","Select response")}</option>
     {replies.map(r=><option key={r.fileId} value={r.fileId}>{r.sha256.slice(0,16)} · {r.fileId}</option>)}
    </HTMLSelect>}
    <Button fill disabled={disabled||loading||!selected} loading={loading} onClick={()=>void act(selected!)}
     text={t("复核 MCP 回件","Review MCP response")}/>
   </>}
  </>}
  {error&&<Callout role="alert" intent="danger">{error}</Callout>}
 </>;
}
