import {z} from "zod";

const name=z.string().min(1).max(4096);
const recordHandle=z.string().regex(/^[0-9a-f]{1,32}$/iu).refine(value=>!/^0+$/u.test(value));
const aliasProof=z.strictObject({
  schemaVersion:z.literal("cad-source-block-authored-name.v1"),
  sourceSha256:z.string(),drawingId:z.string(),sourceBlockName:name,sourceBlockRecordHandle:recordHandle,
  status:z.literal("resolved"),reason:z.null(),authoredName:name,authoredBlockRecordHandle:recordHandle,
  references:z.array(z.strictObject({sourceBlockRecordHandle:recordHandle,sourceBlockName:name,targetBlockRecordHandle:recordHandle})).min(1).max(16),
  method:z.literal("canonical_BLOCK_RECORD_AcDbBlockRepBTag_1005"),relationshipMeaning:z.literal("source_name_alias_only"),
  dimensionsInferredFromName:z.literal(false),quantityEligible:z.literal(false),
});

export function isCadSourceAnonymousBlock(name:unknown):name is string{
  return typeof name==="string"&&/^\*U\d+$/iu.test(name);
}

export function readCadSourceBlockAlias(geometry:Record<string,unknown>,sourceSha256:string,sourceName:unknown){
  if(!isCadSourceAnonymousBlock(sourceName)||geometry.type!=="INSERT"||geometry.name!==sourceName)return;
  const result=aliasProof.safeParse(geometry.sourceBlockNameEvidence);
  if(!result.success)return;
  const proof=result.data;
  if(proof.sourceSha256!==sourceSha256||proof.drawingId!==`cad-drawing:${sourceSha256.slice(0,32)}`||
    proof.sourceBlockName!==sourceName||proof.references[0]!.sourceBlockName!==sourceName||proof.authoredName.startsWith("*"))return;

  let current=proof.sourceBlockRecordHandle.toUpperCase();
  const path=new Set([current]);
  for(const link of proof.references){
    const target=link.targetBlockRecordHandle.toUpperCase();
    if(link.sourceBlockRecordHandle.toUpperCase()!==current||path.has(target))return;
    path.add(target);
    current=target;
  }
  if(current!==proof.authoredBlockRecordHandle.toUpperCase())return;
  return {name:proof.authoredName,authoredRecord:proof.authoredBlockRecordHandle,effectiveRecord:proof.sourceBlockRecordHandle};
}
