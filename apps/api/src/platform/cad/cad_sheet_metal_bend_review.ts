import {holeNoteDecimal,holeNoteUnitPattern,readHoleNoteUnit,splitCadHoleNote} from './cad_hole_note_terms.js';
import type {readCadModelEdgeContacts} from './cad_model_edge_contacts.js';

const heading=/^(?:SHEET\s+METAL\s+BEND|BEND|钣金折弯|鈑金折彎|折弯|折彎|弯折|彎折)(?=$|\s|[:：角半补補扣线線展]|[A-Z]*\d)/iu;
const mark=/^([A-Z0-9][A-Z0-9_-]{0,23})(?=\s*[:：])/iu;
const dimensionLabels=new Set(['R','T','BA','BD','K','K-FACTOR','ANGLE','RADIUS','THICKNESS']);
const dimensionTerms=[
  ['inside_radius',String.raw`IN(?:SIDE|NER)\s+(?:BEND\s+)?RADIUS|内(?:侧|側)?(?:弯曲|彎曲|折弯|折彎)?半[径徑]`],
  ['outside_radius',String.raw`OUT(?:SIDE|ER)\s+(?:BEND\s+)?RADIUS|外(?:侧|側)?(?:弯曲|彎曲|折弯|折彎)?半[径徑]`],
  ['unspecified_radius',String.raw`(?:BEND\s+)?RADIUS|R|(?:折弯|折彎)?半[径徑]`],
  ['thickness',String.raw`(?:(?:SHEET|MATERIAL)\s+)?THICKNESS|[板料]厚(?:度)?|T`],
  ['bend_allowance',String.raw`BEND\s+ALLOWANCE|BA|折弯补偿|折彎補償|折弯展开量|折彎展開量`],
  ['bend_deduction',String.raw`BEND\s+DEDUCTION|BD|折弯扣除(?:量)?|折彎扣除(?:量)?`],
  ['first_tangent_length',String.raw`(?:STRAIGHT\s+LEG|TANGENT\s+LENGTH)\s*1|(?:直段|切线段|切線段)\s*1`],
  ['second_tangent_length',String.raw`(?:STRAIGHT\s+LEG|TANGENT\s+LENGTH)\s*2|(?:直段|切线段|切線段)\s*2`],
  ['bend_line_length',String.raw`(?:BEND|FOLD)\s+LINE\s+LENGTH|(?:折弯|折彎)线[长長](?:度)?|折彎線長(?:度)?`],
] as const;
const lengths=dimensionTerms.map(([kind,labels])=>({kind,pattern:new RegExp(
  String.raw`^(?:${labels})\s*[:=]?\s*(${holeNoteDecimal})(?:\s*${holeNoteUnitPattern})?$`,'iu')}));
const angle=new RegExp(String.raw`^(BEND(?:ING)?\s+ANGLE|OPEN(?:ING)?\s+ANGLE|(?:INSIDE\s+)?INCLUDED\s+ANGLE|ANGLE|折[弯彎]角(?:度)?|内夹角|內夾角|开口角|開口角|角度)\s*[:=]?\s*(${holeNoteDecimal})\s*(°|%%D|DEG(?:REES?)?|度|RAD(?:IANS?)?)?$`,'iu');
const kFactor=new RegExp(String.raw`^(?:K(?:[- ]?FACTOR)?|K[系係][数數])\s*[:=]?\s*(${holeNoteDecimal})$`,'iu');
const direction=/^(?:BEND\s+)?(UP|DOWN|向上(?:折弯|折彎)?|向下(?:折弯|折彎)?)$/iu;
const angleKind=(label:string)=>/^(?:OPEN|INCLUDED|INSIDE|内夹角|內夾角|开口角|開口角)/iu.test(label)?'included_angle':
  /^(?:BEND|折[弯彎])/iu.test(label)?'bend_angle':'unspecified_angle';
const uniqueNumber=(values:number[])=>values.length>0&&values.every(value=>Math.abs(value-values[0]!)<=1e-9)?values[0]!:null;

export function readCadBendNote(text:string){
  const clauses=splitCadHoleNote(text).flatMap(clause=>clause.split(/[,，]/u).map(part=>part.trim()).filter(Boolean));
  const first=clauses.shift();
  const lead=first?heading.exec(first):null;
  if(!lead)return;
  let tail=first!.slice(lead[0].length).trim();
  const candidateMark=mark.exec(tail);
  const sourceMark=candidateMark&&!dimensionLabels.has(candidateMark[1]!.toUpperCase())?candidateMark:null;
  if(sourceMark)tail=tail.slice(sourceMark[0].length);
  tail=tail.replace(/^[:：]\s*/u,'');
  if(angle.test(first!)||lengths.some(({pattern})=>pattern.test(first!)))clauses.unshift(first!);
  else if(tail)clauses.unshift(tail);
  const lengthDeclarations:Array<{kind:typeof dimensionTerms[number][0];value:string;unit:ReturnType<typeof readHoleNoteUnit>;sourceClause:string}>=[];
  const angleDeclarations=[],kFactorDeclarations=[],unresolvedClauses=[];
  const directions=new Set<'up'|'down'>();
  for(const clause of clauses){
    const d=direction.exec(clause);
    if(d){directions.add(/^(?:UP|向上)/iu.test(d[1]!)?'up':'down');continue;}
    const a=angle.exec(clause);
    if(a&&Number(a[2])>0){
      const unit=a[3]?/^RAD/iu.test(a[3])?'rad':'deg':null;
      const angleDegrees=unit===null?null:unit==='rad'?Number(a[2])*180/Math.PI:Number(a[2]);
      if(angleDegrees!==null&&(angleDegrees<=0||angleDegrees>=180)){unresolvedClauses.push(clause);continue;}
      angleDeclarations.push({kind:angleKind(a[1]!),value:a[2]!,unit,angleDegrees,sourceClause:clause});continue;
    }
    const factor=kFactor.exec(clause);
    if(factor&&Number(factor[1])<=1){kFactorDeclarations.push({value:factor[1]!,sourceClause:clause});continue;}
    const found=lengths.flatMap(({kind,pattern})=>{
      const m=pattern.exec(clause);
      return m?[{kind,value:m[1]!,unit:readHoleNoteUnit(m[2]),sourceClause:clause}]:[];
    })[0];
    if(found&&(Number(found.value)>0||found.kind==='inside_radius'))lengthDeclarations.push(found);
    else unresolvedClauses.push(clause);
  }
  if(!lengthDeclarations.length&&!angleDeclarations.length&&!kFactorDeclarations.length&&!directions.size)return;
  const millimetreValue=(kind:typeof dimensionTerms[number][0])=>{
    const entries=lengthDeclarations.filter(dimension=>dimension.kind===kind);
    return entries.some(entry=>entry.unit===null)?null:uniqueNumber(entries.map(entry=>Number(entry.value)*(entry.unit==='in'?25.4:1)));
  };
  const identifiedAngles=angleDeclarations.filter(entry=>entry.kind!=='unspecified_angle');
  const bendAngleDegrees=identifiedAngles.some(entry=>entry.angleDegrees===null)?null:uniqueNumber(identifiedAngles.map(entry=>
    entry.kind==='included_angle'?180-entry.angleDegrees!:entry.angleDegrees!));
  const insideRadiusMm=millimetreValue('inside_radius'),thicknessMm=millimetreValue('thickness');
  const factor=uniqueNumber(kFactorDeclarations.map(entry=>Number(entry.value)));
  const bendAllowanceFromKFactorMm=bendAngleDegrees===null||insideRadiusMm===null||thicknessMm===null||factor===null?null:
    Math.PI*bendAngleDegrees/180*(insideRadiusMm+factor*thicknessMm);
  const bendAllowanceWrittenMm=millimetreValue('bend_allowance'),bendDeductionWrittenMm=millimetreValue('bend_deduction');
  const allowances=lengthDeclarations.filter(entry=>entry.kind==='bend_allowance');
  const allowanceAgreesAtWrittenPrecision=bendAllowanceFromKFactorMm!==null&&bendAllowanceWrittenMm!==null?allowances.every(entry=>{
    const lastPlace=10**-(entry.value.split('.')[1]?.length??0);
    const value=bendAllowanceFromKFactorMm/(entry.unit==='in'?25.4:1);
    return Math.abs(value-Number(entry.value))<=lastPlace/2+Math.abs(value)*1e-12;
  }):null;
  const a=millimetreValue('first_tangent_length'),b=millimetreValue('second_tangent_length');
  const tangentLengths=a===null||b===null?null:a+b;
  return {bendMark:sourceMark?.[1]??null,direction:directions.size===1?[...directions][0]:null,conflictingDirections:directions.size>1,
    lengthDeclarations,angleDeclarations,kFactorDeclarations,unresolvedClauses,
    bendAngleDegrees,insideRadiusMm,thicknessMm,kFactor:factor,bendAllowanceWrittenMm,bendDeductionWrittenMm,bendAllowanceFromKFactorMm,
    allowanceAgreesAtWrittenPrecision,bendLineLengthDeclaredMm:millimetreValue('bend_line_length'),
    developedLengthFromWrittenAllowanceMm:tangentLengths===null||bendAllowanceWrittenMm===null?null:tangentLengths+bendAllowanceWrittenMm,
    developedLengthFromKFactorMm:tangentLengths===null||bendAllowanceFromKFactorMm===null?null:tangentLengths+bendAllowanceFromKFactorMm};
}

export function readCadSheetMetalBendAnnotations(records:readonly Record<string,string>[],sourceSha256:string,sourceSnapshotId:string){
  const items=records.flatMap(row=>{
    const text=row.plainText??row.text;
    if(!row.handle||typeof row.text!=='string'||!text||text.length>2048)return [];
    const bend=readCadBendNote(text);
    return bend?[{entityId:row.entityId??null,handle:row.handle,layer:row.layer??null,containerName:row.containerName??null,
      rawText:row.text,...bend}]:[];
  });
  if(items.length)return {sourceSha256,sourceSnapshotId,items,quantityEligible:false};
}

export function reviewCadBendLineGeometry(annotations:NonNullable<ReturnType<typeof readCadSheetMetalBendAnnotations>>['items'],
  contacts:NonNullable<Awaited<ReturnType<typeof readCadModelEdgeContacts>>>,scaleToMeters:string|null){
  const byId=new Map(annotations.map(note=>[note.entityId,note]));
  const items=contacts.items.flatMap(item=>{
    const note=item.annotationEntityId===null?undefined:byId.get(item.annotationEntityId);
    if(!note)return [];
    const edge=item.linkedArrows.length===1&&'edge' in item.linkedArrows[0]!?item.linkedArrows[0]!.edge:undefined;
    const scaled=edge?.entityType==='LINE'&&scaleToMeters!==null?edge.sourceLengthRaw*Number(scaleToMeters)*1000:NaN;
    const linkedLineLengthMm=Number.isFinite(scaled)&&scaled>0?scaled:null;
    const declared=note.bendLineLengthDeclaredMm;
    return [{...item,linkedLineLengthMm,declaredBendLineLengthMatches:linkedLineLengthMm!==null&&declared!==null
      ?Math.abs(linkedLineLengthMm-declared)<=Math.max(1e-8,linkedLineLengthMm*1e-7):null}];
  });
  return {...contacts,items};
}
