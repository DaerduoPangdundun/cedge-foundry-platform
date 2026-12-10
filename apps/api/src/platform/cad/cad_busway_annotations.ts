import {cadBuswayTerms,foldCadSourceIdentifier,indexCadSourceTerms,readCadSourceIdentifierConcept} from "./cad_source_terms.js";
import {quantityDecimal,quantityFormat,quantityMultiply} from "./quantities/quantity_decimal.js";

const names=indexCadSourceTerms({busway:cadBuswayTerms},foldCadSourceIdentifier);
const ratedCurrent=/^(.+?)\s*([A-Z]{1,6}-?\d{1,6}[A-Z]?)\s*[:：]?\s*(RATED CURRENT|RATED AMPACITY|额定电流|額定電流)\s*[:=：]?\s*(.+)$/iu;
const currentValue=/^(\d{1,6}(?:\.\d{1,6})?)\s*(KA|A|千安(?:培)?|安(?:培)?)?$/iu;
const currentUnit=/^(KA|A|千安(?:培)?|安(?:培)?)$/iu;
const normalizedUnit=(unit:string)=>/^(?:KA|千安)/iu.test(unit)?"kA":"A";

export function readCadBuswayRatedCurrent(text:string,headingUnit?:string|null){
  const match=currentValue.exec(text.normalize("NFKC").trim());
  const header=headingUnit?.normalize("NFKC").trim();
  if(!match||header&&!currentUnit.test(header))return;
  const value=match[1]!,explicitTextUnit=match[2],unit=explicitTextUnit??header;
  if(!unit||explicitTextUnit&&header&&normalizedUnit(explicitTextUnit)!==normalizedUnit(header))return;
  const amps=quantityMultiply(quantityDecimal(value),quantityDecimal(normalizedUnit(unit)==="kA"?"1000":"1"));
  if(amps.n<=0n)return;
  return {declaredValue:value,declaredUnit:unit,normalizedAmperes:quantityFormat(amps,6),
    unitSource:explicitTextUnit?"cell_or_text" as const:"heading" as const};
}

export function readCadBuswayAnnotations(rows:readonly Record<string,string>[],sourceSha256:string,sourceSnapshotId:string){
  return rows.flatMap(row=>{
    const rawText=row.text,plainText=row.plainText??rawText;
    if(!plainText||!rawText||rawText.length>2048||plainText.length>2048||!row.handle||!row.entityId||
      row.drawingId!==`cad-drawing:${sourceSha256.slice(0,32)}`)return [];
    const match=ratedCurrent.exec(plainText.normalize("NFKC").trim());
    if(!match||!readCadSourceIdentifierConcept(names,foldCadSourceIdentifier(match[1]!)))return [];
    const current=readCadBuswayRatedCurrent(match[4]!);
    if(!current)return [];
    return [{sourceSha256,sourceSnapshotId,entityId:row.entityId,handle:row.handle,layer:row.layer,containerName:row.containerName,
      rawText,mark:match[2]!.toUpperCase(),sourceRatingLabel:match[3]!,ratedCurrent:{
        declaredValue:current.declaredValue,declaredUnit:current.declaredUnit,normalizedAmperes:current.normalizedAmperes,
      }}];
  });
}
