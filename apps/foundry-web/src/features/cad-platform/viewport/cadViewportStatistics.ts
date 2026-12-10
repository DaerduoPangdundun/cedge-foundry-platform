import type {CadViewportModel} from './cadViewportDisplayModel';
import {cadComponentMeshId} from './cadViewportComponentIds';

type StatisticsModel = Pick<CadViewportModel, 'parts'> & Partial<Pick<CadViewportModel,
  'componentMeshes' | 'bufferMeshes' | 'lineSegments' | 'pointSets' | 'parameters'>>;

/** Valid selected object identities, preserving caller order independently of active. */
export function cadViewportSelectionMembership(model: StatisticsModel | null, selectedIds: readonly string[]): string[] {
  const declared = new Set((model?.parameters?.components ?? []).map(component => component.id));
  const available = new Set(declared);
  for (const part of model?.componentMeshes ?? []) available.add(cadComponentMeshId(part.id, declared));
  for (const part of model?.bufferMeshes ?? []) available.add(part.id);
  for (const part of model?.lineSegments ?? []) available.add(part.id);
  for (const part of model?.pointSets ?? []) available.add(part.id);
  return [...new Set(selectedIds)].filter(id => id !== '' && available.has(id));
}

/** Count display input geometry, with explicit membership overriding legacy active. */
export function cadViewportStatistics(model: StatisticsModel | null, selectedId: string, selectedIds?: readonly string[]) {
  const declared = new Set((model?.parameters?.components ?? []).map(component => component.id));
  const selected = new Set(selectedIds ?? (selectedId ? [selectedId] : []));
  let vertices = 0;
  let triangles = 0;
  let selectedVertices = 0;
  let selectedTriangles = 0;
  for (const part of model?.parts ?? []) {
    vertices += part.vertices.length;
    triangles += part.triangles.length;
  }
  for (const part of model?.componentMeshes ?? []) {
    if (selected.has(cadComponentMeshId(part.id, declared))) {
      selectedVertices += part.vertices.length;
      selectedTriangles += part.triangles.length;
    }
  }
  for (const part of model?.bufferMeshes ?? []) {
    const vertexCount = part.positions.length / 3;
    const triangleCount = part.indices.length / 3;
    vertices += vertexCount;
    triangles += triangleCount;
    if (selected.has(part.id)) {
      selectedVertices += vertexCount;
      selectedTriangles += triangleCount;
    }
  }
  for (const part of model?.lineSegments ?? []) {
    vertices += part.vertices.length;
    if (selected.has(part.id)) selectedVertices += part.vertices.length;
  }
  for (const part of model?.pointSets ?? []) {
    vertices += part.vertices.length;
    if (selected.has(part.id)) selectedVertices += part.vertices.length;
  }
  return {vertices, triangles, selectedVertices, selectedTriangles};
}
