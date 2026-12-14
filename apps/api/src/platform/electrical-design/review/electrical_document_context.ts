type Row=Record<string,unknown>;
const string=(value:unknown)=>typeof value==="string"?value:"";

/** Recognize document context when no supported parts/review rows were found.
 * These facts explain input limits; they never create equipment or quantity rows. */
export function cadElectricalDocumentContext(rows:Row[],sha:string,decode:(raw:string)=>string):{
  sourceDocumentContext?:Row;sourceDocumentEvidence?:Row[]
}{
  if(!/^[a-f0-9]{64}$/u.test(sha))throw Error("Invalid electrical document context source identity");
  const drawingId=`cad-drawing:${sha.slice(0,32)}`,seen=new Set<string>();
  const cells:Array<{id:string;handle:string;type:string;raw:string;field:string;value:string}>=[];
  for(const row of rows){
    if(row.drawingId!==drawingId)throw Error("Mixed electrical document context drawing identity");
    const id=string(row.entityId),handle=string(row.handle);
    if(!id||!handle||seen.has(id))throw Error("Missing or duplicate electrical document context identity");seen.add(id);
    if(row.containerName!=="Model"||!["TEXT","MTEXT","ATTRIB"].includes(string(row.entityType)))continue;
    const field=typeof row.text==="string"?"text":"plainText",raw=string(row[field]);
    const value=decode(raw).replace(/%%[uUoO]/gu,"").trim();
    if(value)cells.push({id,handle,type:string(row.entityType),raw,field,value});
  }
  const body=cells.filter(cell=>cell.type!=="ATTRIB"),unique=(values:string[])=>[...new Set(values)];
  const brand=cells.filter(cell=>/\bSM\s*AIR\s*SET\b/iu.test(cell.value));
  const views=body.filter(cell=>/^(?:FRONT VIEW|SIDE VIEW|FLOOR IMPACT)$/iu.test(cell.value));
  const formPatterns=[/No\.\s*of\s*diagram/iu,/Based\s*on\s*drawout\s*element/iu,/Rated\s+voltage/iu];
  const form=body.filter(cell=>formPatterns.some(pattern=>pattern.test(cell.value)));
  let sourceDocumentContext:Row|undefined,evidence:typeof cells=[];
  if(brand.length&&views.length){
    const titles=cells.filter(cell=>cell.type==="ATTRIB"&&/\b(?:VIEW|OVERVIEW)\b/iu.test(cell.value));
    const labels=body.filter(cell=>/^[A-Z][A-Z0-9-]{1,10}(?:\s*\/\s*[A-Z][A-Z0-9-]{1,10})?$/u.test(cell.value));
    const features=body.filter(cell=>/\b\d+\s+Holes?\b/iu.test(cell.value));
    sourceDocumentContext={kind:"electrical_product_views",profile:"source-sm-airset-view-labels-v1",
      frameTitles:unique(titles.map(cell=>cell.value)).slice(0,8),viewLabels:unique(views.map(cell=>cell.value)),
      shortSourceLabels:unique(labels.map(cell=>cell.value)).slice(0,12),featureNotes:unique(features.map(cell=>cell.value)).slice(0,8),
      numericTextRecords:body.filter(cell=>/^[+-]?\d+(?:\.\d+)?$/u.test(cell.value)).length,
      frameTitlesAndLabelsBoundToEquipment:false,dimensionAssociationEstablished:false,measurementUnitsRead:false,
      physicalQuantityEstablished:false,procurementBomEstablished:false,
      instruction:"Product-view context only. Frame titles and short labels may differ; preserve them separately without assigning cabinet/catalogue identity. Numeric text and hole notes are not device quantities. Dimension association and units require separate evidence."};
    evidence=[...brand,...titles,...views,...labels,...features];
  }else if(formPatterns.every(pattern=>form.some(cell=>pattern.test(cell.value)))){
    sourceDocumentContext={kind:"configuration_request_form",profile:"drawout-diagram-and-rated-voltage-fields-v1",
      formFieldTexts:unique(form.map(cell=>cell.value)).slice(0,12),configurationSelectionEstablished:false,
      physicalQuantityEstablished:false,procurementBomEstablished:false,
      instruction:"Configuration form fields are not selected equipment. Graphics/checkbox selection, configuration, quantities and catalogue identity are not established by this text profile. Do not select alternatives or turn a stated voltage into a device quantity."};
    evidence=form;
  }
  if(!sourceDocumentContext)return {};
  const byId=new Map(evidence.map(cell=>[cell.id,cell]));
  return {sourceDocumentContext:{...sourceDocumentContext,detailsResultPath:"sourceDocumentEvidence"},
    sourceDocumentEvidence:[...byId.values()].map(cell=>({sourceTable:"texts",sourceEntityId:cell.id,sourceHandle:cell.handle,
      sourceTextField:cell.field,rawValue:cell.raw,readableText:cell.value,sourceEntityType:cell.type}))};
}
