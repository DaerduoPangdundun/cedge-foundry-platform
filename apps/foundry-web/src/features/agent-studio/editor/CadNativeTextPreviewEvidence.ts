import type {CadReviewCoordinateFrame} from "#shared/applications";
import {prepareCadPreviewEvidence,type CadPreparedPreviewEvidence} from "./CadPreviewEvidence";

/** One authorized text-match bbox, sharing the existing display evidence guards and camera. */
export function prepareCadNativeTextPreviewEvidence(value:unknown,sourceSha256:string|undefined,frame:CadReviewCoordinateFrame|undefined):CadPreparedPreviewEvidence|null {
  if(!frame)return null;
  const prepared=prepareCadPreviewEvidence(value,sourceSha256,frame),box=prepared?.boxes[0];
  if(!prepared||prepared.boxes.length!==1||!box||prepared.focusId!==box.id||!/^pdf-text-match:[a-f0-9]{64}$/u.test(box.id))return null;
  const [left,bottom,right,top]=box.bounds;
  if(new Set(box.points.map(point=>point.join(":"))).size!==4||box.points.some((point,i)=>{
    const next=box.points[(i+1)%4]!;
    return point[0]!==left&&point[0]!==right||point[1]!==bottom&&point[1]!==top||point[0]!==next[0]&&point[1]!==next[1];
  }))return null;
  // These four corners display a bbox. They are not native glyph quads or review/selection geometry.
  return prepared;
}
