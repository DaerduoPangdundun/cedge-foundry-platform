import {CAD_FUSED_COMPONENT_LIMIT, cadModelComponentLimit} from '#shared/cad-model-preview';
import {cadEditorObjectName} from '../i18n/cadEditorCopy';
import {cadUniqueModelObjectName} from './cadModelObjectName';
import type {CadModelComponent, CadModelParameters} from './cadModelingContracts';
import {cadCopyTransform, cadValidTransform} from './cadObjectTransform';

export type CadModelArrayInput = Readonly<{
  counts: readonly [number, number, number];
  steps: readonly [number, number, number];
  assembly: boolean;
}>;

export function cadModelArraySize(input: CadModelArrayInput, selected: number, current: number, limit: number) {
  const {counts, steps, assembly} = input;
  if (!selected || !counts.every(count => Number.isSafeInteger(count) && count >= 1 && count <= limit)
    || !steps.every((step, axis) => Number.isFinite(step) && Math.abs(step) <= 100000 && (counts[axis] === 1 || step !== 0))) return null;
  const added = selected * (counts[0] * counts[1] * counts[2] - 1);
  const total = current + added;
  return {added, total, allowed: added > 0 && total <= (assembly ? limit : CAD_FUSED_COMPONENT_LIMIT)};
}

export function cadPlanModelArray(parameters: CadModelParameters, names: Readonly<Record<string,string>>, ids: readonly string[],
  input: CadModelArrayInput, limit: number, locale: string) {
  const {components} = parameters;
  const selected = new Set(ids);
  const originals = components.filter(component => selected.has(component.id));
  if (selected.size !== ids.length || originals.length !== ids.length) return null;
  const assembly = parameters.composition === 'assembly' || input.assembly;
  const capacity = Math.min(limit, cadModelComponentLimit('assembly'));
  if (!cadModelArraySize({...input, assembly}, originals.length, components.length, capacity)?.allowed) return null;

  const taken = new Set(components.map(component => component.id));
  const usedNames = new Set(components.map(component => Object.hasOwn(names, component.id) ? names[component.id] : cadEditorObjectName(component, locale)));
  const nextNames = {...names};
  const copies: CadModelComponent[] = [];
  const sourceIds: string[] = [];
  const nextIndices = new Map<string,number>();
  const [columns, rows, levels] = input.counts;
  const [dx, dy, dz] = input.steps;
  for (let cell = 1; cell < columns * rows * levels; cell++) {
    const offset = [(cell % columns) * dx, (Math.floor(cell / columns) % rows) * dy, Math.floor(cell / (columns * rows)) * dz];
    for (const original of originals) {
      const transform = cadCopyTransform(original.transform);
      transform.location = [transform.location[0] + offset[0], transform.location[1] + offset[1], transform.location[2] + offset[2]];
      if (!cadValidTransform(transform)) return null;
      const stem = original.id.slice(0, 55);
      let index = nextIndices.get(stem) ?? 1;
      let id: string;
      do { id = `${stem}_${String(index++).padStart(3, '0')}`; } while (taken.has(id));
      nextIndices.set(stem, index);
      taken.add(id);
      copies.push({...structuredClone(original), id, transform});
      sourceIds.push(original.id);
      const fallback = cadEditorObjectName(original, locale);
      const name = cadUniqueModelObjectName(Object.hasOwn(names, original.id) ? names[original.id] : fallback, usedNames, fallback);
      usedNames.add(name);
      nextNames[id] = name;
    }
  }
  const next: CadModelParameters = {...parameters, ...(assembly ? {composition: 'assembly'} : {}), components: [...components, ...copies]};
  return {parameters: next, copies, sourceIds, names: nextNames};
}
