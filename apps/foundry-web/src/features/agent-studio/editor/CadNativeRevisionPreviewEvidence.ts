import type {CadReviewCoordinateFrame} from '#shared/applications';
import {prepareCadPreviewEvidence,type CadPreparedPreviewEvidence} from './CadPreviewEvidence';
/** A single host-authorized native revision record bbox; no picking, glyph quad or quantity authority. */
export function prepareCadNativeRevisionPreviewEvidence(value:unknown,sourceSha256:string|undefined,frame:CadReviewCoordinateFrame|undefined):CadPreparedPreviewEvidence|null{
 if(!frame)return null;const prepared=prepareCadPreviewEvidence(value,sourceSha256,frame),box=prepared?.boxes[0];
 if(!prepared||prepared.boxes.length!==1||!box||prepared.focusId!==box.id||!/^pdf-revision:[a-f0-9]{64}:(?:primary|secondary)$/u.test(box.id))return null;
 const [l,b,r,t]=box.bounds;if(new Set(box.points.map(p=>p.join(':'))).size!==4||box.points.some((p,i)=>{const next=box.points[(i+1)%4]!;return p[0]!==l&&p[0]!==r||p[1]!==b&&p[1]!==t||p[0]!==next[0]&&p[1]!==next[1];}))return null;
 return prepared;
}
