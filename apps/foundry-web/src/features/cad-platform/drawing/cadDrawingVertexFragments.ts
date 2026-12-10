import {cadDrawingArcPoint} from './cadDrawingArc';
import {cadDrawingCanvasControlPoints} from './cadDrawingCanvasControls';
import {
  cadDrawingAssertControlOwner,
  cadDrawingCreateControlSelection,
  type CadDrawingControlOwner,
  type CadDrawingControlRef,
  type CadDrawingControlSelection,
} from './cadDrawingControlSelection';
import {cadDrawingRemapArcDimensionRange} from './cadDrawingDimensionRangeRemap';
import {
  cadDrawingLimits,
  cadDrawingValidatePoint,
  cadValidateDrawingDocument,
  type CadDrawingDimension,
  type CadDrawingDocument,
  type CadDrawingEntity,
  type CadDrawingPoint,
} from './cadDrawingDocument';
import {cadDrawingTransformEntity} from './cadDrawingGeometry';
import type {CadDrawingDuplicateOptions} from './cadDrawingOperations';

export type CadDrawingDeleteVerticesOptions = {
  allocateId: CadDrawingDuplicateOptions['allocateId'];
};
export type CadDrawingVertexFragmentsResult = {
  document: CadDrawingDocument;
  sourceSelection: CadDrawingControlSelection;
  sourceDocumentKey: string;
  documentKey: string;
  editEntityIdsAfter: string[];
  controlsAfter: CadDrawingControlRef[];
  createdEntityIds: string[];
  removedEntityIds: string[];
  retiredDimensionIds: string[];
  changed: boolean;
};
type Editable = Extract<CadDrawingEntity,{kind:'line'|'polyline'|'path'|'arc'|'point'}>;
type Fragment = {
  entity: CadDrawingEntity;
  vertexIndices: number[];
  edgeIndices: number[];
  whole: boolean;
};
type Prepared = {
  source: CadDrawingDocument;
  sourceSelection: CadDrawingControlSelection;
  sourceDocumentKey: string;
  fragments: Map<string,Fragment[]>;
};
type FragmentLocation = {fragment:Fragment;index:number};
type FragmentIndex = {
  whole: Fragment|undefined;
  edges: Map<number,FragmentLocation>;
  vertices: Map<number,FragmentLocation>;
};

function fail(message:string):never {
  throw Error('Vertex fragments: '+message);
}
function pointsOf(entity:Editable):readonly CadDrawingPoint[] {
  if(entity.kind==='line')return [entity.start,entity.end];
  if(entity.kind==='arc')return [cadDrawingArcPoint(entity,0),cadDrawingArcPoint(entity,1)];
  if(entity.kind==='point')return [entity.position];
  return entity.points;
}
function identity(entity:CadDrawingEntity) {
  return {
    id:entity.id,
    layerId:entity.layerId,
    ...(entity.name===undefined?{}:{name:entity.name}),
    ...(entity.sourceRef===undefined?{}:{sourceRef:entity.sourceRef}),
    ...(entity.sourceRefs===undefined?{}:{sourceRefs:entity.sourceRefs}),
  };
}

/** Retention never invents an edge across a removed vertex. The same runs are
 * used for deletion complements and selected-vertex duplication. */
function retainVertices(entity:Editable,keep:readonly boolean[]):Fragment[] {
  const points=pointsOf(entity),closed=(entity.kind==='polyline'||entity.kind==='path')&&entity.closed;
  if(keep.every(Boolean)) {
    const edgeCount=entity.kind==='point'?0:closed?points.length:points.length-1;
    return [{entity,vertexIndices:points.map((_,index)=>index),edgeIndices:Array.from({length:edgeCount},(_,index)=>index),whole:true}];
  }
  const runs:number[][]=[];
  let run:number[]=[];
  const start=closed?keep.findIndex(value=>!value)+1:0;
  for(let offset=0;offset<points.length;offset++) {
    const index=(start+offset)%points.length;
    if(keep[index])run.push(index);
    else if(run.length){runs.push(run);run=[];}
  }
  if(run.length)runs.push(run);
  return runs.map(indices=>{
    const retainedPoints=indices.map(index=>points[index]!);
    const edgeIndices=indices.slice(0,-1);
    if(indices.length===1)return {
      entity:{...identity(entity),kind:'point',position:retainedPoints[0]!},
      vertexIndices:indices,edgeIndices,whole:false,
    };
    if(entity.kind!=='polyline'&&entity.kind!=='path')fail('A partial analytic arc or line cannot retain a new edge');
    const retained:CadDrawingEntity=entity.kind==='path'
      ?{...entity,points:retainedPoints,bulges:edgeIndices.map(index=>entity.bulges[index]!),closed:false}
      :{...entity,points:retainedPoints,closed:false};
    return {entity:retained,vertexIndices:indices,edgeIndices,whole:false};
  });
}

function prepare(selection:CadDrawingControlSelection,owner:CadDrawingControlOwner,revision:number,retainSelected:boolean):Prepared {
  const entities=cadDrawingAssertControlOwner(selection,owner,revision);
  const source=cadValidateDrawingDocument(owner.document);
  const sourceSelection=cadDrawingCreateControlSelection(selection.owner,selection.editEntityIds,selection.controls,selection.revision);
  if(!selection.controls.length)fail('Select at least one actual vertex or arc endpoint');
  const selected=new Map<string,Set<number>>();
  const byId=new Map(entities.map(entity=>[entity.id,entity]));
  for(const ref of selection.controls) {
    const entity=byId.get(ref.entityId)!;
    if(entity.kind==='region')fail('Deleting or duplicating region loop controls is not supported');
    if(entity.kind!=='line'&&entity.kind!=='polyline'&&entity.kind!=='path'&&entity.kind!=='arc'&&entity.kind!=='point')fail('Unsupported editing participant');
    const index=ref.kind==='arc-endpoint'?(ref.endpoint==='start'?0:1):ref.index;
    const indices=selected.get(entity.id)??new Set<number>();
    indices.add(index);selected.set(entity.id,indices);
  }
  const fragments=new Map<string,Fragment[]>();
  for(const entity of entities) {
    const indices=selected.get(entity.id);
    if(!indices)continue;
    if(entity.kind!=='line'&&entity.kind!=='polyline'&&entity.kind!=='path'&&entity.kind!=='arc'&&entity.kind!=='point')fail('Unsupported selected control');
    const keep=pointsOf(entity).map((_,index)=>indices.has(index)===retainSelected);
    fragments.set(entity.id,retainVertices(entity,keep));
  }
  return {source,sourceSelection,sourceDocumentKey:JSON.stringify(source),fragments};
}

/** Map an annotation only when every edge/ray that it measures survives within
 * one output run. Whole retained objects keep their stored optional fields. */
function indexFragments(fragments:readonly Fragment[]):FragmentIndex {
  const edges=new Map<number,FragmentLocation>(),vertices=new Map<number,FragmentLocation>();
  for(const fragment of fragments) {
    fragment.edgeIndices.forEach((oldIndex,index)=>edges.set(oldIndex,{fragment,index}));
    fragment.vertexIndices.forEach((oldIndex,index)=>vertices.set(oldIndex,{fragment,index}));
  }
  return {whole:fragments.find(fragment=>fragment.whole),edges,vertices};
}
function remapDimension(dimension:CadDrawingDimension,source:CadDrawingEntity,index:FragmentIndex):{dimension:CadDrawingDimension;fragment:Fragment}|undefined {
  const whole=index.whole;
  if(whole)return {dimension:{...dimension,entityId:whole.entity.id},fragment:whole};
  if(source.kind!=='line'&&source.kind!=='polyline'&&source.kind!=='path'&&source.kind!=='arc')return undefined;
  if(dimension.kind==='angle') {
    const vertex=dimension.vertexIndex!;
    const count=source.kind==='polyline'||source.kind==='path'?source.points.length:2;
    const previous=(vertex-1+count)%count;
    const location=index.vertices.get(vertex);
    if(!location||index.edges.get(previous)?.fragment!==location.fragment||index.edges.get(vertex)?.fragment!==location.fragment)return undefined;
    return {dimension:{...dimension,entityId:location.fragment.entity.id,vertexIndex:location.index},fragment:location.fragment};
  }
  const edge=source.kind==='arc'?0:dimension.edgeIndex??0;
  const location=index.edges.get(edge);
  if(!location)return undefined;
  const fragment=location.fragment;
  if(dimension.kind==='arc-length'||dimension.kind==='arc-sweep') {
    if(source.kind!=='path'||fragment.entity.kind!=='path')return undefined;
    const mapped=cadDrawingRemapArcDimensionRange(dimension,source,fragment.entity,oldIndex=>{
      const target=index.edges.get(oldIndex);
      return target?.fragment===fragment?[target.index]:undefined;
    });
    return mapped?{dimension:mapped,fragment}:undefined;
  }
  return {dimension:{...dimension,entityId:fragment.entity.id,edgeIndex:location.index},fragment};
}
function remapDimensions(prepared:Prepared,keepUnchanged:boolean) {
  const sourceById=new Map(prepared.source.entities.map(entity=>[entity.id,entity]));
  const indexed=new Map([...prepared.fragments].map(([id,fragments])=>[id,indexFragments(fragments)]));
  const dimensions:CadDrawingDimension[]=[],retiredDimensionIds:string[]=[];
  const byFragment=new Map<Fragment,CadDrawingDimension[]>();
  for(const dimension of prepared.source.dimensions) {
    const index=indexed.get(dimension.entityId);
    if(!index){if(keepUnchanged)dimensions.push(dimension);continue;}
    const mapped=remapDimension(dimension,sourceById.get(dimension.entityId)!,index);
    if(!mapped){retiredDimensionIds.push(dimension.id);continue;}
    dimensions.push(mapped.dimension);
    const values=byFragment.get(mapped.fragment)??[];
    values.push(mapped.dimension);byFragment.set(mapped.fragment,values);
  }
  return {dimensions,retiredDimensionIds,byFragment};
}

function vertexCount(entity:CadDrawingEntity):number {
  if(entity.kind==='spline')return entity.controlPoints.length;
  if(entity.kind==='region')return entity.loops.reduce((sum,loop)=>sum+loop.points.length,0);
  if(entity.kind==='polyline'||entity.kind==='path')return entity.points.length;
  return entity.kind==='line'?2:1;
}
function assertBudgets(entities:readonly CadDrawingEntity[],dimensionCount:number) {
  if(entities.length>cadDrawingLimits.entities)fail('The final drawing exceeds its entity budget');
  if(dimensionCount>cadDrawingLimits.dimensions)fail('The final drawing exceeds its dimension budget');
  let vertices=0,references=0;
  for(const entity of entities) {
    vertices+=vertexCount(entity);
    references+=(entity.sourceRef?1:0)+(entity.sourceRefs?.length??0);
  }
  if(vertices>cadDrawingLimits.vertices)fail('The final drawing exceeds its vertex budget');
  if(references>cadDrawingLimits.sourceRefs)fail('The final drawing exceeds its source reference budget');
}
function occupiedIds(document:CadDrawingDocument) {
  return new Set([...document.entities.map(entity=>entity.id),...document.dimensions.map(dimension=>dimension.id)]);
}
function allocator(document:CadDrawingDocument,allocate:CadDrawingDuplicateOptions['allocateId']) {
  if(typeof allocate!=='function')fail('An entity and dimension ID allocator is required');
  const occupied=occupiedIds(document);
  return (kind:'entity'|'dimension',sourceId:string)=>{
    const id=allocate(kind,sourceId);
    if(occupied.has(id))fail('Allocated identity collides with an entity, dimension or earlier fragment');
    occupied.add(id);return id;
  };
}
function assertUnchanged(prepared:Prepared,selection:CadDrawingControlSelection,owner:CadDrawingControlOwner,revision:number) {
  cadDrawingAssertControlOwner(selection,owner,revision);
  if(JSON.stringify(cadValidateDrawingDocument(owner.document))!==prepared.sourceDocumentKey
    ||JSON.stringify(selection.controls)!==JSON.stringify(prepared.sourceSelection.controls)
    ||JSON.stringify(selection.editEntityIds)!==JSON.stringify(prepared.sourceSelection.editEntityIds))fail('The source document or control selection changed during planning');
}
function result(prepared:Prepared,document:CadDrawingDocument,editEntityIdsAfter:string[],controlsAfter:CadDrawingControlRef[],createdEntityIds:string[],removedEntityIds:string[],retiredDimensionIds:string[]):CadDrawingVertexFragmentsResult {
  const documentKey=JSON.stringify(document);
  return {document,sourceSelection:prepared.sourceSelection,sourceDocumentKey:prepared.sourceDocumentKey,documentKey,editEntityIdsAfter,controlsAfter,createdEntityIds,removedEntityIds,retiredDimensionIds,changed:documentKey!==prepared.sourceDocumentKey};
}

/** Delete exactly the selected stored vertices and their incident edges. Any
 * remaining isolated neighbour becomes a genuine point entity. */
export function cadDrawingDeleteVertices(
  selection:CadDrawingControlSelection,
  currentOwner:CadDrawingControlOwner,
  expectedRevision:number,
  options:CadDrawingDeleteVerticesOptions,
):CadDrawingVertexFragmentsResult {
  const prepared=prepare(selection,currentOwner,expectedRevision,false);
  const allocate=allocator(prepared.source,options?.allocateId);
  const proposed=prepared.source.entities.flatMap(entity=>prepared.fragments.get(entity.id)?.map(fragment=>fragment.entity)??[entity]);
  assertBudgets(proposed,prepared.source.dimensions.length);
  const createdEntityIds:string[]=[],removedEntityIds:string[]=[];
  for(const [sourceId,fragments] of prepared.fragments) {
    if(!fragments.length)removedEntityIds.push(sourceId);
    fragments.forEach((fragment,index)=>{
      const id=index===0?sourceId:allocate('entity',sourceId);
      fragment.entity={...fragment.entity,id};
      if(index)createdEntityIds.push(id);
    });
  }
  const {dimensions,retiredDimensionIds}=remapDimensions(prepared,true);
  const entities=prepared.source.entities.flatMap(entity=>prepared.fragments.get(entity.id)?.map(fragment=>fragment.entity)??[entity]);
  const document=cadValidateDrawingDocument({...prepared.source,entities,dimensions});
  const editEntityIdsAfter=selection.editEntityIds.flatMap(id=>prepared.fragments.get(id)?.map(fragment=>fragment.entity.id)??[id]);
  assertUnchanged(prepared,selection,currentOwner,expectedRevision);
  return result(prepared,document,editEntityIdsAfter,[],createdEntityIds,removedEntityIds,retiredDimensionIds);
}

/** Duplicate selected connected geometry without connecting separated controls.
 * Translation and identity copying follow the existing object duplicate path. */
export function cadDrawingDuplicateVertices(
  selection:CadDrawingControlSelection,
  currentOwner:CadDrawingControlOwner,
  expectedRevision:number,
  options:CadDrawingDuplicateOptions,
):CadDrawingVertexFragmentsResult {
  const prepared=prepare(selection,currentOwner,expectedRevision,true);
  const allocate=allocator(prepared.source,options?.allocateId);
  const delta=cadDrawingValidatePoint(options?.delta??[0,0]);
  const {dimensions,byFragment}=remapDimensions(prepared,false);
  const retained=[...prepared.fragments.values()].flatMap(fragments=>fragments.map(fragment=>fragment.entity));
  assertBudgets([...prepared.source.entities,...retained],prepared.source.dimensions.length+dimensions.length);
  const copies:CadDrawingEntity[]=[],copiedDimensions:CadDrawingDimension[]=[];
  const controlsBySource=new Map<string,CadDrawingControlRef>();
  const sourceById=new Map(prepared.source.entities.map(entity=>[entity.id,entity]));
  // Copy fragments directly with the same entity transform and linked-ID rules
  // as object duplication. Whole-document admission remains constant-count even
  // when one path produces thousands of selected isolated point copies.
  for(const [sourceId,fragments] of prepared.fragments) {
    for(const fragment of fragments) {
      const id=allocate('entity',sourceId);
      const copy=cadDrawingTransformEntity({...fragment.entity,id},{mode:'translate',delta});
      copies.push(copy);
      for(const dimension of byFragment.get(fragment)??[]) {
        copiedDimensions.push({...dimension,id:allocate('dimension',dimension.id),entityId:id});
      }
      cadDrawingCanvasControlPoints(copy).forEach(({ref},index)=>{
        const oldIndex=fragment.vertexIndices[index]!;
        const sourceRef:CadDrawingControlRef=sourceById.get(sourceId)!.kind==='arc'
          ?{entityId:sourceId,kind:'arc-endpoint',endpoint:oldIndex===0?'start':'end'}
          :{entityId:sourceId,kind:'vertex',index:oldIndex};
        controlsBySource.set(JSON.stringify(sourceRef),ref);
      });
    }
  }
  const document=cadValidateDrawingDocument({...prepared.source,entities:[...prepared.source.entities,...copies],dimensions:[...prepared.source.dimensions,...copiedDimensions]});
  const controlsAfter=selection.controls.map(ref=>controlsBySource.get(JSON.stringify(ref))!);
  const createdEntityIds=copies.map(entity=>entity.id);
  assertUnchanged(prepared,selection,currentOwner,expectedRevision);
  return result(prepared,document,[...selection.editEntityIds,...createdEntityIds],controlsAfter,createdEntityIds,[],[]);
}
