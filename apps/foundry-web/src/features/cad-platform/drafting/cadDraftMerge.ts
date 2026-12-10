import type {CadModelComponent,CadProfile} from '../modeling/cadModelingContracts';
import {cadSketchValidation,type CadSketchPoint} from '../modeling/cadSketchGeometry';
import {cadDraftLocalPoint,cadDraftPath,cadDraftSupported,cadDraftValidate} from './cadDraftGeometry';
import type {CadDraftError} from './cadDraftTypes';

export type CadDraftMergeMode='center'|'cursor'|'active';
export class CadDraftMergeError extends Error{constructor(readonly reason:Exclude<CadDraftError,null>){super(reason);}}
/** Collapse a connected selection on a closed ring. Retain the component's local
 * frame, elevation and native extrusion; disconnected islands need a different topology. */
export function cadDraftMerge(component:CadModelComponent,indices:readonly number[],mode:CadDraftMergeMode,options:{activeIndex?:number;cursor?:CadSketchPoint}={}):{candidate:CadProfile;selectedIndices:number[];activeIndex:number}{
 if(component.kind!=='profile_extrusion'||!cadDraftSupported(component))throw new CadDraftMergeError('unsupported');
 const count=component.points.length,selected=new Set(indices);
 if(count<3||count>256||selected.size<2||count-selected.size+1<3||indices.some(index=>!Number.isInteger(index)||index<0||index>=count))throw new CadDraftMergeError('vertices');
 const invalid=cadDraftValidate(component);if(invalid)throw new CadDraftMergeError(invalid);
 if([...selected].filter(index=>!selected.has((index+count-1)%count)).length!==1)throw new CadDraftMergeError('non_contiguous');
 let point:CadSketchPoint;
 if(mode==='center')point=[...selected].reduce<CadSketchPoint>((sum,index)=>[sum[0]+component.points[index]![0]/selected.size,sum[1]+component.points[index]![1]/selected.size],[0,0]);
 else if(mode==='active'){
  if(options.activeIndex===undefined||!selected.has(options.activeIndex))throw new CadDraftMergeError('vertices');
  point=[...component.points[options.activeIndex]!];
 }else if(mode==='cursor'){
  const cursor=options.cursor;
  if(!cursor||cursor.length!==2||cursor.some(value=>!Number.isFinite(value)||Math.abs(value)>100000))throw new CadDraftMergeError('bounds');
  const local=cadDraftLocalPoint(component,cursor);if(!local)throw new CadDraftMergeError('unsupported');point=local;
 }else throw new CadDraftMergeError('unsupported');
 const candidate=structuredClone(component);candidate.points=[];let activeIndex=-1;
 for(let index=0;index<count;index++){
  if(!selected.has(index))candidate.points.push([...component.points[index]!]);
  else if(activeIndex<0){activeIndex=candidate.points.length;candidate.points.push(point);}
 }
 const candidateInvalid=cadDraftValidate(candidate);if(candidateInvalid)throw new CadDraftMergeError(candidateInvalid);
 const path=cadDraftPath(candidate);if(!path)throw new CadDraftMergeError('unsupported');
 const worldInvalid=cadSketchValidation(path.outline,true);if(worldInvalid)throw new CadDraftMergeError(worldInvalid);
 return {candidate,activeIndex,selectedIndices:[activeIndex]};
}
export function cadDraftMergeCopy(locale:string){
 if(locale==='zh-HK')return {title:'合併頂點',center:'合併到中心',cursor:'合併到游標',active:'合併到作用中頂點',note:'選取同一閉合輪廓上相連的頂點。Enter 確認；Esc 取消。'};
 if(locale.startsWith('zh'))return {title:'合并顶点',center:'合并到中心',cursor:'合并到光标',active:'合并到活动顶点',note:'选择同一闭合轮廓上相连的顶点。Enter 确认；Esc 取消。'};
 return {title:'Merge vertices',center:'Merge at center',cursor:'Merge at cursor',active:'Merge at active vertex',note:'Select connected vertices of one closed outline. Enter confirms; Esc cancels.'};
}
