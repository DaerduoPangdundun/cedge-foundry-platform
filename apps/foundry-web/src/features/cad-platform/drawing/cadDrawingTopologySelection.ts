import type {CadDrawingTopologyResult} from './cadDrawingTopology';
/** Map the committed ordered control-point selection once, without duplicating
 * topology algorithms in panels/workspaces. Insertions become active; deletion
 * chooses the preceding surviving original neighbour, with closed wrapping. */
export function cadDrawingTopologySelectedVertices(result:CadDrawingTopologyResult,oldOrderedIndices:readonly number[]):number[]{
 const target=result.document.entities.find(e=>e.id===result.entityId);if(!target||target.kind!=='line'&&target.kind!=='polyline'&&target.kind!=='path')throw Error('Topology selection target is missing');
 const count=target.kind==='line'?2:target.points.length,map=result.vertexMappings,inserted=result.insertedVertexIndices;
 if(!Array.isArray(map)||!map.length||!Array.isArray(inserted)||!Array.isArray(oldOrderedIndices))throw Error('Invalid topology selection mapping');
 const coverage=new Set<number>();for(let i=0;i<map.length;i++){if(!Object.hasOwn(map,i))throw Error('Sparse topology mapping');const value=map[i];if(value===null)continue;if(typeof value!=='number'||!Number.isInteger(value)||value<0||value>=count)throw Error('Invalid mapped topology vertex');coverage.add(value);}
 const insertedSet=new Set<number>();for(const i of inserted){if(!Number.isInteger(i)||i<0||i>=count||insertedSet.has(i)||coverage.has(i))throw Error('Invalid inserted topology vertex');insertedSet.add(i);}
 if(coverage.size+insertedSet.size!==count)throw Error('Incomplete topology vertex mapping');
 const selected:number[]=[],seen=new Set<number>(),append=(index:number)=>{if(!seen.has(index)){seen.add(index);selected.push(index);}},activate=(index:number)=>{const existing=selected.indexOf(index);if(existing>=0)selected.splice(existing,1);else seen.add(index);selected.push(index);};
 for(const index of oldOrderedIndices){if(!Number.isInteger(index)||index<0||index>=map.length)throw Error('Invalid old topology vertex selection');const mapped=map[index];if(mapped!==null)append(mapped!);}
 if(inserted.length){for(const index of inserted)append(index);activate(inserted[inserted.length-1]!);return selected;}
 const active=oldOrderedIndices[oldOrderedIndices.length-1];if(active!==undefined&&map[active]!==null){activate(map[active]!);return selected;}
 const removed=active??map.findIndex(index=>index===null);if(removed<0)return selected;
 const closed=target.kind!=='line'&&target.closed;let previous=removed-1;
 for(let step=0;step<map.length;step++,previous--){if(previous<0){if(!closed){activate(0);return selected;}previous=map.length-1;}const mapped=map[previous];if(mapped!==null){activate(mapped!);return selected;}}
 throw Error('Topology selection has no surviving neighbour');
}
