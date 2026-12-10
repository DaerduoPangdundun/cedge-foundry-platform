import {CadButton,CadInput,CadSelect,CadTextArea} from "../../native/NativeCadControls";
import React from "react";
import type {DrawingGeoreferenceWorkbenchMessages} from "../i18n/georeference";
import {type GeoDraft,type GeoRunResult} from "../domain/georeference";

export function GeoRegistration({copy,locale,draft,onChange,busy,running,available,canRun,result,saved,failed,failedMessage,stateError,onReload,onRun,onPreview,onExport,onRestore,canRestore}: {
  copy:DrawingGeoreferenceWorkbenchMessages;locale:string;draft:GeoDraft;onChange:(next:GeoDraft)=>void;busy:boolean;running:boolean;available:boolean;canRun:boolean;
  result:GeoRunResult|null;saved:boolean;failed:boolean;failedMessage:string;stateError?:{message:string;reload:string};onReload:()=>void;
  onRun:()=>void;onPreview:()=>void;onExport:()=>void;onRestore:()=>void;canRestore:boolean;
}){
  const number=new Intl.NumberFormat(locale,{maximumSignificantDigits:7});
  const field=(key:"drawingX"|"drawingY"|"targetX"|"targetY",label:string,index:number)=> <label className="cad-field" key={key}>{label}<CadInput inputMode="decimal" maxLength={64} value={draft.anchors[index]![key]} disabled={busy} onChange={event=>onChange({...draft,anchors:draft.anchors.map((a,i)=>i===index?{...a,[key]:event.target.value}:a)})}/></label>;
  return <div className="cad-georegistration cad-inspector-content">
    <p className="cad-help">{copy.geoDescription}</p><p className="cad-help">{copy.geoNotQuantity}</p>
    {!available?<p role="status">{copy.geoSourceUnavailable}</p>:<>
      <label className="cad-field">{copy.geoCrs}<CadInput maxLength={120} value={draft.crsId} disabled={busy} onChange={event=>onChange({...draft,crsId:event.target.value})}/></label>
      <label className="cad-field">{copy.geoDefinition}<CadTextArea rows={3} maxLength={2048} spellCheck={false} value={draft.definition} disabled={busy} onChange={event=>onChange({...draft,definition:event.target.value})}/></label>
      <label className="cad-field">{copy.geoAxis}<CadSelect value={draft.axisOrder} disabled={busy} onChange={event=>onChange({...draft,axisOrder:event.target.value as GeoDraft["axisOrder"]})}><option value="easting_northing">{copy.geoAxisProjected}</option><option value="longitude_latitude">{copy.geoAxisGeographic}</option></CadSelect></label>
      <div className="cad-georegistration__anchors"><h3>{copy.geoAnchors} <span className="cad-count">{draft.anchors.length} / 12</span></h3>{draft.anchors.map((a,index)=><fieldset key={a.id} className="cad-georegistration__anchor" disabled={busy}><legend>{copy.geoAnchors} {index+1}</legend><div>{field("drawingX",copy.geoDrawingX,index)}{field("drawingY",copy.geoDrawingY,index)}{field("targetX",copy.geoTargetX,index)}{field("targetY",copy.geoTargetY,index)}</div><CadButton type="button" className="cad-link" disabled={busy||draft.anchors.length<=3} onClick={()=>onChange({...draft,anchors:draft.anchors.filter(old=>old.id!==a.id)})}>{copy.geoRemoveAnchor}</CadButton></fieldset>)}
        <CadButton type="button" className="cad-button secondary small" disabled={busy||draft.anchors.length>=12} onClick={()=>onChange({...draft,anchors:[...draft.anchors,{id:crypto.randomUUID(),drawingX:"",drawingY:"",targetX:"",targetY:""}]})}>{copy.geoAddAnchor}</CadButton>
      </div>
      {failed?<p role="alert" className="cad-error">{failedMessage}</p>:null}
      {stateError?<p role="alert" className="cad-error">{stateError.message} <CadButton type="button" className="cad-link" disabled={busy} onClick={onReload}>{stateError.reload}</CadButton></p>:null}
      <div className="cad-georegistration__actions"><CadButton type="button" className="cad-button primary small" disabled={busy||!canRun} onClick={onRun}>{running?copy.geoRunning:copy.geoRun}</CadButton>{canRestore?<CadButton type="button" className="cad-button secondary small" disabled={busy} onClick={onRestore}>{copy.geoRestore}</CadButton>:null}</div>
    </>}
    {result?<section aria-label={copy.geoResiduals} className="cad-georegistration__result"><h3>{copy.geoResiduals}</h3><dl><div><dt>{copy.geoRms}</dt><dd>{number.format(result.rms)} {result.unit}</dd></div><div><dt>{copy.geoMaximum}</dt><dd>{number.format(result.maximum)} {result.unit}</dd></div></dl><table><thead><tr><th>{copy.geoAnchors}</th><th>{copy.geoResiduals}</th></tr></thead><tbody>{result.residuals.map(row=><tr key={row.index}><td>{row.index+1}</td><td>{number.format(row.distance)} {result.unit}</td></tr>)}</tbody></table><p className="cad-help">{copy.geoAccuracyUnverified}</p>{saved?<p role="status">{copy.geoSaved}</p>:null}<div className="cad-georegistration__actions"><CadButton type="button" className="cad-button secondary small" disabled={busy} onClick={onPreview}>{copy.geoPreview}</CadButton><CadButton type="button" className="cad-button secondary small" disabled={busy} onClick={onExport}>{copy.geoExport}</CadButton></div></section>:null}
  </div>;
}

import type {CadWorkspaceModel} from "../hooks/useCadWorkspace";
type Workspace=Pick<CadWorkspaceModel,"geoCopy"|"locale"|"geoDraft"|"editGeoDraft"|"busy"|"geoRunning"|"geoOrigin"|"geoInputs"|"geoResult"|"geoSaved"|"geoFailed"|"settingsFailed"|"workCopy"|"copy"|"loadSettings"|"runGeoreference"|"restoreGeoreference"|"geoReceipt"|"showGeoreferenceMap"|"exportGeoreference">;
export function CadGeoreferencePanel({workspace:w}:{workspace:Workspace}){return <GeoRegistration copy={w.geoCopy} locale={w.locale} draft={w.geoDraft} onChange={w.editGeoDraft} busy={w.busy} running={w.geoRunning} available={!!w.geoOrigin} canRun={!!w.geoInputs.current} result={w.geoResult} saved={w.geoSaved} failed={w.geoFailed} failedMessage={w.copy.failed} stateError={w.settingsFailed?{message:w.workCopy.stateFailed,reload:w.workCopy.stateRetry}:undefined} onReload={()=>void w.loadSettings()} onRun={()=>void w.runGeoreference()} onRestore={()=>void w.restoreGeoreference()} canRestore={!!w.geoReceipt} onPreview={w.showGeoreferenceMap} onExport={()=>void w.exportGeoreference()}/>;}
