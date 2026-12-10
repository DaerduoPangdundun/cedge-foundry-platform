import {CadButton,CadInput,CadSelect} from "../../../native/NativeCadControls";
import {useRef,useState} from 'react';
import {flushSync} from 'react-dom';
import {PdfComparisonTextMatches} from './PdfComparisonTextMatches';
import {pdfWorkspaceComparisonPrimary,type PdfCompareFile,type PdfCompareSide} from '../domain/pdfComparison';
import {record,records} from '../../domain/value';
import {previewId} from '../../domain/workspace';
import type {CadAnalysisRun} from '../../domain/types';
import type {useCadPdfIndex} from "../hooks/useCadPdfIndex";
import {pdfNativeJobRetryState,pdfNativeTextInventoryState,type PdfNativeRow,type PdfNativeIndexChoice,type PdfNativeJob} from "../domain/pdfIndex";
import {pdfPageRecognitionCopy} from "../../i18n/workbench";

type Props={workspace:ReturnType<typeof useCadPdfIndex>&{busy:boolean;bindings:{current:{tools:string[]}};run?:CadAnalysisRun;files?:PdfCompareFile[];viewport?:()=>{x:number;y:number;width:number;height:number}|null}};
export function PdfNativePanel({workspace:w}:Props){
  const c=w.pdfCopy,f=w.pdfOrigin?.source.coordinateFrame,index=w.pdfIndex,q=w.pdfQuery,disabled=w.busy||w.pdfLoading;
  const [textOpen,setTextOpen]=useState(false),[textFocusVersion,setTextFocusVersion]=useState(0),textOwnsFocus=useRef(false),priorNativeVisibility=useRef<boolean|null>(null);
  const primary=pdfWorkspaceComparisonPrimary(w.run,w.files??[]),textSides:PdfCompareSide[]=(()=>{
   if(!primary||!index||!index.complete||!index.textComplete||index.textCount<=0||index.textCharacters<=0||!w.run||index.source.fileId!==primary.file.fileId||index.source.resourceId!==primary.file.resourceId||index.source.sourceSha256!==primary.file.sha256||index.source.pageNumber!==primary.number)return [];
   const values=(frame:PdfCompareSide['frame'])=>[frame.coordinateSystem,frame.pageNumber,frame.width,frame.height,frame.rotation,frame.cropBox,frame.pageFingerprint];
   if(JSON.stringify(values(primary.frame))!==JSON.stringify(values(index.frame)))return [];
   const result=w.run.inspection.result,pageCount=record(result.document).pageCount,artifact=records(result.artifacts).find(value=>value.kind==='drawing_document_page');
   if(!artifact||!Number.isSafeInteger(pageCount)||Number(pageCount)<primary.number||Number(pageCount)>500)return [];
   return [{file:primary.file,number:primary.number,pageCount:Number(pageCount),frame:index.frame,resultId:primary.origin.resultId,sha256:primary.origin.sha256,artifact,url:'',indexManifestSha256:index.manifestSha256,index:{sourceResourceId:index.source.resourceId,fileId:index.source.fileId,expectedSourceSha256:index.source.sourceSha256,pageNumber:index.source.pageNumber,indexResultId:index.resultId,indexResultSha256:index.sha256}}];
  })();
  function restoreNativeFocus(){const shown=priorNativeVisibility.current??w.pdfShowNative;textOwnsFocus.current=false;priorNativeVisibility.current=null;flushSync(()=>w.togglePdfNative(shown));}
  function beginTextFocus(){if(!textOwnsFocus.current)priorNativeVisibility.current=w.pdfShowNative;textOwnsFocus.current=true;flushSync(()=>w.togglePdfNative(false));}
  const recognition=pdfPageRecognitionCopy(w.pdfJobLocale),textInventory=pdfNativeTextInventoryState(index);
  const selected=q?.rows.find(row=>row.id===w.pdfFocusId),shape=(row:PdfNativeRow)=>row.shape==="line"?c.shapeLine:row.shape==="bezier"?c.shapeCurve:row.shape==="rectangle"?c.shapeRectangle:row.shape==="quadrilateral"?c.shapeQuad:c[row.kind];
  const layers=[...new Set([...(index?.layers??[]),...(q?.rows.map(row=>row.layer).filter(Boolean)??[])])];
  const number=(value:unknown)=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0?value.toLocaleString(w.pdfJobLocale):c.unknownCount,bounds=(values:number[])=>values.map(value=>Number(value.toFixed(2))).join(" · ");
  const sameIndex=(a:{resultId:string;sha256:string},b:{resultId:string;sha256:string}|null|undefined)=>!!b&&a.resultId===b.resultId&&a.sha256===b.sha256;
  const catalogItems=w.pdfIndexCatalog?.items??[],pinnedItems=[...catalogItems.filter(item=>sameIndex(item,index)),...catalogItems.filter(item=>sameIndex(item,w.pdfIndexChoice)&&!sameIndex(item,index))],historyItems=catalogItems.filter(item=>!sameIndex(item,index)&&!sameIndex(item,w.pdfIndexChoice));
  const createdAt=(value:string)=>{const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString(w.pdfJobLocale):c.historyUnknownTime;};
  const indexChoice=(item:PdfNativeIndexChoice)=><li key={item.resultId} data-pdf-index-choice={item.resultId} data-pdf-index-choice-state={sameIndex(item,index)?"current":sameIndex(item,w.pdfIndexChoice)?"selected":"history"}><CadButton type="button" disabled={disabled||w.pdfReuseBusy||w.pdfReuseStatus==="changed"} aria-pressed={sameIndex(item,w.pdfIndexChoice)} onClick={()=>w.choosePdfIndex(item)}><strong>{createdAt(item.createdAt)}</strong><small>{number(item.recordCount)} {c.records} · {item.complete?c.complete:c.partial} · {sameIndex(item,index)?c.reuseCurrent:sameIndex(item,w.pdfIndexChoice)?c.historySelected:c.reuseCandidate}</small></CadButton></li>;
  const task=(job:PdfNativeJob,current:boolean)=><div key={job.jobId} data-pdf-native-job={job.jobId} data-pdf-job-current={current?"true":"false"}>
    <strong>{job.status==="running"&&job.cancellationRequestedAt?c.canceling:c[job.status]}</strong>
    <p className="cad-pdf-hint"><span>{job.createdAt?c.jobCreated:c.jobUpdated} <time dateTime={job.createdAt??job.updatedAt}>{new Date(job.createdAt??job.updatedAt).toLocaleString(w.pdfJobLocale)}</time></span>{" · "}<span>{job.attempts===undefined?c.jobAttemptUnknown:job.attempts===0?c.jobNotStarted:c.jobAttempt.replace("{n}",String(job.attempts))}</span></p>
    {job.createdAt&&((job.attempts??0)>1||Date.parse(job.createdAt)!==Date.parse(job.updatedAt))?<p className="cad-pdf-hint">{c.jobUpdated} <time dateTime={job.updatedAt}>{new Date(job.updatedAt).toLocaleString(w.pdfJobLocale)}</time></p>:null}
    {job.status==="failed"?<p className="cad-pdf-hint" data-pdf-job-error>{job.failureReason==="timeout"?c.jobTimeout:c.jobFailedSafe}</p>:null}
    {job.status==="failed"&&pdfNativeJobRetryState(job)!=="ready"?<p className="cad-pdf-hint" data-pdf-job-retry-reason={pdfNativeJobRetryState(job)}>{pdfNativeJobRetryState(job)==="limit"?c.jobRetryLimit:c.jobRetryUnknown}</p>:null}
    <div className="cad-actions">{job.status==="completed"?<CadButton className="cad-link" type="button" disabled={disabled} onClick={()=>void w.openPdfJob(job)}>{c.open}</CadButton>:job.status==="queued"||job.status==="running"?<CadButton className="cad-link" type="button" disabled={disabled||!!job.cancellationRequestedAt} onClick={()=>void w.changePdfJob(job,"cancel")}>{job.cancellationRequestedAt?c.canceling:c.cancel}</CadButton>:job.status==="failed"?<CadButton className="cad-link" type="button" data-pdf-job-primary-action={current?"retry":undefined} disabled={disabled||w.pdfPending||pdfNativeJobRetryState(job)!=="ready"} onClick={()=>void w.changePdfJob(job,"retry")}>{current?c.retry:c.jobRetryHistory}</CadButton>:null}</div>
  </div>;
  return <div className="cad-pdf-panel" data-pdf-native-panel>
    <p>{c.description}</p>
    {!f?<p role="status">{c.sourceUnavailable}</p>:<>
      <div className="cad-pdf-source-page"><span>{c.page} {f.pageNumber}</span><span>{f.width} × {f.height} pt · {f.rotation}°</span></div>
      <section className="cad-pdf-jobs" data-pdf-index-catalog aria-label={c.reuseTitle}>
        <div className="cad-actions"><strong>{c.reuseTitle}</strong><CadButton className="cad-button secondary small" type="button" data-pdf-index-discover disabled={disabled||w.pdfReuseBusy||!w.reuseGateChecked||!w.pdfIndexReuseEnabled} onClick={()=>void w.discoverPdfIndices()}>{c.reuseDiscover}</CadButton>
          {w.pdfReuseBusy?<CadButton className="cad-link" type="button" data-pdf-index-cancel onClick={w.cancelPdfIndexReuse}>{c.reuseCancel}</CadButton>:null}</div>
        <p className="cad-pdf-hint">{c.reuseHint}</p>
        <p role="status" className="cad-pdf-hint" data-pdf-index-catalog-status>{!w.reuseGateChecked?c.reuseChecking:!w.pdfIndexReuseEnabled?c.reuseUnsupported:w.pdfReuseStatus==="loading"?c.reuseLoading:w.pdfReuseStatus==="using"?c.reuseUsing:w.pdfReuseStatus==="used"?c.reuseUsed:w.pdfReuseStatus==="changed"?c.reuseChanged:w.pdfReuseStatus==="failed"?c.reuseFailed:w.pdfReuseStatus==="canceled"?c.reuseCanceled:w.pdfReuseStatus==="incomplete"?c.reuseIncomplete:w.pdfReuseStatus==="unqualified"?c.reuseUnqualified:w.pdfIndexCatalog&&!w.pdfIndexCatalog.items.length?w.pdfIndexCatalog.hasNext?c.reuseEmptyWindow:c.reuseEmpty:c.reuseChoose}</p>
        {index&&!catalogItems.some(item=>sameIndex(item,index))?<section className="cad-pdf-selected" data-pdf-current-index={index.resultId} aria-label={c.reuseCurrent}><strong>{c.reuseCurrent}</strong><p>{number(index.recordCount)} {c.records}</p><details><summary>{c.reuseProvenance}</summary><dl><div><dt>{c.reuseIndexId}</dt><dd>{index.resultId}</dd></div><div><dt>SHA256</dt><dd>{index.sha256}</dd></div></dl></details></section>:null}
        {w.pdfIndexCatalog?<><div className="cad-actions"><CadButton className="cad-button secondary small" type="button" disabled={disabled||w.pdfReuseBusy||!w.pdfIndexCatalogHasPrevious} onClick={w.previousPdfIndexCatalog}>{c.reusePrevious}</CadButton><span>{w.pdfIndexCatalogPage}</span><CadButton className="cad-button secondary small" type="button" disabled={disabled||w.pdfReuseBusy||!w.pdfIndexCatalogHasNext} onClick={w.nextPdfIndexCatalog}>{c.reuseNext}</CadButton></div>
          {pinnedItems.length?<section aria-label={c.historyPinned} data-pdf-index-pinned><strong>{c.historyPinned}</strong><ol className="cad-pdf-native-rows">{pinnedItems.map(indexChoice)}</ol></section>:null}
          {historyItems.length?<details key={`${w.pdfIndexCatalog.originKey}:${w.pdfIndexCatalog.catalogRevisionSha256}:${w.pdfIndexCatalogPage}`} data-pdf-index-history><summary>{c.historyOther} ({number(historyItems.length)})</summary><p className="cad-pdf-hint">{c.historyHint}</p><ol className="cad-pdf-native-rows">{historyItems.map(indexChoice)}</ol></details>:null}
          {w.pdfIndexChoice?<section className="cad-pdf-selected" data-pdf-index-selection><p className="cad-pdf-hint">{!w.pdfIndexChoice.complete||!w.pdfIndexChoice.textComplete?c.reuseIncomplete:c.reuseReset}</p><CadButton className="cad-button secondary small" type="button" data-pdf-index-use disabled={disabled||w.pdfReuseBusy||w.pdfReuseStatus==="changed"||!w.pdfIndexChoice.complete||!w.pdfIndexChoice.textComplete} onClick={()=>void w.useExistingPdfIndex()}>{c.reuseUse}</CadButton><details><summary>{c.reuseProvenance}</summary><dl><div><dt>{c.reuseIndexId}</dt><dd>{w.pdfIndexChoice.resultId}</dd></div><div><dt>SHA256</dt><dd>{w.pdfIndexChoice.sha256}</dd></div><div><dt>{c.reuseParser}</dt><dd>{w.pdfIndexChoice.parserProfile}</dd></div></dl></details></section>:null}
        </>:null}
      </section>
      <CadButton className="cad-button primary small" type="button" disabled={disabled||w.pdfPending} onClick={()=>void w.buildPdfIndex()}>{w.pdfPending?c.indexing:index?c.rebuild:c.read}</CadButton>
      {w.pdfLoading?<p role="status">{w.pdfStatus==="querying"?c.querying:c.indexing}</p>:w.pdfStatus&&w.pdfStatus!=="ready"?<p role="status" className={w.pdfStatus==="failed"||w.pdfStatus==="queryFailed"?"cad-pdf-status-error":""}>{c[w.pdfStatus]}</p>:null}
      {index?<>
        <details data-pdf-exact-text onToggle={event=>{if(event.target!==event.currentTarget)return;const open=event.currentTarget.open;setTextOpen(open);if(!open&&textOwnsFocus.current)restoreNativeFocus();}}><summary>{w.pdfJobLocale.startsWith('zh')?'查找图纸文字':'Find drawing text'}</summary>{textOpen&&textSides.length?<PdfComparisonTextMatches sides={textSides} busy={disabled} locale={w.pdfJobLocale} focusVersion={w.pdfFocusNonce+textFocusVersion} viewport={()=>{const rect=w.viewport?.();return rect?{id:previewId,...rect}:null;}} onFocusStart={beginTextFocus} onFocusCancel={restoreNativeFocus}/>:textOpen?<p role="status">{textInventory!=='present'?recognition[textInventory]:w.pdfJobLocale.startsWith('zh')?'当前页面方向或已读取索引尚未核验，暂不能匹配文字。不会自动重建索引。':'The current page orientation or existing index is not verified for text matching. Indexes are not rebuilt automatically.'}</p>:null}</details>
        <section className="cad-pdf-metadata" aria-label={c.records}>
          <strong className={index.complete?"cad-pdf-complete":""}>{index.complete?c.complete:c.partial}</strong>
          <p className="cad-pdf-hint" data-pdf-record-purpose>{c.purposeBoundary}</p>
          <div data-pdf-record-group="content"><strong>{c.contentRecords}</strong><dl>{([[c.vectors,index.segmentCount],[c.texts,index.textCount],[c.images,index.imageCount]] as Array<[string,number]>).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{number(value)}</dd></div>)}</dl></div>
          <div data-pdf-record-group="control"><strong>{c.controlRecords}</strong><dl>{([[c.clipRecords,index.clipCount],[c.stateRecords,index.contextCount]] as Array<[string,number]>).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{number(value)}</dd></div>)}</dl><p className="cad-pdf-hint">{c.controlPurpose}</p></div>
          <details data-pdf-complete-counts><summary>{c.fullCounts}</summary><dl>{([[c.paths,index.pathCount],[c.layers,index.layerCount],[c.records,index.recordCount]] as Array<[string,number]>).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{number(value)}</dd></div>)}</dl></details>
          <p className="cad-pdf-hint">{c.matchingCount}</p>
          <div className="cad-pdf-hint" role="status" data-pdf-text-inventory={textInventory}><strong>{recognition.inventory}</strong><p>{recognition[textInventory]}</p><dl><div><dt>{recognition.nativeCharacters}</dt><dd>{number(index.textCharacters)}</dd></div></dl>{index.imageCount>0?<p data-pdf-image-presence>{recognition.imagePresence}</p>:null}</div>
          {index.layerCount===0?<p className="cad-pdf-hint">{c.noLayers}</p>:index.layersTruncated?<p className="cad-pdf-hint">{c.partialLayers}</p>:null}
          {index.layerCount>0&&!index.textLayersAvailable?<p className="cad-pdf-hint">{c.textLayersNote}</p>:null}
          {!index.clippingComplete?<p className="cad-pdf-hint">{c.displayLimit}</p>:null}
        </section>
        <fieldset disabled={disabled} className="cad-pdf-filter"><legend>{c.filter}</legend>
          <div className="cad-pdf-field-grid"><label>{c.kind}<CadSelect value={w.pdfDraft.kind} onChange={e=>w.editPdfDraft({...w.pdfDraft,kind:e.target.value as typeof w.pdfDraft.kind})}>
            <option value="content">{c.contentRecords}</option><option value="all">{c.all}</option><optgroup label={c.contentRecords}>{(["vector","text","image"] as const).map(kind=><option value={kind} key={kind}>{c[kind]}</option>)}</optgroup><optgroup label={c.controlRecords}>{(["clip","context"] as const).map(kind=><option value={kind} key={kind}>{c[kind]}</option>)}</optgroup></CadSelect></label>
            <label>{c.layers}<CadSelect value={w.pdfDraft.layer} onChange={e=>w.editPdfDraft({...w.pdfDraft,layer:e.target.value})}><option value="*">{c.allLayers}</option><option value="">{c.unlayered}</option>{layers.map(layer=><option key={layer} value={`name:${encodeURIComponent(layer)}`}>{layer}</option>)}</CadSelect></label></div>
          <p className="cad-pdf-hint" data-pdf-content-default>{recognition.contentHint}</p>
          <label className="cad-pdf-check"><CadInput type="checkbox" checked={w.pdfDraft.useBounds} onChange={e=>w.editPdfDraft({...w.pdfDraft,useBounds:e.target.checked})}/>{c.region}</label>
          {w.pdfDraft.useBounds?<p className="cad-pdf-hint" data-pdf-region-text-hint>{recognition.regionTextHint.replace("{all}",c.all)}</p>:null}
          {w.pdfDraft.useBounds?<div className="cad-pdf-field-grid">{(["left","bottom","right","top"] as const).map(field=><label key={field}>{c[field]}<CadInput inputMode="decimal" maxLength={64} value={w.pdfDraft[field]} onChange={e=>w.editPdfDraft({...w.pdfDraft,[field]:e.target.value})}/></label>)}</div>:null}
          <p className="cad-pdf-hint">{c.regionHint}</p><CadButton className="cad-link" type="button" onClick={w.usePdfReviewRegion}>{c.reviewRegion}</CadButton>
          <CadButton className="cad-button secondary small" type="button" onClick={()=>void w.applyPdfQuery()}>{c.apply}</CadButton>
          <label>{c.keyword}<CadInput type="search" maxLength={256} value={w.pdfDraft.text} onChange={e=>w.editPdfDraft({...w.pdfDraft,text:e.target.value})} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();void w.applyPdfQuery(true);}}}/></label>
          <CadButton className="cad-button secondary small" type="button" disabled={!w.pdfDraft.text.trim()} onClick={()=>void w.applyPdfQuery(true)}>{c.search}</CadButton>
          {w.pdfDraftChanged?<p className="cad-pdf-hint" role="status">{c.unapplied}</p>:null}
        </fieldset>
        {q?<section className="cad-pdf-query" aria-label={c.filter}>
          <label className="cad-pdf-check"><CadInput type="checkbox" disabled={disabled} checked={w.pdfShowNative} onChange={e=>{textOwnsFocus.current=false;priorNativeVisibility.current=null;setTextFocusVersion(value=>value+1);w.togglePdfNative(e.target.checked);}}/>{c.show}</label>
          <dl><div><dt>{c.loaded}</dt><dd>{number(q.rows.length)}</dd></div><div><dt>{c.browsed}</dt><dd>{number(w.pdfBrowsed)}</dd></div></dl>
          <p className="cad-pdf-hint" role="status">{q.terminal?c.selectionDone:c.nextAvailable}</p>
          <div className="cad-actions"><CadButton className="cad-button secondary small" type="button" disabled={disabled||!w.pdfHasPrevious} onClick={()=>void w.previousPdfPage()}>{c.previous}</CadButton><span className="cad-pdf-page-number">{w.pdfPageNumber}</span><CadButton className="cad-button secondary small" type="button" disabled={disabled||!q.nextCursor} onClick={()=>void w.applyPdfQuery(false,true)}>{c.more}</CadButton></div>
          {!q.rows.length?<p>{c.empty}</p>:<ol className="cad-pdf-native-rows">{q.rows.map(row=><li key={row.id} data-pdf-native-row={row.id}><CadButton type="button" disabled={disabled} aria-pressed={row.id===w.pdfFocusId} title={c.locate} onClick={()=>{textOwnsFocus.current=false;priorNativeVisibility.current=null;setTextFocusVersion(value=>value+1);w.focusPdfRow(row);}}><strong>{row.text||shape(row)}</strong><small>{c[row.kind]} · {row.layer||c.unlayered} · {row.ordinal+1}</small></CadButton></li>)}</ol>}
          {selected?<section className="cad-pdf-selected" aria-label={c.sourceDetails}><strong>{c.sourceDetails}</strong><dl><div><dt>{c.page}</dt><dd>{f.pageNumber}</dd></div><div><dt>{c.kind}</dt><dd>{c[selected.kind]}</dd></div><div><dt>{c.layers}</dt><dd>{selected.layer||c.unlayered}</dd></div><div><dt>{c.bounds}</dt><dd>{bounds(selected.bounds)} pt</dd></div></dl>{selected.text?<p>{selected.text}</p>:null}
            {selected.kind==="clip"||selected.kind==="context"?<p className="cad-pdf-hint" data-pdf-control-purpose>{c.controlPurpose}</p>:null}
            {selected.kind==="vector"?<section className="cad-pdf-path-review" aria-label={c.pathTitle} data-pdf-path-review>
              <CadButton className="cad-button secondary small" type="button" data-pdf-path-review-action disabled={disabled||w.pdfPathBusy||!w.pdfPathReady} onClick={()=>void w.reviewPdfPath()}>{w.pdfPathBusy?c.pathReading:c.pathAction}</CadButton>
              {w.pdfPathBusy||w.pdfPathStatus?<CadButton className="cad-link" type="button" data-pdf-path-review-cancel onClick={w.cancelPdfPathReview}>{w.pdfPathBusy?c.pathCancel:c.pathReturn}</CadButton>:null}
              <p role="status" className="cad-pdf-hint" data-pdf-path-review-status>{!w.pathGateChecked?c.pathChecking:!w.pdfPathEnabled?c.pathUnsupported:!w.pdfPathSupported?c.pathProfileUnsupported:!w.pdfPathReady&&!w.pdfPathBusy&&!w.pdfPathStatus?c.pathNotReady:w.pdfPathStatus==="checking"||w.pdfPathStatus==="pending"?c.pathReading:w.pdfPathStatus==="complete"?c.pathComplete:w.pdfPathStatus==="unavailable"?w.pdfPathSummary?.code==="requires_capacity"?c.pathCapacity:c.pathUnavailable:w.pdfPathStatus==="unsupported"?c.pathUnsupported:w.pdfPathStatus==="failed"?c.pathFailed:w.pdfPathStatus==="canceled"?c.pathCanceled:c.pathHint}</p>
              {w.pdfPathSummary?.status==="complete"?<dl><div><dt>{c.pathSegments}</dt><dd>{number(w.pdfPathSummary.pathRecordCount??0)}</dd></div><div><dt>{c.pathDependencies}</dt><dd>{number(w.pdfPathSummary.dependencyRecordCount??0)}</dd></div></dl>:null}
              <p className="cad-pdf-hint">{c.pathBoundary}</p>
            </section>:null}
            {w.pdfSummary?.focusUnavailableIds.includes(selected.id)?<p className="cad-pdf-hint" role="status">{c.focusUnavailable}</p>:null}</section>:null}
        </section>:null}
      </>:null}
      <section className="cad-pdf-boundary"><p>{c.backgroundPreserved}</p><p>{c.displayLimit}</p><p>{c.measurement}</p></section>
      <section className="cad-pdf-fallback" aria-label={c.fallback}><strong>{c.fallback}</strong><p>{w.pdfFallback==="nativeAvailable"&&textInventory!=="present"?recognition[textInventory]:c[w.pdfFallback]}</p>
        {w.pdfFallbackAllowed&&w.bindings.current.tools.includes("agent.ocr_drawing_page")?<CadButton className="cad-button secondary small" type="button" disabled={disabled} onClick={w.openPdfTextRecognition}>{c.extractText}</CadButton>:null}<p className="cad-pdf-hint" data-pdf-ocr-boundary>{recognition.ocrBoundary}</p><p className="cad-pdf-hint">{c.noVlm}</p></section>
      <section className="cad-pdf-jobs" aria-label={c.background}><div className="cad-actions"><strong>{c.background}</strong><CadButton className="cad-link" type="button" disabled={disabled} onClick={()=>void w.refreshPdfJobs()}>{c.refresh}</CadButton></div>
        {w.pdfCurrentJob?<><h4>{c.jobLatest}</h4>{task(w.pdfCurrentJob,true)}</>:null}
        {w.pdfHistoryJobs.length?<details data-pdf-job-history><summary>{c.jobHistory.replace("{n}",String(w.pdfHistoryJobs.length))}</summary><p className="cad-pdf-hint">{c.jobHistoryHint}</p>{w.pdfHistoryJobs.map(job=>task(job,false))}</details>:null}
        {w.pdfHistoryJobs.some(job=>job.status==="queued"||job.status==="running")?<p role="status" className="cad-pdf-hint" data-pdf-history-pending>{c.jobHistoryPending}</p>:null}
        <p className="cad-pdf-hint">{c.backgroundHint}</p><p className="cad-pdf-hint">{c.recover}</p>
      </section>
    </>}
  </div>;
}
