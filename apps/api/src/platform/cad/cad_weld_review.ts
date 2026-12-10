import {holeNoteDecimal,holeNoteUnitPattern,readHoleNoteUnit,splitCadHoleNote} from './cad_hole_note_terms.js';
import {quantityAdd,quantityDecimal,quantityFormat,quantityMultiply,quantitySubtract} from './quantities/quantity_decimal.js';
import type {readCadModelEdgeContacts} from './cad_model_edge_contacts.js';

const types=String.raw`(FILLET\s+WELDS?|角焊缝|角焊縫|角焊|BUTT\s+WELDS?|GROOVE\s+WELDS?|对接焊缝|對接焊縫|坡口焊缝|坡口焊縫|PLUG\s+WELDS?|塞焊|SLOT\s+WELDS?|槽焊|SPOT\s+WELDS?|点焊|點焊|WELDS?|焊缝|焊縫)`;
const modes=String.raw`(INTERMITTENT|CONTINUOUS|断续|斷續|间断|間斷|连续|連續)`;
const header=new RegExp(String.raw`^(?:${modes}\s+|(?:断续|斷續|间断|間斷|连续|連續)(?=[\p{Script=Han}]))?${types}(?=$|\s|[:：,，]|[\p{Script=Han}])`,'iu');
const modeAtStart=/^(INTERMITTENT|CONTINUOUS|断续|斷續|间断|間斷|连续|連續)/iu;
const sidePattern=/^(?:BOTH\s+SIDES|双面|雙面|两侧|兩側|ARROW\s+SIDE|箭头侧|箭頭側|OTHER\s+SIDE|另一侧|另一側|SINGLE\s+SIDE|单面|單面)$/iu;
const bothSides=/^(?:BOTH\s+SIDES|双面|雙面|两侧|兩側)$/iu;
const allAround=/^(?:ALL[- ]AROUND|周边焊|周邊焊|全周焊|全周)$/iu;
const fullEdge=/^(?:FULL\s+LENGTH\s+OF\s+(?:THIS|INDICATED)\s+EDGE|沿所指边全长|沿所指邊全長)$/iu;
const length=String.raw`(${holeNoteDecimal})(?:\s*${holeNoteUnitPattern})?`;
const leg=String.raw`(?:LEG(?:\s+(?:SIZE|LENGTH))?S?|焊脚(?:尺寸|长度)?|焊腳(?:尺寸|長度)?|Z)`;
const legPair=new RegExp(String.raw`^${leg}\s*[:=]?\s*${length}\s*[x×]\s*${length}$`,'iu');
const size=new RegExp(String.raw`^(${leg}|THROAT(?:\s+(?:SIZE|THICKNESS))?|焊喉(?:厚度)?|有效厚度|A|SEGMENT\s+LENGTH|WELD\s+PER\s+SEGMENT|单段(?:焊长|长度)|單段(?:焊長|長度)|WELD\s+LENGTH|TOTAL\s+WELD\s+LENGTH|总焊长|總焊長|PITCH|CENT(?:ER|RE)[ -]TO[ -]CENT(?:ER|RE)|节距|節距|中心距|CLEAR\s+GAP|净距|淨距)\s*[:=]?\s*${length}$`,'iu');
const count=/^(?:(TOTAL\s+SEGMENTS?|SEGMENTS?|焊缝段数|焊縫段數|总段数|總段數|段数|段數)\s*[:=]?\s*(\d{1,5})|(\d{1,5})\s*(TOTAL\s+SEGMENTS?|SEGMENTS?|段))(?:\s*(PER\s+SIDE|每侧|每側|每面))?$/iu;
const legPattern=new RegExp(`^${leg}$`,'iu');
const measurementRoles=[
  ['leg',legPattern], ['throat',/^(?:THROAT\b.*|焊喉.*|有效厚度|A)$/iu],
  ['segment_length',/^(?:SEGMENT\s+LENGTH|WELD\s+PER\s+SEGMENT|单段.*|單段.*)$/iu],
  ['total_weld_length',/^(?:TOTAL\s+WELD\s+LENGTH|总焊长|總焊長)$/iu],
  ['unqualified_weld_length',/^WELD\s+LENGTH$/iu],
  ['pitch',/^(?:PITCH|CENT(?:ER|RE)[ -]TO[ -]CENT(?:ER|RE)|节距|節距|中心距)$/iu],
] as const;

type Dimension={value:string;unit:ReturnType<typeof readHoleNoteUnit>;sourceClause:string};
const mm=(measurement:Dimension)=>measurement.unit?quantityMultiply(quantityDecimal(measurement.value.startsWith('.')?
  `0${measurement.value}`:measurement.value),quantityDecimal(measurement.unit==='in'?'25.4':'1')):null;

function weldKind(label:string){
  if(/^(?:FILLET|角焊)/iu.test(label))return 'fillet';
  if(/^(?:BUTT|对接|對接)/iu.test(label))return 'butt';
  if(/^(?:GROOVE|坡口)/iu.test(label))return 'groove';
  if(/^(?:PLUG|塞焊)/iu.test(label))return 'plug';
  if(/^(?:SLOT|槽焊)/iu.test(label))return 'slot';
  if(/^(?:SPOT|点焊|點焊)/iu.test(label))return 'spot';
  return 'unspecified';
}

function readWeldCallout(text:string){
  const clauses=splitCadHoleNote(text).flatMap(clause=>clause.split(/[,，]/u).map(part=>part.trim()).filter(Boolean));
  const first=clauses.shift()?.replace(/[‐‑–—]/gu,'-');
  const match=first?header.exec(first):null;
  if(!match)return;
  const tail=first!.slice(match[0].length).replace(/^\s*[:：]\s*/u,'').trim();
  if(tail)clauses.unshift(tail);
  const dimensions:Array<Dimension&{role:string}>=[],unequalLegs=[],segmentCounts=[],unresolvedClauses=[];
  const declaredModes=new Set<string>(),sides=new Set<string>();
  if(modeAtStart.test(first!))declaredModes.add(/^(?:CONTINUOUS|连续|連續)/iu.test(first!)?'continuous':'intermittent');
  let perimeterDeclared=false,fullEdgeDeclared=false;
  for(const clause of clauses){
    if(/^(?:CONTINUOUS|连续|連續)$/iu.test(clause)){declaredModes.add('continuous');continue;}
    if(/^(?:INTERMITTENT|断续|斷續|间断|間斷)$/iu.test(clause)){declaredModes.add('intermittent');continue;}
    if(sidePattern.test(clause)){
      sides.add(bothSides.test(clause)?'both_sides':/^(?:ARROW\b|箭[头頭]侧|箭頭側)/iu.test(clause)?'arrow_side':
        /^(?:OTHER\b|另一[侧側])/iu.test(clause)?'other_side':'single_side');continue;
    }
    if(allAround.test(clause)){perimeterDeclared=true;continue;}
    if(fullEdge.test(clause)){fullEdgeDeclared=true;continue;}
    const measured=size.exec(clause);
    if(measured&&Number(measured[2])>0){
      const [,label,value,unit]=measured;
      const role=measurementRoles.find(([,pattern])=>pattern.test(label!))?.[0]??'clear_gap';
      dimensions.push({role,value:value!,unit:readHoleNoteUnit(unit),sourceClause:clause});continue;
    }
    const pair=legPair.exec(clause);
    if(pair&&Number(pair[1])>0&&Number(pair[3])>0){
      unequalLegs.push({legs:[{value:pair[1],unit:readHoleNoteUnit(pair[2])},{value:pair[3],unit:readHoleNoteUnit(pair[4])}],sourceClause:clause});continue;
    }
    const segments=count.exec(clause);
    if(segments&&Number(segments[2]??segments[3])>0){
      const explicitTotal=/^(?:TOTAL|总|總)/iu.test(segments[1]??segments[4]??'');
      if(explicitTotal&&segments[5]){unresolvedClauses.push(clause);continue;}
      segmentCounts.push({value:Number(segments[2]??segments[3]),scope:explicitTotal?'total':segments[5]?'per_side':'unspecified',sourceClause:clause});
      continue;
    }
    unresolvedClauses.push(clause);
  }
  const kind=weldKind(match[2]??match[1]!);
  if(!dimensions.length&&!unequalLegs.length&&!segmentCounts.length&&!fullEdgeDeclared&&!perimeterDeclared)return;
  const mode=declaredModes.size===1?[...declaredModes][0]!:null,side=sides.size===1?[...sides][0]!:null;
  const perSegment=dimensions.filter(d=>d.role==='segment_length'),pitch=dimensions.filter(d=>d.role==='pitch');
  const segmentLength=perSegment.length===1?mm(perSegment[0]!):null,spacing=pitch.length===1?mm(pitch[0]!):null;
  const segments=segmentCounts.length===1?segmentCounts[0]:undefined;
  const unambiguousSide=sides.size<2&&(side!=='both_sides'||segments?.scope!=='unspecified')&&(segments?.scope!=='per_side'||side!==null);
  const sidesFactor=side==='both_sides'&&segments?.scope==='per_side'?2:1;
  const pitchAtLeastSegmentLength=segmentLength&&spacing?quantitySubtract(spacing,segmentLength).n>=0n:null;
  const explicitTotal=dimensions.filter(d=>d.role==='total_weld_length');
  const writtenTotal=explicitTotal.length===1?mm(explicitTotal[0]!):null;
  const computedTotal=mode==='intermittent'&&segments&&unambiguousSide&&segmentLength&&pitchAtLeastSegmentLength!==false
    ?quantityMultiply(segmentLength,quantityDecimal(String(segments.value*sidesFactor))):null;
  const footprint=mode==='intermittent'&&segments&&sides.size<2&&segmentLength&&spacing&&pitchAtLeastSegmentLength===true&&
    (side!=='both_sides'||segments.scope==='per_side')?quantityAdd(segmentLength,quantityMultiply(spacing,quantityDecimal(String(segments.value-1)))):null;
  return {kind,mode,side,conflictingSides:sides.size>1,conflictingModes:declaredModes.size>1,perimeterDeclared,fullEdgeDeclared,
    dimensions,unequalLegs,segmentCounts,unresolvedClauses,pitchAtLeastSegmentLength,
    lengthWrittenMm:writtenTotal?quantityFormat(writtenTotal,12):null,
    lengthDerivedFromSegmentsMm:computedTotal?quantityFormat(computedTotal,12):null,
    writtenLengthMatchesSegments:writtenTotal&&computedTotal?quantitySubtract(writtenTotal,computedTotal).n===0n:null,
    segmentSpanPerSideMm:footprint?quantityFormat(footprint,12):null};
}

export function readCadWeldAnnotations(records:readonly Record<string,string>[],sourceSha256:string,sourceSnapshotId:string){
  const items=records.flatMap(row=>{
    const text=row.plainText??row.text;
    if(!row.handle||typeof row.text!=='string'||!text||text.length>2048)return [];
    const weld=readWeldCallout(text);
    return weld?[{entityId:row.entityId??null,handle:row.handle,layer:row.layer??null,containerName:row.containerName??null,
      rawText:row.text,...weld}]:[];
  });
  if(items.length)return {sourceSha256,sourceSnapshotId,items,quantityEligible:false};
}

export function reviewCadWeldEdgeLengths(annotations:NonNullable<ReturnType<typeof readCadWeldAnnotations>>['items'],
  contacts:NonNullable<Awaited<ReturnType<typeof readCadModelEdgeContacts>>>,scaleToMeters:string|null){
  const byId=new Map(annotations.map(note=>[note.entityId,note]));
  const items=contacts.items.flatMap(item=>{
    const note=item.annotationEntityId===null?undefined:byId.get(item.annotationEntityId);
    if(!note)return [];
    const edge=item.linkedArrows.length===1&&'edge' in item.linkedArrows[0]! ?item.linkedArrows[0]!.edge:undefined;
    const scaled=edge&&scaleToMeters!==null?edge.sourceLengthRaw*Number(scaleToMeters)*1000:NaN;
    const edgeLengthMm=Number.isFinite(scaled)&&scaled>0?scaled:null;
    const span=note.segmentSpanPerSideMm;
    const fullLinkedEdgeLengthMm=note.fullEdgeDeclared&&note.mode==='continuous'&&!note.conflictingSides?edgeLengthMm:null;
    const allAroundLengthPerSideMm=note.perimeterDeclared&&note.mode==='continuous'&&!note.conflictingSides&&edge?.closedOutlineBasis
      ?edgeLengthMm:null;
    return [{...item,edgeLengthMm,fullLinkedEdgeLengthMm,allAroundLengthPerSideMm,segmentSpanFitsEdge:edgeLengthMm!==null&&span!==null
      ?Number(span)<=edgeLengthMm+Math.max(edgeLengthMm*1e-7,1e-8):null}];
  });
  return {...contacts,items};
}
