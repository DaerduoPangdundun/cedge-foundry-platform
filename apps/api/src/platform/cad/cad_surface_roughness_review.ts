import {holeNoteDecimal,splitCadHoleNote} from './cad_hole_note_terms.js';
import {quantityDecimal,quantityFormat,quantityMultiply} from './quantities/quantity_decimal.js';

const heading=/^(SURFACE\s+(?:FINISH|ROUGHNESS|TEXTURE)|FINISH|ROUGHNESS|表面粗糙度|粗糙度|表面纹理|表面紋理)\s*[:：=]?\s*/iu;
const parameter=String.raw`(RMAX|RA|RZ|RQ|RT)`;
const unit=String.raw`(μm|µm|um|micromet(?:er|re)s?|微米|μin\.?|µin\.?|uin\.?|microinch(?:es)?|微英寸|mm|毫米)`;
const limit=String.raw`(<=|>=|≤|≥|<|>|=|MAX(?:IMUM)?\.?|MIN(?:IMUM)?\.?|上限|下限|最大|最小)`;
const single=new RegExp(String.raw`^${parameter}\s*:?\s*${limit}?\s*(${holeNoteDecimal})\s*${unit}?\s*${limit}?$`,'iu');
const range=new RegExp(String.raw`^${parameter}\s*[:=]?\s*(${holeNoteDecimal})\s*(?:[-–—~]|TO|至)\s*(${holeNoteDecimal})\s*${unit}?$`,'iu');
const compoundMarker=new RegExp(String.raw`(?=\s*${parameter}\s*(?:${limit}\s*)?\d)`,'iu');
const grade=/^N(?:[1-9]|1[0-2])$/iu;
const qualifier=(text:string|undefined)=>{
  if(!text)return 'unspecified';
  if(/^(?:<=|≤|MAX(?:IMUM)?\.?|上限|最大)$/iu.test(text))return 'at_most';
  if(/^(?:>=|≥|MIN(?:IMUM)?\.?|下限|最小)$/iu.test(text))return 'at_least';
  return text==='<'?'less_than':text==='>'?'greater_than':'equal';
};

function dimension(value:string,rawUnit:string|undefined){
  const canonicalUnit=rawUnit?/^(?:mm|毫米)$/iu.test(rawUnit)?'mm':/^(?:[μµu]in\.?|microinch(?:es)?|微英寸)$/iu.test(rawUnit)?'uin':'um':null;
  const micrometres=canonicalUnit?quantityFormat(quantityMultiply(quantityDecimal(value.startsWith('.')?`0${value}`:value),
    quantityDecimal(canonicalUnit==='uin'?'0.0254':canonicalUnit==='mm'?'1000':'1')),12):null;
  return {value,declaredUnit:rawUnit??null,canonicalUnit,micrometres};
}

function readRequirement(clause:string,hasHeading:boolean){
  const span=range.exec(clause);
  if(span){
    const [,metric,minimum,maximum,sourceUnit]=span;
    if(!hasHeading&&!sourceUnit&&!/^R(?:a|z|q|t|max)\s/u.test(clause)||Number(minimum)<=0||Number(maximum)<Number(minimum))return;
    return {parameter:metric!.toUpperCase(),sourceClause:clause,kind:'range' as const,
      minimum:dimension(minimum!,sourceUnit),maximum:dimension(maximum!,sourceUnit)};
  }
  const match=single.exec(clause);
  if(!match)return;
  const [,metric,before,value,sourceUnit,after]=match;
  if(!hasHeading&&!sourceUnit&&!before&&!after&&!/^R(?:a|z|q|t|max)[\s\d]/u.test(clause)||
    before&&after&&qualifier(before)!==qualifier(after)||Number(value)<=0)return;
  return {parameter:metric!.toUpperCase(),sourceClause:clause,kind:'single' as const,relation:qualifier(before??after),
    ...dimension(value!,sourceUnit)};
}

export function readCadSurfaceRoughnessAnnotations(records:readonly Record<string,string>[],sourceSha256:string,sourceSnapshotId:string){
  const items=records.flatMap(row=>{
    const text=row.plainText??row.text;
    if(!row.handle||typeof row.text!=='string'||!text||text.length>2048)return [];
    const declarations=[],grades=[],unresolvedClauses=[];
    let hasHeading=false;
    for(const rawClause of splitCadHoleNote(text)){
      const label=heading.exec(rawClause);
      hasHeading ||= Boolean(label);
      const content=label?rawClause.slice(label[0].length):rawClause;
      const clauses=content.split(/[,，/]/u).flatMap(part=>{
        const value=part.trim();
        if(readRequirement(value,hasHeading))return [value];
        // Split only a second complete roughness parameter inside the same note.
        const next=value.slice(2).search(compoundMarker);
        return next>=0?[value.slice(0,next+2).trim(),value.slice(next+2).trim()]:[value];
      });
      for(const clause of clauses){
        if(!clause)continue;
        const declaration=readRequirement(clause,hasHeading);
        if(declaration)declarations.push(declaration);
        else if(hasHeading&&grade.test(clause))grades.push(clause);
        else unresolvedClauses.push(clause);
      }
    }
    if(!declarations.length&&!grades.length)return [];
    return [{entityId:row.entityId??null,handle:row.handle,layer:row.layer??null,containerName:row.containerName??null,rawText:row.text,
      declarations,grades,unresolvedClauses}];
  });
  if(items.length)return {sourceSha256,sourceSnapshotId,items,quantityEligible:false};
}
