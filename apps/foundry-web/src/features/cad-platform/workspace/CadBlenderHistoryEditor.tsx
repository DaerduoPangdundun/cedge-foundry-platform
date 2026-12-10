import {CadStablePopover as Popover} from '../viewport/CadStablePopover';
import {CadStablePopoverButton} from '../viewport/CadStablePopoverButton';
import {Button,Icon,Menu,MenuItem,Spinner} from '@blueprintjs/core';
import {useEffect,useId,useRef,useState,type ReactNode,type PointerEvent} from 'react';
import type {CadBlenderCopy} from '../i18n/cadBlenderCopy';
import './CadBlenderWorkbench.css';

export type CadBlenderHistoryEntry={id:string;label:string;time?:string|number;active?:boolean;disabled?:boolean};
type HistoryAction=()=>void|Promise<unknown>;
type ScrubIntent={pointerId:number;index:number;context:string;entryId:string};
export type CadBlenderHistoryEditorProps={copy:CadBlenderCopy;entries:CadBlenderHistoryEntry[];activeIndex?:number;onSelect:(index:number)=>void|Promise<unknown>;canUndo:boolean;canRedo:boolean;onUndo:HistoryAction;onRedo:HistoryAction;tasks?:ReactNode;disabled?:boolean;busy?:boolean;storageKey?:string;interceptUndo?:()=>boolean};
const DEFAULT_HEIGHT=72,MIN_HEIGHT=52,MAX_HEIGHT=400,COLLAPSED_HEIGHT=26;
function bound(value:number){return Number.isFinite(value)?Math.max(MIN_HEIGHT,Math.min(MAX_HEIGHT,value)):DEFAULT_HEIGHT;}
export function migrateCadHistoryGeometry(value:unknown){
  const data=value&&typeof value==='object'?value as Record<string,unknown>:{};
  const version=data.layoutVersion??data.version,oldDefault=version!==3&&data.height===144;
  return {layoutVersion:3,height:oldDefault?DEFAULT_HEIGHT:bound(Number(data.height)||DEFAULT_HEIGHT),collapsed:data.collapsed!==false};
}
export function loadCadHistoryGeometry(key:string){
  try{return migrateCadHistoryGeometry(JSON.parse(localStorage.getItem(key)??'null'));}
  catch{return migrateCadHistoryGeometry(null);}
}
export function CadBlenderHistoryEditor({copy,entries,activeIndex,onSelect,canUndo,canRedo,onUndo,onRedo,interceptUndo,tasks,disabled=false,busy:nativeBusy=false,storageKey='foundry:cad:history-editor:v1'}:CadBlenderHistoryEditorProps){
  // Keep the saved expanded height, but open every workspace with a compact timeline.
  const [geometry,setGeometry]=useState(()=>({key:storageKey,...loadCadHistoryGeometry(storageKey),collapsed:true})),[tab,setTab]=useState<'timeline'|'history'|'tasks'>('timeline');
  const [restoring,setRestoring]=useState(false),[playing,setPlaying]=useState(false),[error,setError]=useState(''),[scrubIndex,setScrubIndex]=useState<number|null>(null),id=useId();
  const drag=useRef<{pointerId:number;y:number;height:number}|null>(null),scrub=useRef<ScrubIntent|null>(null),busy=useRef(false),mounted=useRef(true),rail=useRef<HTMLDivElement>(null);
  const current=geometry.key===storageKey?{key:storageKey,...migrateCadHistoryGeometry(geometry)}:{key:storageKey,...loadCadHistoryGeometry(storageKey),collapsed:true};
  const selected=activeIndex??entries.findIndex(entry=>entry.active),displayIndex=scrubIndex??selected,locked=disabled||nativeBusy||restoring||playing;
  const undoLocked=disabled||restoring||playing||(!interceptUndo&&(nativeBusy||!canUndo));
  const displayedStep=entries.length?Math.min(entries.length,Math.max(0,displayIndex+1)):0;
  const historyContext=JSON.stringify([storageKey,entries.map(entry=>entry.id)]);
  const playback=useRef(0),playingNow=useRef(false),latest=useRef({entries,selected,disabled,nativeBusy,onSelect,historyContext});latest.current={entries,selected,disabled,nativeBusy,onSelect,historyContext};
  const text=copy.locale==='zh-CN'?{editor:'编辑器类型',timeline:'操作时间线',first:'首个状态',previous:'上一状态',next:'下一状态',last:'最后状态',step:'步骤',failed:'未能恢复该状态',play:'回放操作历史',stop:'停止回放'}:
    copy.locale==='zh-HK'?{editor:'編輯器類型',timeline:'操作時間線',first:'首個狀態',previous:'上一狀態',next:'下一狀態',last:'最後狀態',step:'步驟',failed:'未能還原此狀態',play:'重播操作歷史',stop:'停止重播'}:
    {editor:'Editor type',timeline:'Operation timeline',first:'First state',previous:'Previous state',next:'Next state',last:'Last state',step:'Step',failed:'Could not restore this state',play:'Replay operation history',stop:'Stop history replay'};
  const editors=([['timeline',text.timeline],['history',copy.operationHistory],...(tasks?[['tasks',copy.tasks]]:[])] as [typeof tab,string][]);
  const editorLabel=editors.find(([value])=>value===tab)?.[1]??text.timeline;
  function stop(){playback.current+=1;playingNow.current=false;if(mounted.current)setPlaying(false);}
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;playback.current+=1;playingNow.current=false;};},[]);
  useEffect(()=>{if(disabled)stop();},[disabled]);
  useEffect(()=>{stop();cancelScrub();},[historyContext]);
  useEffect(()=>{if(!tasks&&tab==='tasks')setTab('timeline');},[tasks,tab]);
  useEffect(()=>{if(geometry.key!==storageKey||geometry.layoutVersion!==3)setGeometry({key:storageKey,...(geometry.key===storageKey?migrateCadHistoryGeometry(geometry):{...loadCadHistoryGeometry(storageKey),collapsed:true})});},[geometry.key,geometry.layoutVersion,storageKey]);
  useEffect(()=>{if(geometry.key===storageKey&&geometry.layoutVersion===3)try{localStorage.setItem(storageKey,JSON.stringify({version:3,height:geometry.height,collapsed:geometry.collapsed}));}catch{/* Layout remains usable when storage is unavailable. */}},[geometry,storageKey]);
  const height=(value:number)=>setGeometry({...current,height:bound(value),collapsed:false});
  const toggle=()=>setGeometry({...current,collapsed:!current.collapsed});
  // A live interaction owns the first Undo, before older history items.
  function runUndo(){
    try{if(interceptUndo?.())return;}
    catch{setError(text.failed);return;}
    if(canUndo)void run(onUndo);
  }
  async function run(action:HistoryAction){
    if(latest.current.disabled||latest.current.nativeBusy||busy.current)return false;busy.current=true;setRestoring(true);setError('');
    try{const result=await action();if(result===false&&mounted.current)setError(text.failed);return result!==false;}catch{if(mounted.current)setError(text.failed);return false;}
    finally{busy.current=false;if(mounted.current)setRestoring(false);}
  }
  const choose=(index:number)=>{if(!playingNow.current&&index>=0&&index<entries.length&&!entries[index].disabled&&index!==selected)return run(()=>onSelect(index));};
  async function replay(){
    if(playingNow.current){stop();return;}
    if(disabled||nativeBusy||busy.current||entries.length<2)return;
    cancelScrub();const generation=++playback.current;playingNow.current=true;setPlaying(true);
    let index=selected<entries.length-1?selected+1:0;
    while(mounted.current&&playingNow.current&&playback.current===generation){
      if(latest.current.disabled||index>=latest.current.entries.length)break;
      while(latest.current.nativeBusy&&mounted.current&&playingNow.current&&playback.current===generation)await new Promise(resolve=>setTimeout(resolve,40));
      if(!mounted.current||!playingNow.current||playback.current!==generation||latest.current.disabled)break;
      if(latest.current.entries[index]?.disabled)break;
      const ok=await run(()=>latest.current.onSelect(index));if(!ok||!mounted.current||!playingNow.current||playback.current!==generation)break;
      index+=1;if(index<latest.current.entries.length)await new Promise(resolve=>setTimeout(resolve,180));
    }
    if(playback.current===generation){playingNow.current=false;if(mounted.current)setPlaying(false);}
  }
  function releaseResize(event:PointerEvent<HTMLDivElement>){if(drag.current?.pointerId!==event.pointerId)return;drag.current=null;if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);}
  function scrubAt(event:PointerEvent<HTMLDivElement>){const bounds=rail.current?.getBoundingClientRect();return bounds?.width?Math.round(Math.max(0,Math.min(1,(event.clientX-bounds.left)/bounds.width))*Math.max(0,entries.length-1)):selected;}
  function currentScrub(intent:ScrubIntent){return intent.context===latest.current.historyContext&&latest.current.entries[intent.index]?.id===intent.entryId;}
  function cancelScrub(){scrub.current=null;setScrubIndex(null);}
  function releaseScrub(event:PointerEvent<HTMLDivElement>,commit:boolean){const intent=scrub.current;if(!intent||intent.pointerId!==event.pointerId)return;const valid=currentScrub(intent);cancelScrub();if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);if(commit&&valid)void choose(intent.index);}
  const position=(index:number)=>`${entries.length>1?index/(entries.length-1)*100:0}%`;
  return <section className={`cad-blender-history-editor${current.collapsed?' is-collapsed':''}`} style={{height:current.collapsed?COLLAPSED_HEIGHT:current.height}} aria-label={copy.operationHistory} aria-busy={restoring}
    onKeyDown={event=>{if(event.key==='Escape'&&(playingNow.current||scrub.current)){event.preventDefault();event.stopPropagation();stop();cancelScrub();}}} onContextMenu={event=>{if(playingNow.current||scrub.current){event.preventDefault();stop();cancelScrub();}}}>
    <div className="cad-blender-history-resizer" role="separator" aria-orientation="horizontal" aria-label={copy.resizeHistory} aria-valuemin={current.collapsed?COLLAPSED_HEIGHT:MIN_HEIGHT} aria-valuemax={MAX_HEIGHT} aria-valuenow={Math.round(current.collapsed?COLLAPSED_HEIGHT:current.height)} tabIndex={0}
      onPointerDown={event=>{if(drag.current&&drag.current.pointerId!==event.pointerId)return;event.preventDefault();drag.current={pointerId:event.pointerId,y:event.clientY,height:current.collapsed?DEFAULT_HEIGHT:current.height};event.currentTarget.setPointerCapture(event.pointerId);}}
      onPointerMove={event=>{const start=drag.current;if(start&&start.pointerId===event.pointerId&&event.currentTarget.hasPointerCapture(event.pointerId))height(start.height+start.y-event.clientY);}}
      onPointerUp={releaseResize} onPointerCancel={releaseResize} onLostPointerCapture={event=>{if(drag.current?.pointerId===event.pointerId)drag.current=null;}} onDoubleClick={toggle}
      onKeyDown={event=>{if(event.key==='ArrowUp'||event.key==='ArrowDown'){event.preventDefault();height(current.height+(event.key==='ArrowUp'?16:-16));}else if(event.key==='Home'){event.preventDefault();height(DEFAULT_HEIGHT);}else if(event.key==='End'){event.preventDefault();height(MAX_HEIGHT);}else if(event.key==='Enter'||event.key===' '){event.preventDefault();toggle();}}}/>
    <header className="cad-blender-history-header">
      <Popover placement="top-start" content={<Menu>{editors.map(([value,label])=><MenuItem key={value} text={label} active={tab===value} icon={value===tab?'tick':'blank'} onClick={()=>{setTab(value);if(current.collapsed)setGeometry({...current,collapsed:false});}}/>)}</Menu>} renderTarget={targetProps=><CadStablePopoverButton targetProps={targetProps} buttonProps={{className:'cad-blender-history-editor-selector',small:true,minimal:true,icon:tab==='timeline'?'timeline-events':tab==='history'?'history':'inbox',rightIcon:'caret-down',text:editorLabel,'aria-label':text.editor,title:editorLabel,'aria-haspopup':'menu'}}/>}/>
      <div className="cad-blender-history-transport">
        <Button minimal small icon="step-backward" aria-label={text.first} title={text.first} disabled={locked||selected<=0} onClick={()=>void choose(0)}/>
        <Button minimal small icon="chevron-left" aria-label={text.previous} title={text.previous} disabled={locked||selected<=0} onClick={()=>void choose(selected-1)}/>
        <Button minimal small icon={playing?'stop':'play'} aria-label={playing?text.stop:text.play} title={playing?text.stop:text.play} disabled={!playing&&(locked||entries.length<2)} onClick={()=>void replay()}/>
        <Button minimal small icon="chevron-right" aria-label={text.next} title={text.next} disabled={locked||selected>=entries.length-1} onClick={()=>void choose(selected+1)}/>
        <Button minimal small icon="step-forward" aria-label={text.last} title={text.last} disabled={locked||selected>=entries.length-1} onClick={()=>void choose(entries.length-1)}/>
      </div>
      <span className="cad-blender-history-step" title={`${text.step}: ${displayedStep} / ${entries.length}`}>{restoring?<Spinner size={11}/>:null}{displayedStep} <small>/ {entries.length}</small></span>
      <Button className="cad-blender-history-undo" minimal small icon="undo" aria-label={copy.undo} title={`${copy.undo} · Ctrl Z`} disabled={undoLocked} onPointerDown={event=>{if(interceptUndo&&event.button===0)event.preventDefault();}} onClick={runUndo}/>
      <Button className="cad-blender-history-redo" minimal small icon="redo" aria-label={copy.redo} title={`${copy.redo} · Ctrl Shift Z`} disabled={locked||!canRedo} onClick={()=>void run(onRedo)}/>
      <Button minimal small icon={current.collapsed?'chevron-up':'chevron-down'} aria-label={current.collapsed?copy.expandEditor:copy.collapseEditor} aria-expanded={!current.collapsed} onClick={toggle}/>
    </header>
    {!current.collapsed?<>
      <div id={`${id}-timeline`} role="tabpanel" hidden={tab!=='timeline'} className="cad-blender-history-timeline" aria-label={text.timeline}>
        {entries.length?<div ref={rail} className="cad-blender-timeline-rail" role="slider" aria-label={text.step} aria-valuemin={1} aria-valuemax={entries.length} aria-valuenow={Math.max(1,displayIndex+1)} aria-valuetext={entries[displayIndex]?.label} aria-disabled={locked} tabIndex={0}
          onPointerDown={event=>{if((event.target as HTMLElement).closest('button')||locked||scrub.current&&scrub.current.pointerId!==event.pointerId)return;const index=scrubAt(event),entry=entries[index];if(!entry)return;event.preventDefault();event.currentTarget.setPointerCapture(event.pointerId);scrub.current={pointerId:event.pointerId,index,context:historyContext,entryId:entry.id};setScrubIndex(index);}}
          onPointerMove={event=>{const intent=scrub.current;if(intent?.pointerId!==event.pointerId)return;if(!currentScrub(intent)){cancelScrub();return;}if(event.currentTarget.hasPointerCapture(event.pointerId)&&!locked){const index=scrubAt(event),entry=entries[index];if(!entry){cancelScrub();return;}intent.index=index;intent.entryId=entry.id;setScrubIndex(index);}}}
          onPointerUp={event=>releaseScrub(event,true)} onPointerCancel={event=>releaseScrub(event,false)} onLostPointerCapture={event=>{if(scrub.current?.pointerId===event.pointerId)cancelScrub();}}
          onContextMenu={event=>{if(scrub.current){event.preventDefault();cancelScrub();}}}
          onKeyDown={event=>{if(event.key==='Escape'&&scrub.current){event.preventDefault();cancelScrub();}else if(event.key==='Enter'&&scrub.current){event.preventDefault();const intent=scrub.current,valid=currentScrub(intent);cancelScrub();if(valid)void choose(intent.index);}else if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();void choose(selected+(event.key==='ArrowLeft'?-1:1));}else if(event.key==='Home'||event.key==='End'){event.preventDefault();void choose(event.key==='Home'?0:entries.length-1);}}}>
          {entries.map((entry,index)=><button key={entry.id} type="button" className={`cad-blender-timeline-key${index===selected?' is-current':''}${selected>=0&&index>selected?' is-future':''}`} style={{left:position(index)}} aria-label={`${index+1}. ${entry.label}`} aria-current={index===selected?'step':undefined} title={`${text.step} ${index+1}: ${entry.label}`} disabled={locked||entry.disabled} onClick={()=>void choose(index)}><span className="cad-blender-timeline-tick">{index+1}</span><span className="cad-blender-timeline-diamond"/></button>)}
          {displayIndex>=0?<div className={`cad-blender-timeline-cursor${scrubIndex!==null?' is-preview':''}`} style={{left:position(displayIndex)}} aria-hidden="true"><span>{displayIndex+1}</span></div>:null}
        </div>:<p>{copy.noHistory}</p>}
      </div>
      <div id={`${id}-history`} role="tabpanel" hidden={tab!=='history'} className="cad-blender-history-content" onKeyDown={event=>{if(event.key==='ArrowUp'||event.key==='ArrowDown'){event.preventDefault();void choose(selected+(event.key==='ArrowUp'?-1:1));}}}>
        {entries.length?<ol>{entries.map((entry,index)=><li key={entry.id} className={`${index===selected?'is-current':''}${selected>=0&&index>selected?' is-future':''}`}><button type="button" aria-current={index===selected?'step':undefined} disabled={locked||entry.disabled} onClick={()=>void choose(index)}><span className="cad-blender-history-index">{String(index+1).padStart(2,'0')}</span><Icon icon={index===selected?'dot':'blank'} size={10}/><strong>{entry.label}</strong>{index===selected?<span className="cad-blender-history-current">{copy.currentState}</span>:null}{entry.time!==undefined&&Number.isFinite(new Date(entry.time).getTime())?<time>{new Date(entry.time).toLocaleTimeString(copy.locale,{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</time>:null}</button></li>)}</ol>:<p>{copy.noHistory}</p>}
      </div>
      {tasks?<div id={`${id}-tasks`} role="tabpanel" hidden={tab!=='tasks'} className="cad-blender-history-content cad-blender-history-tasks">{tasks}</div>:null}
      {error?<span className="cad-blender-history-error" role="alert">{error}</span>:null}
    </>:null}
  </section>;
}
