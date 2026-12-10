import {
  cadCreateTransformNumericInput,
  cadEditTransformNumericInput,
  cadReadTransformNumericInput,
  type CadTransformNumericInput,
} from './cadTransformNumericInput';
import {cadTranslationInputAxes} from './cadTransformTranslationInput';
import type {CadTransformConstraint} from '../modeling/cadObjectTransform';

export interface CadTransformScaleInput {
  readonly components: readonly [CadTransformNumericInput, CadTransformNumericInput, CadTransformNumericInput];
  readonly active: number;
  readonly componentMode: boolean;
}

export function cadCreateTransformScaleInput(): CadTransformScaleInput {
  return {
    components: [cadCreateTransformNumericInput(), cadCreateTransformNumericInput(), cadCreateTransformNumericInput()],
    active: 0,
    componentMode: false,
  };
}

export function cadEditTransformScaleInput(
  state: CadTransformScaleInput,
  key: string,
  constraint: CadTransformConstraint,
  repeat = false,
  backward = false,
): CadTransformScaleInput {
  const count = cadTranslationInputAxes(constraint).length;
  const index = state.active % count;
  if (key === 'Tab') {
    return repeat ? state : {...state, active: (index + (backward ? count - 1 : 1)) % count, componentMode: true};
  }
  const next = cadEditTransformNumericInput(state.components[index]!, key, repeat);
  if (next === state.components[index]) return state;
  const components = [...state.components] as [CadTransformNumericInput, CadTransformNumericInput, CadTransformNumericInput];
  components[index] = next;
  return {...state, components, active: index};
}

/** Logical slots are compressed into the retained axes. Unedited non-active slots inherit slot0. */
export function cadReadTransformScaleInput(state: CadTransformScaleInput, constraint: CadTransformConstraint) {
  const axes = cadTranslationInputAxes(constraint);
  const activeIndex = state.active % axes.length;
  const inputs = state.components.slice(0, axes.length).map(cadReadTransformNumericInput);
  const active = inputs.some(input => input.display !== '');
  const values: [number, number, number] = [1, 1, 1];
  const scaleInput = axes.map((axis, index) => {
    const own = inputs[index]!;
    const resolved = index !== activeIndex && own.display === '' ? inputs[0]! : own;
    values['xyz'.indexOf(axis)] = resolved.value ?? 1;
    return {axis, display: own.display, active: index === activeIndex};
  });
  const scalar = !state.componentMode;
  return {
    active,
    valid: inputs.every(input => input.valid),
    values,
    scaleInput,
    componentMode: state.componentMode,
    scalarValue: scalar ? inputs[0]!.value : undefined,
    display: !active ? '' : scalar ? inputs[0]!.display : scaleInput.map(input => `${input.axis.toUpperCase()}:${input.active ? '[' : ''}${input.display}${input.active ? ']' : ''}`).join(' / '),
  };
}
