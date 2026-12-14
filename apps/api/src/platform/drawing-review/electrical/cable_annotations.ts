import {foldCadSourceTerm,indexCadSourceTerms,readCadSourceIdentifierConcept} from '../../cad/cad_source_terms.js';
import {gap,linearNumber,readBilingualSpecificationMark,sourceAnnotationEvidence} from '../../cad/cad_source_annotation_evidence.js';

const cadCableSpecificationTerms=["电缆","电缆规格","Cable","Cable size","Cable specification"] as const;
const cableLabels=indexCadSourceTerms({cable:cadCableSpecificationTerms});
const cableDeclaration=/^([^:\uff1a\r\n]{1,100})[:\uff1a][^\S\r\n]*([1-9][0-9]{0,3})[^\S\r\n]*(cores?|c|芯)(?:[^\S\r\n]*[x×][^\S\r\n]*|[^\S\r\n]+(?:of[^\S\r\n]+)?)([^\r\n]+)$/iu;
const conductorArea=new RegExp(`^${linearNumber}${gap}(mm²|mm2|mm\\^2|平方毫米)$`,'iu');
const wireGauge=/^(0|[1-9][0-9]?|[1-4]\/0)[^\S\r\n]+(AWG)$/iu;

export function reviewSourceCableAnnotations(records:readonly Record<string,string>[],sourceSha256:string,snapshotId:string){
 const items=records.flatMap(row=>{
  if(typeof row.plainText!=='string'||typeof row.text!=='string')return [];
  const match=cableDeclaration.exec(row.plainText.trim());
  if(!match)return [];
  const declarationLabel=match[1]!.trim();
  const marked=/^(CABLE|电缆)[ \t]*(?:#[ \t]*)?([A-Z]{1,6}-?[0-9]{1,6}[A-Z]?)$/iu.exec(declarationLabel);
  const bilingualMark=marked?undefined:readBilingualSpecificationMark(declarationLabel);
  if(!marked&&!readCadSourceIdentifierConcept(cableLabels,bilingualMark?.key??foldCadSourceTerm(declarationLabel)))return [];
  const area=conductorArea.exec(match[4]!),gauge=wireGauge.exec(match[4]!);
  const conductorSize=area&&Number(area[1])>0?{kind:'cross_section_area' as const,declaredValue:area[1]!,
    explicitTextUnit:area[2]!,canonicalUnit:'mm2' as const}:gauge?{kind:'wire_gauge' as const,declaredValue:gauge[1]!,
    explicitTextUnit:gauge[2]!,canonicalUnit:'AWG' as const}:undefined;
  if(!conductorSize)return [];
  const rawMark=marked?.[2]??bilingualMark?.rawMark;
  return [{...sourceAnnotationEvidence(row,sourceSha256,snapshotId,'cable'),declarationLabel,
    ...(rawMark?{declaredCableMark:{mark:rawMark.toUpperCase(),rawMark}}:{}),declaredCoreCount:match[2]!,
    coreCountLabel:match[3]!,conductorSize}];
 });
 return {schemaVersion:'cad-source-cable-annotation-review.v1' as const,sourceSha256,sourceSnapshotId:snapshotId,
  scope:'selected_native_text_page' as const,inspectedRows:records.length,recognizedRows:items.length,items,
  drawingAnnotationInventoryComplete:false as const,routeAssociationConfirmed:false as const};
}
