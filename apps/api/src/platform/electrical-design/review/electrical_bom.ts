import {createHash} from "node:crypto";
import {readCadBoqSourceRows, type CadBoqPage} from "../../cad/quantities/cad_source_pages.js";

type Row = Record<string, unknown>;
const policy = "eplan-source-parts-list-draft-v1";
const catalogPolicy = "explicit-fields-or-qualified-suffix-v2";
const sourceEvidenceEncoding="root_source_context_v1";
const fields = {quantity:"0_13089",deviceTag:"0_20008",manufacturer:"0_22908",description:"Tag"} as const;
type PartFields={quantity:string;deviceTag:string;manufacturer:string;description:string;catalogNumber:string};
const object = (v:unknown):v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v:unknown) => typeof v === "string" ? v.trim() : "";
const placeholder = (v:string) => !v || /^(?:[-?]+|N\/?A|TBD|UNKNOWN)$/iu.test(v);
const hash = (v:unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

/** Classification concerns procurement eligibility only; raw native counts stay intact. */
export function cadElectricalReferenceRole(name:string) {
  return name === "EPLFORMDATA" ? "schedule_row_not_equipment"
    : name === "EPLFORMCAPTION" ? "schedule_header_not_equipment"
    : "unclassified_cad_reference";
}

export async function readCadElectricalBomCandidates(fetch:(offset:number,snapshot?:string)=>Promise<CadBoqPage>) {
  const source = await readCadBoqSourceRows(fetch,{rowSourceBinding:"drawingId"});
  return aggregateCadElectricalBom(source.rows,source.snapshotId,source.sourceSha256);
}

/** Qualified source profile only. Never treat contacts, symbol counts or matching tags as a BOM.
 * This is a transcription of authored table rows, not schematic-to-BOM inference.
 */
export function aggregateCadElectricalBom(rows:Row[],sourceSnapshotId:string,sourceSha256:string) {
  if (!sourceSnapshotId || !/^[a-f0-9]{64}$/u.test(sourceSha256)) throw Error("Invalid electrical BOM source identity");
  const seen=new Set<string>();
  const lines:Array<ReturnType<typeof partLine>>=[];
  const blocked:Array<{sourceTable:"inserts";sourceEntityId:string;sourceHandle:string;sourceLayer:string;
    reason:string;candidateQuantity:null;approvedQuantity:null}> = [];
  let selected=0;
  for(const row of rows) {
    if(row.drawingId!==`cad-drawing:${sourceSha256.slice(0,32)}`) throw Error("Mixed electrical BOM source drawing");
    const id=text(row.entityId),handle=text(row.handle);
    if(!id||!handle||seen.has(id)) throw Error("Missing or duplicate electrical BOM source identity");
    seen.add(id);
    if(row.blockName!=="EPLFORMDATA")continue;
    selected++;
    const reject=(reason:string)=>blocked.push({sourceTable:"inserts",sourceEntityId:id,sourceHandle:handle,
      sourceLayer:text(row.layer),reason,candidateQuantity:null,approvedQuantity:null});
    if(row.containerName!=="Model"||Number(row.rowCount)!==1||Number(row.columnCount)!==1) {
      reject("parts_table_placement_scope_unresolved");continue;
    }
    let attrs:unknown,witnesses:unknown;
    try {attrs=JSON.parse(String(row.attributesJson));witnesses=JSON.parse(String(row.attributeEvidenceJson));}
    catch {reject("parts_table_attribute_evidence_invalid");continue;}
    if(!object(attrs)||!Array.isArray(witnesses)||witnesses.some(w=>!object(w))) {
      reject("parts_table_attribute_evidence_invalid");continue;
    }
    // Do not accept an arbitrary form-row block with a coincidental device tag.
    if(![fields.quantity,fields.deviceTag].every(key=>Object.hasOwn(attrs,key))
      || !(Object.hasOwn(attrs,"Tag") || ["0_22003","0_22004"].every(key=>Object.hasOwn(attrs,key)))) {
      reject("unsupported_parts_table_field_profile");continue;
    }
    const mapped:PartFields={...fields,description:Object.hasOwn(attrs,"Tag")?"Tag":"0_22004",catalogNumber:"0_22003"};
    let valid=true;
    for(const key of Object.values(mapped)) {
      if(!Object.hasOwn(attrs,key))continue;
      const values=(witnesses as Row[]).filter(w=>w.tag===key);
      if(typeof attrs[key]!=="string"||values.length!==1||values[0]!.value!==attrs[key]
        ||!text(values[0]!.attributeHandle)||values[0]!.duplicateDecodedTag!==false
        ||values[0]!.tagEncodingAmbiguous!==false||values[0]!.ownershipResolved===false)valid=false;
    }
    if((witnesses as Row[]).some(w=>w.ownershipResolved===false))valid=false;
    if(!valid){reject("parts_table_attribute_ownership_ambiguous");continue;}
    const rawQuantity=text(attrs[fields.quantity]);
    if(!/^\d+$/u.test(rawQuantity)||!Number.isSafeInteger(Number(rawQuantity))) {
      reject("parts_table_quantity_missing_or_invalid");continue;
    }
    lines.push(partLine(row,attrs,witnesses as Row[],Number(rawQuantity),sourceSha256,mapped));
  }
  return {schema:policy,sourceTable:"inserts" as const,sourceSnapshotId,sourceSha256,
    sourceEvidenceEncoding,containerName:"Model",
    snapshotId:"cad-electrical-bom:"+hash([policy,catalogPolicy,sourceEvidenceEncoding,sourceSha256,sourceSnapshotId]),
    sourceRowsRead:rows.length,sourceTableReadComplete:true,selectedSourceRowCount:selected,
    lines,blocked,approvedQuantity:null,installationQuantity:null,drawingBoqComplete:false,
    automaticPromotionAllowed:false,requiresHumanReview:true,
    partsListRowCount:lines.length,unresolvedLineCount:lines.filter(line=>line.unresolvedFields.length>0).length,
    scope:"qualified_eplan_authored_parts_list_rows_only",catalogPolicy,
    instruction:"Source-authored parts-list drafts only, not schematic inference or approved procurement BOM. Row sourceTable/sourceSha256/sourceSnapshotId/containerName come from the result root. Keep every source row separate: one device tag can have a fuse holder, cartridge and accessories. Do not sum across pages, drawings or alternatives. Missing manufacturer/catalogue/tag/description stays null. Exclude EPLFORMDATA/EPLFORMCAPTION from physical equipment counts; raw CAD reference counts are unchanged. Follow page and blockedPage for complete evidence. No matching table does not establish zero equipment. Other EPLAN profiles, exploded tables, contacts, wiring and cabinet fabrication remain outside this profile."};
}

function partLine(row:Row,attrs:Row,witnesses:Row[],quantity:number,sha:string,mapped:PartFields) {
  const value=(key:string)=>{const v=text(attrs[key]);return placeholder(v)?null:v;};
  const deviceTag=value(mapped.deviceTag),manufacturer=value(mapped.manufacturer),description=value(mapped.description);
  // Copy only an explicit, delimited alphanumeric catalogue suffix. Never choose a model from ratings or a catalogue lookup.
  const suffix=description?.includes(" - ")?description.slice(description.lastIndexOf(" - ")+3).trim():"";
  const explicit=value(mapped.catalogNumber);
  // A final dash means the author left the part number blank. Earlier dash
  // clauses can contain ratings (e.g. "16KA.eff 1sec. -"), not article codes.
  const ratingSuffix=/\d(?:[.,]\d+)?\s*(?:kV|kA|V(?:AC|DC)?|A|Hz|kW|sec|ms|mm)(?:\b|\.)/iu.test(suffix);
  const suffixEligible=suffix.length<=160&&/[a-z]/iu.test(suffix)&&/\d/u.test(suffix)
    &&!placeholder(suffix)&&!/-$/u.test(suffix)&&!ratingSuffix;
  const catalogNumber=explicit??(suffixEligible?suffix:null);
  const unresolvedFields=[...(!deviceTag?["deviceTag"]:[]),...(!manufacturer?["manufacturer"]:[]),
    ...(!description?["description"]:[]),...(!catalogNumber?["catalogNumber"]:[])];
  return {lineId:"cad-source-part:"+hash([sha,row.entityId]).slice(0,32),
    sourceEntityId:text(row.entityId),sourceHandle:text(row.handle),sourceLayer:text(row.layer),
    sourceBlock:"EPLFORMDATA",
    deviceTag,manufacturer,description,catalogNumber,
    catalogNumberBasis:explicit?"explicit_source_part_number_field":catalogNumber?"explicit_description_suffix":"not_established",
    catalogNumberValidation:"source_text_only_not_manufacturer_validated",
    sourceQuantity:quantity,candidateQuantity:quantity,quantityUnit:"source_parts_list_count",unit:"source_parts_list_count",
    approvedQuantity:null,installationQuantity:null,physicalIdentityConfirmed:false,procurementEligible:false,
    quantityStatus:"source_parts_list_review_required",unresolvedFields,requiresHumanReview:true,
    crossScopeQuantitiesAdditive:false,automaticPromotionAllowed:false,
    fieldEvidence:Object.fromEntries(Object.entries(mapped).map(([name,tag])=>[name,{tag,
      rawValue:typeof attrs[tag]==="string"?attrs[tag]:null,
      attributeHandle:(witnesses.find(w=>w.tag===tag)?.attributeHandle as string|undefined)??null}]))};
}
