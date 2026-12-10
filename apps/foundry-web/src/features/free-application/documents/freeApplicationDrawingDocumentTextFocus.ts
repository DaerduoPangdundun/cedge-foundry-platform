import type {CadReviewCoordinateFrame,DrawingDocumentBounds} from "#shared/applications";
import type {CadPreviewEvidence} from "../../agent-studio/editor/CadPreviewEvidence";

/** Input comes only from a host-opened, DTO-validated sealed result, not from previewDocument payload geometry. */
export interface DrawingDocumentAuthorizedNativeTextFocus {
  sourceSha256:string;canonicalFrame:CadReviewCoordinateFrame;viewFrame:CadReviewCoordinateFrame;
  matchId:string;canonicalBounds:DrawingDocumentBounds;sourceDecodedText:string[];
}
const equalFrameData=(canonical:CadReviewCoordinateFrame,view:CadReviewCoordinateFrame)=>
  canonical.coordinateSystem==='page-points-y-up'&&view.coordinateSystem===canonical.coordinateSystem
  &&canonical.pageNumber===view.pageNumber&&canonical.cropBox.every((value,index)=>value===view.cropBox[index]);

/** Display-only bbox polygon uses the shared evidence overlay/camera. It never creates native records or a glyph quad. */
export function drawingDocumentNativeTextFocus(input:DrawingDocumentAuthorizedNativeTextFocus):{
  available:boolean;reason?:'outside_page_bounds'|'degenerate_bounds';evidence?:CadPreviewEvidence;viewBounds:DrawingDocumentBounds;
} {
  const {canonicalFrame:canonical,viewFrame:view}=input;
  if(!equalFrameData(canonical,view)||![0,90,180,270].includes(canonical.rotation)||![0,90,180,270].includes(view.rotation)
    ||!/^pdf-text-match:[a-f0-9]{64}$/u.test(input.matchId)||!/^[a-f0-9]{64}$/u.test(input.sourceSha256)
    ||input.canonicalBounds.length!==4||input.canonicalBounds.some(value=>!Number.isFinite(value)||Math.abs(value)>1_000_000))
    throw new Error('The sealed native match and current preview frame differ.');
  const extra=((view.rotation-canonical.rotation+360)%360) as 0|90|180|270,swap=extra===90||extra===270;
  if(view.width!==(swap?canonical.height:canonical.width)||view.height!==(swap?canonical.width:canonical.height))
    throw new Error('The sealed native match cannot be projected into this page size.');
  const point=([x,y]:[number,number]):[number,number]=>extra===90?[y,canonical.width-x]:extra===180?[canonical.width-x,canonical.height-y]:extra===270?[canonical.height-y,x]:[x,y];
  const [left,bottom,right,top]=input.canonicalBounds;
  const corners=[point([left,bottom]),point([left,top]),point([right,bottom]),point([right,top])];
  const bounds:DrawingDocumentBounds=[Math.min(...corners.map(p=>p[0])),Math.min(...corners.map(p=>p[1])),Math.max(...corners.map(p=>p[0])),Math.max(...corners.map(p=>p[1]))];
  if(right<=left||top<=bottom)return {available:false,reason:'degenerate_bounds',viewBounds:bounds};
  if(bounds[0]<0||bounds[1]<0||bounds[2]>view.width||bounds[3]>view.height)
    return {available:false,reason:'outside_page_bounds',viewBounds:bounds};
  const label=[...input.sourceDecodedText.join('')].slice(0,80).join('');
  // This rectangle represents a source bbox. No recovered/native quad, clipping visibility or ink evidence is claimed.
  return {available:true,viewBounds:bounds,evidence:{source:{sourceSha256:input.sourceSha256,coordinateFrame:structuredClone(view)},
    boxes:[{id:input.matchId,label,color:'#0f62fe',points:[[bounds[0],bounds[1]],[bounds[2],bounds[1]],[bounds[2],bounds[3]],[bounds[0],bounds[3]]]}],focusId:input.matchId}};
}
