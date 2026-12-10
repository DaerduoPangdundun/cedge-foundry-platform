import { cadValidateDrawingDocument, type CadDrawingDocument, type CadDrawingEntity, type CadDrawingPoint } from './cadDrawingDocument';

export type CadDrawingDimensionEditOptions = { anchor: 'start' | 'end' | 'center' };
type Path = Extract<CadDrawingEntity, { kind: 'line' | 'polyline' | 'path' }>;
function editableTarget(input: CadDrawingDocument, id: string, options: CadDrawingDimensionEditOptions) {
  if (!options || !['start', 'end', 'center'].includes(options.anchor)) throw Error('Invalid dimension edit anchor');
  const document = cadValidateDrawingDocument(input), entity = document.entities.find(entity => entity.id === id);
  if (!entity || entity.kind !== 'line' && entity.kind !== 'polyline' && entity.kind !== 'path') throw Error('Dimension editing requires a line or polyline');
  const layer = document.layers.find(layer => layer.id === entity.layerId)!;
  if (!layer.visible || layer.locked) throw Error('Dimension editing requires a visible unlocked layer');
  return { document, entity };
}
function edge(entity: Path, index: number): { start: CadDrawingPoint; end: CadDrawingPoint; endIndex: number } {
  const count = entity.kind === 'line' ? 1 : entity.points.length - (entity.closed ? 0 : 1);
  if (!Number.isInteger(index) || index < 0 || index >= count) throw Error('Invalid dimension edit edge');
  const endIndex = entity.kind === 'line' ? 1 : (index + 1) % entity.points.length;
  return entity.kind === 'line' ? { start: entity.start, end: entity.end, endIndex } : { start: entity.points[index]!, end: entity.points[endIndex]!, endIndex };
}
function replaceEdge(document: CadDrawingDocument, entity: Path, index: number, endIndex: number, start: CadDrawingPoint, end: CadDrawingPoint): CadDrawingDocument {
  // Keep the edge's identity and order. Linked dimensions continue to reference
  // this same edge; adjacent dimensions follow their changed shared endpoint.
  const next: Path = entity.kind === 'line' ? { ...entity, start, end } : { ...entity, points: entity.points.map((point, i) => i === index ? start : i === endIndex ? end : point) };
  return cadValidateDrawingDocument({ ...document, entities: document.entities.map(item => item.id === entity.id ? next : item) });
}
function anchoredEndpoints(start: CadDrawingPoint, end: CadDrawingPoint, delta: CadDrawingPoint, anchor: CadDrawingDimensionEditOptions['anchor']): [CadDrawingPoint, CadDrawingPoint] {
  if (anchor === 'start') return [[...start], [start[0] + delta[0], start[1] + delta[1]]];
  if (anchor === 'end') return [[end[0] - delta[0], end[1] - delta[1]], [...end]];
  const center: CadDrawingPoint = [start[0] + (end[0] - start[0]) / 2, start[1] + (end[1] - start[1]) / 2];
  return [[center[0] - delta[0] / 2, center[1] - delta[1] / 2], [center[0] + delta[0] / 2, center[1] + delta[1] / 2]];
}
function setLength(document: CadDrawingDocument, entity: Path, index: number, length: number, options: CadDrawingDimensionEditOptions): CadDrawingDocument {
  if (!Number.isFinite(length) || length <= 1e-9) throw Error('Edge length must exceed 1e-9 metres');
  if(entity.kind==='path'&&entity.bulges[index]!==0)throw Error('Aligned length editing requires a straight path edge');
  const { start, end, endIndex } = edge(entity, index), dx = end[0] - start[0], dy = end[1] - start[1], previous = Math.hypot(dx, dy);
  if (length === previous) return document;
  const [a, b] = anchoredEndpoints(start, end, [dx / previous * length, dy / previous * length], options.anchor);
  return replaceEdge(document, entity, index, endIndex, a, b);
}
/** Change a line's length along its current direction, preserving source/name/linked dimensions. */
export function cadDrawingSetLineLength(input: CadDrawingDocument, id: string, length: number, options: CadDrawingDimensionEditOptions): CadDrawingDocument {
  const { document, entity } = editableTarget(input, id, options);
  if (entity.kind !== 'line') throw Error('Line length editing requires a line');
  return setLength(document, entity, 0, length, options);
}
/** Edit a line edge or one polyline edge, moving only the affected endpoints. */
export function cadDrawingSetEdgeLength(input: CadDrawingDocument, id: string, edgeIndex: number, length: number, options: CadDrawingDimensionEditOptions): CadDrawingDocument {
  const { document, entity } = editableTarget(input, id, options);
  return setLength(document, entity, edgeIndex, length, options);
}
/** Set the directed start-to-end angle in radians while retaining the line's length. */
export function cadDrawingSetLineAngle(input: CadDrawingDocument, id: string, radians: number, options: CadDrawingDimensionEditOptions): CadDrawingDocument {
  const { document, entity } = editableTarget(input, id, options);
  if (entity.kind !== 'line' || !Number.isFinite(radians)) throw Error('Line angle editing requires a line and a finite angle');
  const length = Math.hypot(entity.end[0] - entity.start[0], entity.end[1] - entity.start[1]);
  const [start, end] = anchoredEndpoints(entity.start, entity.end, [Math.cos(radians) * length, Math.sin(radians) * length], options.anchor);
  return replaceEdge(document, entity, 0, 1, start, end);
}

/** Change a true path arc radius with both endpoints fixed; preserve sweep sign
 * and minor/major branch rather than moving its centre independently. */
export function cadDrawingSetPathEdgeRadius(input:CadDrawingDocument,id:string,edgeIndex:number,radius:number):CadDrawingDocument{
 const {document,entity}=editableTarget(input,id,{anchor:'start'});if(entity.kind!=='path')throw Error('Path radius editing requires an analytic path');
 const {start,end}=edge(entity,edgeIndex),bulge=entity.bulges[edgeIndex]!;if(bulge===0)throw Error('Radius editing requires a curved path edge');
 const half=Math.hypot(end[0]-start[0],end[1]-start[1])/2;if(!Number.isFinite(radius)||radius<half||radius<=1e-9)throw Error('Arc radius must be at least half the fixed endpoint chord');
 const ratio=half/radius,minor=ratio/(1+Math.sqrt((1-ratio)*(1+ratio))),nextBulge=Math.sign(bulge)*(Math.abs(bulge)>1?1/minor:minor);
 const next={...entity,bulges:entity.bulges.map((value,index)=>index===edgeIndex?nextBulge:value)};
 return cadValidateDrawingDocument({...document,entities:document.entities.map(item=>item.id===id?next:item)});
}
