type Row=Record<string,unknown>;
const row=(value:unknown):Row=>value!==null&&typeof value==="object"&&!Array.isArray(value)?value as Row:{};
const schemas=new Set(["eplan-source-parts-list-draft-v1","cad-text-source-parts-list-draft-v1","cad-electrical-terminal-fields-review-v1"]);
const sourceQualified=(value:Row)=>value.schema==="eplan-source-parts-list-draft-v1"?Number(value.selectedSourceRowCount)>0
  :value.schema==="cad-text-source-parts-list-draft-v1"?Number(value.recognizedTableCount)>0
  :value.schema==="cad-electrical-terminal-fields-review-v1"&&row(value.sourceTerminalFieldContext).status==="source_fields_observed";
const count=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
export type CadCompleteSourceStatus="ready"|"source_not_qualified"|"source_entries_unresolved";

/** This changes transport scope, never source selection, permissions or quantities. */
export function cadCompleteSourceDelivery(source:Row,lines:Row[],config:Row){
  if(!schemas.has(String(source.schema))||source.sourceTableReadComplete!==true||!Array.isArray(source.blocked))
    throw Error("Complete source delivery requires a supported, completely read source BOM or terminal view");
  const ceiling=config.maxRows??200;
  if(!count(ceiling)||ceiling<1||ceiling>100_000)throw Error("Complete source delivery requires a valid configured maxRows ceiling");
  const blocked=source.blocked as Row[];
  if(lines.length+blocked.length>ceiling)throw Error("Complete source delivery exceeds configured maxRows; use paged delivery within the configured ceiling");
  if(Buffer.byteLength(JSON.stringify({lines,blocked}),"utf8")>4_000_000)
    throw Error("Complete source delivery exceeds the sealed-data byte limit; use paged delivery");
  const status:CadCompleteSourceStatus=!sourceQualified(source)?"source_not_qualified":blocked.length?"source_entries_unresolved":"ready";
  return {schema:"cad-complete-source-delivery-v1",status,rowCount:lines.length,unresolvedEntryCount:blocked.length,
    sourceRowsResultPath:"lines",unresolvedRowsResultPath:"blocked",configuredRowCeiling:ceiling,
    ...(source.schema!=="cad-electrical-terminal-fields-review-v1"?{
      unresolvedQuantityRows:lines.filter(line=>line.candidateQuantity===null).length,
      unresolvedCatalogueRows:lines.filter(line=>line.catalogNumber===null).length}:{}),
    procurementApproved:false,physicalQuantityEstablished:false};
}

/** Raw server-owned rows must corroborate every completeness claim. */
export function verifiedCadCompleteSourceStatus(result:Row):CadCompleteSourceStatus|"invalid"|undefined{
  if(result.deliveryScope!=="all_rows")return;
  const delivery=row(result.completeSourceDelivery),page=row(result.page),blockedPage=row(result.blockedPage);
  if(result.ok!==true||result.operation!=="boq_candidates"||!schemas.has(String(result.schema))
    ||result.sourceTableReadComplete!==true||result.returnedChecklistComplete!==true||!Array.isArray(result.lines)||!Array.isArray(result.blocked)
    ||delivery.schema!=="cad-complete-source-delivery-v1"||delivery.rowCount!==result.lines.length||delivery.unresolvedEntryCount!==result.blocked.length
    ||!count(delivery.configuredRowCeiling)||delivery.configuredRowCeiling<1||delivery.configuredRowCeiling>100_000
    ||result.lines.length+result.blocked.length>delivery.configuredRowCeiling
    ||delivery.procurementApproved!==false||delivery.physicalQuantityEstablished!==false
    ||typeof result.sourceSha256!=="string"||!/^[a-f0-9]{64}$/u.test(result.sourceSha256)
    ||typeof page.snapshotId!=="string"||!page.snapshotId||page.sourceSha256!==result.sourceSha256
    ||blockedPage.snapshotId!==page.snapshotId||blockedPage.sourceSha256!==result.sourceSha256
    ||page.offset!==0||page.returnedRows!==result.lines.length||page.totalRows!==result.lines.length||page.nextOffset!==null
    ||blockedPage.offset!==0||blockedPage.returnedRows!==result.blocked.length||blockedPage.totalRows!==result.blocked.length||blockedPage.nextOffset!==null)
    return "invalid";
  const expected:CadCompleteSourceStatus=!sourceQualified(result)?"source_not_qualified":result.blocked.length?"source_entries_unresolved":"ready";
  return delivery.status===expected?expected:"invalid";
}
