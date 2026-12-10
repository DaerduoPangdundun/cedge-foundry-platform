import type {CadViewportModel} from './cadViewportDisplayModel';
import {cadComponentMeshId} from './cadViewportComponentIds';
/** Only independently addressable accepted targets; aggregate display parts are excluded. */
export function cadViewportModelObjectIds(model:CadViewportModel|null):readonly string[]{
 if(!model)return [];
 const componentIds=new Set(model.parameters?.components.map(component=>component.id));
 return Array.from(new Set([
  ...model.componentMeshes.map(part=>cadComponentMeshId(part.id,componentIds)),
  ...(model.bufferMeshes??[]).map(part=>part.id),
  ...(model.lineSegments??[]).map(part=>part.id),
  ...(model.pointSets??[]).map(part=>part.id),
 ]));
}
