import {CadButton,CadInput,CadTextArea} from "../../native/NativeCadControls";
import { electricalBomCopy } from "../copy";
import type { CadCandidate } from "../domain/types";
import { record, segmentHandle, sourceHandle, text } from "../domain/value";
import { displayBlockedReason } from "../i18n/formatters";
import { measurementVisibilityCopy } from '../i18n/buildingQuantities';

import type { CadWorkspaceModel } from '../hooks/useCadWorkspace';

type Props = { workspace: Pick<CadWorkspaceModel, "run" | "candidate" | "displayLabel" | "copy" | "displayUnit" | "displayScope" | "busy" | "perform" | "locate" | "readEvidence" | "reviewCandidate" | "selectedRecord" | "evidenceLabel" | "evidenceValue" | "annotationTexts" | "locale" | "sourceEvidence" | "sourceRecords"> };

function MeasurementVisibilityEvidence({item,locale,unit}:{item:CadCandidate;locale:string;unit:string}){
  const value=item.measurementVisibility,c=measurementVisibilityCopy(locale);if(!value)return null;
  const amount=(part:typeof value.sourceVisible)=>part?`${part.normalizedValue===null?'—':part.normalizedValue+(unit?' '+unit:'')} · ${c.rawValue}: ${part.sourceValue}`:c.notEvaluated;
  return <section data-cad-measurement-visibility data-value-basis={value.valueBasis}><dl className="cad-detail-list">
    <div><dt>{c.basis}</dt><dd>{value.status==='not_evaluated'?c.notEvaluated:c.sourceVisible}</dd></div>
    <div><dt>{c.sourceVisible}</dt><dd data-cad-source-visible>{amount(value.sourceVisible)}</dd></div>
    <div><dt>{c.sourceHidden}</dt><dd data-cad-source-hidden>{amount(value.sourceHidden)}</dd></div>
    <div><dt>{c.allSource}</dt><dd data-cad-all-source>{amount(value.allSource)}</dd></div>
    <div><dt>{c.ledger}</dt><dd>{value.rawLedgerRowCount}</dd></div>
    <div><dt>{c.visibleRows}</dt><dd>{value.visibleContributingLedgerRowCount}</dd></div>
    <div><dt>{c.hiddenRows}</dt><dd>{value.hiddenContributingLedgerRowCount}</dd></div>
    {value.mixedLedgerRowCount?<div><dt>{c.mixedRows}</dt><dd>{value.mixedLedgerRowCount}</dd></div>:null}
  </dl><small>{c.boundary}</small><details><summary>{c.proof}</summary><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{value.evidenceJson}</pre></details></section>;
}

export function ElectricalBomEvidence({item,locale}:{item:CadCandidate;locale:string}) {
  const electrical=item.electrical,bom=electricalBomCopy(locale);
  if(!electrical)return null;
  const fields=[['deviceTag',bom.deviceTag],['sourceItemReference',bom.sourceItemReference],['description',bom.descriptionLabel],['quantity',bom.sourceQuantity],['manufacturer',bom.manufacturer],['catalogNumber',bom.catalogNumber]];
  const unresolvedLabels:Record<string,string>={deviceTag:bom.deviceTag,sourceItemReference:bom.sourceItemReference,description:bom.descriptionLabel,quantity:bom.sourceQuantity,sourceQuantity:bom.sourceQuantity,quantityUnit:bom.quantityUnit,manufacturer:bom.manufacturer,catalogNumber:bom.catalogNumber};
  return <details className="cad-electrical-evidence"><summary>{bom.evidence}</summary><dl className="cad-detail-list">{fields.map(([key,label])=>{
    const evidence=record(electrical.fieldEvidence[key]);
    const raw=key==='catalogNumber'&&electrical.catalogNumberBasis==='explicit_description_suffix'?text(record(electrical.fieldEvidence.description).rawValue):text(evidence.rawValue);
    return raw?<div key={key}><dt>{label}</dt><dd>{raw}</dd></div>:null;
  })}{electrical.sourceHandle?<div><dt>{bom.sourceRow}</dt><dd>{electrical.sourceHandle}</dd></div>:null}</dl>{electrical.unresolvedFields.some(field=>unresolvedLabels[field])?<p>{bom.unconfirmed}: {electrical.unresolvedFields.map(field=>unresolvedLabels[field]).filter(Boolean).join(' · ')}</p>:null}<p>{bom.catalogReview}</p></details>;
}

export function SourcePanel({ workspace }: Props) {
  const { run, candidate, displayLabel, copy, displayUnit, displayScope, busy, perform, locate, readEvidence, reviewCandidate, selectedRecord, evidenceLabel, evidenceValue, annotationTexts, locale, sourceEvidence, sourceRecords } = workspace;
if (!run) return null;
if(candidate?.electrical){const bom=electricalBomCopy(locale),part=candidate.electrical;return <div className="cad-drawer-body cad-electrical-detail"><h3>{part.deviceTag||(part.sourceItemReference?bom.sourceItemReference+' '+part.sourceItemReference:bom.missing)}</h3><p>{part.description||bom.missing}</p><dl className="cad-detail-list">{part.sourceItemReference?<><div><dt>{bom.sourceItemReference}</dt><dd>{part.sourceItemReference}</dd></div><div><dt>{bom.deviceTag}</dt><dd>{part.deviceTag||bom.missing}</dd></div></>:null}<div><dt>{bom.sourceQuantity}</dt><dd>{candidate.sourceQuantity||bom.pending}</dd></div><div><dt>{bom.catalogNumber}</dt><dd>{part.catalogNumber||bom.missing}</dd></div><div><dt>{bom.status}</dt><dd>{bom.pending}</dd></div></dl><p className="cad-help">{bom.quantityBoundary}</p><ElectricalBomEvidence item={candidate} locale={locale}/><label className="cad-field">{bom.reviewNote}<CadTextArea rows={3} disabled={busy} value={run.reviews[candidate.id]?.note??""} onChange={event=>reviewCandidate(false,event.target.value)}/></label></div>;}
return <div className="cad-drawer-body"><div className="cad-source-detail">
          {candidate ? <><div><h3>{displayLabel(candidate)}</h3>
            <MeasurementVisibilityEvidence item={candidate} locale={locale} unit={displayUnit(candidate.unit)}/>
            <dl className="cad-detail-list"><div><dt>{copy.candidateQuantity}</dt><dd>{candidate.quantity ?? copy.unknown} {displayUnit(candidate.unit)}</dd></div>
              <div><dt>{copy.scopeLabel}</dt><dd>{displayScope(candidate.scope)}</dd></div><div><dt>{copy.csvHeaderSourceLayer}</dt><dd>{candidate.layer || copy.unknown}</dd></div></dl>
            {candidate.handles.length?<details key={candidate.id} data-cad-source-identifiers><summary>{copy.sourceHandles} · {candidate.handles.length}</summary>
              <div>{candidate.handles.map((handle,index)=><CadButton className="cad-handle" data-cad-source-identifier key={handle+':'+index} disabled={busy || !sourceHandle(handle)} onClick={() => void perform(() => locate(sourceHandle(handle)))}>{sourceHandle(handle) || handle}</CadButton>)}</div>
            </details>:<p>{copy.sourceHandles}: {copy.noSource}</p>}
            <CadButton className="cad-button secondary small" disabled={busy || (!candidate.primitiveQuery && !candidate.handles.some(sourceHandle))} onClick={() => void perform(() => readEvidence())}>{copy.evidence}</CadButton></div>
            <div className="cad-review-form"><label className="cad-check"><CadInput type="checkbox" disabled={busy} checked={Boolean(run.reviews[candidate.id]?.checked)} onChange={event => reviewCandidate(event.target.checked)} />{copy.checkSelected}</label>
              <label className="cad-field">{copy.reviewNotes}<CadTextArea rows={3} disabled={busy} value={run.reviews[candidate.id]?.note ?? ""} onChange={event => reviewCandidate(Boolean(run.reviews[candidate.id]?.checked), event.target.value)} /></label><p className="cad-help">{copy.localReviewBoundary}</p></div></>
            : selectedRecord ? <div><h3>{evidenceLabel(selectedRecord)}</h3><dl className="cad-detail-list">
              <div><dt>{copy.sourceValue}</dt><dd>{selectedRecord.segmentId ? text(selectedRecord.candidateLengthNormalizedM) ? `${text(selectedRecord.candidateLengthNormalizedM)} m` : copy.unitNotConfirmed : evidenceValue(selectedRecord)}</dd></div>
              <div><dt>{copy.csvHeaderSourceLayer}</dt><dd>{text(selectedRecord.targetLayer) || text(selectedRecord.layer) || copy.unknown}</dd></div>
              <div><dt>{copy.sourceHandles}</dt><dd>{segmentHandle(selectedRecord) || text(selectedRecord.handle) || copy.unknown}</dd></div>
              {selectedRecord.segmentId ? <><div><dt>{copy.rawStations}</dt><dd>{text(selectedRecord.startStationRaw) || copy.unknown} / {text(selectedRecord.endStationRaw) || copy.unknown}</dd></div>
                <div><dt>{copy.sourceAnnotations}</dt><dd>{annotationTexts(selectedRecord)}</dd></div>
                <div><dt>{copy.segmentState}</dt><dd>{selectedRecord.rowKind === "blocked_target" ? copy.blockedSegment : copy.segmentCandidate}</dd></div>
                {selectedRecord.rowKind === "blocked_target" ? <div><dt>{copy.blockingReason}</dt><dd>{displayBlockedReason(text(selectedRecord.disposition), locale)}</dd></div> : null}</> : null}
            </dl>{selectedRecord.segmentId ? <p className="cad-help">{copy.segmentsBoundary}</p> : null}</div> : <p>{copy.chooseRow}</p>}
        </div>{sourceEvidence ? <div className="cad-source-records"><h3>{copy.sourceRecords} · {sourceRecords.length} / {text(record(sourceEvidence.result.page).totalRows) || sourceRecords.length}</h3>
          {sourceRecords.length ? <div className="cad-table-wrap"><table><thead><tr><th>{copy.sourceHandles}</th><th>{copy.raw}</th><th>{copy.detail}</th><th>{copy.sourceValue}</th></tr></thead><tbody>{sourceRecords.map((row, index) => <tr key={index}>
            <td><CadButton className="cad-link" disabled={busy || !sourceHandle(text(row.handle))} onClick={() => void perform(() => locate(sourceHandle(text(row.handle))))}>{text(row.handle) || copy.unknown}</CadButton></td><td>{text(row.layer) || text(row.name)}</td><td>{evidenceLabel(row)}</td><td>{evidenceValue(row)}</td></tr>)}</tbody></table></div> : <p>{copy.evidenceEmpty}</p>}
          {record(sourceEvidence.result.page).nextOffset != null ? <CadButton className="cad-button secondary small" disabled={busy} onClick={() => void perform(() => readEvidence(true))}>{copy.readMoreEvidence}</CadButton> : null}</div> : null}
          {run.draft.reviewNote ? <p className="cad-task-note"><strong>{copy.reviewNotes}:</strong> {run.draft.reviewNote}</p> : null}
        </div>;
}
