import {useCadNativeSdk} from "../../native/CadNativeProvider";
import {componentReviewCsv} from '../domain/componentReview';
import {measurementExportCopy} from "../i18n/buildingQuantities";
import {schematicCopy} from "../copy";
import {schematicCandidateCsv} from "../domain/exports";
import {bomExportCopy} from "../copy";
import { electricalBomCopy } from "../copy";
import { candidateCsv, electricalBomCsv, evidenceCsv, measurementWorksheet } from "../domain/exports";
import { mpolygonBoundarySummary } from "../domain/candidates";
import { nativeSegmentLabel, record, text, sourceDimensionDisplayValue } from "../domain/value";
import { taskScopes } from "../domain/tasks";
import {drawingFileFormat,selectableDrawingFiles} from "../domain/drawingFormats";
import { type CadCandidate, type CadHistorySummary, type CadTask, type CadTaskDraft, type CadTaskTemplate } from "../domain/types";

import { previewId, saveCsv, hasMore, type AnalysisRun } from "../domain/workspace";
import { csvMessages, displaySourceMemberCount, displayCadDimensionType, displayCadEntityType, displayCadScope, displayCadUnit } from "../i18n/formatters";
import { type GlyphName } from "../components/Glyph";
import type { useCadWorkspaceState } from './useCadWorkspaceState';
import type { useCadDrawings } from './useCadDrawings';
import type { useCadTasks } from './useCadTasks';
import type { useCadHistory } from './useCadHistory';
import type {useCadReview} from './useCadReview';

type Input = Pick<ReturnType<typeof useCadWorkspaceState>, "bindings" | "documentFile" | "files" | "perform" | "selectedDrawingId" | "setDraft" | "setTemplateName" | "setTemplateEditingId" | "generation" | "setScreen" | "setDrawer" | "setPreviewExpanded" | "setError" | "copy" | "locale" | "run" | "activeRun" | "sourceSha256" | "page" | "resultTotal" | "manualRows" | "workCopy" | "selectedEvidenceIndex" | "homeQuery" | "drawings" | "runs" | "historyVersions" | "history" | "taskLabel" | "selectedDrawing" | "runSourceSha" | "setToolsOpen" | "setDocumentPage" | "setDocumentRotation" | "flowCopy"> & Pick<ReturnType<typeof useCadReview>,"manualReviewExportSheets"> & Pick<ReturnType<typeof useCadDrawings>, "prepareDocumentFile"> & Pick<ReturnType<typeof useCadTasks>, "openTask" | "loadRemaining"> & Pick<ReturnType<typeof useCadHistory>, "showRun" | "openHistory" | "refreshHistory">;

export function useCadPresentation(input: Input) {
  const {clearPreviewViewport,downloadTable,downloadText}=useCadNativeSdk();

  const { bindings, documentFile, files, perform, prepareDocumentFile, openTask, loadRemaining, selectedDrawingId, setDraft, setTemplateName, setTemplateEditingId, generation, setScreen, setDrawer, setPreviewExpanded, setError, copy, locale, run, sourceSha256, page, resultTotal, manualRows, workCopy, selectedEvidenceIndex, homeQuery, drawings, runs, historyVersions, history, taskLabel, selectedDrawing, runSourceSha, setToolsOpen, showRun, openHistory, refreshHistory, setDocumentPage, setDocumentRotation, flowCopy } = input;
  const bom = electricalBomCopy(locale);
  async function useTemplate(item:CadTaskTemplate){if(item.draft.scope==="document_page"){const file=documentFile??files.find(file=>drawingFileFormat(file.name)==="pdf");if(!file)return;let prepared=false;await perform(async()=>{await prepareDocumentFile(file);prepared=true;});if(!prepared)return;}else await openTask(selectedDrawingId,item.draft.task);setDraft({...item.draft});setTemplateName(item.name);setTemplateEditingId(null);}

  async function backHome() {

    await clearPreviewViewport({id: previewId}).catch(() => {}); generation.current += 1;

    setScreen("home"); setDrawer(null); setPreviewExpanded(false); setError("");
    await refreshHistory();

  }

  function displayLabel(item: CadCandidate): string {if(item.electrical)return item.electrical.deviceTag||(item.electrical.sourceItemReference?bom.sourceItemReference+" "+item.electrical.sourceItemReference:"")||item.electrical.description||bom.missing;return item.label.startsWith("Unclassified ") ? copy.group + " · " + (item.layer || item.container) : item.label;}

  const memberCounts=new Map<string,unknown>(),duplicateSummaryIds=new Set<string>();
  if(run?.draft.task==='measurements')for(const row of run.sourceRows){
    const id=typeof row.summaryId==='string'?row.summaryId:'';if(!id)continue;
    if(memberCounts.has(id))duplicateSummaryIds.add(id);memberCounts.set(id,row.itemCount);
  }
  function sourceMemberLabel(item:CadCandidate):string{
    if(item.sourceTable!=='takeoff_summary'||record(item.primitiveQuery).table!=='quantity_primitives')return '';
    const id=item.sourceSummaryId||item.id;if(duplicateSummaryIds.has(id)||!memberCounts.has(id))return '';
    const value=memberCounts.get(id),count=typeof value==='string'&&value.length>0&&!/[^0-9]/u.test(value)?value:typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?String(value):'';
    const significant=count.replace(/^0+/u,'');if(!significant||significant==='1')return '';
    return displaySourceMemberCount(count,locale);
  }

  function displayListQuantity(value: string | null): string {

    if (value === null) return copy.unknown;

    if (!value.includes(".") || value.length <= 12) return value;

    const number = Number(value);

    return Number.isFinite(number) ? new Intl.NumberFormat(locale, {maximumSignificantDigits: 6, useGrouping: false}).format(number) : value;

  }

  function displayUnit(unit: string): string {return displayCadUnit(unit, locale);}

  function displayScope(value: string): string {return value==="single_drawing_reference_review"?(locale.startsWith("zh")?"原理图标注":"Schematic label"):value==="electrical_schematic"?schematicCopy(locale).title:value==="electrical_parts_list" ? bom.title : displayCadScope(value, locale);}

  function evidenceLabel(row: Record<string, unknown>): string {return row.segmentId ? row.rowKind === "blocked_target" ? copy.blockedSegment : nativeSegmentLabel(row) : text(row.annotationText) || text(row.plainText) || text(row.text) || text(row.name) || (text(row.entityType) ? displayCadEntityType(text(row.entityType), locale) : "") || (text(row.dimensionType) ? displayCadDimensionType(text(row.dimensionType), locale) : "") || copy.sourceRecords;}

  function groupFor(id: string) {return run?.colorGroups.find(group => group.recordIds.includes(id));}

  function evidenceValue(row: Record<string, unknown>): string {

    const dimension=sourceDimensionDisplayValue(row);if(dimension!==null)return dimension;
    const boundary = mpolygonBoundarySummary(row);

    if (boundary) return `${copy.boundaryLoops}: ${boundary.loops} · ${copy.boundaryHoles}: ${boundary.holes} · ${copy.boundaryAnnotations}: ${boundary.annotations}${boundary.sourceSrid ? ` · SRID ${boundary.sourceSrid}` : ""}`;

    const quantityId=text(row.quantityId),kind=text(row.quantityKind),unit=text(row.normalizedUnit);
    if((row.sourceTable===undefined||row.sourceTable==='quantity_primitives')&&quantityId.length===45&&/^cad-quantity:[a-f0-9]{32}$/u.test(quantityId)&&['length','area','count'].includes(kind)){
      const value=text(row.normalizedValue),decimal=/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/u.exec(value),numeric=Number(value),expectedUnit=kind==='length'?'m':kind==='area'?'m2':'count';
      return unit===expectedUnit&&decimal?.[0]===value&&Number.isFinite(numeric)&&numeric>=0&&(kind!=='count'||Number.isInteger(numeric))?value+' '+displayUnit(unit):copy.unknown;
    }
    return text(row.measurement) || text(row.actualMeasurement) || text(row.valuePrimary) || text(row.height) || copy.unknown;

  }

  function annotationTexts(row: Record<string, unknown>): string {try {return (JSON.parse(text(row.sourceAnnotationTextsJson)) as unknown[]).map(text).filter(Boolean).join(" · ");} catch {return copy.unknown;}}

  async function exportResults(format = "csv") {
    if (!run) return;
    const ticket=generation.current,ownerSource=runSourceSha(run),binding=(item:AnalysisRun|null|undefined)=>item?JSON.stringify([item.id,item.primaryResultId,runSourceSha(item),item.drawing.sourceScope,item.drawing.sourceResourceId,item.drawing.fileId,item.draft.task,item.draft.scope,item.draft.layer,item.draft.textFilter]):'',owner=binding(run),snapshot=text(run.response.result.snapshotId)||text(record(run.response.result.page).snapshotId);
    const assertCurrent=()=>{if(ticket!==generation.current||binding(input.activeRun.current)!==owner)throw Error('The source changed during export. Read the current task again.');};
    await perform(async()=>{
    assertCurrent();
    const initialReviewSheets=input.manualReviewExportSheets();
    let exported=run;
    if(hasMore(run)){
      const complete=await loadRemaining(true);if(!complete)return;if(hasMore(complete))throw Error('The task has incomplete result pages. Retry the complete export.');exported=complete;
    }
    assertCurrent();const finalSource=text(record(exported.response.result.drawing).sourceSha256)||text(exported.response.result.sourceSha256),finalPageSource=text(record(exported.response.result.page).sourceSha256);if(binding(exported)!==owner||(text(exported.response.result.snapshotId)||text(record(exported.response.result.page).snapshotId))!==snapshot||finalSource&&finalSource!==ownerSource||finalPageSource&&finalPageSource!==ownerSource)throw Error('The source snapshot changed during export.');
    const common = {drawingName: exported.drawing.name, sourceSha256:ownerSource, snapshotId: text(exported.response.result.snapshotId) || text(record(exported.response.result.page).snapshotId),
      totalRows: resultTotal, resultId: exported.primaryResultId, taskName: exported.name, taskReviewNote: exported.draft.reviewNote, localization: csvMessages(locale)};
    const content = exported.draft.scope === "electrical_schematic" ? schematicCandidateCsv({...common,rows:exported.rows,reviews:exported.reviews},schematicCopy(locale)) : exported.draft.scope === "electrical_parts_list" ? electricalBomCsv({...common,rows:exported.rows,reviews:exported.reviews},bom) : exported.draft.task === "evidence" ? evidenceCsv({...common, rows: exported.sourceRows}) : candidateCsv({...common, rows: exported.rows, reviews: exported.reviews,sourceRows:exported.sourceRows,sourceResultIds:exported.analysisResultIds});
    const reviewSheets=input.manualReviewExportSheets();if(JSON.stringify(reviewSheets)!==JSON.stringify(initialReviewSheets))throw Error('Manual review changed during export. Retry with the current review.');
    assertCurrent();
    if(format === "xlsx")await downloadTable({fileName:exported.draft.scope==="electrical_schematic"?schematicCopy(locale).title+".xlsx":exported.draft.scope==="electrical_parts_list"?bom.exportName+".xlsx":"cad-reviewed-results.xlsx",sheets:[...(componentReviewCsv(record(exported.inspection.result.visualAnalysis).componentReview,ownerSource,locale)?[{name:locale.startsWith("zh")?"分区构件复核":"Component review",csv:componentReviewCsv(record(exported.inspection.result.visualAnalysis).componentReview,ownerSource,locale)!}]:[]),{name:exported.draft.scope==="electrical_parts_list"?bomExportCopy(locale).bomSheet:"Source",csv:content},...(exported.draft.task==="measurements"?[measurementWorksheet({rows:exported.rows,sourceSha256:ownerSource,snapshotId:common.snapshotId,sourceResultIds:exported.analysisResultIds,labels:measurementExportCopy(locale)})]:[]),...reviewSheets]});else await saveCsv(downloadText,exported.draft.scope === "electrical_parts_list" ? bom.exportName+".csv" : exported.draft.task === "evidence" ? "cad-source-evidence.csv" : "cad-quantity-candidates.csv",content);
    });
  }

  const selectedRecord = run?.sourceRows[selectedEvidenceIndex];

  const normalizedHomeQuery = homeQuery.trim().toLocaleLowerCase(locale);

  const filteredDrawings = selectableDrawingFiles(drawings).filter(item => item.name.toLocaleLowerCase(locale).includes(normalizedHomeQuery));

  const filteredFiles=selectableDrawingFiles(files).filter(item=>item.name.toLocaleLowerCase(locale).includes(normalizedHomeQuery));

  // A page is authoritative: do not prepend in-memory runs or filter only loaded results.
  const taskHeads = history, filteredRuns = history;

  const priceRun = runs.find(item => item.rows.some(row=>row.quantityEligible!==false&&row.quantity!==null&&Boolean(row.unit)) && item.drawing.id === selectedDrawingId && (!selectedDrawing?.sourceSha256 || runSourceSha(item) === selectedDrawing.sourceSha256));

  const savedPriceRun = history.find(item => item.drawing.id === selectedDrawingId && record(item.descriptor.draft).task !== "evidence" && record(item.descriptor.draft).scope!=="electrical_parts_list" && (!selectedDrawing?.sourceSha256 || item.drawing.sourceSha256 === selectedDrawing.sourceSha256));

  const homeTools: {id: CadTask | "pricing" | "electrical"; icon: GlyphName; title: string; description: string; action: string}[] = [
    {id: "candidates", icon: "drawing", title: copy.quantityTool, description: copy.quantityToolDescription, action: copy.startAnalysis},

    {id: "electrical", icon: "grid", title: schematicCopy(locale).taskTitle, description: schematicCopy(locale).boundary, action: copy.startAnalysis},
    {id: "measurements", icon: "measure", title: copy.measureTool, description: copy.measureToolDescription, action: copy.startAnalysis},

    {id: "evidence", icon: "search", title: copy.informationTool, description: copy.informationToolDescription, action: copy.startAnalysis},

    ...(bindings.current.tools.includes("agent.calculate_price")?[{id: "pricing" as const, icon: "price" as const, title: copy.pricingTool, description: copy.priceToolDescription, action: priceRun ? copy.openPricing : copy.priceRequiresSource}]:[])
  ];

  async function launchHomeTool(id: CadTask | "pricing" | "electrical") {

    if(id==="pricing"&&!bindings.current.tools.includes("agent.calculate_price"))return;
    setToolsOpen(false);

    if (id === "electrical") {await openTask(selectedDrawingId,"candidates");setDraft(previous=>({...previous,scope:"electrical_schematic",outputName:`${selectedDrawing?.name.replace(/\.(?:dwg|dxf)$/iu, "") ?? copy.defaultRun} · ${bom.title}`.slice(0,120)}));return;}
    if (id === "pricing" && priceRun) await showRun(priceRun, "price");

    else if (id === "pricing" && savedPriceRun) await openHistory(savedPriceRun, "price");

    else await openTask(selectedDrawingId, id === "pricing" ? "candidates" : id, id === "pricing");

  }

  async function switchAnalysis(task: CadTask) {

    if (!run || run.draft.scope === "document_page" || run.draft.task === task) return;

    const existing = runs.find(item => item.drawing.id === run.drawing.id && item.draft.task === task && runSourceSha(item) === runSourceSha(run));

    if (existing) await showRun(existing); else await openTask(run.drawing.id, task);

  }

  async function repeatTask(task: CadHistorySummary) {

    if(task.repeatable===false)return;
    const saved = record(task.descriptor.draft) as CadTaskDraft;

    if(saved.scope==="document_page"){const file=files.find(file=>file.fileId===task.drawing.fileId&&file.sha256===task.drawing.sourceSha256);if(!file)return;await perform(()=>prepareDocumentFile(file));const frame=record(record(task.descriptor.reviewDrawing).coordinateFrame);setDocumentPage(Number(frame.pageNumber)||1);setDocumentRotation(Number(frame.rotation)||0);setDraft({...saved,outputName:`${task.title} · ${flowCopy.repeat}`.slice(0,120)});return;}

    if (!taskScopes(saved.task).includes(saved.scope)) return;

    await openTask(task.drawing.id, saved.task);

    setDraft({...saved, outputName: `${task.title} · ${flowCopy.repeat}`.slice(0,120)});

  }

  async function newWorkspaceTask(){await openTask();}
  return { useTemplate, backHome, displayLabel, sourceMemberLabel, displayListQuantity, displayUnit, displayScope, evidenceLabel, groupFor, evidenceValue, annotationTexts, exportResults, selectedRecord, normalizedHomeQuery, filteredDrawings, filteredFiles, taskHeads, filteredRuns, priceRun, savedPriceRun, homeTools, launchHomeTool, switchAnalysis, repeatTask, newWorkspaceTask };
}
