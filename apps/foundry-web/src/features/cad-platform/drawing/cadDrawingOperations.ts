import {cadCopyBlocks} from './cadDrawingBlocks';
import {cadDrawingAngularGeometryFromEntity} from './cadDrawingAngularDimension';
import {cadDrawingEntityCenter,cadDrawingScaleEntityAxis} from './cadDrawingPivot';
import {cadDrawingEditableSelection} from './cadDrawingSelection';
import {
  cadDrawingLimits, cadDrawingValidatePoint, cadValidateDrawingDocument, cadValidateDrawingEntity,
  type CadDrawingDocument, type CadDrawingEntity, type CadDrawingPoint,
} from './cadDrawingDocument';
import { cadDrawingTransformEntity, cadDrawingValidateAuxiliaryPoint } from './cadDrawingGeometry';
import { cadDrawingNormalizeAngle } from './cadDrawingArc';

export type CadDrawingDuplicateOptions = {
  /** The caller owns ID allocation; no random/global state is used by this operation. */
  allocateId: (kind: 'entity' | 'dimension', sourceId: string) => string;
  delta?: CadDrawingPoint;
};
export type CadDrawingDuplicateResult = { document: CadDrawingDocument; selectedIds: string[] };
function editableIds(document:CadDrawingDocument,selectedIds:readonly string[]):Set<string>{return new Set(cadDrawingEditableSelection(document,selectedIds).map(entity=>entity.id));}
const vertexCount = (entity: CadDrawingEntity) => entity.kind==='spline'?entity.controlPoints.length:entity.kind==='region'?entity.loops.reduce((sum,loop)=>sum+loop.points.length,0):(entity.kind === 'polyline'||entity.kind === 'path') ? entity.points.length : entity.kind === 'line' ? 2 : 1;

/** Atomically duplicate editable selection and its linked dimensions, leaving originals detached.
 * Every requested entity must exist and be visible and unlocked. Any collision, invalid translation, or budget overrun throws
 * before a changed document is returned, so callers can commit a single history entry.
 */
export function cadDrawingDuplicate(input: CadDrawingDocument, selectedIds: readonly string[], options: CadDrawingDuplicateOptions): CadDrawingDuplicateResult {
  const document = cadValidateDrawingDocument(input), delta = cadDrawingValidatePoint(options.delta ?? [0, 0]);
  const ids = editableIds(document, selectedIds), originals = document.entities.filter(entity => ids.has(entity.id));
  if (!originals.length) return { document, selectedIds: [] };
  const dimensions = document.dimensions.filter(dimension => ids.has(dimension.entityId));
  if (document.entities.length + originals.length > cadDrawingLimits.entities
    || document.dimensions.length + dimensions.length > cadDrawingLimits.dimensions
    || [...document.entities, ...originals].reduce((sum, entity) => sum + vertexCount(entity), 0) > cadDrawingLimits.vertices) throw Error('Duplicated drawing exceeds supported limits');
  // Keep all identities disjoint even across the entity/dimension namespaces.
  const occupied = new Set([...document.entities.map(entity => entity.id), ...document.dimensions.map(dimension => dimension.id)]);
  function allocate(kind: 'entity' | 'dimension', sourceId: string): string {
    const id = options.allocateId(kind, sourceId);
    if (occupied.has(id)) throw Error('Duplicate drawing ID allocation collision');
    occupied.add(id); return id;
  }
  const replacements = new Map<string, string>();
  const copies = originals.map(entity => {
    const id = allocate('entity', entity.id); replacements.set(entity.id, id);
    return cadDrawingTransformEntity({ ...entity, id }, { mode: 'translate', delta });
  });
  const copiedDimensions = dimensions.map(dimension => ({ ...dimension, id: allocate('dimension', dimension.id), entityId: replacements.get(dimension.entityId)! }));
  return {
    document: cadValidateDrawingDocument({ ...document, ...(document.blocks?{blocks:[...document.blocks,...cadCopyBlocks(document.blocks,replacements)]}:{}), entities: [...document.entities, ...copies], dimensions: [...document.dimensions, ...copiedDimensions] }),
    selectedIds: copies.map(entity => entity.id),
  };
}

export type CadDrawingMirrorOptions = { axis: 'x' | 'y'; pivot: CadDrawingPoint;individual?:boolean };
/** Reflect across the X/Y axis passing through pivot. Circle radius stays analytic.
 * Along-edge aligned offsets reverse with the edge normal. World-projected offsets
 * reverse only across their corresponding X/Y axis; the projection axis stays fixed.
 */
export function cadDrawingMirror(input: CadDrawingDocument, selectedIds: readonly string[], options: CadDrawingMirrorOptions): CadDrawingDocument {
  const document = cadValidateDrawingDocument(input), pivot = cadDrawingValidateAuxiliaryPoint(options.pivot);
  if (options.axis !== 'x' && options.axis !== 'y') throw Error('Invalid drawing mirror axis');
  const ids = editableIds(document, selectedIds);
  if(options.individual!==undefined&&typeof options.individual!=='boolean')throw Error('Invalid mirror pivot mode');
  const sourceEntities = new Map(document.entities.map(entity => [entity.id, entity]));
  return cadValidateDrawingDocument({
    ...document,
    entities: document.entities.map(entity => {
      if (!ids.has(entity.id)) return entity;
      const center=options.individual?cadDrawingEntityCenter(entity):pivot,reflect=(point:CadDrawingPoint):CadDrawingPoint=>options.axis==='x'?[point[0],point[1]+2*(center[1]-point[1])]:[point[0]+2*(center[0]-point[0]),point[1]];
      if(entity.kind==='spline'||entity.kind==='point'||entity.kind==='text'||entity.kind==='region'||entity.kind==='ellipse')return cadDrawingScaleEntityAxis(entity,{axis:options.axis==='x'?'y':'x',factor:-1,pivot:center});
      return cadValidateDrawingEntity(entity.kind === 'line' ? { ...entity, start: reflect(entity.start), end: reflect(entity.end) }
        : entity.kind === 'polyline'||entity.kind === 'path' ? { ...entity, points: entity.points.map(reflect),...(entity.kind==='path'?{bulges:entity.bulges.map(b=>-b)}:{}) }
          : { ...entity, center: reflect(entity.center), ...(entity.kind === 'arc' ? { startAngle: cadDrawingNormalizeAngle(options.axis === 'x' ? -entity.startAngle : Math.PI - entity.startAngle), sweepAngle: -entity.sweepAngle } : {}) });
    }),
    dimensions: document.dimensions.map(dimension => {
      if (!ids.has(dimension.entityId)) return dimension;
      // Exactly antiparallel rays canonicalise to +PI in either orientation.
      // Reflecting the physical annotation sector therefore swaps minor/reflex.
      if (dimension.kind === 'angle' && cadDrawingAngularGeometryFromEntity(sourceEntities.get(dimension.entityId)!, dimension).valueRad === Math.PI) return { ...dimension, reflex: !dimension.reflex };
      return dimension.kind === 'aligned' && (dimension.axis === undefined || dimension.axis === options.axis) ? { ...dimension, offset: -dimension.offset } : dimension;
    }),
  });
}
