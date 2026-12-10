export type CadDraftSelectionAction='all'|'none'|'invert'|'grow'|'shrink';

/** Topological selection on a closed vertex or edge ring. */
export function cadDraftSelectRing(indices:readonly number[],count:number,action:CadDraftSelectionAction):number[]{
 if(!Number.isInteger(count)||count<3||count>256)return [];
 const selected=new Set(indices.filter(index=>Number.isInteger(index)&&index>=0&&index<count));
 const result:number[]=[];
 for(let index=0;index<count;index++){
  const own=selected.has(index),left=selected.has((index+count-1)%count),right=selected.has((index+1)%count);
  if(action==='all'||(action==='invert'&&!own)||(action==='grow'&&(own||left||right))||(action==='shrink'&&own&&left&&right))result.push(index);
 }
 return result;
}

/** Object selection has no ring adjacency; grow/shrink retain valid selection. */
export function cadDraftSelectObjects(availableIds:readonly string[],selectedIds:readonly string[],action:CadDraftSelectionAction):string[]{
 const available=[...new Set(availableIds)],selected=new Set(selectedIds);
 return available.filter(id=>action==='all'||(action==='invert'?!selected.has(id):(action==='grow'||action==='shrink')&&selected.has(id)));
}
