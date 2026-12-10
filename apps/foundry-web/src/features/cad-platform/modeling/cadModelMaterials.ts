import {cadMaterialIdValid, type CadMaterialLibrary} from '../materials/cadMaterialLibrary';

export const cadMaterialPresets = {
  plaster: {color: '#e6e0d5', roughness: .9, metalness: 0, opacity: 1, repeatMetres: 1},
  concrete: {color: '#aaa49a', roughness: .94, metalness: 0, opacity: 1, repeatMetres: 1.6},
  brick: {color: '#b36f57', roughness: .86, metalness: 0, opacity: 1, repeatMetres: .52},
  wood: {color: '#b18151', roughness: .72, metalness: 0, opacity: 1, repeatMetres: 1.2},
  stone: {color: '#969d9e', roughness: .82, metalness: 0, opacity: 1, repeatMetres: .9},
  grass: {color: '#7b9361', roughness: 1, metalness: 0, opacity: 1, repeatMetres: 1.3},
  metal: {color: '#91a3af', roughness: .42, metalness: .38, opacity: 1, repeatMetres: .65},
  glass: {color: '#91c4d0', roughness: .21, metalness: 0, opacity: .42, repeatMetres: 1},
} as const;

export type CadMaterialPreset = keyof typeof cadMaterialPresets;
export type CadPresetMaterial = Readonly<{preset: CadMaterialPreset; tint?: string; scale: number}>;
export type CadObjectMaterial = CadPresetMaterial | Readonly<{materialId: string}>;
export type CadModelMaterials = Readonly<Record<string,CadObjectMaterial>>;
export type CadSurfaceStyle = 'textured' | 'shaded' | 'monochrome';
export const cadEmptyModelMaterials: CadModelMaterials = Object.freeze({});

export function cadReadObjectMaterial(value: unknown, library?: CadMaterialLibrary): CadObjectMaterial | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if ('materialId' in value) {
    const id = value.materialId;
    return cadMaterialIdValid(id) && library && Object.hasOwn(library.materials, id) ? {materialId: id} : null;
  }
  const {preset, tint, scale} = value as Partial<CadPresetMaterial>;
  if (typeof preset !== 'string' || !Object.hasOwn(cadMaterialPresets, preset)
    || typeof scale !== 'number' || !Number.isFinite(scale) || scale < .05 || scale > 100
    || tint !== undefined && (typeof tint !== 'string' || !/^#[0-9a-f]{6}$/iu.test(tint))) return null;
  return {preset, scale, ...(tint ? {tint: tint.toLowerCase()} : {})};
}

export function cadReadModelMaterials(value: unknown, components: readonly {id: string}[], library?: CadMaterialLibrary): CadModelMaterials | undefined {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid CAD materials.');
  const valid = new Set(components.map(component => component.id));
  const result = Object.entries(value).map(([id, material]) => {
    const parsed = cadReadObjectMaterial(material, library);
    if (!valid.has(id) || !parsed) throw Error('Invalid CAD material assignment.');
    return [id, parsed] as const;
  });
  return result.length ? Object.fromEntries(result) : undefined;
}

export function cadAssignObjectMaterials(materials: CadModelMaterials | undefined, ids: readonly string[], material: CadObjectMaterial | null) {
  const next = new Map(Object.entries(materials ?? {}));
  let changed = false;
  for (const id of ids) {
    if (material) {
      if (JSON.stringify(next.get(id)) === JSON.stringify(material)) continue;
      next.set(id, material);
      changed = true;
    } else if (next.delete(id)) changed = true;
  }
  return changed ? (next.size ? Object.fromEntries(next) : undefined) : materials;
}

export function cadRetainModelMaterials(materials: CadModelMaterials | undefined, components: readonly {id: string}[]) {
  if (!materials) return;
  const ids = new Set(components.map(component => component.id));
  const entries = Object.entries(materials);
  const retained = entries.filter(([id]) => ids.has(id));
  return !retained.length ? undefined : retained.length === entries.length ? materials : Object.fromEntries(retained);
}

export function cadCopyModelMaterials(materials: CadModelMaterials | undefined, sourceIds: readonly string[], copies: readonly {id: string}[]) {
  if (!materials) return;
  const assignments = copies.flatMap(({id}, index) => {
    const source = sourceIds[index];
    return Object.hasOwn(materials, source) ? [[id, materials[source]]] as const : [];
  });
  return assignments.length ? {...materials, ...Object.fromEntries(assignments)} : materials;
}
