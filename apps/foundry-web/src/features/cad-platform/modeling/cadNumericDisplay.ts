/** Display precision only. Native parameter values and serialized geometry stay untouched. */
export function cadNumericDisplay(value:number){return Number.isFinite(value)?Number(value.toPrecision(12)):value;}
