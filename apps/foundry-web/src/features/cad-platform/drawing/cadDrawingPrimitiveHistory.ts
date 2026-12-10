import {cadDrawingValidateSplineGeometry} from './cadDrawingSpline';
import {cadDrawingValidateEllipseGeometry} from './cadDrawingEllipse';
import {cadValidateRegionGeometry} from '#shared/cad-region';
import {cadDrawingValidateTextGeometry} from './cadDrawingText';
import type {CadDrawingPoint as Point} from './cadDrawingDocument';
import type {CadDrawingShape} from './cadDrawingGeometry';
export type CadDrawingPrimitiveDraftState={readonly points:readonly Point[];readonly pendingShape:CadDrawingShape|null;readonly text:string;readonly axis:'x'|'y'|null};
export type CadDrawingPrimitiveFutureDelta=
 |{readonly kind:'point';readonly point:Point;readonly text:string;readonly axis:'x'|'y'|null}
 |{readonly kind:'pending';readonly shape:CadDrawingShape;readonly text:string;readonly axis:'x'|'y'|null};
export type CadDrawingPrimitiveHistoryResult={readonly changed:boolean;readonly state:CadDrawingPrimitiveDraftState;readonly future:readonly CadDrawingPrimitiveFutureDelta[]};
const LIMIT=100000;
function fail(message:string):never{throw Error('Invalid primitive draft history: '+message);}
function point(value:Point):Point{if(!Array.isArray(value)||value.length!==2||![0,1].every(index=>Object.hasOwn(value,index)&&typeof value[index]==='number'&&Number.isFinite(value[index])))return fail('control point must be a finite XY tuple');return Object.freeze([value[0],value[1]]) as Point;}
function shape(value:CadDrawingShape):CadDrawingShape{
 if(value?.kind==='spline')return Object.freeze({kind:'spline',closed:value.closed,periodic:value.periodic,...cadDrawingValidateSplineGeometry(value)});
 if (value?.kind === 'ellipse') return Object.freeze({kind: 'ellipse', ...cadDrawingValidateEllipseGeometry(value)});
 if(value?.kind==='region'){
  const geometry=cadValidateRegionGeometry({frame:value.frame,loops:value.loops,hatchStyle:value.hatchStyle});
  const pattern=value.sourcePattern;
  if(pattern!==undefined&&(typeof pattern.name!=='string'||!pattern.name.trim()||pattern.name.length>128||/[\x00-\x1f\x7f]/u.test(pattern.name)||typeof pattern.solid!=='boolean'))return fail('invalid pending region pattern provenance');
  return Object.freeze({kind:'region',...geometry,...(pattern?{sourcePattern:Object.freeze({...pattern})}:{})});
 }
 if(value?.kind==='point')return Object.freeze({kind:'point',position:point(value.position)});
 if(value?.kind==='text'){const geometry=cadDrawingValidateTextGeometry(value);return Object.freeze({kind:'text',...geometry,anchor:point(geometry.anchor),xAxis:point(geometry.xAxis),yAxis:point(geometry.yAxis)});}
 if(!value||!['line','polyline','rectangle','circle','arc','path'].includes(value.kind)||!Array.isArray(value.points)||value.points.length>LIMIT)fail('invalid pending shape');
 const points=Object.freeze(Array.from(value.points,p=>point(p)));if(value.kind==='path'){if(!Array.isArray(value.bulges)||value.bulges.length>LIMIT||typeof value.closed!=='boolean')fail('invalid pending path');const bulges=Object.freeze(Array.from(value.bulges,value=>{if(typeof value!=='number'||!Number.isFinite(value))return fail('invalid pending bulge');return value;}));return Object.freeze({kind:'path',points,bulges,closed:value.closed});}
 if(value.closed!==undefined&&typeof value.closed!=='boolean')fail('invalid pending closure');return Object.freeze({kind:value.kind,points,...(value.closed!==undefined?{closed:value.closed}:{})});
}
function fields(text:unknown,axis:unknown){if(typeof text!=='string'||axis!==null&&axis!=='x'&&axis!=='y')fail('invalid draft input state');}
function admit(state:CadDrawingPrimitiveDraftState,future:readonly CadDrawingPrimitiveFutureDelta[]){if(!state||!Array.isArray(state.points)||state.points.length>LIMIT||!Array.isArray(future)||state.points.length+future.length>LIMIT+1)fail('draft/control delta budget exceeded');fields(state.text,state.axis);}
/** Local draft history only: no committed document, IDs or scene history. The
 * owner treats existing point prefixes/future entries as immutable. Only one
 * newly stored delta is detached; old future entries are never deep-cloned.
 * Input ownership changes, successful commit/cancel and new branches must clear
 * the future in the Canvas owner. Continuous L/A sketch history is separate. */
export function cadDrawingPrimitiveUndo(state:CadDrawingPrimitiveDraftState,future:readonly CadDrawingPrimitiveFutureDelta[]):CadDrawingPrimitiveHistoryResult{
 admit(state,future);let delta:CadDrawingPrimitiveFutureDelta,next:CadDrawingPrimitiveDraftState;
 if(state.pendingShape!==null){delta=Object.freeze({kind:'pending',shape:shape(state.pendingShape),text:state.text,axis:state.axis});next=Object.freeze({...state,pendingShape:null,text:'',axis:null});}
 else if(state.points.length){delta=Object.freeze({kind:'point',point:point(state.points[state.points.length-1]!),text:state.text,axis:state.axis});next=Object.freeze({...state,points:Object.freeze(state.points.slice(0,-1)),text:'',axis:null});}
 else return{changed:false,state,future};
 if(next.points.length+future.length+1>LIMIT+1)fail('draft/control delta budget exceeded');
 return{changed:true,state:next,future:Object.freeze([...future,delta])};
}
/** Redo restores accepted controls or a rejected candidate, never calls create
 * and never assumes a rejected commit succeeded. Restored input text/axis allow
 * the owner to retry the exact candidate after explicitly choosing Redo. */
export function cadDrawingPrimitiveRedo(state:CadDrawingPrimitiveDraftState,future:readonly CadDrawingPrimitiveFutureDelta[]):CadDrawingPrimitiveHistoryResult{
 admit(state,future);if(!future.length)return{changed:false,state,future};if(state.pendingShape!==null)fail('clear the future before branching from a pending candidate');const delta=future[future.length-1];if(!delta||delta.kind!=='point'&&delta.kind!=='pending')return fail('invalid future delta');fields(delta.text,delta.axis);
 let next:CadDrawingPrimitiveDraftState;
 if(delta.kind==='point'){if(state.points.length>=LIMIT)fail('control point budget exceeded');next=Object.freeze({...state,points:Object.freeze([...state.points,point(delta.point)]),pendingShape:null,text:delta.text,axis:delta.axis});}
 else next=Object.freeze({...state,pendingShape:shape(delta.shape),text:delta.text,axis:delta.axis});
 return{changed:true,state:next,future:Object.freeze(future.slice(0,-1))};
}
