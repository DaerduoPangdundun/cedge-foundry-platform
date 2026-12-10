import {createHash} from "node:crypto";
import {electricalSourceCellText} from "./platform_core_runtime_cad_electrical_text_bom.js";

type Row=Record<string,unknown>;
const schema="cad-electrical-symbol-properties-review-v1";
const text=(value:unknown)=>typeof value==="string"?value.trim():"";
const object=(value:unknown):value is Row=>!!value&&typeof value==="object"&&!Array.isArray(value);
const hash=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const coordinate=(value:unknown)=>typeof value==="number"&&Number.isFinite(value)?value:
  typeof value==="string"&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/iu.test(value.trim())&&Number.isFinite(Number(value))?Number(value):null;

/** Non-EPLAN authored properties stay source labels, not silently promoted full device identities. */
export function aggregateCadElectricalProperties(inserts:Row[],texts:Row[],insertSnapshot:string,textSnapshot:string,sha:string){
  if(!/^[a-f0-9]{64}$/u.test(sha)||!insertSnapshot||!textSnapshot)throw Error("Invalid electrical property source identity");
  const drawingId=`cad-drawing:${sha.slice(0,32)}`,seen=new Set<string>(),lines:Array<ReturnType<typeof propertyLine>>=[];
  const blocked:Array<{sourceTable:"inserts";sourceEntityId:string;sourceHandle:string;reason:string;candidateQuantity:null;approvedQuantity:null;sourceAttributesJson:string;sourceAttributeEvidenceJson:string}>=[];
  let selected=0;
  for(const row of inserts){
    if(row.drawingId!==drawingId)throw Error("Mixed electrical property drawing identity");
    const id=text(row.entityId),handle=text(row.handle);if(!id||!handle||seen.has(id))throw Error("Missing or duplicate electrical property source identity");seen.add(id);
    let attrs:unknown;try{attrs=JSON.parse(String(row.attributesJson));}catch{continue;}
    if(!object(attrs))continue;
    // An exact observed property profile is necessary. Generic NO./TAGNUMBER,
    // colour, slot assignments and block names cannot activate this profile.
    const instrumentProfile=["I_TYPE","I_IDNO","I_TAG","I_LOC"].every(key=>Object.hasOwn(attrs,key))&&text(attrs.I_TYPE)==="DISCRETE";
    if(!(text(attrs.SYMBOL)||text(attrs.COIL)||["FA","FB","FC"].every(key=>text(attrs[key]))||instrumentProfile))continue;
    selected++;
    const reject=(reason:string)=>blocked.push({sourceTable:"inserts",sourceEntityId:id,sourceHandle:handle,reason,candidateQuantity:null,approvedQuantity:null,
      sourceAttributesJson:String(row.attributesJson),sourceAttributeEvidenceJson:typeof row.attributeEvidenceJson==="string"?row.attributeEvidenceJson:""});
    if(row.containerName!=="Model"||Number(row.rowCount)!==1||Number(row.columnCount)!==1){reject("symbol_property_placement_scope_unresolved");continue;}
    let witnesses:unknown;try{witnesses=JSON.parse(String(row.attributeEvidenceJson));}catch{reject("symbol_property_attribute_evidence_invalid");continue;}
    if(!Array.isArray(witnesses)||witnesses.some(value=>!object(value)||value.ownershipResolved===false)){
      reject("symbol_property_attribute_evidence_invalid");continue;
    }
    const evidence:Record<string,{rawValue:string;attributeHandle:string}>={};let valid=true;
    for(const [key,value]of Object.entries(attrs)){
      const matches=(witnesses as Row[]).filter(w=>w.tag===key);
      if(typeof value!=="string"||matches.length!==1||matches[0]!.value!==value||matches[0]!.duplicateDecodedTag!==false
        ||matches[0]!.tagEncodingAmbiguous!==false||!text(matches[0]!.attributeHandle)){valid=false;break;}
      evidence[key]={rawValue:value,attributeHandle:text(matches[0]!.attributeHandle)};
    }
    if(!valid){reject("symbol_property_attribute_ownership_ambiguous");continue;}
    if(instrumentProfile&&!["I_IDNO","I_TAG","I_LOC"].some(key=>text(attrs[key]))){
      reject("instrument_property_label_missing");continue;
    }
    lines.push(propertyLine(row,attrs,evidence,sha));
  }
  const notes:Array<{sourceEntityId:string;sourceHandle:string;rawText:string;readableText:string;bindingStatus:string}>=[];
  const noteIds=new Set<string>();
  for(const row of texts){
    if(row.drawingId!==drawingId)throw Error("Mixed electrical property note identity");
    if(row.containerName!=="Model"||!["TEXT","MTEXT"].includes(text(row.entityType)))continue;
    const raw=text(row.plainText)||text(row.text),readable=electricalSourceCellText(raw);
    if(!/[∗*#]|\bNOTES?\b|\bREFER\b|\bPUMP\s+STATION\b|\bAS\s+REQUIRED\b|\bI\/?O\s+DEPENDENT\b|\bVALVE\s+OPERATION\b/iu.test(readable))continue;
    const id=text(row.entityId),handle=text(row.handle);if(!id||!handle||noteIds.has(id))throw Error("Missing or duplicate electrical property note source identity");noteIds.add(id);
    notes.push({sourceEntityId:id,sourceHandle:handle,rawText:raw,readableText:readable,bindingStatus:"document_context_not_bound_to_a_specific_component"});
  }
  return {schema,profile:"source-symbol-coil-fuse-or-discrete-instrument-properties-v2",sourceSha256:sha,sourceTable:"inserts" as const,sourceTables:["inserts","texts"],
    snapshotId:"cad-electrical-properties:"+hash([schema,sha,insertSnapshot,textSnapshot]),sourceSnapshots:{inserts:insertSnapshot,texts:textSnapshot},
    sourceRowsRead:inserts.length+texts.length,sourceTableReadComplete:true,selectedSourceRowCount:selected,lines,blocked,
    configurationNotes:notes,configurationNoteCount:notes.length,configurationNotesTruncated:false,
    sourceTitleBlocks:[],approvedQuantity:null,installationQuantity:null,drawingBoqComplete:false,automaticPromotionAllowed:false,requiresHumanReview:true,
    scope:"authored_symbol_property_review_not_bom_inference",
    instruction:"Non-EPLAN source property review only. SYMBOL/COIL and DISCRETE I_TYPE/I_IDNO/I_TAG/I_LOC values are authored labels, not proven full device identities. Keep each INSERT separate even when labels match. COLOR, NO., TAGNUMBER, slot names and ANSI function numbers must not supply device tags. I_IDNO can be a function designation; an empty I_TAG remains unknown. FA/FB/FC are source markings, not approved fuse quantities. Empty ratings and identifiers containing * or # remain unresolved. Context notes can describe placeholders or choices, but their applicability to a specific component is not established. Reference counts are not physical device counts; manufacturer, catalogue, cabinet scope and procurement quantities are not inferred."};
}

function propertyLine(row:Row,attrs:Row,evidence:Record<string,{rawValue:string;attributeHandle:string}>,sha:string){
  const symbol=text(attrs.SYMBOL)||null,coil=text(attrs.COIL)||null;
  const sourceMarkingLabels=Object.fromEntries(["FA","FB","FC"].filter(key=>text(attrs[key])).map(key=>[key,text(attrs[key])]));
  const placeholder=Object.entries(attrs).filter(([,value])=>typeof value==="string"&&/(?:[∗*#?]|\bX{2,}\b)/u.test(value)).map(([key])=>key);
  return {lineId:"electrical-source-symbol:"+hash([sha,row.entityId]).slice(0,32),sourceSha256:sha,sourceTable:"inserts" as const,
    sourceEntityId:text(row.entityId),sourceHandle:text(row.handle),sourceBlock:text(row.blockName),sourceLayer:text(row.layer),
    sourceSymbolLabel:symbol,sourceCoilLabel:coil,sourceMarkingLabels,
    ...(["I_TYPE","I_IDNO","I_TAG","I_LOC"].every(key=>Object.hasOwn(attrs,key))&&text(attrs.I_TYPE)==="DISCRETE"
      ?{sourceInstrumentProperties:Object.fromEntries(["I_TYPE","I_IDNO","I_TAG","I_LOC"].map(key=>[key,attrs[key]]))}:{}),
    deviceTag:null,definitionName:text(row.blockName),
    sourcePosition:{x:coordinate(row.insertX),y:coordinate(row.insertY),z:coordinate(row.insertZ),rotation:coordinate(row.rotation),coordinateSystem:"native_model_coordinates",unit:"source_drawing_units"},
    fieldEvidence:evidence,sourcePlaceholderFields:placeholder,unresolvedSourceFields:Object.keys(attrs).filter(key=>!text(attrs[key])),
    referenceRoleHints:coil?["source_coil_label_property_present"]:[],nativeReferenceCount:1,candidateQuantity:null,quantityUnit:"electrical_symbol_review",unit:"electrical_symbol_review",
    manufacturer:null,catalogNumber:null,approvedQuantity:null,installationQuantity:null,physicalIdentityConfirmed:false,procurementEligible:false,requiresHumanReview:true,
    automaticPromotionAllowed:false,crossScopeQuantitiesAdditive:false,quantityStatus:"symbol_properties_require_component_identity_review",
    scope:"single_source_symbol_property_reference",unresolvedFields:["deviceTag","component_role","physical_quantity","manufacturer","catalogNumber","cabinet_identity",...(placeholder.length?["configuration_placeholders"]:[])]};
}
