import { cadConversationCandidateFilter } from "../../../presets/core/platform_core_runtime_cad_conversation_filter.js";
import { isDeepStrictEqual } from "node:util";
import { matchesCadCandidateQuantity, readCadCandidateQuantityFilter } from "../../../presets/core/platform_core_runtime_cad_candidate_filter.js";
import type { AgentToolCallPreview } from "../../agents/runtime/platform_agent_runtime_types.js";
import { recordValue as row } from "../../agents/runtime/platform_agent_runtime_values.js";
import {requiresCompleteCadDelivery} from "./platform_agent_cad_request_intent.js";
import {checkCadReferenceDelivery} from "./platform_agent_cad_reference_delivery.js";
import {checkCadTerminalDelivery} from "./platform_agent_cad_terminal_delivery.js";
import {electricalSourceCellText} from "../../../presets/core/platform_core_runtime_cad_electrical_text_bom.js";
import {verifiedCadCompleteSourceStatus} from "../../../core/runtime/cad/cad_complete_source.js";
import {cadReferencedCompleteDelivery} from "./platform_agent_cad_complete_references.js";
import {cadSourceUnavailableDelivery} from "./platform_agent_cad_source_unavailable.js";

type Row = Record<string,unknown>;
export interface CadDeliveryCheck {
  applied: boolean; ok: boolean; errors: string[]; answer?: string;
  state?: "complete" | "incomplete" | "failed_not_empty";
  expectedRowCount?: number; deliveredRowCount?: number;
  sourceCandidateLineCount?: number | null; matchedCandidateLineCount?: number | null;
  sourceAvailability?: "source_not_qualified";
  scope?: "bounded_source_terminal_fields" | "source_terminal_property_table" | "referenced_source_bom_tables";
}
const count=(v:unknown):v is number=>typeof v==="number" && Number.isSafeInteger(v) && v>=0;
const cell=(v:unknown)=>String(v??"unknown").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll("|","&#124;").replaceAll("`","&#96;").replace(/[\r\n]/gu," ");
const sha=(v:unknown):v is string=>typeof v==="string" && /^[a-f0-9]{64}$/u.test(v);
function recoveredCadRead(calls:AgentToolCallPreview[]):boolean {
  let failedAt=-1;
  for(let index=0;index<calls.length;index++)
    if(calls[index]!.ok===false || row(calls[index]!.resultPreview).ok===false)failedAt=index;
  return failedAt>=0 && calls.slice(failedAt+1).some(call=>{
    const result=row(call.resultPreview),drawing=row(result.drawing),page=row(result.page),ref=call.resultRef;
    const sourceSha=drawing.sourceSha256??page.sourceSha256;
    return call.ok===true && result.ok===true && call.permission==="read" && Boolean(ref?.resultId) && sha(ref?.sha256)
      && ["inspect","query_evidence","measure","boq_candidates"].includes(String(result.operation))
      && typeof drawing.id==="string" && drawing.id.length>0 && sha(sourceSha)
      && (drawing.sourceSha256===undefined || drawing.sourceSha256===sourceSha)
      && (page.sourceSha256===undefined || page.sourceSha256===sourceSha);
  });
}
function requireFact(value:unknown,message:string):asserts value { if(!value) throw Error(message); }
function failure(input:string,state:"failed_not_empty"|"incomplete",error:string):CadDeliveryCheck {
  const chinese=/[\p{Script=Han}]/u.test(input);
  return {applied:true,ok:false,errors:[error],state,sourceCandidateLineCount:null,matchedCandidateLineCount:null,
    answer:chinese
      ? (state==="failed_not_empty"?"CAD 证据读取失败。":"CAD 完整交付校验未通过。")+"本次查询未完成，原始候选总数和匹配数尚未确认，不能记为 0；不能宣称所有条件已执行，也不能据此认定图纸损坏。需要补齐同一来源、同一筛选条件的完整证据后重试。"
      : "CAD evidence delivery is incomplete. Source and matching candidate counts are unknown, not zero. The requested filters and complete result are not established. This does not establish drawing damage; retry with complete, coherent source evidence."};
}

/** Server-owned current-run results only. This is not an LLM judge and never fetches
 * extra data, trusts historical prose, manufactures quantities or increases budgets. */
export function checkCadFinalDelivery(input:string, _answer:string, calls:AgentToolCallPreview[], cadToolAvailable=false, conversationHistory: unknown = []):CadDeliveryCheck {
  const complete=requiresCompleteCadDelivery(input);
  const candidateRequest=/(?:候[选選]|\bcandidates?\b)/iu.test(input);
  const handleRequest=/(?:句柄|\bhandles?\b|\bLINE\b.{0,6}(?:实体|實體|entities))/iu.test(input);
  const cad=calls.filter(call=>call.name==="agent.cad");
  const referenceDelivery=cad.some(call=>call.ok===false||row(call.resultPreview).ok===false)
    ?undefined:checkCadReferenceDelivery(input,calls,cadToolAvailable);
  if(referenceDelivery)return referenceDelivery;
  if(cadToolAvailable||cad.length){const terminal=checkCadTerminalDelivery(input,cad);if(terminal)return terminal;}
  if(!cad.length) return cadToolAvailable && complete && (candidateRequest || handleRequest)
    ? failure(input,"incomplete","No current CAD evidence was read for the complete delivery request")
    : {applied:false,ok:true,errors:[]};
  // Ordinary interpretation can recover from an earlier selection/read failure.
  // Complete row delivery still requires every requested source window to agree.
  if(!complete && recoveredCadRead(cad))return {applied:false,ok:true,errors:[]};
  if(cad.some(call=>call.ok===false || row(call.resultPreview).ok===false))
    return failure(input,"failed_not_empty","One or more CAD evidence calls failed; no successful-empty inference is allowed.");
  const selected=cad.map(call=>({call,result:row(call.resultPreview)})).filter(({result})=>
    result.operation==="boq_candidates" || (result.operation==="query_evidence" && result.table==="entities"));
  if(!complete) return {applied:false,ok:true,errors:[]};
  const unavailable=cadSourceUnavailableDelivery(input,cad);
  if(unavailable)return unavailable;
  const referenced=cadReferencedCompleteDelivery(input,cad,group=>checkCadFinalDelivery(input,_answer,group,cadToolAvailable,conversationHistory));
  if(referenced)return referenced;
  if(!selected.length) return candidateRequest || handleRequest
    ? failure(input,"incomplete","No complete row evidence was read for the requested candidate/handle delivery")
    : {applied:false,ok:true,errors:[]};
  try {
    const first=selected[0]!.result, candidate=first.operation==="boq_candidates", firstPage=row(first.page);
    if(first.deliveryScope==="all_rows")requireFact(verifiedCadCompleteSourceStatus(first)==="ready",
      "Complete source delivery is unavailable, unqualified or unresolved; this is not a successful empty BOM");
    const terminalTable=first.schema==="cad-electrical-terminal-fields-review-v1";
    if(terminalTable)requireFact(row(first.sourceTerminalFieldContext).exportProfileObserved===true
      &&row(first.blockedPage).totalRows===0,"Terminal source fields are unavailable or unqualified; physical counts remain unknown");
    const resolved=cadConversationCandidateFilter(input, conversationHistory);
    const requested=resolved.constraints;
    requireFact(!candidateRequest || candidate,"A candidate request cannot be satisfied by an entity query");
    if(!candidate){
      const requestedTypes=[...new Set([...input.matchAll(/\b(LINE|ARC|CIRCLE|SPLINE|POLYLINE|LWPOLYLINE|INSERT|TEXT|MTEXT|HATCH)\b/giu)].map(match=>match[1]!.toUpperCase()))];
      requireFact(requestedTypes.length<=1,"Multiple requested entity types require independently verified query scopes");
      if(requestedTypes.length) requireFact(String(row(first.filters).entityType??"").toUpperCase()===requestedTypes[0],"Requested entity type was not applied");
    }
    const appliedFilter=candidate?readCadCandidateQuantityFilter(row(first.candidateFilter)):{};
    if(candidate) for(const [key,value] of Object.entries(requested))
      requireFact(appliedFilter[key as keyof typeof appliedFilter]===value,`Requested candidate constraint was not applied: ${key}`);
    if(candidate && resolved.authoritative)
      requireFact(isDeepStrictEqual(appliedFilter, readCadCandidateQuantityFilter(requested)), "Inherited or removed candidate constraints differ from explicit user history");
    const total=firstPage.totalRows;
    requireFact(count(total) && total<=100_000,"Missing or excessive source-bound totalRows");
    requireFact(typeof firstPage.snapshotId==="string" && firstPage.snapshotId.length>0 && sha(firstPage.sourceSha256),"Missing source SHA or snapshot identity");
    const positions=new Map<number,Row>();
    for(const {call,result} of selected){
      requireFact(call.ok===true && result.ok===true && call.resultRef?.resultId && sha(call.resultRef.sha256),"Unsealed or unsuccessful CAD evidence");
      const page=row(result.page), rows=result[candidate?"lines":"rows"];
      requireFact(result.operation===first.operation && result.table===first.table
        && isDeepStrictEqual(result.drawing,first.drawing) && isDeepStrictEqual(result.filters,first.filters)
        && isDeepStrictEqual(result.candidateFilter,first.candidateFilter)
        && page.snapshotId===firstPage.snapshotId && page.sourceSha256===firstPage.sourceSha256 && page.totalRows===total,
        "Mixed drawing, query, candidate filter or source snapshots");
      requireFact(Array.isArray(rows) && count(page.offset) && count(page.returnedRows) && rows.length===page.returnedRows
        && page.offset+rows.length<=total,"Invalid or truncated sealed page");
      requireFact(page.nextOffset===(page.offset+rows.length<total?page.offset+rows.length:null),"Invalid continuation metadata");
      for(let i=0;i<rows.length;i++){
        const position=page.offset+i, value=row(rows[i]);
        requireFact(!positions.has(position) || isDeepStrictEqual(positions.get(position),value),"Conflicting overlapping pages");
        positions.set(position,value);
      }
    }
    requireFact(positions.size===total,"CAD result pages do not cover every requested row");
    const rows=Array.from({length:total},(_,i)=>positions.get(i)!);
    const idField=candidate?"lineId":"handle", ids=rows.map(value=>value[idField]);
    requireFact(ids.every(id=>typeof id==="string" && id.length>0) && new Set(ids).size===total,"Missing or duplicate exact row identities");
    if(candidate){
      const filter=row(first.candidateFilter);
      requireFact(first.sourceTableReadComplete===true && count(filter.sourceCandidateLineCount)
        && filter.sourceCandidateLineCount>=total && filter.matchedCandidateLineCount===total,"Candidate source/match counts are not established");
      requireFact(rows.every(value=>matchesCadCandidateQuantity(value,appliedFilter)),"Returned candidate violates applied quantity filter");
    }
    const chinese=/[\p{Script=Han}]/u.test(input), filter=row(first.candidateFilter);
    const heading=candidate
      ? (chinese?`原始候选 ${filter.sourceCandidateLineCount} 条；匹配 ${total} 条，已交付全部匹配候选行。`:`Source candidates: ${filter.sourceCandidateLineCount}; matches: ${total}. All matching candidate rows are delivered.`)
      : (chinese?`已核对同一来源、同一筛选快照的全部 ${total} 个实体句柄。`:`All ${total} entity handles from the same source and query snapshot are delivered.`);
    const columns=candidate?(first.schema==="eplan-source-parts-list-draft-v1"
      ?["lineId","deviceTag","manufacturer","catalogNumber","description","candidateQuantity","quantityUnit","sourceHandle"]
      :first.schema==="cad-text-source-parts-list-draft-v1"
      ?["lineId","sourceItemReference","manufacturer","catalogNumber","description","sourceQuantityText","candidateQuantity","sourceHandle"]
      :first.schema==="cad-electrical-schematic-review-v1"
      ?["lineId","sourceDisplayedTag","sourceFullDeviceTag","nativeReferenceCount","candidateQuantity","quantityStatus"]
      :first.schema==="cad-electrical-symbol-properties-review-v1"
      ?["lineId","sourceSymbolLabel","sourceCoilLabel","sourceBlock","candidateQuantity","quantityStatus","sourceHandle"]
      :first.schema==="cad-electrical-unit-text-review-v1"
      ?["lineId","sourceUnitNumber","sourceUnitType","sourceDescription","candidateQuantity","quantityStatus","sourceHandle"]
      :["lineId","specification","candidateQuantity","quantityUnit"]):["handle"];
    let table=["| "+columns.join(" | ")+" |","| "+columns.map(()=>"---").join(" | ")+" |",
      ...rows.map(value=>"| "+columns.map(key=>cell(value[key])).join(" | ")+" |")].join("\n");
    if(first.schema==="cad-text-source-parts-list-draft-v1"||first.schema==="eplan-source-parts-list-draft-v1"){
      const textParts=first.schema==="cad-text-source-parts-list-draft-v1";
      const headings=chinese?[textParts?"BOM 参考号":"设备标签原文","数量原文","说明","厂商","料号原文"]
        :[textParts?"BOM reference":"Source device tag","Source quantity","Description","Manufacturer","Source part number"];
      const source=(value:Row,role:string,fallback:unknown)=>{
        const field=row(row(value.fieldEvidence)[role]);
        return Object.hasOwn(field,"rawValue")?field.rawValue:fallback;
      };
      const literalCell=(value:unknown)=>cell(textParts&&typeof value==="string"?electricalSourceCellText(value):value??(chinese?"未提供":"not provided"))
        .replace(/([\\*_~\[\]])/gu,"\\$1");
      table=["| "+headings.join(" | ")+" |","| "+headings.map(()=>"---").join(" | ")+" |",...rows.map(value=>{
        const cells=[textParts?value.sourceItemReference:source(value,"deviceTag",value.deviceTag),
          textParts?value.sourceQuantityText:source(value,"quantity",value.sourceQuantity),source(value,"description",value.description),
          source(value,"manufacturer",value.manufacturer),source(value,"catalogNumber",null)];
        return "| "+cells.map(literalCell).join(" | ")+" |";
      })].join("\n");
    }
    if(terminalTable){
      const fields=[["sourceDisplayedTag",chinese?"图中设备显示标识":"Source displayed tag"],["pinOrTerminal",chinese?"端子/插针代号":"Terminal / pin"],
        ["level",chinese?"层号":"Level"],["pointWithDisplayedDt",chinese?"接点标注":"Connection point label"],
        ["allPointDesignations",chinese?"全部接点代号原文":"All designations (source)"],["allPointDescriptions",chinese?"全部接点说明原文":"All descriptions (source)"]];
      table=["| "+fields.map(([,label])=>label).join(" | ")+" |","| "+fields.map(()=>"---").join(" | ")+" |",
        ...rows.map(value=>{const fieldsValue: Record<string, unknown>={...row(value.sourceTerminalProperties),sourceDisplayedTag:value.sourceDisplayedTag};
          return "| "+fields.map(([key])=>cell(fieldsValue[key!]??(key==="sourceDisplayedTag"?(chinese?"未确认":"not established"):(chinese?"未提供":"not provided")))).join(" | ")+" |";})].join("\n");
    }
    const constraints=candidate?`Applied candidate filter: ${JSON.stringify(appliedFilter)}`:`Applied query filters: ${JSON.stringify(first.filters??{})}`;
    const boundary=chinese?"完整性仅指上述匹配记录，不代表整张图的安装数量或专业 BoQ 已确认。未决项仍需独立复核。":"Completeness covers these matching records only, not installed quantities or an approved drawing BoQ. Unresolved entries still require separate review.";
    const electricalBoundary=["cad-electrical-schematic-review-v1","cad-electrical-symbol-properties-review-v1","cad-electrical-unit-text-review-v1"].includes(String(first.schema))
      ? (chinese?"原理图中的出现次数不是实物数量；端子、交叉引用和选配条件仍须核对，此表不能直接用于采购。":"Schematic appearances are not physical device quantities. Terminals, cross references and optional configurations require review; this table is not a procurement BOM."):null;
    const output=[terminalTable?(chinese?`已核对当前源格式中的全部 ${total} 条端子属性记录；记录数不是物理端子或设备数量。`:
      `All ${total} qualified source terminal-property records are delivered; this is not a physical terminal or device count.`):heading,
      constraints,table,`Source SHA256: ${firstPage.sourceSha256}`,boundary,...(electricalBoundary?[electricalBoundary]:[])].join("\n\n");
    requireFact(output.length<=256_000,"Complete CAD response exceeds the bounded delivery size; an authorized full artifact is required");
    // Replace, rather than append to, unverified model totals or incomplete lists.
    // The gate renders only already-sealed rows; the original answer stays in trace.
    return {applied:true,ok:true,errors:[],state:"complete",expectedRowCount:total,deliveredRowCount:rows.length,answer:output,
      ...(terminalTable?{scope:"source_terminal_property_table" as const}:{}),
      ...(candidate?{sourceCandidateLineCount:filter.sourceCandidateLineCount as number,matchedCandidateLineCount:total}:{})};
  } catch(error){return failure(input,"incomplete",error instanceof Error?error.message:String(error));}
}
