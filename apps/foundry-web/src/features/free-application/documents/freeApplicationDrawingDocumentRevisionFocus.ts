import type {CadReviewCoordinateFrame,DrawingDocumentBounds,DrawingDocumentRevisionStatus} from '#shared/applications';
import type {CadPreviewEvidence} from '../../agent-studio/editor/CadPreviewEvidence';
export interface DrawingDocumentAuthorizedNativeRevisionFocus {
 sourceSha256:string;canonicalFrame:CadReviewCoordinateFrame;viewFrame:CadReviewCoordinateFrame;
 rowId:string;side:'primary'|'secondary';status:DrawingDocumentRevisionStatus;sourceBounds:DrawingDocumentBounds;
}
const colors={'unchanged':'#6f6f6f','added':'#198038','removed':'#da1e28','geometry-change':'#8a3ffc','text-change':'#0f62fe','style-change':'#b28600','unpaired':'#525252'} as const;
function validFrame(f:CadReviewCoordinateFrame):boolean{return !!f&&f.coordinateSystem==='page-points-y-up'&&Number.isSafeInteger(f.pageNumber)&&f.pageNumber>=1&&f.pageNumber<=500
 &&[f.width,f.height].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>0&&n<=1_000_000)&&[0,90,180,270].includes(f.rotation)&&/^[a-f0-9]{64}$/u.test(f.pageFingerprint)
 &&Array.isArray(f.cropBox)&&f.cropBox.length===4&&f.cropBox.every(n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=1_000_000)&&f.cropBox[0]<f.cropBox[2]&&f.cropBox[1]<f.cropBox[3];}
/** Record bboxes use the shared display overlay. Thin-axis padding never changes native geometry or comparison results. */
export function drawingDocumentNativeRevisionFocus(input:DrawingDocumentAuthorizedNativeRevisionFocus):{
 available:boolean;reason?:'outside_page_bounds'|'degenerate_bounds';evidence?:CadPreviewEvidence;
 sourceBounds:DrawingDocumentBounds;viewBounds:DrawingDocumentBounds;displayBounds?:DrawingDocumentBounds;displayPadding:boolean;clippedToPage:boolean;
}{
 const {canonicalFrame:c,viewFrame:v}=input,b=input.sourceBounds;
 if(!validFrame(c)||!validFrame(v)||c.pageNumber!==v.pageNumber||c.cropBox.some((n,i)=>n!==v.cropBox[i])
  ||!/^pdf-revision:[a-f0-9]{64}$/u.test(input.rowId)||!['primary','secondary'].includes(input.side)||!Object.hasOwn(colors,input.status)||!/^[a-f0-9]{64}$/u.test(input.sourceSha256)
  ||!Array.isArray(b)||b.length!==4||b.some(n=>typeof n!=='number'||!Number.isFinite(n)||Math.abs(n)>1_000_000)||b[0]>b[2]||b[1]>b[3])
  throw Error('The sealed native revision record and current preview frame differ.');
 const extra=(v.rotation-c.rotation+360)%360,swap=extra===90||extra===270;if(v.width!==(swap?c.height:c.width)||v.height!==(swap?c.width:c.height))throw Error('The native revision source cannot be projected into this page size.');
 const point=([x,y]:[number,number]):[number,number]=>extra===90?[y,c.width-x]:extra===180?[c.width-x,c.height-y]:extra===270?[c.height-y,x]:[x,y];
 const corners=[point([b[0],b[1]]),point([b[0],b[3]]),point([b[2],b[1]]),point([b[2],b[3]])],viewBounds:DrawingDocumentBounds=[Math.min(...corners.map(p=>p[0])),Math.min(...corners.map(p=>p[1])),Math.max(...corners.map(p=>p[0])),Math.max(...corners.map(p=>p[1]))];
 const result={sourceBounds:[...b] as DrawingDocumentBounds,viewBounds,displayPadding:false,clippedToPage:false};
 if(viewBounds[2]<0||viewBounds[0]>v.width||viewBounds[3]<0||viewBounds[1]>v.height)return {...result,available:false,reason:'outside_page_bounds'};
 const displayBounds:DrawingDocumentBounds=[Math.max(0,viewBounds[0]),Math.max(0,viewBounds[1]),Math.min(v.width,viewBounds[2]),Math.min(v.height,viewBounds[3])];result.clippedToPage=displayBounds.some((n,i)=>n!==viewBounds[i]);
 for(const [lo,hi,size]of [[0,2,v.width],[1,3,v.height]] as const)if(displayBounds[hi]-displayBounds[lo]<Math.min(1,size)){
  const center=(displayBounds[lo]+displayBounds[hi])/2;displayBounds[lo]=Math.max(0,center-0.5);displayBounds[hi]=Math.min(size,center+0.5);result.displayPadding=true;
 }
 if(displayBounds[0]>=displayBounds[2]||displayBounds[1]>=displayBounds[3])return {...result,available:false,reason:'degenerate_bounds'};
 const id=input.rowId+':'+input.side,label=input.side+' · '+input.status;
 return {...result,displayBounds,available:true,evidence:{source:{sourceSha256:input.sourceSha256,coordinateFrame:structuredClone(v)},
  boxes:[{id,label,color:colors[input.status],points:[[displayBounds[0],displayBounds[1]],[displayBounds[2],displayBounds[1]],[displayBounds[2],displayBounds[3]],[displayBounds[0],displayBounds[3]]]}],focusId:id}};
}
