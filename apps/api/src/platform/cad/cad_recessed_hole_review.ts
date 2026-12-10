import {holeNoteDecimal,holeNoteUnitPattern,readHoleNoteUnit,splitCadHoleNote} from './cad_hole_note_terms.js';
import {quantityDecimal,quantityMultiply,quantitySubtract} from './quantities/quantity_decimal.js';

const length=String.raw`(${holeNoteDecimal})(?:\s*${holeNoteUnitPattern})?`;
const diameter=String.raw`(?:%%C|[Øø⌀Φφ])`;
const step=String.raw`(COUNTER\s*BORE|C['’.]?\s*BORE|⌴|圆柱形?沉孔|圓柱形?沉孔|柱形沉孔|平底沉孔|SPOT\s*FACE|S['’]?FACE|锪平(?:面)?|鍃平(?:面)?)`;
const sink=String.raw`(COUNTER\s*SINK|C['’.]?\s*SINK|⌵|沉头孔|沉頭孔|锥形沉孔|錐形沉孔)`;
const spotface=/^(?:SPOT\s*FACE|S['’]?FACE|[锪鍃]平(?:面)?)$/iu;
const degrees=String.raw`(${holeNoteDecimal})\s*(?:°|%%D|度)`;
const countPrefix=new RegExp(String.raw`^(\d{1,5})\s*(?:[X×]|个|個|处|處|-(?=\s*${diameter}))\s*`,'iu');
const baseLine=new RegExp(String.raw`^(?:${diameter}\s*|孔[径徑]\s*[:=]?\s*)?${length}(?:\s*(DRILL\b|[钻鑽]孔))?(?:\s*(THRU|THROUGH(?:\s+ALL)?|通孔|BLIND|盲孔)|(?:\s+|(?=深))(深度?)?\s*${length}\s*(DEEP)?)$`,'iu');
const stepFirst=new RegExp(String.raw`^${step}\s*[:=]?\s*(?:${diameter}\s*)?${length}(?:\s*(?:[X×]|DEPTH\b|深度?|↧)\s*${length}(?:\s+DEEP)?)?$`,'iu');
const stepAfterDiameter=new RegExp(String.raw`^(?:${diameter}\s*)?${length}\s+${step}\s+${length}\s+DEEP$`,'iu');
const sinkFirst=new RegExp(String.raw`^${sink}\s*[:=]?\s*(?:${diameter}\s*)?${length}(?:\s*[X×]\s*${degrees})?$`,'iu');
const sinkAngleFirst=new RegExp(String.raw`^${degrees}\s+${sink}\s+TO\s+(?:${diameter}\s*)?${length}$`,'iu');
const explicitDiameter=new RegExp(String.raw`^(?:${diameter}|孔[径徑])`,'iu');
const sideSuffix=/\s*(NEAR\s+SIDE|FAR\s+SIDE|MID\s+SIDE|近侧|近側|远侧|遠側|中间|中間)$/iu;

const dimension=(value:string|undefined,unit:string|undefined)=>value===undefined?null:{value,unit:readHoleNoteUnit(unit)};

function compareExplicitLengths(a:ReturnType<typeof dimension>,b:ReturnType<typeof dimension>){
  if(!a?.unit||!b?.unit)return null;
  const mm=(length:NonNullable<ReturnType<typeof dimension>>)=>quantityMultiply(
    quantityDecimal(length.value.startsWith('.')?`0${length.value}`:length.value),quantityDecimal(length.unit==='in'?'25.4':'1'));
  return quantitySubtract(mm(a),mm(b)).n;
}

function readBaseHole(clause:string){
  const match=baseLine.exec(clause);
  if(!match)return;
  const [,value,unit,drill,condition,depthPrefix,depth,depthUnit,depthSuffix]=match;
  if(!drill&&!explicitDiameter.test(clause)||Number(value)<=0||depth!==undefined&&(!depthPrefix&&!depthSuffix||Number(depth)<=0))return;
  return {diameter:dimension(value,unit)!,depth:dimension(depth,depthUnit),endCondition:depth!==undefined||/^(?:BLIND|盲孔)$/iu.test(condition!)
    ?'blind' as const:'through' as const,sourceClause:clause};
}

function readRecess(clause:string){
  const sideMatch=sideSuffix.exec(clause);
  const sideText=sideMatch?.[1];
  const side=sideText?/^(?:NEAR\s+SIDE|近[侧側])$/iu.test(sideText)?'near':/^(?:FAR\s+SIDE|[远遠][侧側])$/iu.test(sideText)?'far':'mid':null;
  const text=sideMatch?clause.slice(0,sideMatch.index).trimEnd():clause;
  const stepped=stepFirst.exec(text),steppedReverse=stepped?null:stepAfterDiameter.exec(text);
  if(stepped||steppedReverse){
    const [label,value,unit,depth,depthUnit]=stepped?stepped.slice(1):[steppedReverse![3],steppedReverse![1],steppedReverse![2],steppedReverse![4],steppedReverse![5]];
    const kind=spotface.test(label!)?'spotface' as const:'counterbore' as const;
    if(Number(value)<=0||depth!==undefined&&Number(depth)===0&&kind==='counterbore')return;
    return {kind,diameter:dimension(value,unit)!,depth:dimension(depth,depthUnit),includedAngleDegrees:null,side,sourceClause:clause};
  }
  const sunk=sinkFirst.exec(text),sunkReverse=sunk?null:sinkAngleFirst.exec(text);
  if(!sunk&&!sunkReverse)return;
  const [value,unit,angle]=sunk?sunk.slice(2):[sunkReverse![3],sunkReverse![4],sunkReverse![1]];
  if(Number(value)<=0||angle!==undefined&&(Number(angle)<=0||Number(angle)>=180))return;
  return {kind:'countersink' as const,diameter:dimension(value,unit)!,depth:null,includedAngleDegrees:angle??null,side,sourceClause:clause};
}

export function reviewCadRecessedHoleAnnotations(records:readonly Record<string,string>[],sourceSha256:string,sourceSnapshotId:string){
  const items=records.flatMap(row=>{
    const text=row.plainText??row.text;
    if(!row.handle||typeof row.text!=='string'||!text||text.length>2048)return [];
    const baseHoles=[],recesses=[],unresolvedClauses=[];
    const declaredCounts=new Set<number>();
    for(const fragment of splitCadHoleNote(text)){
      const count=countPrefix.exec(fragment);
      const clause=count?fragment.slice(count[0].length):fragment;
      const base=readBaseHole(clause),recess=base?undefined:readRecess(clause);
      if((!base&&!recess)||count&&Number(count[1])===0){unresolvedClauses.push(fragment);continue;}
      if(base)baseHoles.push(base);
      if(recess)recesses.push(recess);
      if(count)declaredCounts.add(Number(count[1]));
    }
    if(!recesses.length)return [];
    const base=baseHoles.length===1?baseHoles[0]:undefined;
    const declaredDimensions=base?recesses.map((recess,recessIndex)=>{
      const diameter=compareExplicitLengths(recess.diameter,base.diameter);
      const depth=compareExplicitLengths(recess.depth,base.depth);
      return {recessIndex,diameterLargerThanBase:diameter===null?null:diameter>0n,
        depthWithinBlindHole:depth===null?null:depth<=0n};
    }):null;
    return [{entityId:row.entityId??null,handle:row.handle,layer:row.layer??null,containerName:row.containerName??null,rawText:row.text,
      declaredHoleCount:declaredCounts.size===1?[...declaredCounts][0]:null,conflictingCounts:declaredCounts.size>1,
      baseHoles,recesses,declaredDimensions,unresolvedClauses}];
  });
  if(items.length)return {sourceSha256,sourceSnapshotId,items,quantityEligible:false};
}
