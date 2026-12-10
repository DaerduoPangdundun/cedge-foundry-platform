import {cadDrawingRemapArcDimensionRange} from './cadDrawingDimensionRangeRemap';
import {cadDrawingPathDimensionEdgeIndices} from './cadDrawingArcDimensionRange';
import {cadDrawingLimits,cadValidateDrawingDocument,type CadDrawingDocument,type CadDrawingEntity,type CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingEditableSelection} from './cadDrawingSelection';

export type CadDrawingSplitOptions={allocateId:(sourceId:string)=>string};
export type CadDrawingSplitResult={document:CadDrawingDocument;selectedIds:string[];cutVertexIndex:number;retiredDimensionIds:string[]};
const vertexCount=(entity:CadDrawingEntity)=>(entity.kind==='polyline'||entity.kind==='path')?entity.points.length:entity.kind==='line'?2:1;
const referenceCount=(entity:CadDrawingEntity)=>(entity.sourceRef?1:0)+(entity.sourceRefs?.length??0);

/** Split an open chain, or cut a closed contour while preserving all of its
 * directed edges. A closed cut duplicates the cut vertex at the end; it never
 * silently removes the former closing edge or converts geometry to solids.
 */
export function cadDrawingSplitAtVertex(input:CadDrawingDocument,id:string,index:number,options:CadDrawingSplitOptions):CadDrawingSplitResult{
 if(!options||typeof options.allocateId!=='function')throw Error('Split requires an entity ID allocator');
 const document=cadValidateDrawingDocument(input),entity=cadDrawingEditableSelection(document,[id])[0]!;
 if(entity.kind!=='polyline'&&entity.kind!=='path')throw Error('Splitting at a vertex requires a polyline');
 const count=entity.points.length;
 if(!Number.isInteger(index)||index<0||index>=count||!entity.closed&&(index===0||index===count-1))throw Error('Choose an interior vertex to split an open polyline, or any vertex of a closed contour');
 if(document.entities.reduce((sum,entity)=>sum+vertexCount(entity),0)+1>cadDrawingLimits.vertices)throw Error('Split exceeds the total drawing vertex budget');
 if(entity.closed){
  const points:CadDrawingPoint[]=[];
  for(let i=0;i<=count;i++)points.push(entity.points[(index+i)%count]!);
  const next:CadDrawingEntity={...entity,closed:false,points,...(entity.kind==='path'?{bulges:Array.from({length:count},(_,i)=>entity.bulges[(index+i)%count]!)}:{})};
  const retiredDimensionIds:string[]=[];
  const dimensions=document.dimensions.flatMap(dimension=>{
   if(dimension.entityId!==id)return[dimension];
   if(dimension.kind==='angle'){if(dimension.vertexIndex===index){retiredDimensionIds.push(dimension.id);return[];}return[{...dimension,vertexIndex:(dimension.vertexIndex!-index+count)%count}];}
   if((dimension.kind==='arc-length'||dimension.kind==='arc-sweep')&&entity.kind==='path'&&next.kind==='path'){
    const whole=(dimension.edgeCount??1)===entity.bulges.length;
    // Opening a whole closed interval changes its traversal origin. Its full
    // measured geometry remains one continuous interval in the opened path.
    const mapped=whole?{...dimension,edgeIndex:0,edgeCount:next.bulges.length}
     :cadDrawingRemapArcDimensionRange(dimension,entity,next,edge=>[(edge-index+count)%count]);
    if(mapped)return[mapped];
    retiredDimensionIds.push(dimension.id);return[];
   }
   return[{...dimension,edgeIndex:((dimension.edgeIndex??0)-index+count)%count}];
  });
  return{document:cadValidateDrawingDocument({...document,entities:document.entities.map(item=>item.id===id?next:item),dimensions}),selectedIds:[id],cutVertexIndex:points.length-1,retiredDimensionIds};
 }
 if(document.entities.length+1>cadDrawingLimits.entities)throw Error('Split exceeds the drawing entity budget');
 if(document.entities.reduce((sum,entity)=>sum+referenceCount(entity),0)+referenceCount(entity)>cadDrawingLimits.sourceRefs)throw Error('Split exceeds the drawing source reference budget');
 const newId=options.allocateId(id);
 if(document.entities.some(entity=>entity.id===newId)||document.dimensions.some(dimension=>dimension.id===newId))throw Error('Split entity ID collides with an existing identity');
 const prefix:CadDrawingEntity={...entity,points:entity.points.slice(0,index+1),...(entity.kind==='path'?{bulges:entity.bulges.slice(0,index)}:{})},suffix:CadDrawingEntity={...entity,id:newId,points:entity.points.slice(index),...(entity.kind==='path'?{bulges:entity.bulges.slice(index)}:{})};
 const retiredDimensionIds:string[]=[];
 const dimensions=document.dimensions.flatMap(dimension=>{
  if(dimension.entityId!==id)return[dimension];
  if(dimension.kind==='angle'){
   if(dimension.vertexIndex===index){retiredDimensionIds.push(dimension.id);return[];}
   return[dimension.vertexIndex!<index?dimension:{...dimension,entityId:newId,vertexIndex:dimension.vertexIndex!-index}];
  }
  if((dimension.kind==='arc-length'||dimension.kind==='arc-sweep')&&entity.kind==='path'&&prefix.kind==='path'&&suffix.kind==='path'){
   const indices=cadDrawingPathDimensionEdgeIndices(entity,dimension.edgeIndex,dimension.edgeCount);
   const first=indices[0]!,last=indices[indices.length-1]!;
   const mapped=last<index?cadDrawingRemapArcDimensionRange(dimension,entity,prefix,edge=>[edge])
    :first>=index?cadDrawingRemapArcDimensionRange(dimension,entity,suffix,edge=>[edge-index]):undefined;
   if(mapped)return[mapped];
   retiredDimensionIds.push(dimension.id);return[];
  }
  const edge=dimension.edgeIndex??0;
  return[edge<index?dimension:{...dimension,entityId:newId,edgeIndex:edge-index}];
 });
 return{document:cadValidateDrawingDocument({...document,entities:document.entities.flatMap(entity=>entity.id===id?[prefix,suffix]:[entity]),dimensions}),selectedIds:[id,newId],cutVertexIndex:-1,retiredDimensionIds};
}
