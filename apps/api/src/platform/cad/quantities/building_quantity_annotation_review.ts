type Row=Readonly<Record<string,string>>;
const invalid=():never=>{throw Error('Invalid native segment annotation evidence');};
const record=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const finite=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?value:null;
const handle=(value:unknown)=>typeof value==='string'&&/^[a-f0-9]{1,32}$/iu.test(value)?value:null;

/** Compact source facts for reviewing a blocked target. Geometry and assignment
 * approval remain with the native evidence and existing calculation gates. */
export function buildingQuantityAnnotationReview(row:Row,evidence:Record<string,unknown>,snapshotId:string){
  if(row.rowKind!=='blocked_target'||row.sourceAnnotationEntityIdsJson===undefined&&row.sourceAnnotationTextsJson===undefined)return undefined;
  const ids:unknown=JSON.parse(row.sourceAnnotationEntityIdsJson??''),texts:unknown=JSON.parse(row.sourceAnnotationTextsJson??'');
  if(!Array.isArray(ids)||!Array.isArray(texts)||ids.length!==texts.length||ids.length>2000
    ||ids.some(id=>typeof id!=='string'||!/^cad-entity:[a-f0-9]{32}$/u.test(id))
    ||texts.some(text=>typeof text!=='string')||!/^\d+$/u.test(row.annotationCount??'')||Number(row.annotationCount)!==ids.length)return invalid();
  const native=[evidence.waterAnnotationEvidence,evidence.plumbingAnnotationEvidence]
    .flatMap(value=>Array.isArray(value)?value:[]).map(record);
  const annotations=ids.slice(0,16).map((id,index)=>{
    const text=texts[index] as string,points=Array.from(text);
    const witness=native.find(value=>value.sourceAnnotationEntityId===id&&value.rawText===text&&value.targetEntityId===row.targetEntityId);
    return {entityId:id as string,text:points.slice(0,256).join(''),textTruncated:points.length>256,
      handle:handle(witness?.annotationHandle),projectedStationRaw:finite(witness?.projectedStationRaw),
      directionDeltaDegrees:finite(witness?.directionDeltaDegrees)};
  });
  return {schemaVersion:'cad-segment-source-annotation-review.v1',sourceSha256:evidence.sourceDrawingSha256,
    sourceRowId:row.segmentId,sourceSnapshotId:snapshotId,targetEntityId:row.targetEntityId,totalAnnotations:ids.length,
    previewLimit:16,truncated:ids.length>annotations.length,annotations,annotationAssignmentApproved:false,quantityEligible:false};
}
