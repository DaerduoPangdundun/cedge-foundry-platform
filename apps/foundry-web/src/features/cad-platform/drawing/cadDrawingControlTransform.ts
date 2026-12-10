import {cadDrawingBezierNodes,cadDrawingBezierNodeForControl,cadDrawingBezierDependentControls} from './cadDrawingBezier';
import {cadDrawingSplineControlPoints} from './cadDrawingSplineControls';
import {cadDrawingPlanControlInfluence} from './cadDrawingControlInfluence';
import {cadDrawingControlTransformGeometry,cadDrawingControlTransformControlPoint,cadDrawingControlTransformWeightedGeometry} from './cadDrawingControlTransformGeometry';
import {cadDrawingControlTransformPoint} from './cadDrawingControlTransformPoint';
import {cadDrawingAssertControlOwner,cadDrawingCreateControlSelection,type CadDrawingControlSelection,type CadDrawingControlOwner,type CadDrawingControlRef} from './cadDrawingControlSelection';
import {cadValidateDrawingDocument,cadDrawingValidatePoint,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint as Point} from './cadDrawingDocument';
import type {CadDrawingPivotMode} from './cadDrawingPivot';

export type CadDrawingControlTransformPivot={mode:CadDrawingPivotMode;cursor?:Point;activeControl?:CadDrawingControlRef};
export type CadDrawingProportionalSettings={radius:number;falloff:'smooth'|'linear';connectedOnly:boolean};
export type CadDrawingControlTransformBasicSpec=
 |{mode:'translate';delta:Point;axis:null|'x'|'y';pivot:CadDrawingControlTransformPivot}
 |{mode:'rotate';radians:number;axis:null;pivot:CadDrawingControlTransformPivot}
 |{mode:'scale';factor:number;axis:null|'x'|'y';pivot:CadDrawingControlTransformPivot};
export type CadDrawingControlTransformSpec=CadDrawingControlTransformBasicSpec&{proportional?:CadDrawingProportionalSettings;bezierNodes?:true};
export type CadDrawingControlTransformPlan={spec:CadDrawingControlTransformSpec;sourceSelection:CadDrawingControlSelection;sourceDocumentKey:string;document:CadDrawingDocument;documentKey:string;replacements:CadDrawingEntity[];editEntityIdsAfter:string[];controlsAfter:CadDrawingControlRef[];pivot:Point;changedControlCount:number;changedEntityCount:number;changed:boolean};
function fail(message:string):never{throw Error('Control transform: '+message);}
function fields(value:unknown,allowed:readonly string[]):asserts value is Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!allowed.includes(k)))fail('invalid transform fields');}
function finitePoint(value:unknown):Point{if(!Array.isArray(value)||value.length!==2||![0,1].every(i=>Object.hasOwn(value,i)&&typeof value[i]==='number'&&Number.isFinite(value[i])))fail('expected a finite dense XY tuple');return[value[0],value[1]];}
function mean(points:readonly Point[]):Point{const sums:Point=[0,0],errors:Point=[0,0];for(const p of points)for(const axis of [0,1] as const){const x=p[axis]/points.length,total=sums[axis]+x;errors[axis]+=Math.abs(sums[axis])>=Math.abs(x)?sums[axis]-total+x:x-total+sums[axis];sums[axis]=total;}return finitePoint([sums[0]+errors[0],sums[1]+errors[1]]);}

/** Numeric, pure edit-mode G/R/S for one complete canonical cohort. Selected
 * stored points move; unselected coordinates, topology and path bulges do not.
 * Region cohorts with all controls selected preserve their affine frame.
 * Partial endpoint edits retain their stored bulges and revalidate topology. */
export function cadDrawingPlanControlTransform(selection:CadDrawingControlSelection,currentOwner:CadDrawingControlOwner,expectedRevision:number,spec:CadDrawingControlTransformSpec):CadDrawingControlTransformPlan{
 if(Object.hasOwn(spec??{},'proportional'))return proportionalPlan(selection,currentOwner,expectedRevision,spec);
 const entities=cadDrawingAssertControlOwner(selection,currentOwner,expectedRevision),source=cadValidateDrawingDocument(currentOwner.document),sourceDocumentKey=JSON.stringify(source);
 const captured=cadDrawingCreateControlSelection(selection.owner,selection.editEntityIds,selection.controls,selection.revision);
 spec=structuredClone(spec);
 fields(spec,['mode','axis','pivot','bezierNodes',...(spec?.mode==='translate'?['delta']:spec?.mode==='rotate'?['radians']:spec?.mode==='scale'?['factor']:[])]);
 if(Object.hasOwn(spec,'bezierNodes')&&spec.bezierNodes!==true)fail('invalid Bezier transform semantics');
 if(spec.mode!=='translate'&&spec.mode!=='rotate'&&spec.mode!=='scale'||spec.axis!==null&&spec.axis!=='x'&&spec.axis!=='y')fail('invalid transform mode or axis');
 if(spec.mode==='rotate'&&spec.axis!==null)fail('rotation in the fixed XY drawing plane requires the Z axis (axis:null)');
 if(spec.mode==='translate')finitePoint(spec.delta);
 if(spec.mode==='rotate'&&!Number.isFinite(spec.radians)||spec.mode==='scale'&&!Number.isFinite(spec.factor))fail('angle and scale must be finite');
 fields(spec.pivot,['mode','cursor','activeControl']);const options=spec.pivot;
 if(!['geometry','bounds','active','cursor','individual'].includes(options.mode))fail('invalid pivot mode');
 const cursor=options.cursor===undefined?undefined:cadDrawingValidatePoint(options.cursor);
 if(!selection.controls.length)fail('select at least one actual control');
 const controls=selection.controls,byId=new Map(entities.map(e=>[e.id,e])),points=controls.map(ref=>cadDrawingControlTransformControlPoint(byId.get(ref.entityId)!,ref));
 let active=controls.length-1;
 if(options.activeControl!==undefined){const ref=options.activeControl;fields(ref,['entityId','kind',...(ref?.kind==='vertex'?['index','loopId']:ref?.kind==='arc-endpoint'?['endpoint']:[])]);active=controls.findIndex(c=>c.entityId===ref.entityId&&(c.kind==='vertex'&&ref.kind==='vertex'&&c.index===ref.index&&c.loopId===ref.loopId&&Object.hasOwn(c,'loopId')===Object.hasOwn(ref,'loopId')||c.kind==='arc-endpoint'&&ref.kind==='arc-endpoint'&&c.endpoint===ref.endpoint));if(active<0)fail('active control must be an exact selected control reference');}
 let pivot:Point;
 if(options.mode==='cursor'){if(!cursor)fail('cursor pivot requires an explicit point');pivot=[...cursor];}
 else if(options.mode==='active')pivot=[...points[active]!];
 else if(options.mode==='bounds'){let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;for(const p of points){minX=Math.min(minX,p[0]);minY=Math.min(minY,p[1]);maxX=Math.max(maxX,p[0]);maxY=Math.max(maxY,p[1]);}pivot=[minX+(maxX-minX)/2,minY+(maxY-minY)/2];}
 else pivot=mean(points);
 if(spec.bezierNodes&&controls.length===1&&(options.mode==='geometry'||options.mode==='individual')){const ref=controls[0]!,entity=byId.get(ref.entityId)!;if(entity.kind==='spline'&&ref.kind==='vertex'){const nodes=cadDrawingBezierNodes(entity);if(nodes){const node=cadDrawingBezierNodeForControl(nodes,ref.index);pivot=cadDrawingSplineControlPoints(entity)[node.anchor]!;}}}

 const refsById=new Map<string,CadDrawingControlRef[]>();let changedControlCount=0;
 for(let i=0;i<controls.length;i++){
  const ref=controls[i]!,point=points[i]!,target=cadDrawingValidatePoint(cadDrawingControlTransformPoint(point,pivot,spec));
  if(target[0]!==point[0]||target[1]!==point[1])changedControlCount++;
  const refs=refsById.get(ref.entityId);if(refs)refs.push(ref);else refsById.set(ref.entityId,[ref]);
 }
 let changedEntityCount=0;
 const replacements=entities.map(entity=>{const refs=refsById.get(entity.id);if(!refs)return entity;const next=cadDrawingControlTransformGeometry(entity,refs,pivot,spec);if(JSON.stringify(next)!==JSON.stringify(entity))changedEntityCount++;return next;});
 const replacementById=new Map(replacements.map(e=>[e.id,e]));
 if(spec.bezierNodes){changedControlCount=0;for(const entity of entities){const refs=refsById.get(entity.id)??[],next=replacementById.get(entity.id)!;if(entity.kind==='spline'&&next.kind==='spline'){const before=cadDrawingSplineControlPoints(entity),after=cadDrawingSplineControlPoints(next);for(const index of cadDrawingBezierDependentControls(entity,refs.map(ref=>{if(ref.kind!=='vertex')fail('invalid Bezier control');return ref.index;})))if(before[index]![0]!==after[index]![0]||before[index]![1]!==after[index]![1])changedControlCount++;}else for(const ref of refs){const before=cadDrawingControlTransformControlPoint(entity,ref),after=cadDrawingControlTransformControlPoint(next,ref);if(before[0]!==after[0]||before[1]!==after[1])changedControlCount++;}}}

 const document=cadValidateDrawingDocument({...source,entities:source.entities.map(e=>replacementById.get(e.id)??e)}),canonicalById=new Map(document.entities.map(e=>[e.id,e]));
 cadDrawingAssertControlOwner(selection,currentOwner,expectedRevision);
 if(JSON.stringify(cadValidateDrawingDocument(currentOwner.document))!==sourceDocumentKey||JSON.stringify(selection.controls)!==JSON.stringify(captured.controls)||JSON.stringify(selection.editEntityIds)!==JSON.stringify(captured.editEntityIds))fail('source document or controls changed during planning');
 const documentKey=JSON.stringify(document),changed=documentKey!==sourceDocumentKey;
 if(changedControlCount>0&&(!changed||!changedEntityCount))fail('requested control motion is not representable by the final geometry');
 if(changedControlCount===0&&changed)fail('unchanged controls cannot create a history entry');
 const sourceSelection=captured;
 return{spec,sourceSelection,sourceDocumentKey,document,documentKey,replacements:selection.editEntityIds.map(id=>canonicalById.get(id)!),editEntityIdsAfter:[...selection.editEntityIds],controlsAfter:sourceSelection.controls.map(ref=>({...ref})),pivot:[...pivot],changedControlCount,changedEntityCount,changed};
}

/** Influence and geometry remain one atomic document producer. The canonical
 * selected controls are never expanded to include the proportional neighbours. */
function proportionalPlan(selection:CadDrawingControlSelection,owner:CadDrawingControlOwner,revision:number,spec:CadDrawingControlTransformSpec):CadDrawingControlTransformPlan{
 const captured=structuredClone(spec),{proportional,...transform}=captured;
 if(!proportional)fail('invalid proportional settings');
 const influence=cadDrawingPlanControlInfluence(selection,owner,revision,{transform,proportional});
 const entities=cadDrawingAssertControlOwner(selection,owner,revision),source=cadValidateDrawingDocument(owner.document);
 const grouped=new Map<string,typeof influence.targets>();let changedControlCount=0,changedEntityCount=0;
 for(const target of influence.targets){const list=grouped.get(target.ref.entityId);if(list)list.push(target);else grouped.set(target.ref.entityId,[target]);if(target.point[0]!==target.target[0]||target.point[1]!==target.target[1])changedControlCount++;}
 const replacements=entities.map(entity=>{const next=cadDrawingControlTransformWeightedGeometry(entity,grouped.get(entity.id)??[],influence.pivot,transform,selection.controls.filter(ref=>ref.entityId===entity.id));if(JSON.stringify(next)!==JSON.stringify(entity))changedEntityCount++;return next;});
 const byId=new Map(replacements.map(entity=>[entity.id,entity]));
 const document=cadValidateDrawingDocument({...source,entities:source.entities.map(entity=>byId.get(entity.id)??entity)}),documentKey=JSON.stringify(document),canonical=new Map(document.entities.map(entity=>[entity.id,entity]));
 cadDrawingAssertControlOwner(selection,owner,revision);
 if(JSON.stringify(cadValidateDrawingDocument(owner.document))!==influence.sourceDocumentKey||JSON.stringify(selection.controls)!==JSON.stringify(influence.sourceSelection.controls)||JSON.stringify(selection.editEntityIds)!==JSON.stringify(influence.sourceSelection.editEntityIds))fail('source document or controls changed during proportional planning');
 const changed=documentKey!==influence.sourceDocumentKey;
 if(changedControlCount>0&&(!changed||!changedEntityCount))fail('requested proportional motion is not representable by the final geometry');
 if(captured.bezierNodes){
  changedControlCount=0;
  for(const entity of entities){
   const replacement=byId.get(entity.id)!;
   if(entity.kind!=='spline'||replacement.kind!=='spline')continue;
   const before=cadDrawingSplineControlPoints(entity),after=cadDrawingSplineControlPoints(replacement);
   for(let index=0;index<before.length;index++)if(before[index]![0]!==after[index]![0]||before[index]![1]!==after[index]![1])changedControlCount++;
  }
  for(const target of influence.targets){
   const entity=byId.get(target.ref.entityId)!;if(entity.kind==='spline')continue;
   const actual=cadDrawingControlTransformControlPoint(entity,target.ref);if(actual[0]!==target.point[0]||actual[1]!==target.point[1])changedControlCount++;
  }
 }
 if(changedControlCount===0&&changed)fail('unchanged controls cannot create a history entry');
 return{spec:captured,sourceSelection:influence.sourceSelection,sourceDocumentKey:influence.sourceDocumentKey,document,documentKey,replacements:selection.editEntityIds.map(id=>canonical.get(id)!),editEntityIdsAfter:[...selection.editEntityIds],controlsAfter:influence.sourceSelection.controls.map(ref=>({...ref})),pivot:[...influence.pivot],changedControlCount,changedEntityCount,changed};
}
