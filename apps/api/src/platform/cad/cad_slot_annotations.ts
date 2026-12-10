import {holeNoteDecimal,holeNoteUnitPattern,readHoleNoteUnit,splitCadHoleNote} from './cad_hole_note_terms.js';

const slotLabel=String.raw`((?:STRAIGHT\s+|OBROUND\s+)?SLOTS?|SLOTTED\s+HOLES?|OBROUND\s+HOLES?|长圆孔|長圓孔|腰[形型]孔|直槽)`;
const header=new RegExp(String.raw`^(?:(\d{1,5})\s*(?:[x×]|个|個|处|處)\s*)?${slotLabel}(?=\s|$|[:：]|宽|寬|总|總|圆|圓)`,'iu');
const length=String.raw`(${holeNoteDecimal})(?:\s*${holeNoteUnitPattern})?`;
const labelledLength=new RegExp(String.raw`^(SLOT\s+WIDTH|WIDTH|槽[宽寬]|[宽寬]度?|OVERALL\s+LENGTH|TOTAL\s+LENGTH|[总總][长長]度?|CENTER[- ]TO[- ]CENTER|CENTRE[- ]TO[- ]CENTRE|C[- ]?C|圆心距|圓心距|中心距|LENGTH|槽长|槽長)\s*[:：=]?\s*${length}$`,'iu');
const pairedLength=new RegExp(String.raw`^${length}\s*[x×]\s*${length}$`,'iu');
const labelAfterPair=new RegExp(String.raw`^(?:(\d{1,5})\s*[x×]\s*)?(${length}\s*[x×]\s*${length})\s+${slotLabel}$`,'iu');
const width=/^(?:SLOT\s+WIDTH|WIDTH|槽[宽寬]|[宽寬]度?)$/iu;
const overall=/^(?:OVERALL\s+LENGTH|TOTAL\s+LENGTH|[总總][长長]度?)$/iu;
const centers=/^(?:CENT(?:ER|RE)[- ]TO[- ]CENT(?:ER|RE)|C[- ]?C|[圆圓]心距|中心距)$/iu;

export function readCadSlotAnnotations(records:readonly Record<string,string>[],sourceSha256:string,sourceSnapshotId:string){
  const items=records.flatMap(row=>{
    const text=row.plainText??row.text;
    if(!row.handle||typeof row.text!=='string'||!text||text.length>2048)return [];
    const fragments=splitCadHoleNote(text),first=fragments.shift();
    if(!first)return [];
    const lead=header.exec(first),tail=lead?null:labelAfterPair.exec(first);
    if(!lead&&!tail)return [];
    const declaredCount=(lead??tail)?.[1];
    if(declaredCount&&Number(declaredCount)===0)return [];
    const remainder=lead?first.slice(lead[0].length).replace(/^\s*[:：]?\s*/u,''):tail![2]!;
    if(remainder)fragments.unshift(remainder);
    const dimensions=[],unqualifiedPairs=[],unresolvedClauses=[];
    for(const fragment of fragments){
      const dimension=labelledLength.exec(fragment);
      if(dimension&&Number(dimension[2])>0){
        const [,label,value,unit]=dimension;
        dimensions.push({kind:width.test(label!)?'width':overall.test(label!)?'overall_length':centers.test(label!)?'center_distance':'unspecified_length',
          value:value!,unit:readHoleNoteUnit(unit),sourceClause:fragment});
      }else{
        const pair=pairedLength.exec(fragment);
        if(pair&&Number(pair[1])>0&&Number(pair[3])>0){
          unqualifiedPairs.push({values:[{value:pair[1],unit:readHoleNoteUnit(pair[2])},{value:pair[3],unit:readHoleNoteUnit(pair[4])}],sourceClause:fragment});
        }else unresolvedClauses.push(fragment);
      }
    }
    if(!dimensions.length&&!unqualifiedPairs.length)return [];
    return [{entityId:row.entityId??null,handle:row.handle,layer:row.layer??null,containerName:row.containerName??null,rawText:row.text,
      declaredSlotCount:declaredCount?Number(declaredCount):null,dimensions,unqualifiedPairs,unresolvedClauses}];
  });
  if(items.length)return {sourceSha256,sourceSnapshotId,items,quantityEligible:false};
}
