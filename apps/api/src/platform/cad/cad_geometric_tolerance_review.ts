import {cadGeometricToleranceTerms,foldCadSourceTerm,indexCadSourceTerms,readCadSourceIdentifierConcept} from './cad_source_terms.js';
import {cadDenied} from './cad_source.js';

export const CAD_GEOMETRIC_TOLERANCE_TABLE='geometric_tolerances';
export const CAD_GEOMETRIC_TOLERANCE_FIELDS=new Set(['drawingId','entityId','handle','ownerHandle','ordinal','containerName','section',
  'entityType','layer','dimensionStyle','controlText','controlRowsJson','insertX','insertY','insertZ','parseStatus','placementStatus','styleResolutionStatus']);
export const CAD_GEOMETRIC_TOLERANCE_FILTERS=new Set(['entityId','handle','containerName','section','layer']);

const characteristicTerms=indexCadSourceTerms(cadGeometricToleranceTerms);
type Characteristic=keyof typeof cadGeometricToleranceTerms;
// Autodesk ObjectARX AcDbFcf::setText assigns these codes in the gdt font.
const gdtCharacteristics:Readonly<Partial<Record<string,Characteristic>>>={j:'position',r:'concentricity',i:'symmetry',f:'parallelism',
  b:'perpendicularity',a:'angularity',g:'cylindricity',c:'flatness',e:'circularity',u:'straightness',d:'surface_profile',
  k:'line_profile',h:'circular_runout',t:'total_runout'};
const glyph=String.raw`\{\\[Ff][Gg][Dd][Tt];([a-z])\}`;
const characteristicGlyph=new RegExp(`^${glyph}$`,'u');
const amountCell=new RegExp(`^(?:${glyph}|(%%[cC]|[Øø⌀]))?\\s*((?:\\d{1,15}(?:\\.\\d{1,12})?|\\.\\d{1,12}))\\s*(?:${glyph})?$`,'u');
const datumCell=new RegExp(`^([A-Z]{1,2})\\s*(?:${glyph})?$`,'u');
const modifiers:Readonly<Partial<Record<string,string>>>={m:'maximum_material_condition',l:'least_material_condition',s:'regardless_of_feature_size'};

function readToleranceCell(raw:string,index:number){
  const match=amountCell.exec(raw.trim());
  if(!match)return;
  const [,prefix,diameterSymbol,value,suffix]=match;
  if(prefix&&prefix!=='n'||suffix&&!modifiers[suffix])return;
  return {index,raw,value,diameterMarked:prefix==='n'||Boolean(diameterSymbol),modifier:suffix?modifiers[suffix]:null};
}

function readDatumCell(raw:string,index:number){
  const match=datumCell.exec(raw.trim());
  if(!match||match[2]&&!modifiers[match[2]])return;
  return {index,raw,label:match[1],modifier:match[2]?modifiers[match[2]]:null};
}

function readFrameRow(cells:string[],sourceFieldsComplete:boolean){
  const header=cells[0]?.trim()??'',symbol=characteristicGlyph.exec(header);
  const characteristic=!sourceFieldsComplete?undefined:symbol?gdtCharacteristics[symbol[1]!]:
    readCadSourceIdentifierConcept(characteristicTerms,foldCadSourceTerm(header));
  // Only the complete AutoCAD frame layout exposes both tolerance positions
  // and all three ordered datum positions. Keep shortened rows as source cells.
  const structured=Boolean(characteristic)&&cells.length===6;
  const toleranceCells=structured?cells.slice(1,3).map(readToleranceCell):[];
  const datumCells=structured?cells.slice(3,6).map(readDatumCell):[];
  const expanded=structured&&toleranceCells.some(Boolean)&&
    cells.slice(1,3).every((raw,index)=>!raw.trim()||toleranceCells[index])&&
    cells.slice(3,6).every((raw,index)=>!raw.trim()||datumCells[index]);
  return {cells,characteristic:characteristic??null,characteristicBasis:characteristic?(symbol?'autodesk_gdt_code':'authored_text'):null,
    toleranceCells:expanded?toleranceCells.map(cell=>cell??null):null,datumCells:expanded?datumCells.map(cell=>cell??null):null};
}

function parseSourceJson(value:unknown){
  if(typeof value!=='string'||Buffer.byteLength(value)>32768)return cadDenied('Native geometric tolerance evidence is missing or oversized.',502);
  try{return JSON.parse(value);}catch{return cadDenied('Native geometric tolerance evidence is malformed.',502);}
}

export function reviewCadGeometricTolerancePage(records:Record<string,string>[],evidenceValues:(string|undefined)[],sourceSha256:string,
  sourceSnapshotId:string,filters:Record<string,string|string[]>={}){
  const identities=new Set<string>(),ordinals=new Set<string>();
  const items=records.map((row,index)=>{
    const evidence=parseSourceJson(evidenceValues[index]);
    const cells=parseSourceJson(row.controlRowsJson);
    const sourceFieldsComplete=row.parseStatus==='source_fields_preserved';
    if(row.drawingId!==`cad-drawing:${sourceSha256.slice(0,32)}`||!/^cad-entity:[0-9a-f]{32}$/u.test(row.entityId??'')||
      row.entityType!=='TOLERANCE'||!['ENTITIES','BLOCKS'].includes(row.section!)||!/^\d{1,16}$/u.test(row.ordinal??'')||
      !['source_fields_preserved','incomplete_source_fields'].includes(row.parseStatus!)||identities.has(row.entityId!)||ordinals.has(row.ordinal!)||
      evidence?.sourceDrawingSha256!==sourceSha256||evidence?.methodVersion!=='source-geometric-tolerance-v1'||
      !Number.isSafeInteger(evidence.ordinal)||evidence.ordinal!==Number(row.ordinal)||
      evidence.engineeringInterpretationApplied!==false||evidence.displayGeometryAvailable!==false||!Array.isArray(evidence.sourceIssues)||
      evidence.sourceIssues.some((issue:unknown)=>typeof issue!=='string')||sourceFieldsComplete!==(evidence.sourceIssues.length===0)||
      !Array.isArray(cells)||!cells.length||cells.some(row=>!Array.isArray(row)||!row.length||row.some(cell=>typeof cell!=='string'))||
      Object.entries(filters).some(([key,match])=>!(Array.isArray(match)?match:[match]).includes(row[key]!))) {
      return cadDenied('Native geometric tolerance evidence does not match its source frame.',502);
    }
    identities.add(row.entityId!);ordinals.add(row.ordinal!);
    return {entityId:row.entityId,handle:row.handle,rows:(cells as string[][]).map(row=>readFrameRow(row,sourceFieldsComplete)),
      sourceIssues:evidence.sourceIssues as string[]};
  });
  return {sourceSha256,sourceSnapshotId,items,engineeringInterpretationApplied:false,displayGeometryAvailable:false,quantityEligible:false};
}
