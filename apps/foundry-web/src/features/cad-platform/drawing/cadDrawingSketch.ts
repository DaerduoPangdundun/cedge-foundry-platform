import {cadDrawingLimits,cadDrawingValidatePoint,cadValidateDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingArcFromThreePoints} from './cadDrawingArc';
import type {CadDrawingPathShape} from './cadDrawingGeometry';
export type CadDrawingSketchMode='line'|'arc';
export type CadDrawingSketchDraft={points:CadDrawingPoint[];bulges:number[];mode:CadDrawingSketchMode;through:CadDrawingPoint|null};
export type CadDrawingSketchPointResult={draft:CadDrawingSketchDraft;completed?:CadDrawingPathShape};
const fail=(reason:string):never=>{throw Error('Cannot draw mixed path: '+reason);};
const same=(a:CadDrawingPoint,b:CadDrawingPoint)=>a[0]===b[0]&&a[1]===b[1];
function mode(value:unknown):CadDrawingSketchMode{if(value!=='line'&&value!=='arc')return fail('choose line or arc mode');return value;}
function shape(points:readonly CadDrawingPoint[],bulges:readonly number[],closed:boolean):CadDrawingPathShape{
 if(closed&&points.length===2&&bulges.every(b=>b===0))fail('two straight edges cannot make a nondegenerate closed contour');
 const entity=cadValidateDrawingEntity({id:'sketch',layerId:'0',kind:'path',points,bulges,closed});if(entity.kind!=='path')return fail('invalid path shape');return{kind:'path',points:entity.points,bulges:entity.bulges,closed:entity.closed};
}
function read(input:CadDrawingSketchDraft):CadDrawingSketchDraft{
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['points','bulges','mode','through'].includes(key))||!Array.isArray(input.points)||input.points.length>cadDrawingLimits.vertices||!Array.isArray(input.bulges)||input.bulges.length!==Math.max(0,input.points.length-1))fail('invalid sketch draft');
 const currentMode=mode(input.mode),points=Array.from(input.points,cadDrawingValidatePoint),bulges=Array.from(input.bulges,b=>{if(typeof b!=='number'||!Number.isFinite(b))return fail('invalid sketch bulge');return b;});
 const identities=new Set<string>();for(const p of points){const key=JSON.stringify(p);if(identities.has(key))fail('draft vertices must be distinct; closure does not repeat the first point');identities.add(key);}
 if(points.length>1)shape(points,bulges,false);
 const through=input.through===null?null:cadDrawingValidatePoint(input.through);if(through&&(currentMode!=='arc'||!points.length||Math.hypot(through[0]-points[points.length-1]![0],through[1]-points[points.length-1]![1])<=1e-9))fail('a through point requires a distinct arc anchor');
 return{points,bulges,mode:currentMode,through};
}
export function emptyCadDrawingSketch(initialMode:CadDrawingSketchMode='line'):CadDrawingSketchDraft{return{points:[],bulges:[],mode:mode(initialMode),through:null};}
/** A mode switch explicitly abandons only a pending control point. */
export function cadDrawingSketchSetMode(input:CadDrawingSketchDraft,nextMode:CadDrawingSketchMode):CadDrawingSketchDraft{const draft=read(input);return{...draft,mode:mode(nextMode),through:null};}
export function cadDrawingSketchAddPoint(input:CadDrawingSketchDraft,point:CadDrawingPoint):CadDrawingSketchPointResult{
 const draft=read(input),p=cadDrawingValidatePoint(point),last=draft.points[draft.points.length-1];
 if(!last)return{draft:{...draft,points:[p]}};
 if(Math.hypot(p[0]-last[0],p[1]-last[1])<=1e-9)fail('the next point must differ from the current anchor');
 if(draft.mode==='arc'&&!draft.through)return{draft:{...draft,through:p}};
 const closing=same(p,draft.points[0]!);if(!closing&&draft.points.some(q=>same(q,p)))fail('a completed vertex cannot be repeated; close at the first anchor');
 let bulge=0;if(draft.mode==='arc'){const arc=cadDrawingArcFromThreePoints(last,draft.through!,p);bulge=Math.abs(arc.sweepAngle)===Math.PI?Math.sign(arc.sweepAngle):Math.tan(arc.sweepAngle/4);}
 if(closing){const completed=shape(draft.points,[...draft.bulges,bulge],true);return{draft,completed};}
 if(draft.points.length>=cadDrawingLimits.vertices)fail('drawing vertex budget exceeded');
 const nextPoints=[...draft.points,p],nextBulges=[...draft.bulges,bulge];shape(nextPoints,nextBulges,false);return{draft:{points:nextPoints,bulges:nextBulges,mode:draft.mode,through:null}};
}
/** Return a single immutable-by-convention shape; scene/history commit belongs to
 * the caller. Pending controls never silently turn into vertices or chords. */
export function cadDrawingSketchFinish(input:CadDrawingSketchDraft,closed=false):CadDrawingPathShape{
 const draft=read(input);if(typeof closed!=='boolean')fail('closed must be boolean');if(draft.through)fail('complete the pending arc or switch mode before finishing');if(draft.points.length<2)fail('draw at least one complete segment');return shape(draft.points,closed?[...draft.bulges,0]:draft.bulges,closed);
}
export function cadDrawingSketchUndo(input:CadDrawingSketchDraft):CadDrawingSketchDraft{const draft=read(input);if(draft.through)return{...draft,through:null};return{...draft,points:draft.points.slice(0,-1),bulges:draft.bulges.slice(0,-1)};}
export function cadDrawingSketchInputOrigin(input:CadDrawingSketchDraft):CadDrawingPoint|null{const draft=read(input),origin=draft.through??draft.points[draft.points.length-1];return origin?[...origin]:null;}
/** Invalid hover candidates leave only already-completed geometry visible.
 * Before an arc through-point exists, its control leader is the UI's concern. */
export function cadDrawingSketchPreview(input:CadDrawingSketchDraft,pointer:CadDrawingPoint):CadDrawingPathShape|null{
 const draft=read(input),base=draft.points.length>=2?shape(draft.points,draft.bulges,false):null;
 if(!draft.points.length||draft.mode==='arc'&&!draft.through)return base;
 try{const next=cadDrawingSketchAddPoint(draft,pointer);if(next.completed)return next.completed;return next.draft.points.length>draft.points.length?shape(next.draft.points,next.draft.bulges,false):base;}catch{return base;}
}
