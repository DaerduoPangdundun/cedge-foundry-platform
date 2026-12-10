import {createHash} from "node:crypto";
import {electricalSourceCellText} from "./platform_core_runtime_cad_electrical_text_bom.js";
type Row=Record<string,unknown>;
const schema="cad-electrical-unit-text-review-v1";
const string=(v:unknown)=>typeof v==="string"?v:"";
const coordinate=(v:unknown)=>typeof v==="number"&&Number.isFinite(v)?v:typeof v==="string"&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu.test(v.trim())&&Number.isFinite(Number(v))?Number(v):null;
const hash=(v:unknown)=>createHash("sha256").update(JSON.stringify(v)).digest("hex");

/** Authored cell headings from a qualified product-family document; no regional quantity or rating inheritance. */
export function aggregateCadElectricalUnitText(texts:Row[],snapshot:string,sha:string){
  if(!/^[a-f0-9]{64}$/u.test(sha)||!snapshot)throw Error("Invalid electrical unit text source identity");
  const drawingId=`cad-drawing:${sha.slice(0,32)}`,seen=new Set<string>();
  const cells:Array<{row:Row;id:string;handle:string;raw:string;value:string}>=[];
  for(const row of texts){
    if(row.drawingId!==drawingId)throw Error("Mixed electrical unit text drawing");
    const id=string(row.entityId),handle=string(row.handle);if(!id||!handle||seen.has(id))throw Error("Missing or duplicate electrical unit text identity");seen.add(id);
    if(row.containerName!=="Model"||!["TEXT","MTEXT"].includes(string(row.entityType)))continue;
    const raw=string(row.plainText)||string(row.text),value=electricalSourceCellText(raw);if(value)cells.push({row,id,handle,raw,value});
  }
  const declaration=cells.filter(cell=>/\bUNISEC\b/iu.test(cell.value)&&["Ur","Up","I1","f"].every(field=>new RegExp(`\\b${field}\\s*=`,'u').test(cell.value)));
  const lines:Array<{lineId:string;sourceTable:"texts";sourceSha256:string;sourceEntityId:string;sourceHandle:string;sourceUnitNumber:string|null;sourceHeadingKind:string;sourceUnitType:string|null;sourceTypeTokens:string[];sourceDescription:string;rawText:string;
    sourcePosition:{x:number|null;y:number|null;rotation:number|null;coordinateSystem:string;unit:string};sourceConfigurationStatus:string;sourceTypeStatus:string;
    deviceTag:null;manufacturer:null;catalogNumber:null;candidateQuantity:null;quantityUnit:string;unit:string;approvedQuantity:null;installationQuantity:null;
    physicalIdentityConfirmed:false;procurementEligible:false;requiresHumanReview:true;automaticPromotionAllowed:false;crossScopeQuantitiesAdditive:false;
    quantityStatus:string;unresolvedFields:string[];scope:string;fieldEvidence:{rawValue:string;sourceEntityId:string;sourceHandle:string}}>=[];
  const blocked:Array<{sourceTable:"texts";sourceEntityId:string;sourceHandle:string;rawText:string;reason:string;candidateQuantity:null;approvedQuantity:null}>=[];
  if(declaration.length)for(const cell of cells){
    const unitIds=[...cell.value.matchAll(/(?:^|\s)Килия\s*(?:№\s*)?(\d+)(?=\s|$)/giu)];
    const types=[...cell.value.matchAll(/\b(?:SDC|SDM|SFC|SMD|SDF|SFV|UMP|SBC|DRS|SEC)\b/gu)].map(match=>match[0]);
    if(!unitIds.length&&!types.length)continue;
    if(unitIds.length>1){blocked.push({sourceTable:"texts",sourceEntityId:cell.id,sourceHandle:cell.handle,rawText:cell.raw,
      reason:"multiple_cell_headings_in_single_source_text",candidateQuantity:null,approvedQuantity:null});continue;}
    const mixedScript=[...cell.value.matchAll(/[A-ZА-Я]{3}/gu)].some(match=>/[A-Z]/u.test(match[0])&&/[А-Я]/u.test(match[0]));
    const spare=/РЕЗЕРВ|\b(?:RESERVE|SPARE)\b/iu.test(cell.value),sourceType=types.length===1&&!mixedScript?types[0]!:null;
    lines.push({lineId:"electrical-source-unit:"+hash([sha,cell.id]).slice(0,32),sourceTable:"texts",sourceSha256:sha,sourceEntityId:cell.id,sourceHandle:cell.handle,
      sourceUnitNumber:unitIds[0]?.[1]??null,sourceHeadingKind:unitIds.length?"authored_cell_heading":"authored_type_label_text",
      sourceUnitType:sourceType,sourceTypeTokens:types,sourceDescription:cell.value,rawText:cell.raw,
      sourcePosition:{x:coordinate(cell.row.insertX),y:coordinate(cell.row.insertY),rotation:coordinate(cell.row.rotation),coordinateSystem:"native_model_coordinates",unit:"source_drawing_units"},
      sourceConfigurationStatus:spare?"reserve_or_spare_label_selection_not_established":"selection_not_established",
      sourceTypeStatus:mixedScript?"mixed_script_spelling_requires_review":sourceType?"source_spelling_only_not_catalogue_validated":"source_type_not_uniquely_established",
      deviceTag:null,manufacturer:null,catalogNumber:null,candidateQuantity:null,quantityUnit:"electrical_unit_text_review",unit:"electrical_unit_text_review",approvedQuantity:null,installationQuantity:null,
      physicalIdentityConfirmed:false,procurementEligible:false,requiresHumanReview:true,automaticPromotionAllowed:false,crossScopeQuantitiesAdditive:false,
      quantityStatus:"source_unit_label_not_installation_quantity",unresolvedFields:["deviceTag","cabinet_identity","design_region","physical_quantity","configuration_selection","manufacturer","catalogNumber","ratings_binding"],
      scope:"single_authored_unit_heading_unbound_to_physical_cabinet",fieldEvidence:{rawValue:cell.raw,sourceEntityId:cell.id,sourceHandle:cell.handle}});
  }
  return {schema,profile:"unisec-authored-cell-heading-and-rating-declaration-v1",sourceSha256:sha,sourceTable:"texts" as const,sourceTables:["texts"],
    sourceSnapshots:{texts:snapshot},snapshotId:"cad-electrical-unit-text:"+hash([schema,sha,snapshot]),sourceRowsRead:texts.length,sourceTableReadComplete:true,
    selectedSourceRowCount:lines.length+blocked.length,lines,blocked,sourceTitleBlocks:[],
    sourceProductDeclarations:declaration.map(cell=>({sourceEntityId:cell.id,sourceHandle:cell.handle,rawText:cell.raw,readableText:cell.value,
      bindingStatus:"product_family_context_not_bound_to_a_unit_cabinet_or_design_region"})),
    approvedQuantity:null,installationQuantity:null,drawingBoqComplete:false,automaticPromotionAllowed:false,requiresHumanReview:true,
    scope:"authored_product_cell_text_review_not_bom_inference",
    instruction:"Source-authored cell headings only. A cell number identifies source text, not an installed count or full cabinet/device identity. Keep repeated numbers at different source positions separate. Product-family header ratings are unbound context; do not inherit them into every unit or concatenate distant design-region text. Preserve exact type spelling including mixed Cyrillic/Latin glyphs; do not fix lookalikes. Spare/reserve descriptions and alternatives are not selected equipment. Split values such as 63 / 0 / kVA are raw text, never quantities. Manufacturer, catalogue number, configuration and physical quantities remain unestablished."};
}
