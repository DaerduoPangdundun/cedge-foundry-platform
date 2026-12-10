import type {CadDraftSnapPath} from '../drafting/cadDraftSnapTargets';
import type {CadDrawingEntity, CadDrawingPoint} from './cadDrawingDocument';
import {cadDrawingEntityPath} from './cadDrawingGeometry';
import type {CadDrawingAnalyticEdge} from './cadDrawingPath';
import type {createCadDrawingViewportIndex} from './cadDrawingViewportIndex';

type Arc = Extract<CadDrawingEntity, {kind: 'arc'}>;
type SnapGeometry = {paths: CadDraftSnapPath[]; arcs: Arc[]};

function entitySnapGeometry(entity: CadDrawingEntity, edges: readonly CadDrawingAnalyticEdge[]): SnapGeometry {
  if (entity.kind === 'arc') return {paths: [], arcs: [entity]};
  if (entity.kind === 'spline' || entity.kind === 'region' || entity.kind === 'ellipse') return {paths: [], arcs: []};
  if (entity.kind === 'text') return {paths: [{outline: [entity.anchor], closed: false}], arcs: []};
  if (entity.kind === 'path') {
    const paths = entity.points.map(point => ({outline: [point], closed: false}));
    const arcs: Arc[] = [];
    edges.forEach((edge, index) => {
      if (edge.arc) arcs.push({kind: 'arc', id: `${entity.id}:edge:${index}`, layerId: entity.layerId, ...edge.arc});
      else paths.push({outline: [edge.start, edge.end], closed: false});
    });
    return {paths, arcs};
  }
  const path = cadDrawingEntityPath(entity);
  return {paths: [path.circle ? {...path, outline: []} : path], arcs: []};
}

export function createCadDrawingPointerSnapIndex(
  entities: readonly CadDrawingEntity[],
  viewportIndex: ReturnType<typeof createCadDrawingViewportIndex>,
  mixedEdges: ReadonlyMap<string, readonly CadDrawingAnalyticEdge[]>,
  referencePaths: readonly CadDraftSnapPath[] = [],
) {
  const references = referencePaths.map(path => path.circle ? {...path, outline: []} : path);
  const geometry = new Map(entities.map(entity => [entity.id, entitySnapGeometry(entity, mixedEdges.get(entity.id) ?? [])]));
  const directionPaths = [...Array.from(geometry.values()).flatMap(item => item.paths), ...references];
  return {
    directionPaths,
    query([x, y]: CadDrawingPoint, tolerance: number) {
      const paths: CadDraftSnapPath[] = [], arcs: Arc[] = [];
      // The viewport index retains the document ordering used to resolve ties.
      for (const entity of viewportIndex.query([x - tolerance, y - tolerance], [x + tolerance, y + tolerance])) {
        const item = geometry.get(entity.id);
        if (!item) continue;
        for (const path of item.paths) paths.push(path);
        for (const arc of item.arcs) arcs.push(arc);
      }
      for (const path of references) paths.push(path);
      return {paths, arcs, directionPaths};
    },
  };
}
