import { cadParseNumericValue } from '../modeling/cadNumericInput';
import { cadRotationGestureDegrees, type CadTransformMotion } from '../modeling/cadObjectTransform';
import { cadCreateTransformNumericInput, cadEditTransformNumericInput, cadReadTransformNumericInput, type CadTransformNumericInput } from './cadTransformNumericInput';
export type CadRotationInputMode = 'rotate' | 'trackball';
export type CadRotationAngles = readonly [
    number,
    number
];
interface Slot extends CadTransformNumericInput {
    readonly negated: boolean;
}
export interface CadTransformRotationInput {
    readonly mode: CadRotationInputMode;
    readonly slots: readonly [
        Slot,
        Slot
    ];
    readonly active: 0 | 1;
    readonly full: boolean;
    readonly snapSticky: boolean;
    readonly baselineRadians: CadRotationAngles;
}
export interface CadRotationInputModifiers {
    readonly repeat?: boolean;
    readonly ctrlKey?: boolean;
    readonly shiftKey?: boolean;
    readonly altKey?: boolean;
    readonly metaKey?: boolean;
}
export interface CadRotationInputEdit {
    readonly input: CadTransformRotationInput;
    readonly handled: boolean;
}
export interface CadRotationInputRead {
    readonly input: CadTransformRotationInput;
    readonly active: boolean;
    readonly valid: boolean;
    readonly anglesRadians: CadRotationAngles | null;
    readonly numericDegrees: number | undefined;
    readonly fields: readonly {
        readonly display: string;
        readonly active: boolean;
        readonly expression: boolean;
    }[];
    readonly display: string;
}
const slotActive = (slot: Slot) => slot.text !== '' || slot.inverse || slot.negated;
const count = (input: CadTransformRotationInput) => input.mode === 'trackball' ? 2 : 1;
const finitePair = (values: CadRotationAngles) => Array.isArray(values) && values.length === 2 && Object.hasOwn(values, 0) && Object.hasOwn(values, 1) && values.every(Number.isFinite);
const radians = (degrees: number) => degrees * Math.PI / 180;
export function cadCreateTransformRotationInput(): CadTransformRotationInput {
    const slot = (): Slot => ({
        ...cadCreateTransformNumericInput(), negated: false
    });
    return {
        mode: 'rotate', slots: [slot(), slot()], active: 0, full: false, snapSticky: false, baselineRadians: [0, 0]
    };
}
/** CAD adaptation: ordinary has one visible/editable slot; hidden slot1 remains cached. */
export function cadSetRotationInputMode(input: CadTransformRotationInput, mode: CadRotationInputMode): CadTransformRotationInput {
    return input.mode === mode ? input : {
        ...input, mode, active: 0
    };
}
export function cadRotationInputSnapEnabled(input: CadTransformRotationInput, ctrlKey = false): boolean {
    return input.snapSticky !== ctrlKey;
}
/** The ordinary motion already contains the caller's legacy precision handling. */
export function cadRotationInputFallback(input: CadTransformRotationInput, motion: CadTransformMotion, trackballRadians: CadRotationAngles, ctrlKey = false, precise = false, pointerSign: 1 | -1 = 1): CadRotationAngles | null {
    const snap = cadRotationInputSnapEnabled(input, ctrlKey);
    if (input.mode === 'rotate') {
        const value = radians(cadRotationGestureDegrees({
            ...motion, numeric: undefined, snap
        }, pointerSign));
        return Number.isFinite(value) ? [value, 0] : null;
    }
    if (!finitePair(trackballRadians))
        return null;
    if (!snap)
        return [...trackballRadians];
    const increment = radians(precise ? 1 : 5);
    const snapped = trackballRadians.map(value => Math.sign(value) * Math.floor(Math.abs(value) / increment + .5) * increment) as [
        number,
        number
    ];
    return finitePair(snapped) ? snapped : null;
}
function readSlot(slot: Slot) {
    if (!slot.text.startsWith('='))
        return {
            ...cadReadTransformNumericInput(slot), expression: false
        };
    const parsed = cadParseNumericValue(slot.text, 'angle', true);
    let value = parsed.kind === 'valid' ? parsed.value : undefined;
    if (value !== undefined && slot.negated)
        value = -value;
    // Keep the established CAD simple reciprocal convention in canonical degrees.
    if (value !== undefined && slot.inverse)
        value = 1 / value;
    const display = slot.inverse ? `1 / (${slot.negated ? '-' : ''}${slot.text})` : `${slot.negated ? '-' : ''}${slot.text}`;
    return {
        display, value, valid: value !== undefined && Number.isFinite(value), expression: true
    };
}
/** No mutation. Caller stores read.input so inactive visible numeric baselines follow the mouse. */
export function cadReadTransformRotationInput(input: CadTransformRotationInput, fallbackRadians: CadRotationAngles): CadRotationInputRead {
    const visible = input.slots.slice(0, count(input));
    const active = visible.some(slotActive);
    const parsed = visible.map(readSlot);
    const values = visible.map((slot, index) => {
        if (slotActive(slot)) {
            const value = parsed[index]!.value;
            return value === undefined ? undefined : radians(value);
        }
        return active ? input.baselineRadians[index] : fallbackRadians[index];
    });
    const valid = parsed.every((slot, index) => !slotActive(visible[index]!) || slot.valid) && values.every(value => value !== undefined && Number.isFinite(value));
    const baseline = [...input.baselineRadians] as [
        number,
        number
    ];
    if (!active)
        for (let index = 0; index < visible.length; index++)
            baseline[index] = fallbackRadians[index]!;
    const next = !active ? {
        ...input, baselineRadians: baseline
    } : input;
    return {
        input: next, active, valid, numericDegrees: input.mode === 'rotate' && active && valid ? parsed[0]!.value : undefined, anglesRadians: valid ? [values[0]!, input.mode === 'trackball' ? values[1]! : 0] as [
            number,
            number
        ] : null,
        fields: parsed.map((slot, index) => ({
            display: slot.display, active: index === (input.mode === 'rotate' ? 0 : input.active), expression: slot.expression
        })),
        display: input.mode === 'rotate' ? parsed[0]!.display : parsed.map((slot, index) => `${index === 0 ? 'Right' : 'Up'}:${index === input.active ? '[' : ''}${slot.display}${index === input.active ? ']' : ''}`).join(' / ')
    };
}
/** Lifecycle exits (Esc, undo, owner change, RMB) are deliberately handled by the owning controller first. */
export function cadEditTransformRotationInput(input: CadTransformRotationInput, key: string, fallbackRadians: CadRotationAngles, modifiers: CadRotationInputModifiers = {}): CadRotationInputEdit {
    const { repeat = false, ctrlKey = false, shiftKey = false, altKey = false, metaKey = false } = modifiers;
    if (altKey || metaKey)
        return {
            input, handled: false
        };
    if (key === 'Tab') {
        if (repeat)
            return {
                input, handled: true
            };
        if (shiftKey && !ctrlKey)
            return {
                input: {
                    ...input, snapSticky: !input.snapSticky
                }, handled: true
            };
        return {
            input: {
                ...input, active: ((input.active + 1) % count(input)) as 0 | 1
            }, handled: true
        };
    }
    const index = input.mode === 'rotate' ? 0 : input.active;
    const original = input.slots[index];
    let full = input.full, next: Slot;
    if (key === '=' && ctrlKey && repeat) {
        return {input, handled: true};
    }
    if (key === '=' && ctrlKey && full)
        return {
            input: {
                ...input, full: false
            }, handled: true
        };
    if (ctrlKey && key !== '=')
        return {
            input, handled: false
        };
    if (key === '=' && !full) {
        full = true;
        if (original.text.startsWith('='))
            next = original;
        else {
            let expression = original.text;
            if (original.negated)
                expression = `-(${expression})`;
            if (original.inverse)
                expression = `1/(${expression})`;
            next = {
                text: `=${expression}`, inverse: false, negated: false
            };
        }
    }
    else if (full) {
        if (key === 'Backspace')
            next = {
                ...original, text: original.text.slice(0, -1)
            };
        else if ([...key].length === 1 && !/\p{Cc}/u.test(key))
            next = {
                ...original, text: (original.text.startsWith('=') ? original.text : `=${original.text}`) + key
            };
        else
            return {
                input, handled: false
            };
    }
    else if (original.text.startsWith('=') && (key === '-' || key === '/')) {
        if (repeat)
            return {
                input, handled: true
            };
        next = key === '-' ? {
            ...original, negated: !original.negated
        } : {
            ...original, inverse: !original.inverse
        };
    }
    else {
        const edited = cadEditTransformNumericInput(original, key, repeat);
        if (edited === original)
            return {
                input, handled: false
            };
        next = {
            ...edited, negated: original.negated
        };
    }
    if (next.text === '' && !next.inverse)
        next = {
            ...next, negated: false
        };
    const slots = [...input.slots] as [
        Slot,
        Slot
    ];
    slots[index] = next;
    const wasActive = input.slots.slice(0, count(input)).some(slotActive);
    const active = slots.slice(0, count(input)).some(slotActive);
    const baseline = [...input.baselineRadians] as [
        number,
        number
    ];
    if (!wasActive && active)
        for (let at = 0; at < count(input); at++)
            baseline[at] = fallbackRadians[at]!;
    return {
        input: {
            ...input, slots, active: index, full, baselineRadians: baseline
        }, handled: true
    };
}
