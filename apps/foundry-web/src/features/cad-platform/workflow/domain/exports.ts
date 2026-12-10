import { decimalIdentity,record,records,text } from "./value";
import { schematicFunctionText, schematicTerminalText } from "./candidates";
import { type CadCandidate, type CandidateReview, type CsvLocalization, type PriceCalculationResult } from "./types";
import {buildingDisplayDecimal,buildingQuantityPage,buildingQuantityRequest,buildingSourceAuthoredName,buildingSourceSymbol,buildingOpeningEvidence,buildingAreaAssemblyBudget,type BuildingItem,type BuildingPage,type BuildingSource} from './buildingQuantities';
import {unwrapToolResponse} from './value';
import type {buildingQuantityExportCopy,measurementExportCopy} from '../i18n/buildingQuantities';
import {buildingSiteBoundaryLabel} from '../i18n/buildingQuantities';

export function csvCell(value: unknown): string {
  let cell = text(value);
  if (/^[=+@\-\t\r]/u.test(cell)) cell = `'${cell}`;
  return `"${cell.replaceAll('"', '""')}"`;
}

export function csvHeader(fields: string[], localization?: CsvLocalization): string[] {
  return fields.map(field => localization?.headers[field] || field);
}

export function csvStatus(value: string, localization?: CsvLocalization): string {
  return localization?.values[value] || value;
}

export function candidateCsv({drawingName, sourceSha256, snapshotId, rows, reviews, totalRows, resultId, taskName = "", taskReviewNote = "", localization,sourceRows,sourceResultIds}: {
  drawingName: string; sourceSha256: string; snapshotId: string; rows: CadCandidate[];sourceRows?:Record<string,unknown>[];sourceResultIds?:string[];
  reviews: Record<string, CandidateReview>; totalRows: number; resultId: string; taskName?: string; taskReviewNote?: string; localization?: CsvLocalization;
}): string {
  const sourceColumns=sourceRows!==undefined||sourceResultIds!==undefined,summaryRows=new Map<string,Record<string,unknown>>();
  if(sourceResultIds&&(sourceResultIds.some(id=>typeof id!=='string'||!id)||new Set(sourceResultIds).size!==sourceResultIds.length))throw Error('Ambiguous source result identity.');
  for(const source of sourceRows??[]){if(source.summaryId==null)continue;if(typeof source.summaryId!=='string')throw Error('Invalid native summary identity.');if(!source.summaryId)continue;if(summaryRows.has(source.summaryId))throw Error('Ambiguous native summary identity.');summaryRows.set(source.summaryId,source);}
  const literal=(value:unknown)=>value===undefined||value===null?'':typeof value==='string'?value:(()=>{throw Error('Invalid native summary source field.');})();
  const sourceCells=(row:CadCandidate)=>{if(row.sourceSummaryId&&summaryRows.has(row.id)&&row.sourceSummaryId!==row.id)throw Error('Ambiguous candidate summary identity.');const source=summaryRows.get(row.sourceSummaryId||row.id),count=source?.itemCount;
    if(count!==undefined&&count!==null&&typeof count!=='string'&&!(typeof count==='number'&&Number.isSafeInteger(count)&&count>=0))throw Error('Invalid native source record count.');
    return[row.sourceTable,row.sourceSummaryId||literal(source?.summaryId),JSON.stringify(row.primitiveQuery??null),count===undefined||count===null?'':String(count),literal(source?.metricKind),literal(source?.entityType),literal(source?.sourceValue),literal(source?.sourceUnitCode),JSON.stringify(sourceResultIds??[]),count===undefined||count===null?'':'native_source_records_not_installation_quantity'];};
  const header = ["drawing", "source_sha256", "snapshot", "candidate_id", "source_label", "specification", "source_quantity", "source_unit",
    "source_layer", "container", "quantity_scope", "source_handles", "local_review", "review_note", "approval_status", "exported_rows", "available_rows", "stored_result_id", "task_name", "task_review_note",...(sourceColumns?["source_table","source_summary_id","primitive_query_json","native_source_record_count","native_metric_kind","native_entity_type","native_source_value","native_source_unit_code","source_result_ids","native_record_count_meaning"]:[]),'value_basis','source_visibility_evidence_json'];
  return "\uFEFF" + [csvHeader(header, localization), ...rows.map(row => [drawingName, sourceSha256, snapshotId, row.id, row.label, row.specification, row.sourceQuantity,
    row.unit, row.layer, row.container, row.scope, row.handles.join(" "), csvStatus(reviews[row.id]?.checked ? "locally_checked" : "unreviewed", localization),
    reviews[row.id]?.note ?? "", csvStatus("candidate_only_not_approved_boq", localization), rows.length, totalRows, resultId, taskName, taskReviewNote,...(sourceColumns?sourceCells(row):[]),...measurementVisibilitySourceCells(row)])].map(row => row.map(csvCell).join(",")).join("\r\n");
}

export function priceCsv(result: PriceCalculationResult, calculationId: string, localization?: CsvLocalization): string {
  return "\uFEFF" + [csvHeader(["item", "source_quantity", "unit", "unit_price", "currency", "price_mode", "amount", "source_note", "calculation_id", "approval_status"], localization),
    ...result.lines.map(row => [row.name, row.quantity, row.unit, row.unitPrice, result.currency, csvStatus(result.priceMode, localization), row.amount, row.sourceNote ?? "", calculationId, csvStatus("candidate_only_not_approved_boq", localization)])]
    .map(row => row.map(csvCell).join(",")).join("\r\n");
}

export function reviewMeasurementCsv(rows:CadCandidate[],sourceSha256:string,labels:{basis:string;category:string;tags:string;original:string;reviewed:string},localization?:CsvLocalization):string{
  return "\uFEFF"+[[localization?.headers.source_sha256??"source_sha256","mark_id",labels.category,labels.tags,labels.basis,labels.original,labels.reviewed,localization?.headers.unit??"unit","quantity_basis","quantity_eligible"],
    ...rows.map(row=>[sourceSha256,row.reviewMarkId??"",row.category??"",row.tags?.join("; ")??"",row.scope,row.nativeQuantity??"",row.quantity??"",row.unit,row.quantityBasis??"",String(row.quantityEligible===true)])].map(row=>row.map(csvCell).join(",")).join("\r\n");
}

export function evidenceCsv({drawingName, sourceSha256, snapshotId, rows, totalRows, resultId, taskName = "", taskReviewNote = "", localization}: {
  drawingName: string; sourceSha256: string; snapshotId: string; rows: Record<string, unknown>[]; totalRows: number; resultId: string; taskName?: string; taskReviewNote?: string; localization?: CsvLocalization;
}): string {
  const fields = ["handle", "entityType", "layer", "name", "annotationText", "plainText", "text", "measurement", "actualMeasurement", "valuePrimary", "height", "containerName"];
  if (rows.some(row => row.entityType === "MPOLYGON")) fields.push("geometryJson");
  const header = ["drawing", "source_sha256", "snapshot", ...fields, "exported_rows", "available_rows", "stored_result_id", "approval_status", "task_name", "task_review_note"];
  return "\uFEFF" + [csvHeader(header, localization), ...rows.map(row => [drawingName, sourceSha256, snapshotId, ...fields.map(field => text(row[field])), rows.length, totalRows, resultId, csvStatus("source_evidence_not_approved_boq", localization), taskName, taskReviewNote])]
    .map(row => row.map(csvCell).join(",")).join("\r\n");
}

export function electricalBomCsv(input:{drawingName:string;sourceSha256:string;snapshotId:string;rows:CadCandidate[];reviews:Record<string,CandidateReview>;totalRows:number;resultId:string;taskName:string},
  labels:{deviceTag:string;sourceItemReference:string;descriptionLabel:string;sourceQuantity:string;catalogNumber:string;manufacturer:string;status:string;pending:string;sourceRow:string;reviewNote:string;quantityBoundary:string}):string {
  const itemReferences=input.rows.some(row=>Boolean(row.electrical?.sourceItemReference));
  const headers=[labels.deviceTag,...(itemReferences?[labels.sourceItemReference]:[]),labels.descriptionLabel,labels.sourceQuantity,labels.catalogNumber,labels.manufacturer,labels.status,labels.reviewNote,labels.sourceRow,"source_drawing","source_sha256","source_snapshot","result_id","loaded_source_rows","available_source_rows","quantity_basis"];
  return "\uFEFF"+[headers,...input.rows.map(row=>{if(!row.electrical)throw new Error("A non-electrical row cannot enter an electrical BOM export.");return [row.electrical.deviceTag,...(itemReferences?[row.electrical.sourceItemReference]:[]),row.electrical.description,row.sourceQuantity,(row.electrical.sourceCatalogNumberText??row.electrical.catalogNumber),row.electrical.manufacturer,labels.pending,input.reviews[row.id]?.note??"",row.electrical.sourceHandle,input.drawingName,input.sourceSha256,input.snapshotId,input.resultId,input.rows.length,input.totalRows,labels.quantityBoundary];})].map(row=>row.map(csvCell).join(",")).join("\r\n");
}

export function schematicCandidateCsv(input:{drawingName:string;sourceSha256:string;snapshotId:string;rows:CadCandidate[];reviews:Record<string,CandidateReview>;totalRows:number;resultId:string},labels:{tag:string;function:string;terminals:string;missing:string;partNumber:string;model:string;manufacturer:string;references:string;quantity:string;unknown:string;source:string;note:string}):string{
 const header=[labels.tag,labels.function,labels.terminals,labels.model,labels.manufacturer,labels.references,labels.quantity,labels.missing,labels.note,labels.source,"source_drawing","source_sha256","source_snapshot","result_id","loaded_source_rows","available_source_rows"];
 return "\uFEFF"+[header,...input.rows.map(row=>{if(!row.schematic)throw Error("A non-schematic row cannot enter the schematic candidate export");const s=row.schematic;const missing=[!s.catalogNumber?labels.partNumber:"",!s.manufacturer?labels.manufacturer:"",labels.quantity].filter(Boolean).join(" / ");return [s.displayedTag,schematicFunctionText(row),schematicTerminalText(row),s.catalogNumber||s.technical.join(" · "),s.manufacturer,s.referenceCount,"",missing,input.reviews[row.id]?.note??"",row.handles.join("; "),input.drawingName,input.sourceSha256,input.snapshotId,input.resultId,input.rows.length,input.totalRows];})].map(row=>row.map(csvCell).join(",")).join("\r\n");
}

export type BuildingWorkbookCell=string|number|null;
type BuildingWorkbookLabels=ReturnType<typeof buildingQuantityExportCopy>;
export type BuildingWallCoverage={status:'partial'|'within_policy'|'unknown';sourceSha256:string;reason:'available'|'not_projected'|'unavailable';
  resultId?:string;resultSha256?:string;snapshotId?:string;coverage?:{methodVersion:string;containerPolicy:'top_level_layout_only';planeRequired:true;unitsEstablished:boolean;
    selectedSegmentCount:number;pairChecks:number;returnedRowCount:number;limits:{segments:number;pairs:number;rows:number};
    segmentLimitReached:boolean;pairBudgetExhausted:boolean;rowLimitReached:boolean;candidateInventoryCompleteWithinDeclaredPolicy:boolean}};
export const unknownBuildingWallCoverage=(sourceSha256:string):BuildingWallCoverage=>({status:'unknown',sourceSha256,reason:'unavailable'});
/** Read only source-bound native coverage. Row totals and completed pagination never establish recognition coverage. */
export function readBuildingWallCoverage(value:unknown,drawing:{fileId?:string;sourceScope:string;sourceResourceId?:string},sourceSha256:string):BuildingWallCoverage{
  const response=unwrapToolResponse(value),raw=response.result,source=record(raw.drawing),page=record(raw.page),rows=raw.rows;
  if(!/^[a-f0-9]{64}$/u.test(sourceSha256)||!/^[a-f0-9]{64}$/u.test(response.sha256??'')||raw.kind!=='agent_cad'||raw.operation!=='query_evidence'||raw.table!=='quantity_coverage'
    ||drawing.sourceScope!=='project_file'||!drawing.fileId||source.sourceScope!==drawing.sourceScope||source.fileId!==drawing.fileId||source.sourceSha256!==sourceSha256
    ||drawing.sourceResourceId!==undefined&&source.sourceResourceId!==drawing.sourceResourceId||page.sourceSha256!==sourceSha256||!text(page.snapshotId)
    ||page.offset!==0||page.nextOffset!==null||!Array.isArray(rows)||rows.length>1||page.returnedRows!==rows.length||page.totalRows!==rows.length||Object.keys(record(raw.filters)).length)throw Error('Wall coverage source changed');
  const bound={...unknownBuildingWallCoverage(sourceSha256),resultId:response.resultId,resultSha256:response.sha256!,snapshotId:text(page.snapshotId)};
  if(!rows.length)return bound;
  const row=record(rows[0]);if(row.drawingId!=='cad-drawing:'+sourceSha256.slice(0,32)||typeof row.evidenceJson!=='string'||row.evidenceJson.length>1_000_000)throw Error('Wall coverage source row changed');
  const evidence=record(JSON.parse(row.evidenceJson));
  if(evidence.wallCandidateCoverageState===undefined)return bound;
  if(evidence.wallCandidateCoverageState==='not_projected'&&evidence.wallCandidateCoverage===null)return{...bound,reason:'not_projected'};
  const coverage=record(evidence.wallCandidateCoverage),limits=record(coverage.limits),integer=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
  if(evidence.wallCandidateCoverageState!=='available'||coverage.sourceSha256!==sourceSha256||!['parallel-pair-role-layers-layout-horizontal-plane-v2','parallel-pair-role-layers-layout-horizontal-plane-v3'].includes(text(coverage.methodVersion))
    ||coverage.containerPolicy!=='top_level_layout_only'||coverage.planeRequired!==true||coverage.quantityEligible!==false
    ||['unitsEstablished','segmentLimitReached','pairBudgetExhausted','rowLimitReached','candidateInventoryCompleteWithinDeclaredPolicy'].some(key=>typeof coverage[key]!=='boolean')
    ||['segments','pairs','rows'].some(key=>!integer(limits[key])||Number(limits[key])<1)
    ||['selectedSegmentCount','pairChecks','returnedRowCount'].some(key=>!integer(coverage[key]))
    ||Number(coverage.selectedSegmentCount)>Number(limits.segments)||Number(coverage.pairChecks)>Number(limits.pairs)||Number(coverage.returnedRowCount)>Number(limits.rows)
    ||coverage.segmentLimitReached===true&&coverage.selectedSegmentCount!==limits.segments||coverage.pairBudgetExhausted===true&&coverage.pairChecks!==limits.pairs||coverage.rowLimitReached===true&&coverage.returnedRowCount!==limits.rows
    ||coverage.candidateInventoryCompleteWithinDeclaredPolicy!==(coverage.unitsEstablished&&!coverage.segmentLimitReached&&!coverage.pairBudgetExhausted&&!coverage.rowLimitReached))throw Error('Wall coverage evidence changed');
  return{...bound,status:coverage.candidateInventoryCompleteWithinDeclaredPolicy?'within_policy':'partial',reason:'available',coverage:coverage as BuildingWallCoverage['coverage']};
}
export function buildingWallCoverageRows(value:BuildingWallCoverage,labels:BuildingWorkbookLabels['wallCoverage']):BuildingWorkbookCell[][]{
  const c=value.coverage,reasons=!c?[value.reason==='not_projected'?labels.notProjected:labels.unavailable]:[
    c.segmentLimitReached?labels.segmentReached:'',c.pairBudgetExhausted?labels.pairReached:'',c.rowLimitReached?labels.rowReached:'',!c.unitsEstablished?labels.unitsMissing:''].filter(Boolean);
  return[[labels.title,labels[value.status]],[labels.returned,c?.returnedRowCount??null],[labels.scope,labels.scopeValue],
    [labels.segments,c?`${c.selectedSegmentCount} / ${c.limits.segments}`:null],[labels.pairs,c?`${c.pairChecks} / ${c.limits.pairs}`:null],[labels.rows,c?`${c.returnedRowCount} / ${c.limits.rows}`:null],
    [labels.units,c?c.unitsEstablished?labels.yes:labels.no:labels.unknown],[labels.reasons,reasons.length?reasons.join(' · '):labels.noLimitReached],[labels.boundary,labels.boundaryNote]];
}
function measurementVisibilitySourceCells(row:CadCandidate):string[]{
  if(row.quantityBasis==='source_visible'&&!row.measurementVisibility)throw Error('The measurement visibility evidence is missing.');
  return[row.measurementVisibility?.valueBasis??'legacy_unqualified_source',row.measurementVisibility?.evidenceJson??''];
}
export function buildingExcelNumeric(value:string|null):{value:number|null;reason:''|'unavailable'|'excelPrecision'|'excelRoundtrip'}{
  if(value===null)return {value:null,reason:'unavailable'};
  const exact=decimalIdentity(value);if(!exact)return {value:null,reason:'excelRoundtrip'};
  if(exact.digits.length>15)return {value:null,reason:'excelPrecision'};
  const numeric=Number(value);if(!Number.isFinite(numeric)||numeric===0&&exact.digits!=='0')return {value:null,reason:'excelRoundtrip'};
  const roundtrip=decimalIdentity(String(numeric));
  if(!roundtrip||roundtrip.digits!==exact.digits||roundtrip.power!==exact.power)return {value:null,reason:'excelRoundtrip'};
  return {value:numeric,reason:''};
}
/** Excel reference values only. Original source text and engineering calculations never change. */
export function measurementExcelNumeric(row:CadCandidate):{value:number|null;precisionStatus:string}{
  const unavailable=(precisionStatus:string)=>({value:null,precisionStatus}),exact=row.sourceQuantity;
  if(!['m','m2','m²','m3','m³','count','cad_reference','depicted_component_candidate','unitless'].includes(row.unit))return unavailable('unknown_unit');
  if(!exact)return unavailable('unavailable');
  const decimal=decimalIdentity(exact);if(!decimal)return unavailable('invalid_value');
  const source=Number(exact);if(!Number.isFinite(source))return unavailable('overflow');
  if(decimal.digits!=='0'&&(source===0||source<2.2250738585072014e-308))return unavailable('underflow_excel_range');
  const verified=row.quantity===null?null:decimalIdentity(row.quantity);
  if(!verified||verified.digits!==decimal.digits||verified.power!==decimal.power)return unavailable('source_quantity_not_verified');
  const strict=buildingExcelNumeric(exact);if(strict.value!==null)return{value:strict.value,precisionStatus:'exact'};
  if(strict.reason!=='excelPrecision')return unavailable('not_representable');
  // Round the exact decimal once, at 15 significant digits (half up), before conversion to binary64.
  const rounded=BigInt(decimal.digits.slice(0,15))+(decimal.digits[15]!>='5'?1n:0n),power=decimal.power+decimal.digits.length-15;
  const roundedText=String(rounded)+'e'+power,roundedValue=Number(roundedText);if(!Number.isFinite(roundedValue))return unavailable('overflow');
  const approximation=buildingExcelNumeric(roundedText).value;
  if(approximation===null)return unavailable('not_representable');
  if(!Number.isFinite(approximation))return unavailable('overflow');
  if(decimal.digits!=='0'&&(approximation===0||approximation<2.2250738585072014e-308))return unavailable('underflow_excel_range');
  return{value:approximation,precisionStatus:'excel_15sig_approximation'};
}
export function measurementWorksheet({rows,sourceSha256,snapshotId,sourceResultIds,labels}:{rows:CadCandidate[];sourceSha256:string;snapshotId:string;sourceResultIds:string[];labels:ReturnType<typeof measurementExportCopy>}):{name:string;rows:BuildingWorkbookCell[][]}{
  const precision=labels.precision as Record<string,string>,scopes=labels.scopes as Record<string,string>;
  return{name:labels.sheet,rows:[[...labels.headers,'quantity_scope','precisionStatus','metric_kind','source_summary_id','source_table','container','source_sha256','snapshot_id','source_result_ids','numeric_basis','value_basis','visibility_status','all_source_value','all_source_normalized_value','source_visible_value','source_visible_normalized_value','source_hidden_value','source_hidden_normalized_value','raw_ledger_row_count','visible_contributing_ledger_row_count','hidden_contributing_ledger_row_count','mixed_ledger_row_count'],
    ...rows.map(row=>{const numeric=measurementExcelNumeric(row),v=row.measurementVisibility;measurementVisibilitySourceCells(row);return[row.label,numeric.value,row.unit,row.sourceQuantity,precision[numeric.precisionStatus]??numeric.precisionStatus,scopes[row.scope]??row.scope,row.scope,numeric.precisionStatus,text(record(row.primitiveQuery).metricKind),row.sourceSummaryId||row.id,row.sourceTable,row.container,sourceSha256,snapshotId,JSON.stringify(sourceResultIds),'Excel reference at 15 significant digits; not source calculation or engineering rounding; no automatic totals',v?.valueBasis??'legacy_unqualified_source',v?.status??null,v?.allSource.sourceValue??null,v?.allSource.normalizedValue??null,v?.sourceVisible?.sourceValue??null,v?.sourceVisible?.normalizedValue??null,v?.sourceHidden?.sourceValue??null,v?.sourceHidden?.normalizedValue??null,v?.rawLedgerRowCount??null,v?.visibleContributingLedgerRowCount??null,v?.hiddenContributingLedgerRowCount??null,v?.mixedLedgerRowCount??null];})]};
}
function sourceSymbolCountCell(value:bigint):number|string{
  return value<1_000_000_000_000_000n?Number(value):value.toString();
}
function sourceSymbolSummary(reviews:Iterable<Record<string,unknown>>,copy:BuildingWorkbookLabels['instances'],complete:boolean){
  const counts=new Map<string,bigint>(),instances=new Set<string>(),sourceRows=new Set<string>();
  for(const review of reviews){
    const symbol=buildingSourceSymbol(review);
    if(!symbol)continue;
    const instanceId=text(review.sourceRowId);
    if(!instanceId||instances.has(instanceId)||sourceRows.has(symbol.sourceRowId))throw new BuildingExportError('duplicate');
    instances.add(instanceId);
    sourceRows.add(symbol.sourceRowId);
    counts.set(symbol.drawingFamily,(counts.get(symbol.drawingFamily)??0n)+BigInt(symbol.count));
  }
  if(!counts.size)return;
  const boundary=complete?copy.symbolExportScope:copy.symbolPageScope;
  const rows:BuildingWorkbookCell[][]=[[copy.symbolFamilyCode,copy.symbolFamily,copy.symbolQuantity,copy.symbolUnitHeader,copy.scope]];
  for(const [family,count] of [...counts].sort(([a],[b])=>a.localeCompare(b,'en'))){
    rows.push([family,copy.symbolFamilyName(family),sourceSymbolCountCell(count),copy.symbolUnit,boundary]);
  }
  return {name:copy.symbolSummarySheet,rows};
}
function sourceInstanceWorkbook(page:BuildingPage,drawing:{name:string;fileId?:string;sourceScope:string;sourceResourceId?:string},metadata:Record<string,unknown>,labels:BuildingWorkbookLabels,canonicalInstanceEvidence:boolean,forFullExport:boolean){
  const c=labels.instances,json=(value:unknown)=>JSON.stringify(value??null),sha=page.sourceSha256;
  const ledger:BuildingWorkbookCell[][]=[['pageRecord',c.sourceName,c.authoredName,'nameStatus','sourceLayer',c.scope,c.referenceCount,c.arrayCount,'declaredRowCountExact','declaredColumnCountExact','unitSource','nativeInsUnits','physicalObjectIdentityConfirmed','quantityEligible','approvedQuantity','installationQuantity','sourceRowId','sourceHandle',c.referencedDefinition,c.referenceMember,c.referenceMemberId,c.referenceMemberScope,c.referenceMemberLayer,'sourceReferenceMeaning']];
  ledger[0]!.push(c.scheduleModel,c.scheduleCount,c.scheduleSource,c.scheduleStatus,
    c.buswayRunMark,c.buswayRunStatus,c.buswayRunHandles,
    c.symbolBlockVariant,c.symbolBlockTag,c.symbolFamilyCode,c.symbolFamily,c.symbolQuantity,c.symbolUnitHeader);
  const sources:BuildingWorkbookCell[][]=[canonicalInstanceEvidence?['pageRecord','sourceTable','sourceRowId','objectId','objectType','sourceHandle','containerType','containerName','sourceLayer','sourceOwnerHandle','sourceSnapshotId','sourceSha256','resultId','resultSha256','sourceInstanceReviewJson']:['pageRecord','sourceTable','sourceRowId','objectId','objectType','sourceHandlesJson','sourceSnapshotId','sourceSha256','scopeJson','rawMeasurementJson','sourceInstanceReviewJson','attributesJson','attributeEvidenceJson','sourceGroupsJson','sourceGeometryJson','rawTransformJson','unitEvidenceJson','sourceSnapshotsJson','calculationsJson']];
  const attributes:BuildingWorkbookCell[][]=[['pageRecord','sourceRowId','sourceHandle','attributeName','exactSourceTextJson','sourceSnapshotId','sourceSha256']];
  for(const[index,item]of page.items.entries()){
    const review=item.sourceInstanceReview;if(!review||review.sourceSha256!==sha||review.sourceRowId!==item.id||review.sourceSnapshotId!==item.sourceSnapshotId||item.calculations.length>1||review.quantityEligible!==false)throw Error('INSERT workbook evidence changed');
    const transform=record(review.rawTransform),unit=record(review.unitEvidence),handle=item.handles[0]??'',at=page.offset+index+1;
    const reference=item.referencedDefinition;
    const symbol=buildingSourceSymbol(review);
    const foundationSchedule=record(record(record(review.structuralSymbolReview).foundationVolumeReview).scheduleReview);
    const schedule=review.equipmentScheduleReview?record(review.equipmentScheduleReview):foundationSchedule;
    const scheduleRows=records(schedule.rows);
    const scheduleMatched=schedule.status==='matched_schedule_candidates';
    const model=scheduleMatched?text(record(scheduleRows.find(row=>row.model)?.model).declaredValue):'';
    const declaredCount=scheduleMatched?text(record(scheduleRows.find(row=>row.declaredCount)?.declaredCount).declaredValue):'';
    const area=item.calculations.find(calculation=>calculation.ruleId==='opening.rectangular_area'&&calculation.status==='calculated'&&
      Object.values(calculation.inputs).some(fact=>record(record(fact).witness).table==='entities'));
    const volume=foundationSchedule.status==='matched_schedule_row'?item.calculations.find(calculation=>
      calculation.ruleId==='foundation.rectangular_volume'&&calculation.status==='calculated'):undefined;
    const volumeCell=volume?buildingExcelNumeric(volume.candidateQuantity??null).value:null;
    const openingFamily=area?text(record(review.declaredOpeningAttributes).family)+'_opening_area':'';
    ledger.push([at,String(review.sourceName),buildingSourceAuthoredName(item),String(review.nameStatus),item.layer??'',String(item.scope.containerName),1,String(item.raw.declaredArrayCount),text(transform.rowCount),text(transform.columnCount),text(unit.unitSource),text(unit.nativeInsUnits),'false','false',null,null,item.sourceRowId,handle,reference?.member.blockName??'',reference?.member.handle??'',reference?.member.entityId??'',reference?`${reference.member.containerType} · ${reference.member.containerName}`:'',reference?.member.layer??'',reference?.relationshipMeaning??'']);
    const identity=record(review.identity);
    const busway=record(review.buswayRunReview);
    const runHandles=busway.status==='matched_run'?records(busway.runs).flatMap(run=>
      records(run.segments).map(segment=>text(segment.sourceHandle))).join(', '):'';
    ledger[ledger.length-1]!.push(model,declaredCount?Number(declaredCount):null,scheduleRows.map(row=>text(row.handle)+' / '+String(row.row)).join(', '),
      c.scheduleStatuses[text(schedule.status) as keyof typeof c.scheduleStatuses]??'',
      text(busway.mark),c.buswayRunStatuses[text(busway.status) as keyof typeof c.buswayRunStatuses]??'',runHandles,
      symbol?.sourceBlockVariant??'',symbol?.sourceBlockTag??'',symbol?.family??openingFamily,
      symbol?c.symbolFamilyName(symbol.drawingFamily):openingFamily?c.symbolFamilyName(openingFamily):'',
      volume?volumeCell:symbol?sourceSymbolCountCell(BigInt(symbol.count)):area?.candidateQuantity?Number(area.candidateQuantity):null,
      volume?volume.unit:symbol?c.symbolUnit:openingFamily?'m²':'');
    sources.push(canonicalInstanceEvidence?[at,'inserts',item.sourceRowId,item.id,item.objectType??'',handle,text(identity.containerType),text(identity.containerName),text(identity.layer),text(identity.ownerHandle),item.sourceSnapshotId,sha,page.resultId,page.resultSha256??'',json(review)]:[at,'inserts',item.sourceRowId,item.id,item.objectType??'',json(item.handles),item.sourceSnapshotId,sha,json(item.scope),json(item.raw),json(review),json(review.attributes),json(review.attributeEvidence),json(review.sourceGroups),String(review.sourceGeometryJson),json(review.rawTransform),json(review.unitEvidence),json(review.sourceSnapshots),json(item.calculations)]);
    for(const[key,value]of Object.entries(record(review.attributes)))attributes.push([at,item.sourceRowId,handle,key,json(value),item.sourceSnapshotId,sha]);
  }
  const scope:BuildingWorkbookCell[][]=[['field','value'],['exportBoundary',labels.pageOnly],['recordMeaning',c.boundary],['quantitySource','inserts'],['drawingName',drawing.name],['sourceScope',drawing.sourceScope],['sourceResourceId',drawing.sourceResourceId??''],['fileId',drawing.fileId??''],['sourceSha256',sha],['offset',page.offset],['returnedRecords',page.items.length],['availableRecordsMatchingFilter',page.total],['nextOffset',page.next],['pageSnapshotId',page.snapshot],['resultId',page.resultId],['resultSha256',page.resultSha256??''],['coverageJson',json(metadata.coverage)],['unknownUnitRecords',page.items.filter(item=>item.unitUnknown).length],['unconfirmedIdentityRecords',page.items.length],['physicalObjectIdentityConfirmed','false'],['scopeAdditive','false'],['quantityEligible','false'],['drawingBoqComplete','false'],['dimensionsInferredFromName','false'],['declaredArraysExpanded','false'],['nestedDefinitionsExpanded','false']];
  const summary=forFullExport?undefined:sourceSymbolSummary(page.items.map(item=>item.sourceInstanceReview!),c,false);
  return{fileName:`cad-building-inserts-page-${page.offset+1}.xlsx`,sheets:[{name:c.ledgerSheet,rows:ledger},{name:c.evidenceSheet,rows:sources},{name:labels.sheets[2]!,rows:scope},{name:c.attributesSheet,rows:attributes},...(summary?[summary]:[])]};
}
function sourceSpecificationWorkbook(page:BuildingPage,drawing:{name:string;fileId?:string;sourceScope:string;sourceResourceId?:string},labels:BuildingWorkbookLabels){
  const a=labels.annotations;
  const ledger:BuildingWorkbookCell[][]=[['sourceRecord',a.originalText,a.kind,a.primary,a.secondary,a.parsedUnit,a.explicitUnit,'unitEvidenceStatus',a.scope,'classificationStatus','associationStatus','candidateQuantity','installationQuantity','quantityEligible','sourceSpecId','sourceTextEntityId','sourceHandle']];
  const sources:BuildingWorkbookCell[][]=[['sourceRecord','sourceTable','sourceRowId','sourceTextEntityId','sourceHandle','sourceSnapshotId','sourceSha256','resultId','resultSha256','sourceSpecificationReviewJson']];
  for(const[index,item]of page.items.entries()){
    const review=item.sourceSpecificationReview;if(!review||review.sourceSha256!==page.sourceSha256||review.sourceRowId!==item.sourceRowId||review.sourceSnapshotId!==item.sourceSnapshotId||item.calculations.length)return exportError('changed');
    const original=review.originalNativeRow,at=page.offset+index+1;
    ledger.push([at,original.rawText!,original.specKind!,original.valuePrimary||null,original.valueSecondary||null,review.unitEvidence.parsedUnit,review.unitEvidence.sourceDeclarationVerified?'true':'false',review.unitEvidence.status,original.containerName!,item.classificationStatus??'',review.associationStatus,null,null,'false',item.sourceRowId,original.sourceEntityId!,original.sourceHandle!]);
    sources.push([at,'annotation_specs',item.sourceRowId,original.sourceEntityId!,original.sourceHandle!,item.sourceSnapshotId,page.sourceSha256,page.resultId,page.resultSha256??'',JSON.stringify(review)]);
  }
  const scope:BuildingWorkbookCell[][]=[['field','value'],['exportBoundary',labels.pageOnly],['recordMeaning',a.boundary],['quantitySource','annotation_specs'],['sourceSha256',page.sourceSha256],['drawingName',drawing.name],['offset',page.offset],['returnedFacts',page.items.length],['availableFactsMatchingFilter',page.total],['distinctSourceTextsInThisPage',new Set(page.items.map(item=>item.sourceSpecificationReview!.originalNativeRow.sourceEntityId)).size],['associationStatus','not_evaluated'],['parsedUnitsEstablishDrawingUnits','false'],['drawingBoqComplete','false'],['quantityEligible','false']];
  return{fileName:`cad-building-annotation_specs-page-${page.offset+1}.xlsx`,sheets:[{name:a.ledgerSheet,rows:ledger},{name:a.evidenceSheet,rows:sources},{name:labels.sheets[2]!,rows:scope}]};
}
function sourceOpeningWorkbook(page:BuildingPage,drawing:{name:string;fileId?:string;sourceScope:string;sourceResourceId?:string},metadata:Record<string,unknown>,labels:BuildingWorkbookLabels){
  const o=labels.openings,json=(value:unknown)=>JSON.stringify(value??null),sha=page.sourceSha256;
  const ledger:BuildingWorkbookCell[][]=[['pageRecord','sourceLabel','sourceLayer','containerName',o.candidateCount,o.placementCount,o.members,'sourceMemberHandlesJson',o.widthRaw,o.heightRaw,o.widthM,o.heightM,'widthExcelCandidate','heightExcelCandidate','widthPrecision','heightPrecision','classificationStatus','calculationStatus','quantityEligible','approvedQuantity','installationQuantity','sourceRowId','sourceHandle','methodVersion']];
  const sources:BuildingWorkbookCell[][]=[['pageRecord','sourceTable','sourceRowId','objectId','objectType','sourceHandlesJson','sourceSnapshotId','sourceSha256','scopeJson','rawMeasurementJson','sourceInstanceReviewJson','resultId','resultSha256']];
  for(const[index,item]of page.items.entries()){
    const review=item.openingReview,original=record(review?.originalNativeRow),at=page.offset+index+1;
    if(!review||review.schemaVersion!=='cad-source-opening-candidate-review.v1'||review.sourceSha256!==sha||review.sourceRowId!==item.id||review.sourceSnapshotId!==item.sourceSnapshotId||item.calculations.length||review.quantityEligible!==false)throw Error('Opening workbook evidence changed');
    const width=typeof item.raw.widthNormalizedM==='string'?item.raw.widthNormalizedM:null,height=typeof item.raw.heightNormalizedM==='string'?item.raw.heightNormalizedM:null;
    const wn=buildingExcelNumeric(width),hn=buildingExcelNumeric(height);
    ledger.push([at,item.label,item.layer??'',String(item.scope.containerName),String(item.raw.sourceCandidateCount),String(item.raw.sourcePlacementCount),item.handles.length,json(item.handles),typeof item.raw.widthRaw==='string'?item.raw.widthRaw:null,typeof item.raw.heightRaw==='string'?item.raw.heightRaw:null,width,height,wn.value,hn.value,wn.reason?labels[wn.reason]:'',hn.reason?labels[hn.reason]:'',String(buildingOpeningEvidence(item).classificationStatus??''),item.status,'false',null,null,item.sourceRowId,item.handles[0]??'',text(original.methodVersion)]);
    sources.push([at,'openings',item.sourceRowId,item.id,item.objectType??'',json(item.handles),item.sourceSnapshotId,sha,json(item.scope),json(item.raw),json(review),page.resultId,page.resultSha256??'']);
  }
  const scope:BuildingWorkbookCell[][]=[['field','value'],['exportBoundary',labels.pageOnly],['recordMeaning',o.boundary],['dimensionMeaning',o.dimensionMeaning],['inventoryBoundary',o.partial],['quantitySource','openings'],['quantitySourceLabel',o.title],['drawingName',drawing.name],['sourceScope',drawing.sourceScope],['sourceResourceId',drawing.sourceResourceId??''],['fileId',drawing.fileId??''],['sourceSha256',sha],['offset',page.offset],['returnedRecords',page.items.length],['availableRecordsMatchingFilter',page.total],['nextOffset',page.next],['pageSnapshotId',page.snapshot],['resultId',page.resultId],['resultSha256',page.resultSha256??''],['coverageJson',json(metadata.coverage)],['physicalObjectIdentityConfirmed','false'],['professionalObjectIdentityConfirmed','false'],['scopeAdditive','false'],['quantityEligible','false'],['drawingBoqComplete','false']];
  return {fileName:`cad-building-openings-page-${page.offset+1}.xlsx`,sheets:[{name:o.ledgerSheet,rows:ledger},{name:o.evidenceSheet,rows:sources},{name:labels.sheets[2]!,rows:scope}]};
}

function areaAssemblyScopeRows(review:BuildingPage['areaAssemblyReview']):BuildingWorkbookCell[][]{
  const complete=review?.outlineInventoryCompleteWithinDeclaredPolicy;
  return [['areaAssemblyReviewStatus',review?.status??'not_reported'],['areaAssemblyReviewScope',review?.scope??'not_reported'],['areaAssemblyInventoryComplete',typeof complete==='boolean'?String(complete):null],['areaAssemblyReasonCodesJson',JSON.stringify(review?.reasonCodes??null)],['areaAssemblyReviewJson',JSON.stringify(review??null)],['areaAssemblyReportedBudgetsJson',JSON.stringify(review?.nativeCoverage?.scopes.map(scope=>({containerName:scope.containerName,planeElevationRaw:scope.planeElevationRaw,...buildingAreaAssemblyBudget(scope)}))??null)],['roomInventoryComplete','false']];
}
/** Verify references before lossless cell continuations replace long source text. */
export function assertBuildingAreaAssemblyPageProofs(rows:BuildingWorkbookCell[][],review:BuildingPage['areaAssemblyReview']){
  const full=rows.filter(row=>row[0]==='areaAssemblyReviewJson'),snapshot=rows.find(row=>row[0]==='pageSnapshotId')?.[1];
  if(full.length!==1||full[0]![1]!==JSON.stringify(review??null))return exportError('changed');
  for(const row of rows.filter(row=>typeof row[0]==='string'&&row[0].startsWith('page:building:spaces:'))){
    let page:Record<string,unknown>;try{page=record(JSON.parse(String(row[1])));}catch{return exportError('changed');}
    const ref=record(record(record(page.metadata).coverage).areaAssemblyReview);
    if(!review){if(Object.keys(ref).length)return exportError('changed');continue;}
    const keys=['schemaVersion','scopeField','sourceSha256','nativeSnapshotId','unitMetadataSnapshotId','businessSnapshotId'];
    if(Object.keys(ref).length!==keys.length||keys.some(key=>!Object.hasOwn(ref,key))||ref.schemaVersion!=='cad-building-area-assembly-page-ref.v1'||ref.scopeField!=='areaAssemblyReviewJson'||ref.sourceSha256!==review.sourceSha256||ref.nativeSnapshotId!==review.nativeSnapshotId||ref.unitMetadataSnapshotId!==review.unitMetadataSnapshotId||ref.businessSnapshotId!==page.snapshot||ref.businessSnapshotId!==snapshot)return exportError('changed');
  }
}
export function buildingQuantityWorkbook({page,kind,drawing,selectedFrameId='',metadata={},labels,forFullExport=false,canonicalInstanceEvidence=false,wallCoverage}:{
  page:BuildingPage;kind:BuildingSource;drawing:{name:string;fileId?:string;sourceScope:string;sourceResourceId?:string;sourceSha256?:string};selectedFrameId?:string;
  metadata?:Record<string,unknown>;labels:BuildingWorkbookLabels;forFullExport?:boolean;canonicalInstanceEvidence?:boolean;wallCoverage?:BuildingWallCoverage;
}):{fileName:string;sheets:Array<{name:string;rows:BuildingWorkbookCell[][]}>}{
  const sha=page.sourceSha256;
  if(kind==='rules'||drawing.sourceScope!=='project_file'||!drawing.fileId||!/^[a-f0-9]{64}$/u.test(sha)||drawing.sourceSha256&&drawing.sourceSha256!==sha
    ||!page.snapshot||!page.resultId||!Number.isSafeInteger(page.offset)||page.offset<0||!Number.isSafeInteger(page.total)||page.total<page.offset+page.items.length||page.items.length>50
    ||page.next!==(page.offset+page.items.length<page.total?page.offset+page.items.length:null)||!page.items.length&&page.next!==null
    ||page.items.some(item=>item.sourceSha256!==sha||item.sourceTable!==kind||!item.sourceRowId||!item.sourceSnapshotId))throw Error('Building export source changed');
  const coverage=record(metadata.coverage);
  if(wallCoverage&&wallCoverage.sourceSha256!==sha)throw Error('Wall coverage export source changed');
  if((coverage.selectedSourceFrameId??'')!==selectedFrameId||coverage.sourceTable!==undefined&&coverage.sourceTable!==kind)throw Error('Building export selection changed');
  if(selectedFrameId&&(!['spec_segments','spaces'].includes(kind)||!/^cad-source-frame:[a-f0-9]{32}$/u.test(selectedFrameId)
    ||page.items.some(item=>item.scopeReview?.fullGeometryEstablished!==true||item.scopeReview.recognizedFrameProjectionComplete!==true||!Array.isArray(item.scopeReview.frameIds)||!item.scopeReview.frameIds.includes(selectedFrameId))))throw Error('Building export frame changed');
  if(kind==='inserts'||kind==='openings'||kind==='annotation_specs'){
    const workbook=kind==='inserts'?sourceInstanceWorkbook(page,drawing,metadata,labels,canonicalInstanceEvidence,forFullExport):kind==='annotation_specs'?sourceSpecificationWorkbook(page,drawing,labels):sourceOpeningWorkbook(page,drawing,metadata,labels);
    if(!forFullExport&&(workbook.sheets.some(sheet=>sheet.rows.some(row=>row.some(cell=>typeof cell==='string'&&cell.length>32767)))||JSON.stringify(workbook).length>2_000_000))throw Error('Building workbook exceeds the existing export budget');
    return workbook;
  }
  const json=(value:unknown)=>JSON.stringify(value??null),kindLabel=labels.kinds[kind];
  const calculations:BuildingWorkbookCell[][]=[[...labels.headers.slice(0,5),...labels.inputHeaders,...labels.headers.slice(5,11),...labels.headers.slice(13),'ruleId','missingFieldsJson','issueCodes',...(kind==='walls'?labels.wall.headers:[])]];
  const sources:BuildingWorkbookCell[][]=[['pageRecord','sourceTable','sourceRowId','objectId','objectType','targetEntityId','targetHandle','sourceHandlesJson','sourceSnapshotId','sourceSha256','sourceLayer','uniqueSourceFrameId','selectedFrameId','scopeJson','rawMeasurementJson','nativeScopeJson','nativeIntervalJson','intervalReviewJson','areaReviewJson','networkReviewJson','scopeReviewJson','calculationStatus','quantityEligible','calculationsJson']];
  page.items.forEach((item,index)=>{
    const siteLabel=kind==='spaces'?buildingSiteBoundaryLabel(labels.siteBoundary,record(item.areaReview?.siteBoundaryReview).role):undefined;
    const specification=item.specification,reference=specification?.primary
      ?`${specification.kind==='diameter_external'?'De ':specification.kind==='diameter_nominal'?'DN ':''}${buildingDisplayDecimal(specification.primary)}${specification.secondary?`×${buildingDisplayDecimal(specification.secondary)}`:''}${specification.kind.startsWith('diameter_')?'':specification.unit?` ${specification.unit}`:''}`
      :kind==='walls'?`${labels.wall.pair} ${page.offset+index+1} · ${item.layer??''} · ${String(item.scope.containerName??'')}`:`${kind==='spaces'?(siteLabel??labels.region):labels.path} ${page.offset+index+1}${item.label?` · ${labels.nearbyText}: ${item.label}`:''}`;
    const review=item.intervalReview,notes:string[]=[];
    if(review?.duplicateSourceRow)notes.push(labels.sourceDuplicates);
    if(review&&review.status!=='selection_only')notes.push(labels.intervalStatuses[review.status]);
    for(const calc of item.calculations.length?item.calculations:[null]){
      const numeric=buildingExcelNumeric(calc?.candidateQuantity??null),reviewNotes=[...notes];
      if(calc?.issues.some(issue=>issue.code==='nonzero_result_below_reporting_precision'))reviewNotes.push(labels.precisionReview);
      if(numeric.reason)reviewNotes.push(labels[numeric.reason]);
      const status=calc?.status??item.status;
      const input=(key:string):[string|null,string]=>{const fact=record(calc?.inputs[key]);return [fact.value===undefined||fact.value===null?null:typeof fact.value==='string'?fact.value:json(fact.value),text(fact.unit)];};
      const length=input(calc?.inputs.pathLength!==undefined?'pathLength':'centerlineLength'),width=input('width'),height=input('height'),rise=input('rise'),area=input(calc?.inputs.netArea!==undefined?'netArea':'grossArea');
      const inputNames:Record<string,string>={pathLength:labels.inputHeaders[0]!,centerlineLength:labels.inputHeaders[0]!,width:labels.inputHeaders[2]!,height:labels.inputHeaders[4]!,rise:labels.inputHeaders[6]!,netArea:labels.inputHeaders[8]!,grossArea:labels.inputHeaders[8]!};
      const inputSummary=Object.keys(calc?.inputs??{}).map(key=>{const [value,unit]=input(key);return `${inputNames[key]??key}: ${value??'—'}${unit?` ${unit}`:''}`;}).join(' · ');
      const recordStatus=review&&(review.duplicateSourceRow||review.repeatedSameSpecification||review.conflictingSpecifications||review.status==='blocked_target')?'needs_review':item.status;
      calculations.push([page.offset+index+1,kindLabel,reference,item.layer??'',calc?.label??labels.noCalculation,...length,...width,...height,...rise,...area,
        text(item.raw.pathLength)||null,text(item.raw.area)||null,inputSummary,labels.statuses[recordStatus as keyof typeof labels.statuses]??recordStatus,item.status,
        calc?.candidateQuantity??null,numeric.value,calc?.unit??'',labels.statuses[status as keyof typeof labels.statuses]??status,[...new Set(reviewNotes)].join(' · '),calc?.formula??'',item.sourceRowId,item.id,item.targetHandle??'',page.resultId,
        calc?.ruleId??'',json(calc?.missingFields??[]),(calc?.issues??[]).map(issue=>text(issue.code)||text(issue.message)).join(' · '),
        ...(kind==='walls'?(()=>{const spacing=typeof item.raw.spacingM==='string'?item.raw.spacingM:null,numeric=buildingExcelNumeric(spacing);return[text(item.raw.thickness)||null,spacing,numeric.value,String(item.scope.containerName??''),text(record(item.raw.wallReview).methodVersion),numeric.reason?labels[numeric.reason]:labels.wall.boundary];})():[])]);
    }
    sources.push([page.offset+index+1,item.sourceTable,item.sourceRowId,item.id,item.objectType??'',item.targetEntityId??'',item.targetHandle??'',json(item.handles),item.sourceSnapshotId,sha,item.layer??'',item.sourceFrameId??'',selectedFrameId,
      json(item.scope),json(item.raw),json(item.nativeScope),json(item.nativeInterval),json(item.intervalReview),json(item.areaReview),json(item.networkReview),json(item.scopeReview),item.status,'false',json(item.calculations)]);
  });
  const scope:BuildingWorkbookCell[][]=[['field','value'],['exportBoundary',labels.pageOnly],['recordMeaning',labels.rowMeaning],['quantitySource',kind],['quantitySourceLabel',kindLabel],['drawingName',drawing.name],['sourceScope',drawing.sourceScope],['sourceResourceId',drawing.sourceResourceId??''],['fileId',drawing.fileId],['sourceSha256',sha],
    ['selectedFrameId',selectedFrameId],['offset',page.offset],['firstRecord',page.items.length?page.offset+1:0],['lastRecord',page.offset+page.items.length],['returnedRecords',page.items.length],['availableRecordsMatchingFilter',page.total],['nextOffset',page.next],['pageSnapshotId',page.snapshot],['resultId',page.resultId],['resultSha256',page.resultSha256??''],
    ['projectionVersion',text(metadata.projectionVersion)],['ruleVersion',text(metadata.ruleVersion)],['ruleCatalogSha256',text(metadata.ruleCatalogSha256)],['coverageJson',json(metadata.coverage)],...(kind==='spaces'?areaAssemblyScopeRows(page.areaAssemblyReview):[]),['calculationRows',calculations.length-1],['scopeAdditive','false'],['quantityEligible','false'],['drawingBoqComplete','false']];
  const workbook={fileName:`cad-building-${kind}-page-${page.offset+1}.xlsx`,sheets:[{name:labels.sheets[0]!,rows:calculations},{name:labels.sheets[1]!,rows:sources},{name:labels.sheets[2]!,rows:scope}]};
  if(kind==='walls'&&!forFullExport){const current=wallCoverage??unknownBuildingWallCoverage(sha);workbook.sheets.unshift({name:labels.wallCoverage.summarySheet,rows:[['field','value'],...buildingWallCoverageRows(current,labels.wallCoverage),['sourceSha256',sha],['coverageResultId',current.resultId??''],['coverageResultSha256',current.resultSha256??''],['coverageSnapshotId',current.snapshotId??'']]});}
  if(!forFullExport&&(workbook.sheets.some(sheet=>sheet.rows.some(row=>row.some(cell=>typeof cell==='string'&&cell.length>32767||typeof cell==='number'&&!Number.isFinite(cell))))||JSON.stringify(workbook).length>2_000_000))throw Error('Building workbook exceeds the existing export budget');
  return workbook;
}

type BuildingExportDrawing={name:string;fileId?:string;sourceScope:string;sourceResourceId?:string;sourceSha256?:string};
type BuildingExportSheet={name:string;rows:BuildingWorkbookCell[][]};
export class BuildingExportError extends Error{constructor(readonly reason:'changed'|'duplicate'|'capacity'|'failed'){super('Building export '+reason);}}
const exportError=(reason:BuildingExportError['reason']):never=>{throw new BuildingExportError(reason);};
const nativeExportTables=['spec_segments','spec_networks','spaces','walls','openings','opening_types','annotation_specs','quantity_coverage','texts','dimensions'] as const;
const exportFamilies=[...nativeExportTables,'quantity_primitives','source_frames'] as const;
const fullExportBudget={pages:2000,cells:1_000_000,json:32_000_000,sheets:32,sheetRows:50_000};
/** One action, sequential source-bound reads. No saved tasks, inferred quantities or index creation. */
export async function collectBuildingQuantityWorkbook({kind,drawing,sourceSha256,selectedFrameId='',evidenceScope='whole_source',labels,run,assertCurrent,onProgress}:{
  kind:BuildingSource;drawing:BuildingExportDrawing;sourceSha256:string;selectedFrameId?:string;evidenceScope?:'category'|'whole_source';labels:BuildingWorkbookLabels;
  run:(input:Record<string,unknown>)=>Promise<unknown>;assertCurrent:()=>void;onProgress?:(pages:number)=>void;
}):Promise<{fileName:string;exportProfile:'cad_building_full';sheets:BuildingExportSheet[]}>{
  if(kind==='rules'||!['category','whole_source'].includes(evidenceScope)||evidenceScope==='category'&&!['inserts','spaces','annotation_specs'].includes(kind))return exportError('changed');
  const category=evidenceScope==='category';
  const sheets:BuildingExportSheet[]=[],scope:BuildingWorkbookCell[][]=[['field','value']],pageProofs:BuildingWorkbookCell[][]=[],seenResults=new Set<string>();
  const instanceAttributes:BuildingWorkbookCell[][]=[],instances=new Map<string,Record<string,unknown>>(),rawInserts=new Map<string,Record<string,string>>(),rawPlacedEntities=new Map<string,Record<string,string>>();
  const spaceItems=new Map<string,BuildingItem>(),rawSpaceIds=new Set<string>();let unitsProof:BuildingPage['sourceUnitReview'];
  const specificationTexts=new Set<string>();let categoryCoverage:Record<string,unknown>|undefined;
  const sharedRows:BuildingWorkbookCell[][]=[],shared=new Map<string,string>(),omissions=new Map<string,{cells:number;items:number}>();
  let pageReads=0,estimatedChars=0,cells=0,totalRecords=0,unknownUnits=0,reviewRecords=0,blockedRecords=0;
  let wallCoverage=unknownBuildingWallCoverage(sourceSha256);
  const budget=(rows:BuildingWorkbookCell[][])=>{cells+=rows.reduce((sum,row)=>sum+row.length,0);estimatedChars+=JSON.stringify(rows).length;if(cells>fullExportBudget.cells||estimatedChars>fullExportBudget.json)exportError('capacity');};
  const share=(value:unknown)=>{const serialized=JSON.stringify(value);let key=shared.get(serialized);if(!key){key='sharedEvidence:'+String(shared.size+1);shared.set(serialized,key);const row:BuildingWorkbookCell[][]=[[key,serialized]];sharedRows.push(...row);budget(row);}return {seeExportScope:key};};
  const omit=(field:string,items:number)=>{const old=omissions.get(field)??{cells:0,items:0};old.cells++;old.items+=items;omissions.set(field,old);};
  // Geometry arrays are available in the immutable tool result, not needed to read the takeoff.
  // Repeated policies remain exact once in the scope sheet rather than once per source row.
  const compactCell=(value:BuildingWorkbookCell,field:string):BuildingWorkbookCell=>{
    // Placement/attribute source evidence is exact. Long cells use the existing lossless continuation sheet.
    if(field==='sourceSpecificationReviewJson'||(kind==='inserts'||kind==='openings')&&['rawMeasurementJson','scopeJson','sourceInstanceReviewJson','attributesJson','attributeEvidenceJson','sourceGroupsJson','sourceGeometryJson','rawTransformJson','unitEvidenceJson','sourceSnapshotsJson','geometryJson'].includes(field))return value;
    if(typeof value!=='string'||!field.endsWith('Json'))return value;
    let parsed:unknown;try{parsed=JSON.parse(value);}catch{return value;}
    const visit=(node:unknown,path:string):unknown=>{
      if(Array.isArray(node))return node.map(item=>visit(item,path));if(!node||typeof node!=='object')return node;
      const result:Record<string,unknown>={};
      for(const[key,child]of Object.entries(node)){
        const at=path+'.'+key;
        if(['outerPoints','holePoints','sampledPoints','curvePoints','containedCandidateIds','containingCandidateIds','labelSourceOrdinals'].includes(key)&&Array.isArray(child)){omit(at,child.length);result[key+'OmittedCount']=child.length;continue;}
        if(path===field&&['scopeReviewJson','areaReviewJson'].includes(field)&&['sourceSha256','drawingId','sourceRowId','sourceSnapshotId','sourceHandle','sourceOrdinal','targetEntityId'].includes(key)){omit(at,1);continue;}
        const next=visit(child,at);
        result[key]=['assemblyCoverage','normalization','areaCandidateReview','sourceFrameRolePolicy'].includes(key)&&JSON.stringify(next).length>80?share(next):next;
      }
      return result;
    };
    const compact=visit(parsed,field);return JSON.stringify(field==='scopeReviewJson'?share(compact):compact);
  };
  const query=async(input:Record<string,unknown>)=>{assertCurrent();if(++pageReads>fullExportBudget.pages)exportError('capacity');let value:unknown;try{value=await run(input);}catch{assertCurrent();return exportError('failed');}assertCurrent();onProgress?.(pageReads);return value;};
  const resultIdentity=(page:{resultId:string;resultSha256?:string})=>{if(!/^[a-f0-9]{64}$/u.test(page.resultSha256??''))exportError('changed');if(seenResults.has(page.resultId))exportError('duplicate');seenResults.add(page.resultId);};
  const proof=(table:string,offset:number,resultId:string,resultSha256:string,snapshot:string,total:number,metadata:unknown)=>{const rows:BuildingWorkbookCell[][]=[[`page:${table}:${offset}`,JSON.stringify({offset,total,resultId,resultSha256,snapshot,metadata})]];pageProofs.push(...rows);budget(rows);};
  const metadataOf=(value:unknown)=>{const raw=unwrapToolResponse(value).result;return{projectionVersion:raw.projectionVersion,ruleVersion:raw.ruleVersion,ruleCatalogSha256:raw.ruleCatalogSha256,coverage:raw.coverage};};
  const stableMetadata=(value:Record<string,unknown>)=>JSON.stringify([value.projectionVersion,value.ruleVersion,value.ruleCatalogSha256,record(value.coverage).sourceTable,record(value.coverage).selectedSourceFrameId??null]);
  const semanticResult=(raw:Record<string,unknown>)=>{const d=record(raw.drawing);return JSON.stringify({kind:raw.kind,schema:raw.schema,operation:raw.operation,table:raw.table,sourceTable:raw.sourceTable,sourceSha256:raw.sourceSha256,
    drawing:{fileId:d.fileId,sourceScope:d.sourceScope,sourceResourceId:d.sourceResourceId,sourceSha256:d.sourceSha256},page:raw.page,rows:raw.rows,filters:raw.filters,
    projectionVersion:raw.projectionVersion,ruleVersion:raw.ruleVersion,ruleCatalogSha256:raw.ruleCatalogSha256,coverage:raw.coverage});};
  let offset=0,snapshot:string|undefined,total:number|undefined,method='',firstResponse='',areaAssemblyIdentity:string|undefined,areaAssemblyReview:BuildingPage['areaAssemblyReview'];
  const seenItems=new Map<string,{duplicate:boolean;identity:string}>();
  for(;;){
    const response=await query(buildingQuantityRequest(drawing,sourceSha256,kind,offset,snapshot,selectedFrameId||undefined));
    let page:BuildingPage;try{page=buildingQuantityPage(response,sourceSha256,kind,offset,snapshot,drawing);}catch{return exportError('changed');}
    resultIdentity(page);const metadata=metadataOf(response),currentMethod=stableMetadata(metadata);
    if(total===undefined){total=page.total;snapshot=page.snapshot;method=currentMethod;firstResponse=semanticResult(unwrapToolResponse(response).result);}
    if(page.total!==total||currentMethod!==method)return exportError('changed');
    if(kind==='spaces'){const identity=JSON.stringify(page.areaAssemblyReview??null);if(areaAssemblyIdentity!==undefined&&identity!==areaAssemblyIdentity)return exportError('changed');if(areaAssemblyIdentity===undefined)areaAssemblyReview=page.areaAssemblyReview;areaAssemblyIdentity=identity;}
    if(category&&kind==='spaces'||kind==='annotation_specs'){if(!page.sourceUnitReview)return exportError('changed');if(unitsProof&&JSON.stringify(unitsProof)!==JSON.stringify(page.sourceUnitReview))return exportError('changed');unitsProof=page.sourceUnitReview;}
    for(const item of page.items){
      const duplicate=item.intervalReview?.duplicateSourceRow===true||item.networkReview?.duplicateSourceRow===true;
      const identity=JSON.stringify([item.sourceRowId,item.sourceSnapshotId,item.scope,item.raw,item.specification]),previous=seenItems.get(item.id);
      if(previous&&(!duplicate||!previous.duplicate||previous.identity!==identity))return exportError('duplicate');
      seenItems.set(item.id,{duplicate,identity});unknownUnits+=Number(item.unitUnknown);reviewRecords+=Number(item.status!=='calculated'||duplicate);blockedRecords+=Number(item.intervalReview?.status==='blocked_target');
      if(kind==='inserts'){if(!item.sourceInstanceReview)return exportError('changed');instances.set(item.id,item.sourceInstanceReview);}
      if(category&&kind==='spaces')spaceItems.set(item.sourceRowId,item);
      if(kind==='annotation_specs'){if(!item.sourceSpecificationReview)return exportError('changed');specificationTexts.add(item.sourceSpecificationReview.originalNativeRow.sourceEntityId!);}
    }
    const book=buildingQuantityWorkbook({page,kind,drawing,selectedFrameId,metadata,labels,forFullExport:true,canonicalInstanceEvidence:category});
    if(!sheets.length){sheets.push({name:book.sheets[0]!.name,rows:[[...book.sheets[0]!.rows[0]!,'pageOffset','pageSnapshotId','resultSha256']]},{name:book.sheets[1]!.name,rows:[[...book.sheets[1]!.rows[0]!,'pageOffset','pageSnapshotId','resultSha256']]});budget(sheets.flatMap(sheet=>sheet.rows));}
    for(let index=0;index<2;index++){const header=book.sheets[index]!.rows[0]!,rows=book.sheets[index]!.rows.slice(1).map(row=>[...row.map((cell,column)=>compactCell(cell,String(header[column]))),page.offset,page.snapshot,page.resultSha256!] as BuildingWorkbookCell[]);sheets[index]!.rows.push(...rows);budget(rows);}
    if(kind==='inserts'){
      if(!instanceAttributes.length){instanceAttributes.push([...book.sheets[3]!.rows[0]!,'pageOffset','pageSnapshotId','resultSha256']);budget(instanceAttributes);}
      const rows=book.sheets[3]!.rows.slice(1).map(row=>[...row,page.offset,page.snapshot,page.resultSha256!] as BuildingWorkbookCell[]);instanceAttributes.push(...rows);budget(rows);
    }
    // The API business snapshot binds the complete coverage. Keep its exact native
    // proof once in the scope sheet, rather than copying it into every page proof.
    const proofMetadata=kind==='spaces'&&page.areaAssemblyReview?{...metadata,coverage:{...record(metadata.coverage),areaAssemblyReview:{schemaVersion:'cad-building-area-assembly-page-ref.v1',scopeField:'areaAssemblyReviewJson',sourceSha256,nativeSnapshotId:page.areaAssemblyReview.nativeSnapshotId,unitMetadataSnapshotId:page.areaAssemblyReview.unitMetadataSnapshotId,businessSnapshotId:page.snapshot}}}:metadata;
    proof('building:'+kind,offset,page.resultId,page.resultSha256!,page.snapshot,page.total,proofMetadata);totalRecords+=page.items.length;
    if(page.next===null){if(totalRecords!==total)return exportError('changed');break;}offset=page.next;
  }
  scope.push(['exportBoundary',category?(kind==='spaces'?labels.spaceCategoryScope:kind==='annotation_specs'?labels.annotations.categoryScope:labels.categoryScope):labels.fullScope],['recordMeaning',kind==='openings'?labels.openings.boundary:kind==='inserts'?labels.instances.boundary:kind==='annotation_specs'?labels.annotations.boundary:labels.rowMeaning],['quantitySource',kind],['drawingName',drawing.name],['sourceScope',drawing.sourceScope],['sourceResourceId',drawing.sourceResourceId??''],['fileId',drawing.fileId??''],['sourceSha256',sourceSha256],['selectedFrameId',selectedFrameId],['filterJson',JSON.stringify({quantitySource:kind,...(selectedFrameId?{sourceFrameId:selectedFrameId}:{})})],['returnedRecords',totalRecords],['availableRecordsMatchingFilter',total!],['terminalVerified','true'],['pageSnapshotId',snapshot!],['projectionAndRuleIdentity',method],['unknownUnitRecords',unknownUnits],['needsReviewRecords',reviewRecords],['blockedRecords',blockedRecords],['scopeAdditive','false'],['quantityEligible','false'],['drawingBoqComplete','false'],['unrecognizedGeometry',labels.coverageOnly],['sourceFactsScope',category?(kind==='spaces'?labels.spaceCategoryFactsScope:kind==='annotation_specs'?labels.annotations.categoryEvidenceScope:labels.categoryFactsScope):labels.rawWhole]);
  if(kind==='openings')scope.push(['openingInventoryBoundary',labels.openings.partial],['dimensionMeaning',labels.openings.dimensionMeaning],['professionalObjectIdentityConfirmed','false'],['approvedQuantity',null],['installationQuantity',null]);
  if(kind==='inserts'){sheets.push({name:labels.instances.attributesSheet,rows:instanceAttributes});scope.push(['physicalIdentityReview',labels.instances.partial],['declaredArraysExpanded','false'],['nestedDefinitionsExpanded','false'],['dimensionsInferredFromName','false']);}
  const inventory=new Map<string,{status:string;returned:number|null;total:number|null;scope:string;snapshot:string}>();
  const annotationSources=new Set<string>(),annotationKinds:Record<string,number>={};let annotationIdentityComplete=true;
  inventory.set('building:'+kind,{status:'exported',returned:totalRecords,total:total!,scope:selectedFrameId?'selected_frame':'source_table',snapshot:snapshot!});
  for(const table of category?(kind==='spaces'?['spaces','drawings','quantity_coverage','layouts']:kind==='annotation_specs'?['drawings','quantity_coverage','layouts']:['quantity_coverage','layouts']):kind==='inserts'?[...nativeExportTables,'inserts','entities','layouts']:kind==='annotation_specs'?[...nativeExportTables.filter(table=>table!=='annotation_specs'),'drawings','layouts']:nativeExportTables){
    let rawOffset=0,rawSnapshot:string|undefined,rawTotal:number|undefined,fields:string[]|undefined,firstRaw='',readRows=0;
    const rawRows:BuildingWorkbookCell[][]=[],seen=new Set<string>();
    const nativeFilters:Record<string,string>=table==='entities'?{entityType:'INSERT',containerType:'layout'}:category&&table==='spaces'&&selectedFrameId?{enclosingFrameId:selectedFrameId}:{};
    const unitFields=['drawingId','sha256','unitsCode','nativeInsUnits','unitSource','inferredScaleToMeters','declaredScaleToMeters','unitConflictDetected','unitConflictReason'];
    const request=(at:number)=>({operation:'query_evidence',sourceScope:'project_file',fileId:drawing.fileId,expectedSourceSha256:sourceSha256,table,previewFirst:false,limit:200,offset:at,...(Object.keys(nativeFilters).length?{filters:nativeFilters}:{}),...((category||kind==='annotation_specs')&&table==='drawings'?{fieldNames:unitFields}:{}),...(rawSnapshot?{expectedSnapshotId:rawSnapshot}:{})});
    const parse=(value:unknown,at:number)=>{
      const response=unwrapToolResponse(value),raw=response.result,page=record(raw.page),source=record(raw.drawing),rows=raw.rows;
      if(raw.kind!=='agent_cad'||raw.operation!=='query_evidence'||raw.table!==table||source.sourceSha256!==sourceSha256||source.fileId!==drawing.fileId||source.sourceScope!==drawing.sourceScope||drawing.sourceResourceId!==undefined&&source.sourceResourceId!==drawing.sourceResourceId
        ||page.sourceSha256!==sourceSha256||page.offset!==at||!text(page.snapshotId)||rawSnapshot&&page.snapshotId!==rawSnapshot||!Number.isSafeInteger(page.totalRows)||Number(page.totalRows)<at||!Array.isArray(rows)||rows.length>200||page.returnedRows!==rows.length||at+rows.length>Number(page.totalRows)||!rows.length&&at<Number(page.totalRows)||page.nextOffset!==(at+rows.length<Number(page.totalRows)?at+rows.length:null)
        ||Object.keys(record(raw.filters)).length!==Object.keys(nativeFilters).length||Object.entries(nativeFilters).some(([key,value])=>record(raw.filters)[key]!==value))return exportError('changed');
      const records=rows.map(value=>{const row=record(value);if(!Object.keys(row).length||Object.values(row).some(cell=>typeof cell!=='string')||row.drawingId!==undefined&&row.drawingId!=='cad-drawing:'+sourceSha256.slice(0,32))return exportError('changed');return row as Record<string,string>;});
      return {response,raw,page,records};
    };
    for(;;){
      const result=parse(await query(request(rawOffset)),rawOffset);resultIdentity({resultId:result.response.resultId,resultSha256:result.response.sha256});
      if(table==='quantity_coverage'&&rawOffset===0){try{wallCoverage=readBuildingWallCoverage({resultId:result.response.resultId,sha256:result.response.sha256,result:result.raw},drawing,sourceSha256);}catch{return exportError('changed');}}
      if((category||kind==='annotation_specs')&&table==='quantity_coverage'&&rawOffset===0&&result.records.length===1){try{categoryCoverage=record(JSON.parse(result.records[0]!.evidenceJson!));}catch{return exportError('changed');}}
      if(rawTotal===undefined){rawTotal=Number(result.page.totalRows);rawSnapshot=text(result.page.snapshotId);firstRaw=semanticResult(result.raw);}
      if(result.page.totalRows!==rawTotal)return exportError('changed');
      for(const row of result.records){
        if(category&&kind==='spaces'&&table==='spaces'){
          const item=spaceItems.get(row.spaceId!),review=record(item?.areaReview);let evidence:Record<string,unknown>;try{evidence=record(JSON.parse(row.identityEvidenceJson!));}catch{return exportError('changed');}const boundary=record(evidence.boundaryEvidence);
          if(!item||rawSpaceIds.has(row.spaceId!)||evidence.sourceSha256!==sourceSha256||item.raw.area!==row.areaRaw||review.nativeAreaRaw!==row.areaRaw||review.normalizedM2!==(row.areaNormalizedM2||null)||review.unitSource!==row.unitSource||review.areaMethod!==boundary.areaMethod||!Array.isArray(boundary.holePoints)||review.holeCount!==boundary.holePoints.length||review.sourceHolesAlreadyDeducted!==(boundary.holePoints.length>0)||review.secondDeductionAllowed!==false)return exportError('changed');
          if(selectedFrameId){let nativeReview:Record<string,unknown>;try{nativeReview=record(JSON.parse(row.scopeReviewJson!));}catch{return exportError('changed');}if(nativeReview.fullGeometryEstablished!==true||nativeReview.recognizedFrameProjectionComplete!==true||!Array.isArray(nativeReview.frameIds)||!nativeReview.frameIds.includes(selectedFrameId))return exportError('changed');}rawSpaceIds.add(row.spaceId!);
        }
        if((category||kind==='annotation_specs')&&table==='drawings'&&(!unitsProof||row.drawingId!==`cad-drawing:${sourceSha256.slice(0,32)}`||row.sha256!==sourceSha256||unitsProof.unitsCode!==(row.unitsCode||null)||unitsProof.nativeInsUnits!==(row.nativeInsUnits||null)||unitsProof.unitSource!==row.unitSource||unitsProof.scaleToMeters!==(row.inferredScaleToMeters||null)||unitsProof.unitConflictDetected!==(row.unitConflictDetected==='true')))return exportError('changed');
        if(table==='layouts'&&(row.drawingId!==`cad-drawing:${sourceSha256.slice(0,32)}`||row.drawingSourceSha256!==sourceSha256||!row.layoutId||!Object.hasOwn(row,'layoutName')||!Object.hasOwn(row,'evidenceJson')))return exportError('changed');
        if(table==='inserts'||table==='entities'){
          if(row.drawingId!==`cad-drawing:${sourceSha256.slice(0,32)}`||!/^cad-entity:[a-f0-9]{32}$/u.test(row.entityId??'')||table==='entities'&&(row.entityType!=='INSERT'||row.containerType!=='layout'))return exportError('changed');
          const selected=table==='inserts'?rawInserts:rawPlacedEntities;if(selected.has(row.entityId!))return exportError('duplicate');selected.set(row.entityId!,row);
        }
        if(table==='annotation_specs'){if(row.sourceEntityId)annotationSources.add(row.sourceEntityId);else annotationIdentityComplete=false;const name=row.specKind||'unspecified';annotationKinds[name]=(annotationKinds[name]??0)+1;}
        const keys=Object.keys(row).sort();if(!fields){fields=keys;rawRows.push(['sourceRecord',...fields,'sourceSha256','pageOffset','pageSnapshotId','resultId','resultSha256','scope']);budget(rawRows);}if(JSON.stringify(keys)!==JSON.stringify(fields))return exportError('changed');
        const idKey=['segmentId','networkId','spaceId','wallId','openingId','openingTypeId','annotationSpecId','specId','coverageId',...(table==='inserts'||table==='entities'?['entityId']:[]),...(table==='layouts'?['layoutId']:[]),'id'].find(key=>row[key]);
        if(idKey){const id=idKey+':'+row[idKey];if(seen.has(id))return exportError('duplicate');seen.add(id);}
        const recordRow:BuildingWorkbookCell[]=[readRows+1,...fields.map(key=>category&&table==='spaces'||table==='layouts'&&key==='evidenceJson'?row[key]!:compactCell(row[key]!,key)),sourceSha256,rawOffset,rawSnapshot!,result.response.resultId,result.response.sha256!,category&&table==='spaces'?labels.spaceCategoryRawScope:labels.rawWhole];rawRows.push(recordRow);budget([recordRow]);readRows++;
      }
      proof('native:'+table,rawOffset,result.response.resultId,result.response.sha256!,rawSnapshot!,rawTotal!,{evidence:result.raw.evidence,resultWindow:result.raw.resultWindow,querySummary:result.raw.querySummary,decisionBoundary:result.raw.decisionBoundary});
      if(result.page.nextOffset===null){if(readRows!==rawTotal)return exportError('changed');break;}rawOffset=Number(result.page.nextOffset);
    }
    const final=parse(await query(request(0)),0);if(semanticResult(final.raw)!==firstRaw)return exportError('changed');
    if(!rawRows.length)rawRows.push(['sourceRecord','sourceSha256','scope']);
    if((category||kind==='annotation_specs')&&table==='drawings'&&rawTotal!==1)return exportError('changed');
    sheets.push({name:table==='entities'?labels.instances.rawPlacedSheet:labels.rawPrefix+' '+table,rows:rawRows});inventory.set(table,{status:'exported',returned:readRows,total:rawTotal!,scope:category&&table==='spaces'?'same_native_selector_as_business_spaces':table==='entities'?'top_level_layout_insert_entities':'whole_source_native_facts',snapshot:rawSnapshot!});
  }
  if(kind==='inserts'&&instances.size!==totalRecords)return exportError('changed');
  if(kind==='inserts'&&!category){
    if(rawPlacedEntities.size!==instances.size)return exportError('changed');
    const sameJson=(raw:string|undefined,expected:unknown)=>{try{return JSON.stringify(JSON.parse(raw??''))===JSON.stringify(expected);}catch{return false;}};
    for(const[id,review]of instances){
      const inserted=rawInserts.get(id),entity=rawPlacedEntities.get(id),identity=record(review.identity),transform=record(review.rawTransform);
      if(!inserted||!entity||['drawingId','entityId','handle','containerName','layer'].some(key=>inserted[key]!==identity[key]||entity[key]!==identity[key])||entity.ownerHandle!==identity.ownerHandle
        ||inserted.blockName!==review.sourceName||Object.entries(transform).some(([key,value])=>inserted[key]!==value)||entity.geometryJson!==review.sourceGeometryJson
        ||!sameJson(inserted.attributesJson,review.attributes)||!sameJson(inserted.attributeEvidenceJson,review.attributeEvidence)||!sameJson(inserted.sourceGroupsJson,review.sourceGroups))return exportError('changed');
    }
    scope.push(['placedSourceReferences',instances.size],['allNativeInsertRows',rawInserts.size],['matchingLayoutInsertEntities',rawPlacedEntities.size],['otherContextInsertRows',rawInserts.size-instances.size],['otherContextRowsArePlaced','false'],['sourceNamedRecords',[...instances.values()].filter(value=>value.nameStatus==='source_named').length],['anonymousUnresolvedRecords',[...instances.values()].filter(value=>value.nameStatus==='anonymous_unresolved').length],['unnamedUnresolvedRecords',[...instances.values()].filter(value=>value.nameStatus==='unnamed_unresolved').length],['rawSnapshotPolicy','Each field selection has its own source-bound snapshot; business and raw rows are joined by exact identity and source fields, not by equating different query snapshots.']);
  }
  if(category&&kind==='inserts'){
    const layoutCounts=new Map<string,number>();for(const review of instances.values()){const identity=record(review.identity),name=text(identity.containerName);if(identity.containerType!=='layout'||!name)return exportError('changed');layoutCounts.set(name,(layoutCounts.get(name)??0)+1);}
    scope.push(['exportEvidenceMode','category'],['placedSourceReferences',instances.size],['sourceLayoutReferenceCountsJson',JSON.stringify(Object.fromEntries(layoutCounts))],['sourceReferenceCountMeaning','Source INSERT references partitioned by their native layout; array placements, nested definitions and installed components are not added.'],['canonicalInstanceEvidence','One complete sourceInstanceReviewJson per instance, including original geometry, transforms, attributes, owner, units and source snapshots. Readable attribute rows are an index into that same evidence.'],['otherSourceFamiliesRequested','false']);
    for(const table of ['inserts','entities'])inventory.set(table,{status:'embedded_in_source_review',returned:totalRecords,total:total!,scope:'matching_source_layout_insert_references_not_all_native_rows',snapshot:snapshot!});
  }
  if(category&&kind==='spaces'){if(spaceItems.size!==totalRecords||rawSpaceIds.size!==spaceItems.size)return exportError('changed');scope.push(['exportEvidenceMode','category'],['sourceSpaceIdsAndRawRowsMatch','true'],['nativeBoundaryCoordinatesPreserved','true'],['holeDeductionPolicy','Native net boundary area is retained. Holes already deducted by the source boundary are not deducted a second time. Zero source holes does not establish room/opening ownership.'],['otherSourceFamiliesRequested','false']);}
  if(kind==='annotation_specs'){inventory.set('annotation_specs',{status:'embedded_in_source_review',returned:totalRecords,total:total!,scope:'complete_source_specification_facts_not_components',snapshot:snapshot!});scope.push(['exportEvidenceMode',evidenceScope],['sourceSpecificationFactRows',totalRecords],['distinctSourceTextRows',specificationTexts.size],['associationStatus','not_evaluated'],['nativeAnnotationRowsPreservedOnce','true'],['parsedSpecificationUnitsEstablishDrawingUnits','false']);}
  if(unitsProof)scope.push(['sourceUnitReviewJson',JSON.stringify(unitsProof)],['engineeringScaleVerified','false'],['sourceUnitNotice',kind==='annotation_specs'?labels.annotations.unitIndependent:unitsProof.scaleToMeters===null?labels.unitReview.unknown:unitsProof.unitSource==='insunits'&&unitsProof.nativeInsUnits==='1'?labels.unitReview.inches:labels.unitReview.unverified]);
  if(kind==='spaces')scope.push(...areaAssemblyScopeRows(areaAssemblyReview),['areaAssemblyPageProofPolicy','Each page references the one unchanged areaAssemblyReviewJson by source/native/unit and coverage-bound business snapshot. Full metadata is still checked on every page and at the final head.']);
  if(categoryCoverage)scope.push(['nativeQuantityExpansionStatus',typeof categoryCoverage.quantityExpansionStatus==='string'?categoryCoverage.quantityExpansionStatus:'unknown'],['nativeQuantityExpansionComplete',typeof categoryCoverage.quantityExpansionComplete==='boolean'?String(categoryCoverage.quantityExpansionComplete):null],['nativeQuantityIncompleteReasonsJson',JSON.stringify(categoryCoverage.quantityIncompleteReasons??null)]);
  // Revalidate after all native evidence reads, immediately before publishing the collected file.
  const finalHead=await query(buildingQuantityRequest(drawing,sourceSha256,kind,0,snapshot,selectedFrameId||undefined));
  try{buildingQuantityPage(finalHead,sourceSha256,kind,0,snapshot,drawing);}catch{return exportError('changed');}
  if(semanticResult(unwrapToolResponse(finalHead).result)!==firstResponse)return exportError('changed');
  if(kind==='inserts'){
    const symbols=sourceSymbolSummary(instances.values(),labels.instances,true);
    if(symbols){sheets.push(symbols);budget(symbols.rows);}
  }
  scope.push(['familyInventoryMeaning',category?labels.categoryInventoryMeaning:labels.inventoryMeaning],['uniqueSourceAnnotationCount',kind==='annotation_specs'?specificationTexts.size:!category&&annotationIdentityComplete?annotationSources.size:null],['annotationFactKindsJson',category?null:JSON.stringify(annotationKinds)],['annotationCountMeaning','Distinct sourceEntityId values in annotation_specs; specification facts and source annotations are not installed component counts.']);
  for(const family of kind==='inserts'?[...exportFamilies,'inserts','entities','layouts']:(category&&kind==='spaces')||kind==='annotation_specs'?[...exportFamilies,'drawings','layouts']:exportFamilies){const found=inventory.get(family);scope.push(['family:'+family,JSON.stringify(found??{status:category?'not_requested':'not_queried',returned:null,total:null,scope:category?'outside_category_export':'not_queried',snapshot:null})]);}
  if(kind==='inserts')scope.push(['layoutEvidenceScope','whole_source_layout_metadata_not_additional_placements']);
  scope.push(['buildingFamily:'+kind,JSON.stringify(inventory.get('building:'+kind))],[kind==='inserts'?'sourcePlacementLedgerRows':'calculationRows',sheets[0]!.rows.length-1],['pageReadsIncludingFinalChecks',pageReads],['internalEvidencePolicy',labels.internalEvidence],['omittedInternalFieldsJson',JSON.stringify(Object.fromEntries(omissions))],...sharedRows,...pageProofs);
  if(kind==='spaces')assertBuildingAreaAssemblyPageProofs(scope,areaAssemblyReview);
  sheets.splice(2,0,{name:labels.sheets[2]!,rows:scope});budget(scope.slice(0,scope.length-pageProofs.length-sharedRows.length));
  const coverageRows=buildingWallCoverageRows(wallCoverage,labels.wallCoverage),summary:BuildingWorkbookCell[][]=[['field','value'],...coverageRows,
    ['drawingName',drawing.name],['sourceSha256',sourceSha256],['coverageResultId',wallCoverage.resultId??''],['coverageResultSha256',wallCoverage.resultSha256??''],['coverageSnapshotId',wallCoverage.snapshotId??''],['drawingBoqComplete','false']];
  const review:BuildingWorkbookCell[][]=[['field','value'],[labels.wallCoverage.title,labels.wallCoverage[wallCoverage.status]],...coverageRows.slice(1),[labels.wallCoverage.reviewSheet,labels.wallCoverage.reviewAction]];
  sheets.unshift({name:labels.wallCoverage.summarySheet,rows:summary},{name:labels.wallCoverage.reviewSheet,rows:review});budget([...summary,...review]);
  // Excel text cells have a hard limit. Evidence continuations preserve every UTF-16 character.
  const continuations:BuildingWorkbookCell[][]=[['sheet','row','column','part','parts','exactText']];
  for(const sheet of sheets)for(let r=0;r<sheet.rows.length;r++)for(let c=0;c<sheet.rows[r]!.length;c++){
    const value=sheet.rows[r]![c];if(typeof value==='string'&&value.length>32767){
      const chunks:string[]=[];for(let at=0;at<value.length;){let end=Math.min(at+32000,value.length);if(end<value.length&&/[\uD800-\uDBFF]/u.test(value[end-1]!))end--;chunks.push(value.slice(at,end));at=end;}
      chunks.forEach((chunk,index)=>continuations.push([sheet.name,r+1,c+1,index+1,chunks.length,chunk]));sheet.rows[r]![c]=labels.continued+' '+sheet.name+':'+(r+1)+':'+(c+1);
    }
  }
  if(continuations.length>1)sheets.push({name:labels.partsSheet,rows:continuations});
  const split:BuildingExportSheet[]=[];
  for(const sheet of sheets){for(let start=1;start<Math.max(sheet.rows.length,2);start+=fullExportBudget.sheetRows-1){const part=Math.floor((start-1)/(fullExportBudget.sheetRows-1))+1,name=sheet.name.slice(0,part===1?31:27)+(part===1?'':' '+part);split.push({name,rows:[sheet.rows[0]!,...sheet.rows.slice(start,start+fullExportBudget.sheetRows-1)]});}}
  const workbook={fileName:`cad-building-${kind}${category?'-category':''}-complete.xlsx`,exportProfile:'cad_building_full' as const,sheets:split};
  if(kind==='inserts'&&split.some(sheet=>sheet.rows.some(row=>row.some(value=>typeof value==='string'&&/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(value)))))return exportError('failed');
  if(split.length>fullExportBudget.sheets||new Set(split.map(sheet=>sheet.name)).size!==split.length||split.reduce((sum,sheet)=>sum+sheet.rows.reduce((n,row)=>n+row.length,0),0)>fullExportBudget.cells||JSON.stringify(workbook).length>fullExportBudget.json)return exportError('capacity');
  assertCurrent();return workbook;
}
