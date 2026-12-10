import {createHash} from "node:crypto";
import {readCadBoqSourceRows,type CadBoqPage} from "./platform_core_runtime_cad_boq.js";
import {cadElectricalDocumentContext} from "./platform_core_runtime_cad_electrical_document_context.js";

type Row=Record<string,unknown>;
const schema="cad-text-source-parts-list-draft-v1",profile="aligned-bom-ref-qty-item-manufacturer-part-number-v1";
const sourceEvidenceEncoding="root_source_context_and_table_refs_v1";
const hash=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");
const string=(v:unknown)=>typeof v==="string"?v:"";
const headers=["BOM REF","QTY","ITEM","MANUFACTURER","PART NUMBER"];
const numeric=(v:unknown)=>typeof v==="number"?v:typeof v==="string"&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu.test(v.trim())?Number(v):NaN;

/** Display/source-cell decoding only; this never supplies missing catalogue or quantity values. */
export function electricalSourceCellText(raw:string) {
  const formatted=/\\[fFACHQTWpcLlOoKkP~]/u.test(raw);
  const decoded=raw.replace(/\\U\+([\da-f]{4})/giu,(_,hex:string)=>String.fromCharCode(Number.parseInt(hex,16)))
    .replace(/\\[fFACHQTWpc][^;]*;/gu,"").replace(/\\[LlOoKk]/gu,"").replace(/\\P/gu," ")
    .replace(/\\~/gu," ");
  return (formatted?decoded.replace(/[{}]/gu,""):decoded).trim();
}
type Cell={row:Row;id:string;handle:string;raw:string;value:string;x:number;y:number;height:number};

/** A source note can point to a different BOM drawing. This records the literal
 * reference only; it neither resolves another file nor transfers its quantities. */
export function electricalBomDocumentReferences(rows:Row[],sha:string) {
  if(!/^[a-f0-9]{64}$/u.test(sha))throw Error("Invalid BOM document-reference source identity");
  const drawingId=`cad-drawing:${sha.slice(0,32)}`,seen=new Set<string>();
  const references:Array<{referenceId:string;referenceType:"bill_of_materials";sourceTable:"texts";
    sourceEntityId:string;sourceHandle:string;rawText:string;readableText:string;targetDrawingNumbers:string[];
    targetResolutionStatus:"not_resolved";quantityTransferAllowed:false}>=[];
  for(const row of rows){
    if(row.drawingId!==drawingId)throw Error("Mixed BOM document-reference source drawing");
    const id=string(row.entityId),handle=string(row.handle);
    if(!id||!handle||seen.has(id))throw Error("Missing or duplicate BOM document-reference source identity");seen.add(id);
    if(row.containerName!=="Model"||!["TEXT","MTEXT"].includes(string(row.entityType)))continue;
    const raw=string(row.plainText)||string(row.text),value=electricalSourceCellText(raw);
    const targets:string[]=[];
    for(const match of value.matchAll(/\b(?:BILL\s+OF\s+MATERIALS|BOM)\b[^;\n]{0,100}?\b(?:SEE|REFER\s+TO)\s+(?:DWGS?\.?|DRAWINGS?|DRGS?\.?)\s*(?:NO\.?\s*)?([^;\n]{1,160})/giu)){
      if(/\b(?:DO\s+NOT|DON'T|NEVER)\s+(?:SEE|REFER)\b/iu.test(match[0]))continue;
      const lead=match[1]!;
      if(!/^[A-Z]{1,4}\d{1,4}[-.]\d{1,4}[A-Z]?(?![A-Z\d])/iu.test(lead))continue;
      // Only a consecutive list of literal drawing numbers belongs to this reference.
      const list=lead.match(/^[A-Z]{1,4}\d{1,4}[-.]\d{1,4}[A-Z]?(?:(?:\s*[,/&]\s*|\s+AND\s+)[A-Z]{1,4}\d{1,4}[-.]\d{1,4}[A-Z]?)*/iu)![0];
      targets.push(...[...list.matchAll(/\b[A-Z]{1,4}\d{1,4}[-.]\d{1,4}[A-Z]?\b/giu)].map(target=>target[0]));
    }
    if(!targets.length)continue;
    references.push({referenceId:"electrical-source-bom-reference:"+hash([sha,id]).slice(0,32),referenceType:"bill_of_materials",
      sourceTable:"texts",sourceEntityId:id,sourceHandle:handle,rawText:raw,readableText:value,
      targetDrawingNumbers:[...new Set(targets)],targetResolutionStatus:"not_resolved",quantityTransferAllowed:false});
  }
  return references;
}

export async function readCadElectricalTextBomCandidates(fetch:(offset:number,snapshot?:string)=>Promise<CadBoqPage>) {
  const source=await readCadBoqSourceRows(fetch,{rowSourceBinding:"drawingId"});
  return aggregateCadElectricalTextBom(source.rows,source.snapshotId,source.sourceSha256);
}

/** Explicit source table layout only. No generic text-to-device or schematic-to-BOM inference. */
export function aggregateCadElectricalTextBom(rows:Row[],snapshot:string,sha:string) {
  if(!snapshot||!/^[a-f0-9]{64}$/u.test(sha))throw Error("Invalid text BOM source identity");
  const drawingId=`cad-drawing:${sha.slice(0,32)}`,seen=new Set<string>(),cells:Cell[]=[];
  for(const row of rows){
    if(row.drawingId!==drawingId)throw Error("Mixed text BOM source drawing");
    const id=string(row.entityId),handle=string(row.handle);if(!id||!handle||seen.has(id))throw Error("Missing or duplicate text BOM source identity");seen.add(id);
    if(row.containerName!=="Model"||!["TEXT","MTEXT"].includes(string(row.entityType))||numeric(row.rotation)!==0)continue;
    const x=numeric(row.insertX),y=numeric(row.insertY),height=numeric(row.height),raw=string(row.plainText)||string(row.text);
    if(![x,y,height].every(Number.isFinite)||height<=0||!raw.trim())continue;
    cells.push({row,id,handle,raw,value:electricalSourceCellText(raw),x,y,height});
  }
  const qualified:Array<Cell[]>=[];
  for(const first of cells.filter(cell=>cell.value==="BOM REF")){
    const line=[first];let valid=true;
    for(const name of headers.slice(1)){
      const matches=cells.filter(cell=>cell.value===name&&Math.abs(cell.y-first.y)<=first.height/4&&cell.x>line.at(-1)!.x+first.height
        &&Math.abs(cell.height-first.height)<=first.height/10);
      if(matches.length!==1){valid=false;break;}line.push(matches[0]!);
    }
    const titles=cells.filter(cell=>cell.value==="BILL OF MATERIALS"&&cell.x>first.x&&cell.x<line.at(-1)!.x
      &&cell.y>first.y&&cell.y-first.y<=first.height*10);
    if(valid&&line.length===5&&titles.length===1)qualified.push(line);
  }
  const fieldEvidence=(cell:Cell)=>({rawValue:cell.raw,sourceEntityId:cell.id,sourceHandle:cell.handle,insertX:cell.x,insertY:cell.y});
  const sourceTablesEvidence=qualified.map(head=>({tableId:"cad-source-bom-table:"+hash([sha,head[0]!.id]).slice(0,32),
    headerEvidence:head.map(fieldEvidence)}));
  const blocked:Array<{sourceTableEvidenceId:string;sourceEntityId:string;sourceHandle:string;reason:string;candidateQuantity:null;approvedQuantity:null;sourceCells:ReturnType<typeof fieldEvidence>[]}>=[];
  const lines:Array<ReturnType<typeof makeLine>>=[],claimed=new Set<string>();let selected=0;
  for(const head of qualified){
    const tableId="cad-source-bom-table:"+hash([sha,head[0]!.id]).slice(0,32);
    const first=head[0]!,qty=head[1]!,last=head[4]!,height=first.height;
    const nextHeaders=qualified.filter(other=>other!==head&&Math.abs(other[0]!.x-first.x)<=height*2&&other[0]!.y<first.y);
    const bottom=nextHeaders.length?Math.max(...nextHeaders.map(other=>other[0]!.y))+height*10:-Infinity;
    const anchors=cells.filter(cell=>/^\d+$/u.test(cell.value)&&Math.abs(cell.x-first.x)<=height*2
      &&cell.y<first.y-height&&cell.y>bottom).sort((a,b)=>b.y-a.y);
    for(const anchor of anchors){
      selected++;
      const source=cells.filter(cell=>Math.abs(cell.y-anchor.y)<=height&&cell.x>=first.x-height*2&&cell.x<=last.x+height*2).sort((a,b)=>a.x-b.x);
      const reject=(reason:string)=>blocked.push({sourceTableEvidenceId:tableId,sourceEntityId:anchor.id,sourceHandle:anchor.handle,
        reason,candidateQuantity:null,approvedQuantity:null,sourceCells:source.map(fieldEvidence)});
      if(source.length!==5||source[0]!.id!==anchor.id||Math.abs(source[1]!.x-qty.x)>height*2
        ||source[2]!.x<=qty.x+height||source[2]!.x>=head[2]!.x
        ||source[3]!.x<=head[2]!.x||source[3]!.x>=head[3]!.x
        ||source[4]!.x<=head[3]!.x||source[4]!.x>=last.x+height*2
        ||source.some(cell=>claimed.has(cell.id))){reject("text_parts_table_row_layout_ambiguous");continue;}
      source.forEach(cell=>claimed.add(cell.id));lines.push(makeLine(source,head,tableId,sha,fieldEvidence));
    }
  }
  const notes=cells.filter(cell=>/REPLACE\s+\*+|MUST BE VERIFIED|AS REQUIRED|PROVIDED AND INSTALLED|TO SPECIFY AND PURCHASE/iu.test(cell.value))
    .map(cell=>({...fieldEvidence(cell),readableText:cell.value,selectionStatus:"not_established"}));
  const sourceDocumentReferences=electricalBomDocumentReferences(rows,sha);
  return {schema,profile,sourceTable:"texts" as const,sourceTables:["texts"],sourceSha256:sha,sourceSnapshotId:snapshot,
    sourceEvidenceEncoding,containerName:"Model",sourceTablesEvidence,
    snapshotId:"cad-electrical-text-bom:"+hash([schema,profile,sourceEvidenceEncoding,sha,snapshot]),sourceRowsRead:rows.length,sourceTableReadComplete:true,
    selectedSourceRowCount:selected,recognizedTableCount:qualified.length,lines,blocked,configurationNotes:notes,
    partsListRowCount:lines.length,unresolvedLineCount:lines.filter(line=>line.unresolvedFields.length).length,
    ...(sourceDocumentReferences.length?{sourceDocumentReferences}:{}),
    ...(selected===0?cadElectricalDocumentContext(rows,sha,electricalSourceCellText):{}),
    approvedQuantity:null,installationQuantity:null,drawingBoqComplete:false,automaticPromotionAllowed:false,requiresHumanReview:true,
    scope:"qualified_authored_text_parts_list_rows_only",
    instruction:"Source-authored text parts-list transcription only. Row sourceTable/sourceSha256/sourceSnapshotId/containerName come from the result root; sourceTableEvidenceId references sourceTablesEvidence.tableId. BOM REF is a source item reference, not a device tag. AS REQ. and other unspecified quantities stay null with their source text. Part numbers containing placeholders stay null. Quantities have no established installation or procurement authority. Source units, cable lengths, options, ancillary materials and the publisher's notes require review. Repeated item references remain separate rows. No matching table does not establish zero equipment. No geometric or schematic fallback is allowed."};
}

function makeLine(cells:Cell[],headers:Cell[],tableId:string,sha:string,evidence:(cell:Cell)=>{rawValue:string;sourceEntityId:string;sourceHandle:string;insertX:number;insertY:number}){
  const [ref,qty,description,manufacturer,part]=cells as [Cell,Cell,Cell,Cell,Cell];
  const count=/^\d+$/u.test(qty.value)&&Number.isSafeInteger(Number(qty.value))?Number(qty.value):null;
  const catalog=/\*|\?|\bTBD\b|^(?:[-_\s]+|N\/?A|UNKNOWN|AS REQ\.?)$/iu.test(part.value)||!part.value?null:part.value;
  const unresolved=["deviceTag","quantityUnit",...(count===null?["quantity"]:[]),...(!catalog?["catalogNumber"]:[])];
  return {lineId:"cad-source-text-part:"+hash([sha,headers[0]!.id,ref.id]).slice(0,32),sourceTableEvidenceId:tableId,
    sourceEntityId:ref.id,sourceHandle:ref.handle,sourceLayer:string(ref.row.layer),
    sourceItemReference:ref.value,deviceTag:null,description:description.value||null,manufacturer:manufacturer.value||null,catalogNumber:catalog,
    catalogNumberBasis:catalog?"explicit_source_part_number_field":"not_established",catalogNumberValidation:"source_text_only_not_manufacturer_validated",
    sourceQuantity:count,sourceQuantityText:qty.value,sourceQuantityUnit:null,candidateQuantity:count,quantityUnit:"source_parts_list_count",unit:"source_parts_list_count",
    approvedQuantity:null,installationQuantity:null,physicalIdentityConfirmed:false,procurementEligible:false,requiresHumanReview:true,
    quantityStatus:count===null?"source_parts_list_quantity_unspecified":"source_parts_list_review_required",unresolvedFields:unresolved,
    crossScopeQuantitiesAdditive:false,automaticPromotionAllowed:false,
    fieldEvidence:{sourceItemReference:evidence(ref),quantity:evidence(qty),description:evidence(description),manufacturer:evidence(manufacturer),catalogNumber:evidence(part)}};
}
