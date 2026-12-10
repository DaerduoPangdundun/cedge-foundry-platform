import {holeNoteDecimal as positiveDecimal,holeNoteUnitPattern as dimensionUnit,
  readHoleNoteUnit as declaredDepthUnit,splitCadHoleNote} from './cad_hole_note_terms.js';

const holeMarker=String.raw`(?:TAPPED\s+HOLES?|THREADED\s+HOLES?|TAPPED|TAP|螺[纹紋]孔|攻[丝絲牙])`;
const prefixMarker=new RegExp(`^(${holeMarker})(?:\\s*[:：]\\s*|\\s+|(?=[Mm#0-9]))`,'iu');
const suffixMarker=new RegExp(`^\\s*(${holeMarker})(?=\\s|$|通孔|盲孔|[,:：])`,'iu');
const countPrefix=/^(\d{1,5})\s*(?:[x×]|个|個|处|處|-(?=\s*[M#]))\s*/iu;
const metricThread=new RegExp(String.raw`^[Mm](${positiveDecimal})(?:\s*[xX×]\s*(${positiveDecimal}))?(?:\s*-?\s*([1-9][GH](?:[1-9][GH])?))?`,'u');
const unifiedThread=/^(\d{1,2} \d{1,2}\/\d{1,2}|\d{1,2}\/\d{1,2}|#?\d{1,2}|(?:\d{1,2})?\.\d{1,6})\s*-\s*([1-9]\d{0,2})\s*(UNC|UNF|UNEF)(?:\s*-?\s*([123]B))?/iu;
const handedness=/^\s*-?\s*(LH|RH|左旋|右旋)(?=\s|$|[,，;；])/iu;
const endCondition=/^(?:THRU|THROUGH(?:\s+ALL)?|BLIND|通孔|通[钻鑽]|盲孔)$/iu;
const measureLabel=String.raw`(THREAD\s+DEPTH|TAP\s+DEPTH|TAP\s+DRILL\s+DEPTH|DRILL\s+DEPTH|HOLE\s+DEPTH|TAP\s+DRILL(?:\s+DIA(?:METER)?\.?)?|螺[纹紋]深度?|攻[丝絲牙]深度?|底孔深度?|[钻鑽]孔深度?|孔深度?|底孔直[径徑])`;
const measurePattern=new RegExp(String.raw`^${measureLabel}\s*[:：=]?\s*(%%[cC]|[Øø⌀Φφ])?\s*(${positiveDecimal})(?:\s*${dimensionUnit})?$`,'iu');
const drillLinePattern=new RegExp(String.raw`^(?:%%[cC]|[Øø⌀Φφ])?\s*(${positiveDecimal})(?:\s*${dimensionUnit})?\s+DRILL\s+(.+)$`,'iu');
const depthAmount=new RegExp(String.raw`^(${positiveDecimal})(?:\s*${dimensionUnit})?\s+DEEP$`,'iu');
const drillDiameter=/^(?:TAP\s+DRILL(?:\s+DIA(?:METER)?\.?)?|底孔直[径徑])$/iu;
const threadDepth=/^(?:THREAD\s+DEPTH|TAP\s+DEPTH|螺[纹紋]深度?|攻[丝絲牙]深度?)$/iu;
const holeDepth=/^(?:HOLE\s+DEPTH|孔深度?)$/iu;

function readThreadDesignation(text:string){
  const metric=metricThread.exec(text);
  if(metric){
    const [,size,pitch,fitClass]=metric;
    if(Number(size)<=0||pitch&&Number(pitch)<=0)return;
    return {family:'metric_m' as const,nominalSize:size!,pitch:pitch??null,pitchUnit:pitch?'mm':null,
      threadsPerInch:null,series:null,fitClass:fitClass??null,notation:metric[0]};
  }
  const unified=unifiedThread.exec(text);
  if(!unified)return;
  const [,size,threads,series,fitClass]=unified;
  if(size!.includes('/')&&/^(?:\d{1,2} )?0+\/|\/0+$/u.test(size!))return;
  if(size!.includes('.')&&Number(size)<=0)return;
  return {family:'unified_inch' as const,nominalSize:size!,pitch:null,pitchUnit:null,
    threadsPerInch:Number(threads),series:series!.toUpperCase(),fitClass:fitClass?.toUpperCase()??null,notation:unified[0]};
}

function readThreadedHoleDeclaration(plainText:string){
  const fragments=splitCadHoleNote(plainText);
  let header=fragments.shift();
  if(!header)return;
  let count=countPrefix.exec(header);
  if(count){
    if(Number(count[1])<1)return;
    header=header.slice(count[0].length);
  }
  const measurements=[];
  const conditions=new Set<'blind'|'through'>();
  const drillLine=drillLinePattern.exec(header);
  if(drillLine){
    const [,diameter,unit,drillEnd]=drillLine;
    const drillDepth=depthAmount.exec(drillEnd!);
    if(Number(diameter)<=0||!drillDepth&&!endCondition.test(drillEnd!)||drillDepth&&Number(drillDepth[1])<=0)return;
    measurements.push({role:'tap_drill_diameter',value:diameter,unit:declaredDepthUnit(unit),clause:header});
    if(drillDepth)measurements.push({role:'drill_depth',value:drillDepth[1],unit:declaredDepthUnit(drillDepth[2]),clause:header});
    else conditions.add(/^(?:BLIND|盲孔)$/iu.test(drillEnd!)?'blind':'through');
    header=fragments.shift();
    if(!header)return;
    const threadCount=countPrefix.exec(header);
    if(threadCount){
      if(Number(threadCount[1])<1||count&&Number(count[1])!==Number(threadCount[1]))return;
      count??=threadCount;
      header=header.slice(threadCount[0].length);
    }
  }
  const before=prefixMarker.exec(header);
  if(before)header=header.slice(before[0].length);
  const thread=readThreadDesignation(header);
  if(!thread)return;
  let remainder=header.slice(thread.notation.length);
  const direction=handedness.exec(remainder);
  if(direction)remainder=remainder.slice(direction[0].length);
  const after=suffixMarker.exec(remainder);
  if(after)remainder=remainder.slice(after[0].length);
  if(!before&&!after&&!thread.fitClass)return;
  if(remainder&&!/^[\s,:]/u.test(remainder)&&!endCondition.test(remainder))return;
  const tail=remainder.trim().replace(/^[:,]\s*/u,'');
  const tapDepth=(before||after)&&depthAmount.exec(tail);
  if(tapDepth&&Number(tapDepth[1])>0){
    measurements.push({role:'thread_depth',value:tapDepth[1],unit:declaredDepthUnit(tapDepth[2]),clause:tail});
  }else if(tail)fragments.unshift(tail);
  const unresolvedClauses=[];
  for(const clause of fragments){
    if(endCondition.test(clause)){
      conditions.add(/^(?:BLIND|盲孔)$/iu.test(clause)?'blind':'through');
      continue;
    }
    const measure=measurePattern.exec(clause);
    if(!measure||Number(measure[3])<=0||measure[2]&&!drillDiameter.test(measure[1]!)){
      unresolvedClauses.push(clause);
      continue;
    }
    const [,label,,value,unit]=measure;
    measurements.push({role:drillDiameter.test(label!)?'tap_drill_diameter':threadDepth.test(label!)?'thread_depth':
      holeDepth.test(label!)?'hole_depth':'drill_depth',value,unit:declaredDepthUnit(unit),clause});
  }
  const measurementRoles=new Set(measurements.map(item=>item.role));
  const hasRepeatedMeasurementRole=measurementRoles.size!==measurements.length;
  const winding=direction?.[1]?.toUpperCase();
  return {declaredHoleCount:count?Number(count[1]):null,thread,handedness:winding?winding==='LH'||winding==='左旋'?'left':'right':null,
    threadHoleLabel:before?.[1]??after?.[1]??null,declaredEndCondition:conditions.size===1?[...conditions][0]:null,
    conflictingEndConditions:conditions.size>1,measurements,hasRepeatedMeasurementRole,unresolvedClauses};
}

export function reviewCadThreadedHoleAnnotations(records:readonly Record<string,string>[],sourceSha256:string,sourceSnapshotId:string){
  const items=records.flatMap(row=>{
    const text=row.plainText??row.text;
    if(!row.handle||typeof row.text!=='string'||!text||text.length>2048)return [];
    const declaration=readThreadedHoleDeclaration(text);
    return declaration?[{entityId:row.entityId??null,handle:row.handle,layer:row.layer??null,containerName:row.containerName??null,
      rawText:row.text,...declaration}]:[];
  });
  if(items.length)return {sourceSha256,sourceSnapshotId,items,quantityEligible:false};
}
