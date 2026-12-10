export type CadRotationPointerPosition = readonly [
    number,
    number
];
export interface CadTransformTrackballPointer {
    readonly launch: CadRotationPointerPosition;
    readonly current: CadRotationPointerPosition;
    readonly ordinary: CadRotationPointerPosition;
    readonly trackballPrevious: CadRotationPointerPosition;
    readonly trackballAccumulated: CadRotationPointerPosition;
}
export interface CadTrackballPointerRead {
    readonly pointer: CadTransformTrackballPointer;
    readonly anglesRadians: CadRotationPointerPosition;
}
function finitePair(value: CadRotationPointerPosition): boolean {
    return Array.isArray(value) && value.length === 2 && Object.hasOwn(value, 0) && Object.hasOwn(value, 1) && value.every(Number.isFinite);
}
function valid(pointer: CadTransformTrackballPointer): boolean {
    return [pointer.launch, pointer.current, pointer.ordinary, pointer.trackballPrevious, pointer.trackballAccumulated].every(finitePair);
}
export function cadCreateTransformTrackballPointer(position: CadRotationPointerPosition): CadTransformTrackballPointer | null {
    return finitePair(position) ? {
        launch: [...position], current: [...position], ordinary: [0, 0], trackballPrevious: [0, 0], trackballAccumulated: [0, 0]
    } : null;
}
/** Always retain the legacy ordinary .1 accumulator independently of Trackball. */
export function cadMoveTransformTrackballPointer(pointer: CadTransformTrackballPointer, position: CadRotationPointerPosition, precise = false): CadTransformTrackballPointer | null {
    if (!valid(pointer) || !finitePair(position))
        return null;
    const factor = precise ? .1 : 1;
    const ordinary = position.map((value, index) => pointer.ordinary[index]! + (value - pointer.current[index]!) * factor) as [
        number,
        number
    ];
    return finitePair(ordinary) ? {
        ...pointer, current: [...position], ordinary
    } : null;
}
/** Invoke only while Trackball is active, including its first RR evaluation and later reentry. */
export function cadReadTransformTrackballPointer(pointer: CadTransformTrackballPointer, precise = false): CadTrackballPointerRead | null {
    if (!valid(pointer))
        return null;
    const physical = pointer.current.map((value, index) => value - pointer.launch[index]!) as [
        number,
        number
    ];
    const factor = precise ? 1 / 30 : 1;
    const accumulated = physical.map((value, index) => pointer.trackballAccumulated[index]! + (value - pointer.trackballPrevious[index]!) * factor) as [
        number,
        number
    ];
    const anglesRadians: [
        number,
        number
    ] = [accumulated[1] * .01, accumulated[0] * .01];
    if (!finitePair(physical) || !finitePair(accumulated) || !finitePair(anglesRadians))
        return null;
    return {
        pointer: {
            ...pointer, trackballPrevious: physical, trackballAccumulated: accumulated
        }, anglesRadians
    };
}
