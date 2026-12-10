import {CAD_DUCT_REVIEW_KIND,CAD_DUCT_REVIEW_PAGE_SIZE,cadDuctReviewResponseSchema,
  type CadDuctReviewRequest,type CadDuctReviewResponse} from '#shared/agents';
import type {CadJobCheckpoint} from './cad_job_model.js';
import {projectCadInventorySituation} from './cad_inventory_situation_observation.js';
import {cadDenied} from './cad_source.js';
import {quantityDecimal,quantityFormat,quantityMultiply,quantitySubtract} from './quantities/quantity_decimal.js';

/** A projection of the hash-verified takeoff snapshot. This never reruns the native
 * parser, changes the DWG or promotes a declared section to an approved quantity. */
export function projectCadTakeoffDuctReview(job:CadJobCheckpoint,bytes:Uint8Array,request:CadDuctReviewRequest):CadDuctReviewResponse{
  const snapshotSha256=job.result?.sha256;
  if(!snapshotSha256||request.expectedSnapshotSha256!==undefined&&request.expectedSnapshotSha256!==snapshotSha256)
    return cadDenied('The HVAC takeoff snapshot changed. Read the list again.',409);
  if(request.action==='list'&&(request.offset??0)>0&&!request.expectedSnapshotSha256)
    return cadDenied('A snapshot SHA is required to continue a duct list.',400);
  const observation=projectCadInventorySituation(job,bytes);
  const sourceSegments=observation.takeoff?.ductSurface?.segments??[];
  const all=sourceSegments.map(segment=>({...segment,centerlineHandle:segment.centerlineHandle.toUpperCase(),
    outlineHandles:segment.outlineHandles.map(handle=>handle.toUpperCase()),annotationHandles:segment.annotationHandles.map(handle=>handle.toUpperCase())}));
  const rows=all.filter(segment=>[segment.centerlineHandle,...segment.outlineHandles,...segment.annotationHandles]
    .every(handle=>/^[A-F0-9]{1,16}$/u.test(handle)));
  if(new Set(rows.map(row=>row.centerlineHandle)).size!==rows.length)
    return cadDenied('The HVAC snapshot has ambiguous centerline evidence.',409);
  const proof={kind:CAD_DUCT_REVIEW_KIND,sourceSha256:job.source.sourceSha256,snapshotSha256,layout:'Model',quantityEligible:false};
  if(request.action==='list'){
    const offset=request.offset??0;if(offset>rows.length)return cadDenied('The duct list offset exceeds the snapshot.',400);
    const page=rows.slice(offset,offset+CAD_DUCT_REVIEW_PAGE_SIZE),next=offset+page.length;
    return cadDuctReviewResponseSchema.parse({...proof,action:'list',offset,rows:page,totalRows:rows.length,
      nextOffset:next<rows.length?next:null,omittedRows:all.length-rows.length});
  }
  const segment=rows.find(row=>row.centerlineHandle===request.centerlineHandle);
  if(!segment)return cadDenied('This straight duct is not in the pinned takeoff snapshot.',404);
  if(request.action==='read'){
    const evidenceText = [
      `Model · DWG handle ${segment.centerlineHandle} · source SHA-256 ${proof.sourceSha256}`,
      `Original section: ${segment.widthMm} × ${segment.heightMm} mm`,
      `Centerline length: ${segment.lengthMeters} m`,
      `Drawing-based unfolded area: ${segment.areaSquareMeters} m²`,
      `Outline: ${segment.outlineHandles.join(', ')} · annotations: ${segment.annotationHandles.join(', ')}`,
      'Drawing measurements pending review. Material, procurement and approval require their own evidence.',
    ].join('\n');
    return cadDuctReviewResponseSchema.parse({...proof,action:'read',segment,evidenceText});
  }
  const {declaration}=request;
  const area=declaration.widthMm===segment.widthMm&&declaration.heightMm===segment.heightMm?segment.areaSquareMeters:
    quantityFormat(quantityMultiply(quantityDecimal(segment.lengthMeters),quantityDecimal(String(2*(declaration.widthMm+declaration.heightMm)/1000))),9);
  return cadDuctReviewResponseSchema.parse({...proof,action:'recalculate',segment,declaration,areaSquareMeters:area,
    deltaSquareMeters:quantityFormat(quantitySubtract(quantityDecimal(area),quantityDecimal(segment.areaSquareMeters)),9),status:'review_required'});
}
