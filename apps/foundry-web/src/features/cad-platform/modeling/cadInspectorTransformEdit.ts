import type {CadInspectorTransformAxisCommit} from './cadInspectorComponentCommit';
import {cadModelComponentLimit} from '#shared/cad-model-preview';
import type {CadModelComponent,CadModelParameters} from './cadModelingContracts';
import {cadCopyTransform, cadValidTransform} from './cadObjectTransform';

export type CadInspectorTransformEditPlan = {
  components: CadModelComponent[];
  changed: boolean;
};

/** Absolute active value plus additive or copied selected-property values.
 * All candidates are validated before the caller publishes one document. */
export function cadPlanInspectorTransformEdit(
  components: readonly CadModelComponent[],
  input: CadInspectorTransformAxisCommit,
  composition?: CadModelParameters['composition'],
): CadInspectorTransformEditPlan | null {
  try {
    if (!Array.isArray(components) || components.length > cadModelComponentLimit(composition) || !input
      || !['location', 'rotation', 'scale'].includes(input.channel)
      || ![0, 1, 2].includes(input.axis)
      || !['delta', 'copy'].includes(input.mode) || !Number.isFinite(input.value)
      || typeof input.id !== 'string' || !input.id
      || input.kind !== 'transform-axis' || !Array.isArray(input.selectedIds) || !Array.isArray(input.targetIds)
      || !Array.isArray(input.originalComponents)) return null;
    const current = new Map<string, CadModelComponent>();
    for (const component of components) {
      if (!component || typeof component.id !== 'string' || !component.id || current.has(component.id)) return null;
      current.set(component.id, component);
    }
    const selected = new Set<string>();
    for (const id of input.selectedIds) {
      if (typeof id !== 'string' || !current.has(id) || selected.has(id)) return null;
      selected.add(id);
    }
    const targets = new Set<string>();
    for (const id of input.targetIds) {
      if (typeof id !== 'string' || !selected.has(id) || targets.has(id)) return null;
      targets.add(id);
    }
    targets.add(input.id);
    const originals = new Map<string, CadModelComponent>();
    for (const component of input.originalComponents) {
      if (!component || !targets.has(component.id) || originals.has(component.id)
        || JSON.stringify(component) !== JSON.stringify(current.get(component.id))) return null;
      originals.set(component.id, component);
    }
    if (originals.size !== targets.size) return null;
    const active = current.get(input.id);
    if (!active) return null;
    const activeTransform = cadCopyTransform(active.transform);
    if (!cadValidTransform(activeTransform)) return null;
    const delta = input.value - activeTransform[input.channel][input.axis];
    const replacements = new Map<string, CadModelComponent>();
    for (const id of targets) {
      const component = current.get(id);
      if (!component) return null;
      const original = cadCopyTransform(component.transform);
      if (!cadValidTransform(original)) return null;
      const next = cadCopyTransform(original);
      next[input.channel][input.axis] = id === input.id || input.mode === 'copy'
        ? input.value : original[input.channel][input.axis] + delta;
      if (!cadValidTransform(next)) return null;
      if (next[input.channel][input.axis] !== original[input.channel][input.axis]) {
        replacements.set(id, {...component, transform: next});
      }
    }
    return {
      components: components.map(component => replacements.get(component.id) ?? component),
      changed: replacements.size > 0,
    };
  } catch {
    return null;
  }
}
