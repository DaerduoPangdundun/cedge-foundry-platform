import {Button} from '@blueprintjs/core';
import {useLayoutEffect,useRef,useState} from 'react';
import {downloadCadFile} from '../modeling/cadModelDownload';
import type {CadPreparedDrawingSourceCopy} from './cadDrawingSourceCopy';
import {cadDrawingSourceCopyDiagnosticsJson} from './cadDrawingSourceCopyDiagnosticsExport';

type Owner={prepared:CadPreparedDrawingSourceCopy;enabled:boolean};
type Phase='copying'|'copied'|'downloaded'|'copy_failed'|'download_failed';
export function CadDrawingSourceCopyDiagnosticsExportControl({prepared,disabled=false,locale='zh-CN'}:{prepared:CadPreparedDrawingSourceCopy;disabled?:boolean;locale?:string}){
 const zh=locale.startsWith('zh'),t=(cn:string,en:string)=>zh?cn:en;
 const owner=useRef<Owner|null>(null),active=useRef<object|null>(null);
 const [status,setStatus]=useState<{prepared:CadPreparedDrawingSourceCopy;phase:Phase}>();
 const enabled=!disabled&&!!prepared.document.sourceCopy&&!!prepared.report.skippedDiagnostics;
 // Only committed UI owns async feedback. A suspended replacement must not steal it.
 useLayoutEffect(()=>{
  const committed:Owner={prepared,enabled};owner.current=committed;active.current=null;setStatus(undefined);
  return()=>{if(owner.current===committed){owner.current=null;active.current=null;}};
 },[prepared,enabled]);
 const phase=status?.prepared===prepared&&enabled?status.phase:undefined;
 const canCopy=typeof navigator!=='undefined'&&typeof navigator.clipboard?.writeText==='function';
 function begin(){const current=owner.current;if(!enabled||!current?.enabled||current.prepared!==prepared)return;const task={};active.current=task;return{isCurrent:()=>owner.current===current&&active.current===task};}
 async function copy(){
  if(!canCopy||phase==='copying')return;const task=begin();if(!task)return;
  setStatus({prepared,phase:'copying'});
  try{await navigator.clipboard.writeText(cadDrawingSourceCopyDiagnosticsJson(prepared));if(task.isCurrent())setStatus({prepared,phase:'copied'});}
  catch{if(task.isCurrent())setStatus({prepared,phase:'copy_failed'});}
 }
 function download(){
  const task=begin();if(!task)return;
  try{downloadCadFile('cad-source-copy-diagnostics.json',cadDrawingSourceCopyDiagnosticsJson(prepared),'application/json');if(task.isCurrent())setStatus({prepared,phase:'downloaded'});}
  catch{if(task.isCurrent())setStatus({prepared,phase:'download_failed'});}
 }
 const messages:Record<Phase,string>={copying:t('正在复制诊断…','Copying diagnostics…'),copied:t('诊断已复制。','Diagnostics copied.'),downloaded:t('已发起诊断文件下载。','Diagnostics download started.'),copy_failed:t('复制失败，请重试或下载诊断文件。','Copy failed. Retry or download the diagnostics file.'),download_failed:t('无法下载诊断文件，请重试。','Unable to download diagnostics. Please retry.')};
 return <div style={{display:'flex',flexWrap:'wrap',gap:8,alignItems:'center'}}>
  <Button icon="clipboard" text={t('复制诊断','Copy diagnostics')} disabled={!enabled||!canCopy||phase==='copying'} onClick={()=>void copy()}/>
  <Button icon="download" text={t('下载诊断','Download diagnostics')} disabled={!enabled} onClick={download}/>
  {!canCopy&&<span style={{fontSize:12}}>{t('当前环境无法使用剪贴板，可下载诊断文件。','Clipboard access is unavailable. Download the diagnostics file instead.')}</span>}
  {phase&&<span role="status" style={{fontSize:12}}>{messages[phase]}</span>}
 </div>;
}
