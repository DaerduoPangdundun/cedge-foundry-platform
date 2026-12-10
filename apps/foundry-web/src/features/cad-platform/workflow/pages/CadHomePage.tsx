import {CadButton,CadInput,CadSelect} from "../../native/NativeCadControls";
import {useCadNativeSdk} from "../../native/CadNativeProvider";
import {runtimeSessionCopy} from "../i18n/runtimeSession";
import {cadUnstoredBackgroundJobs,cadHistoryWithoutDuplicateJobResults} from "../domain/jobs";
import type {ComparisonTask} from '../pdf/domain/pdfComparisonHistory';
import type {CadHistorySummary} from '../domain/types';
import {electricalBomCopy,comparisonLauncherCopy,historyRecordCopy} from "../copy";
import { Glyph } from "../components/Glyph";

import { record } from "../domain/value";
import { type CadTask } from "../domain/types";
import { useEffect, useRef, useState } from "react";
import { DrawingDirectory } from "../components/DrawingDirectory";
import { drawingDirectoryEntries, filterDrawingDirectory, type DrawingDirectoryEntry, type DrawingDirectoryFormat } from "../domain/drawingDirectory";
import { drawingDirectoryMessages } from "../i18n/drawingDirectory";

import type { CadWorkspaceModel } from '../hooks/useCadWorkspace';
import {drawingFileFormat} from "../domain/drawingFormats";

type RemovedHistoryRecord={kind:"job"|"task";id:string;title:string;resultId?:string};
type PendingRemoval={mode:"session"|"archive";context:string;items:RemovedHistoryRecord[]};
type SelectableRecord={key:string;target:RemovedHistoryRecord};
const REMOVED_HISTORY_KEY="cad-history-removed-records";
function removedHistoryRecords(value:unknown):RemovedHistoryRecord[]{
 if(value===null||value===undefined)return[];const data=record(value);
 if(data.schemaVersion!==1||!Array.isArray(data.items))throw new Error("Invalid removed-history state");
 return data.items.map(value=>{const row=record(value);if(!["job","task"].includes(String(row.kind))||typeof row.id!=="string"||!row.id||typeof row.title!=="string"||row.resultId!==undefined&&typeof row.resultId!=="string")throw new Error("Invalid removed-history record");
  return {kind:row.kind as "job"|"task",id:row.id,title:row.title,...(typeof row.resultId==="string"?{resultId:row.resultId}:{})};});
}
type Props = { applicationShareButton?: import("react").ReactNode; comparisonTasks?:ComparisonTask[];comparisonTasksError?:boolean;comparisonTasksLoaded?:boolean;onReloadComparisons?:()=>Promise<void>;onOpenComparison?:(item:CadHistorySummary)=>Promise<void>;onCompare?:()=>void; workspace: Pick<CadWorkspaceModel, "copy" | "homeFilesOpen" | "setHomeFilesOpen" | "files" | "busy" | "uploadRef" | "filteredFiles" | "workCopy" | "drawings" | "selectedDrawingId" | "bindings" | "setSelectedDrawingId" | "perform" | "prepareDocumentFile" | "homeQuery" | "refresh" | "openTask" | "error" | "setHomeQuery" | "filteredDrawings" | "selectedDrawing" | "normalizedHomeQuery" | "homeTools" | "launchHomeTool" | "setToolsOpen" | "jobs" | "jobsFailed" | "jobCopy" | "refreshJobs" | "openBackgroundResult" | "templates" | "templateEditingId" | "templateName" | "setTemplateName" | "taskLabel" | "settingsFailed" | "renameTemplate" | "setTemplateEditingId" | "useTemplate" | "changeTemplate" | "historyLoading" | "historyFailed" | "refreshHistory" | "filteredRuns" | "locale" | "historyVersions" | "openHistory" | "repeatTask" | "flowCopy" | "taskHeads" | "historyPage" | "historyQuery" | "historyPageIndex" | "historyQueryFailure" | "historyCopy" | "changeHistoryQuery" | "clearHistoryQuery" | "previousHistoryPage" | "nextHistoryPage" | "goToHistoryPage" | "runs" | "setRuns"> };

export function CadHomePage({ applicationShareButton,workspace,onCompare,comparisonTasks=[],comparisonTasksError=false,comparisonTasksLoaded=true,onReloadComparisons,onOpenComparison }: Props) {
  const {cancelTaskJob,retryTaskJob,listTaskJobs,loadApplicationState,saveApplicationState}=useCadNativeSdk();

  const sessionCopy=runtimeSessionCopy(workspace.locale),[archiveOpen,setArchiveOpen]=useState(false);
  const comparisonCopy=comparisonLauncherCopy(workspace.locale),bom=electricalBomCopy(workspace.locale);
  const { copy, homeFilesOpen, setHomeFilesOpen, files, busy, uploadRef, filteredFiles, workCopy, drawings, selectedDrawingId, bindings, setSelectedDrawingId, perform, prepareDocumentFile, homeQuery, refresh, openTask, error, setHomeQuery, filteredDrawings, selectedDrawing, normalizedHomeQuery, homeTools, launchHomeTool, setToolsOpen, jobs, jobsFailed, jobCopy, refreshJobs, openBackgroundResult, templates, templateEditingId, templateName, setTemplateName, taskLabel, settingsFailed, renameTemplate, setTemplateEditingId, useTemplate, changeTemplate, historyLoading, historyFailed, refreshHistory, filteredRuns, locale, historyVersions, openHistory, repeatTask, flowCopy, taskHeads, historyPage, historyQuery, historyPageIndex, historyQueryFailure, historyCopy, changeHistoryQuery, clearHistoryQuery, previousHistoryPage, nextHistoryPage, goToHistoryPage } = workspace;
  const [sourceFormat, setSourceFormat] = useState<DrawingDirectoryFormat>("all"), [openingKey, setOpeningKey] = useState("");
  const filesToggle = useRef<HTMLButtonElement>(null), directoryCopy = drawingDirectoryMessages(locale);
  const directory = drawingDirectoryEntries(files, drawings), sourceMatches = filterDrawingDirectory(directory, homeQuery, sourceFormat, locale);
  const counts = {dwg: directory.filter(entry => entry.format === "dwg").length, pdf: directory.filter(entry => entry.format === "pdf").length};
  const sourceFiltered = Boolean(homeQuery.trim()) || sourceFormat !== "all";

  const recordCopy=historyRecordCopy(locale),removeDialog=useRef<HTMLDialogElement>(null),pageCheckbox=useRef<HTMLInputElement>(null),removalFlight=useRef(false);
  const [removedRecords,setRemovedRecords]=useState<RemovedHistoryRecord[]>([]),[removalsReady,setRemovalsReady]=useState(false),[removalBusy,setRemovalBusy]=useState(false),[removalError,setRemovalError]=useState(false),[pendingRemoval,setPendingRemoval]=useState<PendingRemoval|null>(null);
  const [selection,setSelection]=useState<{context:string;keys:Set<string>}>({context:"",keys:new Set()});
  useEffect(()=>{if(!archiveOpen)return;let active=true;void loadApplicationState({key:REMOVED_HISTORY_KEY}).then(value=>{const items=removedHistoryRecords(record(value).value);if(active){setRemovedRecords(items);setRemovalsReady(true);}}).catch(()=>{if(active)setRemovalError(true);});return()=>{active=false;};},[archiveOpen]);
  useEffect(()=>{const dialog=removeDialog.current;if(pendingRemoval&&!dialog?.open)dialog?.showModal();else if(!pendingRemoval&&dialog?.open)dialog.close();},[pendingRemoval]);
  const removedKey=(item:RemovedHistoryRecord)=>item.kind+":"+item.id;
  const isRemoved=(kind:RemovedHistoryRecord["kind"],id:string,resultId?:string)=>removedRecords.some(item=>item.kind===kind&&item.id===id||Boolean(resultId&&item.resultId===resultId));
  async function saveRemoved(update:(items:RemovedHistoryRecord[])=>RemovedHistoryRecord[],verify?:()=>Promise<void>){
    if(removalFlight.current)return false;removalFlight.current=true;setRemovalBusy(true);setRemovalError(false);
    try{await verify?.();const current=record(await loadApplicationState({key:REMOVED_HISTORY_KEY}));if(!Number.isSafeInteger(current.revision))throw new Error("Invalid history-state revision");
      const items=update(removedHistoryRecords(current.value)),saved=record(await saveApplicationState({key:REMOVED_HISTORY_KEY,expectedRevision:Number(current.revision),value:{schemaVersion:1,items}}));
      setRemovedRecords(removedHistoryRecords(saved.value));setRemovalsReady(true);return true;
    }catch{setRemovalError(true);return false;}finally{removalFlight.current=false;setRemovalBusy(false);}
  }
  async function confirmRemoval(){const target=pendingRemoval;if(!target||removalBusy||busy||target.context!==selectionContext)return;
    if(target.mode==="session"){const ids=new Set(target.items.map(item=>item.id));workspace.setRuns(previous=>previous.filter(run=>!ids.has(run.id)));setPendingRemoval(null);clearSelection();return;}
    const keys=new Set(target.items.map(removedKey)),jobIds=new Set(target.items.filter(item=>item.kind==="job").map(item=>item.id));
    const verify=async()=>{if(jobIds.size){const response=record(await listTaskJobs()),items=response.jobs;if(!Array.isArray(items)||items.some(value=>{const job=record(value);return jobIds.has(String(job.jobId))&&["queued","running"].includes(String(job.status));}))throw Error("Active history records cannot be removed");}if(target.context!==currentSelectionContext.current)throw Error("The history selection changed");};
    if(await saveRemoved(items=>{if(target.context!==currentSelectionContext.current)throw Error("The history selection changed");return[...target.items,...items.filter(item=>!keys.has(removedKey(item)))];},verify)){setPendingRemoval(null);clearSelection();}
  }
  function recordMenu(target:RemovedHistoryRecord,active=false){return <details className="cad-history-record-menu"><summary aria-label={recordCopy.actions+": "+target.title}>⋯</summary><div><CadButton type="button" disabled={busy||removalBusy||!removalsReady||active} onClick={event=>{const menu=event.currentTarget.closest("details");if(menu)menu.open=false;setRemovalError(false);setPendingRemoval({mode:"archive",context:selectionContext,items:[target]});}}>{recordCopy.remove}</CadButton></div></details>;}

  function resetSources() {setHomeQuery(""); setSourceFormat("all");}
  function closeFiles() {setHomeFilesOpen(false); filesToggle.current?.focus();}
  async function openSource(entry: DrawingDirectoryEntry) {
    setHomeFilesOpen(true);
    if (entry.drawing) {setSelectedDrawingId(entry.drawing.id); return;}
    if (entry.format !== "pdf" || !bindings.current.tools.includes("agent.inspect_drawing_document")) return;
    setOpeningKey(entry.key);
    try {await perform(() => prepareDocumentFile(entry.file));} finally {setOpeningKey("");}
  }
  const directoryProps = {entries: sourceMatches, total: directory.length, counts, query: homeQuery, format: sourceFormat, setFormat: setSourceFormat, reset: resetSources,
    selectedDrawingId, pdfAvailable: bindings.current.tools.includes("agent.inspect_drawing_document"), busy, openingKey, locale, onOpen: (entry: DrawingDirectoryEntry) => {void openSource(entry);}};
  // Completion alone does not create saved history; keep its result reachable.
  const unstoredJobs=cadUnstoredBackgroundJobs(jobs,new Set([...filteredRuns.map(task=>task.taskId),...historyVersions.current.keys()]));
  const taskQuery=historyQuery.normalize("NFKC").trim().toLocaleLowerCase(locale);
  const pendingJobs=unstoredJobs.filter(job=>(!taskQuery||[job.draft.outputName,drawings.find(drawing=>drawing.fileId===job.fileId)?.name??job.fileId,taskLabel(job.draft.task,job.draft.scope)].some(value=>value.normalize("NFKC").toLocaleLowerCase(locale).includes(taskQuery))));
  const visibleJobs=historyPageIndex===0?pendingJobs.filter(job=>!isRemoved("job",job.jobId,job.resultRefs.find(ref=>ref.stepId==="analysis"||ref.stepId==="document")?.resultId)):[];
  const visibleHistory=cadHistoryWithoutDuplicateJobResults(filteredRuns,visibleJobs).filter(item=>!isRemoved("task",item.taskId,item.primaryResultId));
  const orderedRows=[...visibleJobs.map(job=>({kind:"job" as const,id:job.jobId,createdAt:job.createdAt,job})),...visibleHistory.map(item=>({kind:"history" as const,id:item.taskId,createdAt:item.createdAt,item}))].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)||b.id.localeCompare(a.id));
  const sessionQuery=homeQuery.normalize("NFKC").trim().toLocaleLowerCase(locale),sessionRuns=workspace.runs.filter(item=>!sessionQuery||[item.name,item.drawing.name].some(value=>value.normalize("NFKC").toLocaleLowerCase(locale).includes(sessionQuery)));
  const activeIds=new Set(jobs.filter(job=>job.status==="queued"||job.status==="running").flatMap(job=>[job.jobId,...job.resultRefs.map(ref=>ref.resultId)]));
  const selectable:SelectableRecord[]=archiveOpen?orderedRows.flatMap<SelectableRecord>(entry=>entry.kind==="job"?(entry.job.status==="queued"||entry.job.status==="running"?[]:[{key:"job:"+entry.id,target:{kind:"job",id:entry.id,title:entry.job.draft.outputName,resultId:entry.job.resultRefs.find(ref=>ref.stepId==="analysis"||ref.stepId==="document")?.resultId}}]):[{key:"task:"+entry.id,target:{kind:"task",id:entry.id,title:entry.item.title,resultId:entry.item.primaryResultId}}]):sessionRuns.filter(item=>!activeIds.has(item.id)&&!activeIds.has(item.primaryResultId)).map(item=>({key:"session:"+item.id,target:{kind:"task",id:item.id,title:item.name}}));
  const selectionContext=JSON.stringify([archiveOpen,historyPageIndex,historyQuery,homeQuery]),currentSelectionContext=useRef(selectionContext);currentSelectionContext.current=selectionContext;
  const selectedKeys=selection.context===selectionContext?selection.keys:new Set<string>(),selectedRows=selectable.filter(item=>selectedKeys.has(item.key)),allSelected=selectable.length>0&&selectedRows.length===selectable.length,selectableKeys=new Set(selectable.map(item=>item.key)),pageSelectionIdentity=JSON.stringify([...selectableKeys]);
  useEffect(()=>{setSelection(previous=>{const keys=previous.context===selectionContext?new Set([...previous.keys].filter(key=>selectableKeys.has(key))):new Set<string>();return previous.context===selectionContext&&keys.size===previous.keys.size?previous:{context:selectionContext,keys};});if(pendingRemoval&&pendingRemoval.context!==selectionContext&&!removalBusy)setPendingRemoval(null);},[selectionContext,pageSelectionIdentity,removalBusy]);
  useEffect(()=>{if(pageCheckbox.current)pageCheckbox.current.indeterminate=selectedRows.length>0&&!allSelected;},[selectedRows.length,allSelected,archiveOpen]);
  function clearSelection(){setSelection({context:selectionContext,keys:new Set()});}
  function toggleSelection(key:string){if(!selectableKeys.has(key)||busy||removalBusy||pendingRemoval)return;setSelection(previous=>{const keys=previous.context===selectionContext?new Set(previous.keys):new Set<string>();if(keys.has(key))keys.delete(key);else keys.add(key);return{context:selectionContext,keys};});}
  function togglePage(){if(busy||removalBusy||pendingRemoval)return;setSelection({context:selectionContext,keys:allSelected?new Set():new Set(selectableKeys)});}
  async function refreshResults(){clearSelection();await onReloadComparisons?.();await Promise.all([refreshJobs(),refreshHistory(true)]);}
  async function refreshSession(){clearSelection();await refresh();workspace.setRuns(previous=>[...previous]);}
  function requestSelectedRemoval(){if(!selectedRows.length||busy||removalBusy)return;setRemovalError(false);setPendingRemoval({mode:archiveOpen?"archive":"session",context:selectionContext,items:selectedRows.map(row=>row.target)});}
  const selectionStyle={width:38,padding:"12px 8px",textAlign:"center" as const},selectionDisabled=busy||removalBusy||Boolean(pendingRemoval)||archiveOpen&&(historyLoading||historyFailed||!removalsReady);
  function selectionHeader(){return <th scope="col" style={selectionStyle}><CadInput ref={pageCheckbox} type="checkbox" checked={allSelected} disabled={selectionDisabled||!selectable.length} aria-label={sessionCopy.selectPage} onChange={togglePage}/></th>;}
  function selectionCell(key:string,title:string){return <td style={selectionStyle}><CadInput type="checkbox" checked={selectedKeys.has(key)&&selectableKeys.has(key)} disabled={selectionDisabled||!selectableKeys.has(key)} aria-label={sessionCopy.selectRecord+": "+title} onChange={()=>toggleSelection(key)}/></td>;}
  function selectionActions(){return <div className="cad-actions" style={{flexWrap:"wrap"}} role="toolbar" aria-label={archiveOpen?sessionCopy.archiveTitle:sessionCopy.title} data-runtime-actions>
    <CadButton type="button" className="cad-link" disabled={busy||removalBusy||Boolean(pendingRemoval)||archiveOpen&&historyLoading} onClick={()=>void perform(archiveOpen?refreshResults:refreshSession)}>{sessionCopy.refresh}</CadButton>
    <CadButton type="button" className="cad-link" disabled={selectionDisabled||!selectedRows.length} onClick={requestSelectedRemoval}>{sessionCopy.deleteSelected.replace("{count}",String(selectedRows.length))}</CadButton>
    <CadButton type="button" className="cad-link" disabled={selectionDisabled||!selectable.length} onClick={togglePage}>{allSelected?sessionCopy.clearSelection:sessionCopy.selectAll}</CadButton>
  </div>;}
  return (<main className="cad-project-home">
      <nav className="cad-file-rail" aria-label={copy.files}><CadButton ref={filesToggle} className={homeFilesOpen ? "active" : ""} title={copy.showFiles} aria-label={copy.showFiles} aria-controls="cad-project-source-directory" aria-expanded={homeFilesOpen} onClick={() => setHomeFilesOpen(value => !value)}><Glyph name="drawing" size={23} /><span>{directory.length}</span></CadButton>
        <CadButton title={copy.upload} aria-label={copy.upload} disabled={busy} onClick={() => uploadRef.current?.click()}><Glyph name="upload" size={23} /></CadButton></nav>
      {homeFilesOpen ? <aside id="cad-project-source-directory" className="cad-project-file-panel" aria-label={directoryCopy.sources} onKeyDown={event => {if (event.key === "Escape") {event.preventDefault(); event.stopPropagation(); closeFiles();}}}><div className="cad-project-file-heading"><h2>{copy.files}<span className="cad-count">{sourceFiltered ? `${sourceMatches.length} / ${directory.length}` : directory.length}</span></h2>
        <CadButton className="cad-icon-button" title={copy.closeFiles} aria-label={copy.closeFiles} onClick={closeFiles}><Glyph name="close" size={17} /></CadButton></div>
        <CadButton className="cad-button secondary small" disabled={busy} onClick={() => uploadRef.current?.click()}><Glyph name="upload" size={15} />{copy.upload}</CadButton>
        <p className="cad-help">{workCopy.filesHint}</p>
        {error ? <div className="cad-error" role="alert">{copy[error]}</div> : null}
        <DrawingDirectory {...directoryProps} compact/>
        <CadButton className="cad-link" disabled={busy} onClick={() => void perform(async () => {await refresh();})}>{copy.refresh}</CadButton>
      </aside> : null}
      <div className="cad-project-content">
        <div className="cad-project-heading"><h1>{copy.home}</h1><div className="cad-actions"><CadButton className="cad-button secondary small" disabled={busy} onClick={() => void perform(async () => {await refresh();})}>{copy.refresh}</CadButton>
          {applicationShareButton}<CadButton className="cad-button primary small" disabled={busy} onClick={() => void openTask()}>{copy.newTask}<span>＋</span></CadButton></div></div>
        {error && !homeFilesOpen ? <div className="cad-error" role="alert">{copy[error]}</div> : null}
        <div className="cad-source-toolbar"><div className="cad-project-search"><CadInput type="search" aria-label={historyCopy.files} placeholder={historyCopy.files} value={homeQuery} onChange={event => setHomeQuery(event.target.value)} />
          {homeQuery ? <CadButton className="cad-search-clear" title={copy.clearSearch} aria-label={copy.clearSearch} onClick={() => setHomeQuery("")}><Glyph name="close" size={15} /></CadButton> : null}
          <span className="cad-search-icon" aria-hidden="true"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></svg></span></div>
        <div className="cad-project-context"><CadButton className="cad-link" aria-controls="cad-project-source-directory" aria-expanded={homeFilesOpen} onClick={() => setHomeFilesOpen(value => !value)}>{copy.files} · {sourceFiltered ? `${sourceMatches.length} / ${directory.length}` : directory.length}</CadButton>
        </div></div>
        {sourceFiltered && !homeFilesOpen ? <div className="cad-project-file-matches"><DrawingDirectory {...directoryProps}/></div> : null}
        <section className="cad-project-tools"><div className="cad-project-results-heading cad-tools-heading"><h2>{copy.myTools}</h2><CadButton className="cad-link" disabled={busy} onClick={()=>setToolsOpen(true)}>{copy.allTools}<Glyph name="arrow" size={14}/></CadButton></div><div className="cad-project-tool-row">
          {homeTools.filter(tool=>tool.id!=="evidence").map(tool => <CadButton key={tool.id} className="cad-project-tool" disabled={busy} title={tool.description} onClick={() => void launchHomeTool(tool.id)}><Glyph name={tool.icon} size={22} /><span><strong>{tool.title}</strong></span></CadButton>)}
          {onCompare&&bindings.current.tools.includes("agent.inspect_drawing_document")?<CadButton className="cad-project-tool" disabled={busy} title={comparisonCopy.description} onClick={onCompare}><Glyph name="compare" size={22}/><span><strong>{comparisonCopy.title}</strong></span></CadButton>:null}
        </div></section>
        {templates.length>0?<details className="cad-template-board"><summary>{workCopy.templates}{templates.length?` · ${templates.length}`:""}</summary><section><div className="cad-project-results-heading"><h2>{workCopy.templates}<span className="cad-count">{templates.length} / 24</span></h2></div>{templates.length?<div className="cad-template-list">{[...templates].sort((a,b)=>Number(b.favorite)-Number(a.favorite)||b.updatedAt.localeCompare(a.updatedAt)).map(item=><article key={item.id}>
          <div>{templateEditingId===item.id?<label className="cad-field">{workCopy.templateName}<CadInput maxLength={120} value={templateName} disabled={busy} onChange={event=>setTemplateName(event.target.value)}/></label>:<strong>{item.favorite?"★ ":""}{item.name}</strong>}<small>{taskLabel(item.draft.task)} · {item.draft.scope==="electrical_parts_list"?bom.title:item.draft.scope==="document_page"?workCopy.pdfPages:copy[item.draft.scope as keyof typeof copy]}{item.draft.layer?` · ${item.draft.layer}`:""}</small></div>
          <div className="cad-actions">{templateEditingId===item.id?<><CadButton className="cad-button secondary small" disabled={busy||settingsFailed||!templateName.trim()} onClick={()=>void renameTemplate(item)}>{workCopy.save}</CadButton><CadButton className="cad-link" disabled={busy} onClick={()=>{setTemplateEditingId(null);setTemplateName("");}}>{copy.cancel}</CadButton></>:<><CadButton className="cad-button secondary small" disabled={busy||(item.draft.scope==="document_page"?!bindings.current.tools.includes("agent.inspect_drawing_document")||!files.some(file=>drawingFileFormat(file.name)==="pdf"):!selectedDrawing)} onClick={()=>void useTemplate(item)}>{workCopy.useTemplate}</CadButton><CadButton className="cad-link" disabled={busy||settingsFailed} onClick={()=>void changeTemplate(item,"rename")}>{workCopy.rename}</CadButton><CadButton className="cad-link" aria-pressed={item.favorite} disabled={busy||settingsFailed} onClick={()=>void changeTemplate(item,"favorite")}>{workCopy.favorite}</CadButton><CadButton className="cad-link" disabled={busy||settingsFailed} onClick={()=>void changeTemplate(item,"remove")}>{workCopy.remove}</CadButton></>}</div>
        </article>)}</div>:<p className="cad-help">{workCopy.noTemplates}</p>}</section></details>:null}
        {!archiveOpen?<section className="cad-project-results" aria-label={sessionCopy.title}>
          <div className="cad-project-results-heading" style={{alignItems:"center",flexWrap:"wrap"}}><h2>{sessionCopy.title}<span className="cad-count">{sessionRuns.length}</span></h2>{selectionActions()}</div>
          <CadButton type="button" className="cad-link" disabled={busy||removalBusy||Boolean(pendingRemoval)} onClick={()=>{clearSelection();setArchiveOpen(true);void refreshHistory(true);}}>{sessionCopy.archive}</CadButton>
          <p className="cad-help">{sessionCopy.hint}</p>
          <div className="cad-project-results-scroll"><table><colgroup><col style={{width:38}}/><col style={{width:"20%"}}/><col style={{width:"42%"}}/><col style={{width:"18%"}}/><col style={{width:"20%"}}/></colgroup><thead><tr>{selectionHeader()}<th style={{width:"20%"}}>{sessionCopy.created}</th><th style={{width:"42%"}}>{sessionCopy.task}</th><th style={{width:"18%"}}>{sessionCopy.status}</th><th style={{width:"20%"}}>{sessionCopy.result}</th></tr></thead><tbody>
            {sessionRuns.map(item=><tr key={item.id} data-runtime-row={"session:"+item.id}>{selectionCell("session:"+item.id,item.name)}<td>{new Date(item.createdAt).toLocaleString(locale)}</td><td><strong>{item.name}</strong><small>{item.drawing.name}</small></td><td><span className="cad-status-complete">{recordCopy.completed}</span><small>{historyVersions.current.has(item.id)?sessionCopy.saved:sessionCopy.temporary}</small></td><td><div className="cad-actions"><CadButton type="button" className="cad-link" disabled={busy} onClick={()=>void openHistory(item.id)}>{sessionCopy.open}</CadButton></div></td></tr>)}
            {!sessionRuns.length?<tr className="cad-project-results-empty"><td colSpan={5}>{sessionQuery?copy.noMatches:sessionCopy.empty}</td></tr>:null}
          </tbody></table></div>
        </section>:<section className="cad-project-results" aria-label={sessionCopy.archiveTitle} aria-busy={historyLoading}><div className="cad-project-results-heading" style={{alignItems:"center",flexWrap:"wrap"}}><h2>{sessionCopy.archiveTitle}</h2>{pendingJobs.some(job=>job.status==="completed")?null:<span>{historyPage.total??"-"} {historyCopy.results}</span>}{selectionActions()}</div>
          <CadButton type="button" className="cad-link" disabled={busy||removalBusy||Boolean(pendingRemoval)} onClick={()=>{clearSelection();setArchiveOpen(false);}}>{sessionCopy.backSession}</CadButton>
          {removalError?<p role="alert">{recordCopy.failed}</p>:null}
          <details className="cad-history-removed"><summary>{recordCopy.removed} · {removedRecords.length}</summary>{removedRecords.length?<ul>{removedRecords.map(item=><li key={removedKey(item)}><span>{item.title}</span><CadButton type="button" className="cad-button secondary small" disabled={busy||removalBusy||!removalsReady} onClick={()=>void saveRemoved(items=>items.filter(prior=>removedKey(prior)!==removedKey(item)))}>{recordCopy.restore}</CadButton></li>)}</ul>:<p>{recordCopy.empty}</p>}</details>
          <form className="cad-history-search" onSubmit={event=>{event.preventDefault();void refreshResults();}}>
            <label htmlFor="cad-history-query">{historyCopy.search}</label><div><CadInput id="cad-history-query" type="search" maxLength={120} value={historyQuery} placeholder={historyCopy.placeholder} disabled={busy} onChange={event=>changeHistoryQuery(event.target.value)}/>
            {historyQuery?<CadButton type="button" className="cad-button subtle small" disabled={busy} onClick={()=>void clearHistoryQuery()}>{copy.clearSearch}</CadButton>:null}</div>
          </form>
          {historyLoading ? <p role="status">{copy.historyLoading}</p> : null}
          {historyFailed ? <p role="alert">{historyQueryFailure==="changed"?historyCopy.changed:historyQueryFailure==="tooLarge"?historyCopy.tooLarge:copy.historyFailed} <CadButton className="cad-button subtle small" disabled={busy||historyLoading} onClick={() => void refreshResults()}>{historyQueryFailure==="changed"?historyCopy.restart:copy.retry}</CadButton></p> : null}
          {jobsFailed ? <p role="alert">{copy.historyFailed} <CadButton className="cad-button subtle small" disabled={busy} onClick={()=>void refreshJobs()}>{copy.retry}</CadButton></p> : null}
          <div className="cad-table-wrap"><table><colgroup><col style={{width:38}}/><col style={{width:"20%"}}/><col style={{width:"42%"}}/><col style={{width:"18%"}}/><col style={{width:"20%"}}/></colgroup><thead><tr>{selectionHeader()}<th style={{width:"20%"}}>{copy.created}</th><th style={{width:"42%"}}>{sessionCopy.task}</th><th style={{width:"18%"}}>{copy.status}</th><th style={{width:"20%"}}>{copy.openResult}</th></tr></thead><tbody>{orderedRows.map(entry=>{if(entry.kind==="job"){const job=entry.job;return <tr key={"job:"+job.jobId} data-runtime-row={"job:"+job.jobId} data-job-status={job.status}>
            {selectionCell("job:"+job.jobId,job.draft.outputName)}<td>{new Date(job.createdAt).toLocaleString(locale)}</td>
            <td><span className="cad-task-kind">{job.draft.scope==="electrical_parts_list"?bom.title:taskLabel(job.draft.task,job.draft.scope)}</span><strong>{job.draft.outputName}</strong><small>{drawings.find(drawing=>drawing.fileId===job.fileId)?.name??job.fileId}</small>{record(job).error?<small className="cad-job-error">{String(record(job).error)}</small>:null}</td>
            <td><span role="status">{job.status==="running"?job.currentStepId==="inspect"?copy.readingDrawing:copy.readingResults:job.status==="completed"?recordCopy.completed:jobCopy[job.status]}</span></td>
            <td><div className="cad-actions">{job.status==="completed"?<CadButton className="cad-link" disabled={busy} onClick={()=>void openBackgroundResult(job)}>{copy.openResult} →</CadButton>:null}{job.status==="failed"&&job.attempts<3?<CadButton className="cad-button secondary small" disabled={busy} onClick={()=>void perform(async()=>{await retryTaskJob(job.jobId);await refreshResults();})}>{copy.retry}</CadButton>:null}
              {job.status==="queued"?<CadButton className="cad-button subtle small" disabled={busy} onClick={()=>void perform(async()=>{await cancelTaskJob(job.jobId);await refreshResults();})}>{jobCopy.cancel}</CadButton>:null}{recordMenu({kind:"job",id:job.jobId,title:job.draft.outputName,resultId:job.resultRefs.find(ref=>ref.stepId==="analysis"||ref.stepId==="document")?.resultId},job.status==="queued"||job.status==="running")}</div></td>
          </tr>;}const item=entry.item;return <tr key={"history:"+item.taskId} data-runtime-row={"task:"+item.taskId}>
            {selectionCell("task:"+item.taskId,item.title)}<td>{new Date(item.createdAt).toLocaleString(locale)}</td><td><span className="cad-task-kind">{comparisonTasks.some(task=>task.taskId===item.taskId)?comparisonCopy.title:record(item.descriptor.draft).scope==="electrical_parts_list"?bom.title:taskLabel(record(item.descriptor.draft).task as CadTask,String(record(item.descriptor.draft).scope))}</span><strong>{item.title}</strong>{item.title!==item.drawing.name&&item.title!==item.drawing.name.replace(/\.[^.]+$/,"")&&!comparisonTasks.some(task=>task.taskId===item.taskId)?<small>{item.drawing.name}</small>:null}</td><td><span className="cad-status-complete">{(()=>{const task=comparisonTasks.find(task=>task.taskId===item.taskId);return task?({ready:locale.startsWith('zh')?'待对比':'Ready to compare',running:locale.startsWith('zh')?'计算中／待继续':'Running / resume',completed:locale.startsWith('zh')?'已完成 · 待复核':'Complete · review',failed:locale.startsWith('zh')?'未完成 · 可重试':'Failed · retry'})[task.status]:recordCopy.completed;})()}</span>{!comparisonTasks.some(task=>task.taskId===item.taskId)?<small className="cad-history-review-state">{item.origin === "legacy_tool_result" ? copy.legacyTask : copy.savedTask}</small>:null}</td>
            <td><div className="cad-actions"><CadButton className="cad-link" disabled={busy || historyLoading || !comparisonTasksLoaded || comparisonTasksError} onClick={() => void (comparisonTasks.some(task=>task.taskId===item.taskId)&&onOpenComparison?onOpenComparison(item):openHistory(item))}>{copy.openResult} →</CadButton>{!comparisonTasks.some(task=>task.taskId===item.taskId)&&item.repeatable!==false&&(drawings.some(drawing=>drawing.id===item.drawing.id)||files.some(file=>file.fileId===item.drawing.fileId&&file.sha256===item.drawing.sourceSha256))?<CadButton className="cad-button secondary small" disabled={busy || historyLoading || !(drawings.some(drawing => drawing.id === item.drawing.id)||files.some(file=>file.fileId===item.drawing.fileId&&file.sha256===item.drawing.sourceSha256))} onClick={()=>void repeatTask(item)}>{flowCopy.repeat}</CadButton>:null}{recordMenu({kind:"task",id:item.taskId,title:item.title,resultId:item.primaryResultId})}</div></td></tr>;})}
            {!visibleHistory.length && !visibleJobs.length && !historyLoading ? <tr className="cad-project-results-empty"><td colSpan={5}>{historyQuery.trim() ? copy.noMatches : copy.noRuns}</td></tr> : null}</tbody></table></div>
          <nav className="cad-history-pagination" aria-label={historyCopy.search}>
            <CadButton type="button" className="cad-button secondary small" disabled={busy||historyLoading||historyFailed||historyPageIndex===0} onClick={()=>void previousHistoryPage()}>{historyCopy.previous}</CadButton>
            <div className="cad-history-page-status"><span aria-live="polite">{historyCopy.page} {historyPage.total===undefined?"—":`${historyPageIndex+1} / ${Math.max(1,Math.ceil(historyPage.total/10))}`}</span>
              {Number(historyPage.total)>10?<CadSelect aria-label={historyCopy.page} value={historyPageIndex+1} disabled={busy||historyLoading||historyFailed} onChange={event=>void goToHistoryPage(Number(event.target.value))}>{Array.from({length:Math.ceil(Number(historyPage.total)/10)},(_,index)=><option key={index} value={index+1}>{historyCopy.page} {index+1}</option>)}</CadSelect>:null}</div>
            <CadButton type="button" className="cad-button secondary small" disabled={busy||historyLoading||historyFailed||!historyPage.hasNext} onClick={()=>void nextHistoryPage(historyPage)}>{historyCopy.next}</CadButton>
          </nav>
        </section>}
      </div>
      <dialog ref={removeDialog} className="cad-history-remove-dialog" aria-labelledby="cad-history-remove-title" onCancel={event=>{event.preventDefault();if(!removalBusy)setPendingRemoval(null);}}>
        <h2 id="cad-history-remove-title">{pendingRemoval?.mode==="session"?sessionCopy.confirmSession:sessionCopy.confirmArchive.replace("{count}",String(pendingRemoval?.items.length??0))}</h2><p>{sessionCopy.selectedCount.replace("{count}",String(pendingRemoval?.items.length??0))}</p><ul>{pendingRemoval?.items.map(item=><li key={removedKey(item)}>{item.title}</li>)}</ul><p>{pendingRemoval?.mode==="session"?sessionCopy.sessionBoundary:recordCopy.boundary}</p>{removalError?<p role="alert">{recordCopy.failed}</p>:null}
        <footer><CadButton type="button" className="cad-button secondary" autoFocus disabled={removalBusy} onClick={()=>setPendingRemoval(null)}>{recordCopy.cancel}</CadButton><CadButton type="button" className="cad-button primary" disabled={busy||removalBusy||pendingRemoval?.mode==="archive"&&!removalsReady} onClick={()=>void confirmRemoval()}>{recordCopy.remove}</CadButton></footer>
      </dialog>
    </main>);
}
