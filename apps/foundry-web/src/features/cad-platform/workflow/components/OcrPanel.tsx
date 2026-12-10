import {CadButton,CadInput} from "../../native/NativeCadControls";
import type {useCadOcr} from "../hooks/useCadOcr";
import type {useCadPdfIndex} from "../pdf/hooks/useCadPdfIndex";
type Props={workspace:ReturnType<typeof useCadOcr>&Pick<ReturnType<typeof useCadPdfIndex>,"pdfFallbackAllowed"|"pdfFallback"|"pdfCopy">&{busy:boolean}};
export function CadOcrPanel({workspace:w}:Props){
  const c=w.ocrCopy,frame=w.ocrOrigin?.source.coordinateFrame;
  return <div className="cad-ocr-panel">
    <p>{c.description}</p><p className="cad-ocr-boundary">{c.boundary}</p>
    {!frame?<p role="status">{c.sourceUnavailable}</p>:<>
      <p>{c.pageCoordinates}<br/><strong>{frame.width} × {frame.height} pt · {frame.rotation}° · {frame.pageNumber}</strong></p>
      {!w.pdfFallbackAllowed?<p className="cad-ocr-boundary" role="status">{w.pdfCopy[w.pdfFallback]}</p>:null}
      <fieldset disabled={w.busy}><legend>{c.roi}</legend>
        <label><CadInput type="radio" name="ocr-region" checked={!w.ocrDraft.useRoi} onChange={()=>w.editOcrDraft({...w.ocrDraft,useRoi:false})}/>{c.fullPage}</label>
        <label><CadInput type="radio" name="ocr-region" checked={w.ocrDraft.useRoi} onChange={()=>w.editOcrDraft({...w.ocrDraft,useRoi:true})}/>{c.roi}</label>
        {w.ocrDraft.useRoi?<div className="cad-ocr-region">{(["left","bottom","right","top"] as const).map(field=><label key={field}>{c[field]}<CadInput inputMode="decimal" maxLength={64} value={w.ocrDraft[field]} onChange={event=>w.editOcrDraft({...w.ocrDraft,[field]:event.target.value})}/></label>)}</div>:null}
      </fieldset>
      <p className="cad-ocr-hint">{c.downsample}</p><p className="cad-ocr-hint">{c.languageCoverage}</p>
      <div className="cad-actions"><CadButton className="cad-button primary small" type="button" disabled={w.busy||!w.ocrValid||!w.pdfFallbackAllowed} onClick={()=>void w.runOcrNow()}>{c.extract}</CadButton>
        <CadButton className="cad-button secondary small" type="button" disabled={w.busy||!w.ocrValid||!w.pdfFallbackAllowed} onClick={()=>void w.runOcrBackground()}>{c.background}</CadButton>
        {w.ocrReceipt?<CadButton className="cad-button secondary small" type="button" disabled={w.busy} onClick={()=>void w.restoreOcr()}>{c.restore}</CadButton>:null}</div>
      {w.ocrLoading?<p role="status">{c.loading}</p>:w.ocrStatus?<p role="status">{c[w.ocrStatus as keyof typeof c]??c.failed}</p>:null}
      {w.ocrResult?<section className="cad-ocr-evidence" aria-label={c.title}>
        <p role="status">{w.ocrSaved?c.saved:c.notSaved}</p>
        <label><CadInput type="checkbox" disabled={w.busy} checked={w.ocrShowBoxes} onChange={event=>w.toggleOcrBoxes(event.target.checked)}/>{c.showBoxes}</label>
        <CadButton className="cad-button secondary small" type="button" disabled={w.busy||!w.ocrResult.rows.length} onClick={()=>void w.exportOcr()}>{c.export}</CadButton>
        {!w.ocrResult.rows.length?<p>{c.empty}</p>:<ol className="cad-ocr-rows">{w.ocrResult.rows.map(row=><li key={row.rowId} data-ocr-row={row.rowId}>
          <CadButton type="button" className="cad-ocr-text" disabled={w.busy} aria-pressed={w.ocrFocusId===row.rowId} onClick={()=>w.focusOcrRow(row)}><strong>{row.text}</strong><small>{c.confidence}: {row.confidence}{row.textTruncated?` · ${c.truncated}`:""}</small></CadButton>
          <div className="cad-actions"><CadButton className="cad-link" type="button" disabled={w.busy} onClick={()=>w.focusOcrRow(row)}>{c.locate}</CadButton><CadButton className="cad-link" type="button" disabled={w.busy} onClick={()=>void w.copyOcrNote(row)}>{c.addNote}</CadButton></div>
        </li>)}</ol>}
      </section>:null}
      <section className="cad-ocr-jobs" aria-label={c.background}><div className="cad-actions"><strong>{c.background}</strong><CadButton className="cad-link" type="button" disabled={w.busy} onClick={()=>void w.refreshOcrJobs()}>{c.refresh}</CadButton></div>
        {w.ocrPageJobs.map(job=><div key={job.jobId} data-ocr-job={job.jobId}><span>{c[job.status]??c.failed}</span><div className="cad-actions">
          {job.status==="completed"?<CadButton className="cad-link" type="button" disabled={w.busy} onClick={()=>void w.openOcrJob(job)}>{c.restore}</CadButton>:job.status==="queued"?<CadButton className="cad-link" type="button" disabled={w.busy} onClick={()=>void w.changeOcrJob(job,"cancel")}>{c.cancelQueued}</CadButton>:job.status==="failed"?<CadButton className="cad-link" type="button" disabled={w.busy} onClick={()=>void w.changeOcrJob(job,"retry")}>{c.retry}</CadButton>:null}</div></div>)}
        <p className="cad-ocr-hint">{c.backgroundOnly}</p>
      </section>
    </>}
  </div>;
}
