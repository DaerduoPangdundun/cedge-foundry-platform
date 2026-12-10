import type {CadDrawingDocument,CadDrawingEntity} from './cadDrawingDocument';
/** Mutation eligibility is all-or-nothing. Picking may filter layers; editing must never silently filter a selection. */
export function cadDrawingEditableSelection(document:CadDrawingDocument,ids:readonly string[]):CadDrawingEntity[]{
 if(!ids.length)return [];
 const requested=new Set<string>(),entities=new Map(document.entities.map(entity=>[entity.id,entity])),layers=new Map(document.layers.map(layer=>[layer.id,layer]));
 return ids.map(id=>{
  if(requested.has(id))throw Error(`Selection contains duplicate entity "${id}". No entities were changed.`);
  requested.add(id);
  const entity=entities.get(id);if(!entity)throw Error(`Selected entity "${id}" is missing. No entities were changed.`);
  const layer=layers.get(entity.layerId);if(!layer)throw Error(`Selected entity "${id}" has a missing layer "${entity.layerId}". No entities were changed.`);
  if(!layer.visible)throw Error(`Selected entity "${id}" is on hidden layer "${layer.name}". No entities were changed.`);
  if(layer.locked)throw Error(`Selected entity "${id}" is on locked layer "${layer.name}". No entities were changed.`);
  return entity;
 });
}
