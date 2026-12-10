import {cadParseNumericValue} from '../modeling/cadNumericInput';
import type {CadTransformConstraint, CadTransformKind} from '../modeling/cadObjectTransform';
import {cadCreateTransformNumericInput, cadReadTransformNumericInput, type CadTransformNumericInput} from './cadTransformNumericInput';
import {cadEditTransformRotationInput, type CadTransformRotationInput, type CadRotationInputModifiers} from './cadTransformRotationInput';
import {cadEditTransformTranslationInput, cadTranslationInputAxes, type CadTransformTranslationInput} from './cadTransformTranslationInput';
import {cadEditTransformScaleInput, type CadTransformScaleInput} from './cadTransformScaleInput';

type Triple<T> = readonly [T, T, T];
interface Slot extends CadTransformNumericInput {
  readonly negated: boolean;
}
export interface CadTransformModeNumeric {
  readonly kind: CadTransformKind;
  readonly rotationMode: 'rotate'|'trackball';
  readonly slots: Triple<Slot>;
  readonly canonical: Triple<number|undefined>;
  readonly parsedKinds: Triple<CadTransformKind>;
  readonly baseline: Triple<number>;
  readonly nullOne: Triple<boolean>;
  readonly affectAll: boolean;
  readonly full: boolean;
  readonly active: number;
  readonly componentMode: boolean;
  readonly snapSticky: boolean;
}
const edited = (slot: Slot) => slot.text !== '' || slot.inverse || slot.negated;
const radians = (degrees: number) => degrees * Math.PI / 180;
const degrees = (angle: number) => angle * 180 / Math.PI;
const emptySlot = (): Slot => ({...cadCreateTransformNumericInput(), negated: false});

function parse(slot: Slot, kind: CadTransformKind): number|undefined {
  if (!edited(slot)) return undefined;
  let value: number|undefined;
  if (slot.text.startsWith('=')) {
    const parsed = cadParseNumericValue(slot.text, kind === 'rotate' ? 'angle' : kind === 'translate' ? 'length' : 'scale', true);
    value = parsed.kind === 'valid' ? parsed.value : undefined;
    if (value !== undefined && slot.negated) value = -value;
    if (value !== undefined && slot.inverse) value = 1 / value;
  } else {
    value = cadReadTransformNumericInput(slot).value;
    if (value !== undefined && slot.negated) value = -value;
  }
  return value === undefined || !Number.isFinite(value) ? undefined : kind === 'rotate' ? radians(value) : value;
}

export function cadCaptureTransformModeNumeric(
  kind: CadTransformKind,
  rotation: CadTransformRotationInput,
  translation: CadTransformTranslationInput,
  scale: CadTransformScaleInput,
): CadTransformModeNumeric {
  const source = kind === 'rotate' ? rotation.slots : kind === 'translate' ? translation.components : scale.components;
  const slots = [0, 1, 2].map(index => ({...emptySlot(), ...source[index]})) as [Slot, Slot, Slot];
  const active = kind === 'rotate' ? rotation.active : kind === 'translate' ? translation.active : scale.active;
  return {
    kind, rotationMode: rotation.mode, slots,
    canonical: slots.map(slot => parse(slot, kind)) as [number|undefined, number|undefined, number|undefined],
    parsedKinds: [kind, kind, kind],
    baseline: kind === 'rotate' ? [...rotation.baselineRadians, 0] : [0, 0, 0],
    nullOne: [kind === 'scale', kind === 'scale', kind === 'scale'],
    affectAll: kind === 'scale',
    full: kind === 'rotate' && rotation.full,
    active,
    componentMode: kind === 'scale' && scale.componentMode || active !== 0 || slots.slice(1).some(edited),
    snapSticky: kind === 'rotate' ? rotation.snapSticky : false,
  };
}

export function cadSwitchTransformModeNumeric(
  state: CadTransformModeNumeric,
  kind: CadTransformKind,
  rotationMode: 'rotate'|'trackball' = 'rotate',
): CadTransformModeNumeric {
  return {
    ...state, kind, rotationMode,
    active: kind === 'rotate' ? 0 : state.active,
    full: kind === 'translate' ? false : state.full,
    affectAll: kind === 'translate' ? false : kind === 'scale' || state.affectAll,
    nullOne: kind === 'scale' ? [true, true, true] : state.nullOne,
  };
}

export function cadReadTransformModeNumeric(
  state: CadTransformModeNumeric,
  constraint: CadTransformConstraint,
  fallback: Triple<number>,
) {
  const axes = state.kind === 'rotate' ? (state.rotationMode === 'trackball' ? ['x', 'y'] as const : ['x'] as const) : cadTranslationInputAxes(constraint);
  const activeIndex = state.kind === 'rotate' && state.rotationMode === 'rotate' ? 0 : state.active % axes.length;
  const active = state.slots.slice(0, axes.length).some(edited);
  const baseline = active ? state.baseline : fallback;
  const logical = axes.map((_axis, index) => {
    const source = state.affectAll && index !== activeIndex && !edited(state.slots[index]!) ? 0 : index;
    return edited(state.slots[source]!) ? state.canonical[source] : state.nullOne[source] ? 1 : baseline[source];
  });
  const valid = active ? logical.every(value => value !== undefined && Number.isFinite(value)) : fallback.every(Number.isFinite);
  const values: [number, number, number] = state.kind === 'scale' ? [1, 1, 1] : [0, 0, 0];
  axes.forEach((axis, index) => {values['xyz'.indexOf(axis)] = active ? logical[index] ?? NaN : fallback[index]!;});
  const fields = axes.map((axis, index) => {
    const slot = state.slots[index]!;
    const text = `${slot.negated ? '-' : ''}${slot.text}`;
    return {axis, display: slot.inverse ? `1 / (${text})` : text, active: index === activeIndex};
  });
  const transferred = active && state.slots.slice(0, axes.length).some((slot, index) => edited(slot) && state.parsedKinds[index] !== state.kind);
  const raw = state.kind === 'rotate' && state.rotationMode === 'rotate' || state.kind === 'scale' && !state.componentMode
    ? fields[0]!.display
    : fields.map(field => `${field.axis.toUpperCase()}:${field.active ? '[' : ''}${field.display}${field.active ? ']' : ''}`).join(' / ');
  const directDegrees = state.kind === 'rotate' && active && state.parsedKinds[0] === 'rotate'
    ? parseDegrees(state.slots[0]) : undefined;
  return {
    state: !active ? {...state, baseline: [...fallback] as [number, number, number]} : state,
    active, valid, values, fields, display: active ? raw : '', transferred,
    numericDegrees: state.kind === 'rotate' && active && valid ? directDegrees ?? degrees(values[0]) : undefined,
  };
}

function parseDegrees(slot: Slot): number|undefined {
  if (!edited(slot)) return undefined;
  if (!slot.text.startsWith('=')) {
    const value = cadReadTransformNumericInput(slot).value;
    return value === undefined ? undefined : slot.negated ? -value : value;
  }
  const parsed = cadParseNumericValue(slot.text, 'angle', true);
  if (parsed.kind !== 'valid') return undefined;
  const value = slot.negated ? -parsed.value : parsed.value;
  return slot.inverse ? 1 / value : value;
}

export function cadEditTransformModeNumeric(
  state: CadTransformModeNumeric,
  key: string,
  constraint: CadTransformConstraint,
  fallback: Triple<number>,
  rotation: CadTransformRotationInput,
  modifiers: CadRotationInputModifiers = {},
): {state: CadTransformModeNumeric; handled: boolean} {
  const {ctrlKey = false, shiftKey = false, altKey = false, metaKey = false, repeat = false} = modifiers;
  if (altKey || metaKey) return {state, handled: false};
  let slots = state.slots;
  let active = state.active, full = state.full, componentMode = state.componentMode, snapSticky = state.snapSticky;
  if (state.kind === 'rotate') {
    const current = {...rotation, mode: state.rotationMode, slots: state.slots.slice(0, 2) as [Slot, Slot], active: (state.active % (state.rotationMode === 'rotate' ? 1 : 2)) as 0|1, full, snapSticky};
    const next = cadEditTransformRotationInput(current, key, [fallback[0], fallback[1]], modifiers);
    if (!next.handled) return {state, handled: false};
    slots = [next.input.slots[0], next.input.slots[1], state.slots[2]];
    active = next.input.active;
    full = next.input.full;
    snapSticky = next.input.snapSticky;
  } else if (key === 'Tab' && shiftKey && !ctrlKey) {
    return {state: repeat ? state : {...state, snapSticky: !snapSticky}, handled: true};
  } else {
    if (ctrlKey && key !== 'Tab') return {state, handled: false};
    const components = state.slots;
    const current = state.kind === 'translate' ? {components, active} : {components, active, componentMode};
    const next = state.kind === 'translate'
      ? cadEditTransformTranslationInput(current, key, constraint, repeat, ctrlKey)
      : cadEditTransformScaleInput(current as CadTransformScaleInput, key, constraint, repeat, ctrlKey);
    if (next === current) return {state, handled: false};
    slots = next.components.map((slot, index) => ({...state.slots[index]!, ...slot})) as [Slot, Slot, Slot];
    active = next.active;
    if (state.kind === 'scale') componentMode = (next as CadTransformScaleInput).componentMode;
    if (key === 'Tab') componentMode = true;
  }
  const canonical = [...state.canonical] as [number|undefined, number|undefined, number|undefined];
  const parsedKinds = [...state.parsedKinds] as [CadTransformKind, CadTransformKind, CadTransformKind];
  slots.forEach((slot, index) => {
    const previous = state.slots[index]!;
    if (slot.text !== previous.text || slot.inverse !== previous.inverse || slot.negated !== previous.negated) {
      canonical[index] = parse(slot, state.kind);
      parsedKinds[index] = state.kind;
    }
  });
  const baseline = state.slots.some(edited) ? state.baseline : fallback;
  return {state: {...state, slots, canonical, parsedKinds, active, full, componentMode, snapSticky, baseline}, handled: true};
}
