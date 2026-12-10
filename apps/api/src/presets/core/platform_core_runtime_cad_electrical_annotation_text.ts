import {createHash} from "node:crypto";
import {electricalSourceCellText} from "./platform_core_runtime_cad_electrical_text_bom.js";

type Row=Record<string,unknown>;
const schema="cad-electrical-text-annotation-review-v1";
const string=(value:unknown)=>typeof value==="string"?value:"";
const coordinate=(value:unknown)=>typeof value==="number"&&Number.isFinite(value)?value
  :typeof value==="string"&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu.test(value.trim())&&Number.isFinite(Number(value))?Number(value):null;
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const readable=(raw:string)=>electricalSourceCellText(raw).replace(/%%[uUoO]/gu,"").trim();

/** Literal labels in a source-qualified MCC diagram. Neither a parenthesized
 * number nor the number of text appearances establishes physical quantity. */
export function aggregateCadElectricalAnnotationText(texts:Row[],snapshot:string,sha:string){
  if(!/^[a-f0-9]{64}$/u.test(sha)||!snapshot)throw Error("Invalid electrical annotation source identity");
  const drawingId=`cad-drawing:${sha.slice(0,32)}`,seen=new Set<string>();
  const cells:Array<{row:Row;id:string;handle:string;field:string;raw:string;value:string}>=[];
  for(const row of texts){
    if(row.drawingId!==drawingId)throw Error("Mixed electrical annotation drawing identity");
    const id=string(row.entityId),handle=string(row.handle);
    if(!id||!handle||seen.has(id))throw Error("Missing or duplicate electrical annotation source identity");
    seen.add(id);
    if(row.containerName!=="Model"||!["TEXT","MTEXT"].includes(string(row.entityType)))continue;
    const field=typeof row.text==="string"?"text":"plainText",raw=string(row[field]),value=readable(raw);
    if(value)cells.push({row,id,handle,field,raw,value});
  }
  const declarations=cells.filter(cell=>/^TYPICAL\b/iu.test(cell.value)
    &&/\b(?:MCC|MOTOR\s+CONTROL\s+CENTER)\b/iu.test(cell.value)&&/\b(?:DIAGRAM|ELEVATION)\b/iu.test(cell.value));
  const lines:Row[]=[],blocked:Row[]=[];
  if(declarations.length)for(const cell of cells){
    const marker=/^(PT|CT|GFCT)\s*\((\d{1,4})\)$/iu.exec(cell.value);
    const words=cell.value.split(/\s+/u);
    const product=/^[A-Z0-9][A-Z0-9_.()+/-]*(?:[ \t]+[A-Z0-9][A-Z0-9_.()+/-]*){1,5}[ \t]+(?:METER|RELAY)$/u.test(cell.value)
      &&words.slice(0,-1).some(word=>/[A-Z0-9]+[-/][A-Z0-9]+|[A-Z]+\d|\d[A-Z]+/u.test(word));
    const evidence={rawValue:cell.raw,sourceEntityId:cell.id,sourceHandle:cell.handle,sourceTextField:cell.field};
    if(!marker&&!product){
      if([...cell.value.matchAll(/\b(?:PT|CT|GFCT)\s*\(\d{1,4}\)/giu)].length>1){
        blocked.push({sourceTable:"texts",sourceEntityId:cell.id,sourceHandle:cell.handle,sourceDescription:cell.value,
          fieldEvidence:evidence,reason:"multiple_markers_in_single_text_role_and_positions_unresolved",candidateQuantity:null,approvedQuantity:null});
      }
      continue;
    }
    lines.push({lineId:"electrical-source-annotation:"+hash([schema,sha,cell.id]).slice(0,32),sourceTable:"texts",sourceSha256:sha,
      sourceEntityId:cell.id,sourceHandle:cell.handle,sourceAnnotationKind:marker?"symbol_number_literal":"product_label_literal",
      sourceDescription:cell.value,...(marker?{sourceMarkerText:marker[1],sourceNumberText:marker[2],sourceNumberRole:"not_established"}:{}),
      sourcePosition:{x:coordinate(cell.row.insertX),y:coordinate(cell.row.insertY),rotation:coordinate(cell.row.rotation),
        coordinateSystem:"native_model_coordinates",unit:"source_drawing_units"},
      deviceTag:null,manufacturer:null,catalogNumber:null,candidateQuantity:null,approvedQuantity:null,installationQuantity:null,
      quantityUnit:"electrical_annotation_review",unit:"electrical_annotation_review",quantityStatus:"annotation_not_physical_quantity",
      physicalIdentityConfirmed:false,procurementEligible:false,requiresHumanReview:true,automaticPromotionAllowed:false,crossScopeQuantitiesAdditive:false,
      unresolvedFields:["deviceTag","physical_quantity","manufacturer","catalogNumber","cabinet_or_circuit_membership"],
      scope:"single_source_annotation_not_equipment_or_bom",fieldEvidence:evidence});
  }
  return {schema,profile:"mcc-authored-marker-and-product-label-text-v1",sourceSha256:sha,sourceTable:"texts" as const,sourceTables:["texts"],
    sourceSnapshots:{texts:snapshot},snapshotId:"cad-electrical-text-annotation:"+hash([schema,sha,snapshot]),
    sourceRowsRead:texts.length,sourceTableReadComplete:true,selectedSourceRowCount:lines.length+blocked.length,lines,blocked,
    sourceDiagramDeclarations:declarations.map(cell=>({sourceEntityId:cell.id,sourceHandle:cell.handle,sourceTextField:cell.field,
      rawText:cell.raw,readableText:cell.value,bindingStatus:"source_diagram_context_not_component_membership_or_quantity"})),
    approvedQuantity:null,installationQuantity:null,drawingBoqComplete:false,automaticPromotionAllowed:false,requiresHumanReview:true,
    scope:"source_electrical_annotation_review_not_bom_inference"};
}
