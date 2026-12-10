export type CadDxfAffinePoint = readonly [
    number,
    number
];
export type CadDxfAffineFactors = {
    scaleX: number;
    scaleY: number;
    outerDegrees: number;
    innerDegrees: number;
    rebuilt: readonly [
        number,
        number,
        number,
        number
    ];
};
export type CadDxfAffinePlacement = CadDxfAffineFactors & {
    singleInsert: boolean;
};
/** Pure SVD candidate shared by text and filled-region placement. The caller
 * supplies its established perpendicular measure and owns final qualification. */
export function cadDxfAffineCandidate(matrix: readonly number[], perpendicularHeight: number, sourceSign: number): CadDxfAffineFactors | null {
    const maximum = Math.max(...matrix.map(Math.abs));
    if (matrix.length !== 4 || maximum === 0 || !Number.isFinite(maximum) || matrix.some(value => !Number.isFinite(value)))
        return null;
    const [a, b, c, d] = matrix.map(value => value / maximum) as [
        number,
        number,
        number,
        number
    ];
    const xx = a * a + c * c, yy = b * b + d * d, xy = a * b + c * d;
    const outer = Math.atan2(2 * xy, xx - yy) / 2, cos = Math.cos(outer), sin = Math.sin(outer);
    const major = Math.sqrt((xx + yy + Math.hypot(xx - yy, 2 * xy)) / 2), scaleX = major * maximum;
    const inner = Math.atan2(-(cos * c + sin * d), cos * a + sin * b);
    const scaleY = sourceSign * perpendicularHeight * (Math.hypot(matrix[0]!, matrix[1]!) / scaleX);
    if (![scaleX, scaleY].every(Number.isFinite) || scaleX === 0 || scaleY === 0)
        return null;
    const outerDegrees = outer * 180 / Math.PI, innerDegrees = inner * 180 / Math.PI;
    const u = outerDegrees * Math.PI / 180, v = innerDegrees * Math.PI / 180;
    const cu = Math.cos(u), su = Math.sin(u), cv = Math.cos(v), sv = Math.sin(v);
    const rebuilt = [cu * scaleX * cv - su * scaleY * sv, su * scaleX * cv + cu * scaleY * sv, -cu * scaleX * sv - su * scaleY * cv, -su * scaleX * sv + cu * scaleY * cv] as const;
    if (rebuilt.some((value, index) => !Number.isFinite(value) || Math.abs(value - matrix[index]!) > 64 * Number.EPSILON * maximum))
        return null;
    return { scaleX, scaleY, outerDegrees, innerDegrees, rebuilt };
}
function perpendicular(matrix: readonly number[]): {
    height: number;
    sign: number;
} | null {
    const x = Math.max(Math.abs(matrix[0]!), Math.abs(matrix[1]!)), y = Math.max(Math.abs(matrix[2]!), Math.abs(matrix[3]!));
    if (!Number.isFinite(x) || !Number.isFinite(y) || x === 0 || y === 0)
        return null;
    const a = matrix[0]! / x, b = matrix[1]! / x, c = matrix[2]! / y, d = matrix[3]! / y, det = a * d - b * c;
    const height = y * (Math.abs(det) / Math.hypot(a, b));
    return Number.isFinite(height) && height > 0 && det !== 0 ? { height, sign: Math.sign(det) } : null;
}
const bits = new DataView(new ArrayBuffer(8));
function ulp(value: number): number {
    bits.setFloat64(0, Math.abs(value), false);
    const exponent = (bits.getUint32(0, false) >>> 20) & 2047;
    return exponent === 0 ? Number.MIN_VALUE : 2 ** (exponent - 1075);
}
function certified(matrix: readonly number[], candidate: CadDxfAffineFactors): boolean {
    const maximum = Math.max(...matrix.map(Math.abs)), source = perpendicular(matrix), rebuilt = perpendicular(candidate.rebuilt);
    if (!source || !rebuilt || source.sign !== rebuilt.sign || Math.abs(source.height - rebuilt.height) > 64 * (ulp(source.height) + ulp(rebuilt.height)))
        return false;
    return candidate.rebuilt.every((value, index) => {
        const expected = matrix[index]!;
        if (expected === 0)
            return Math.abs(value) <= 64 * Number.EPSILON * maximum;
        return value !== 0 && Math.sign(value) === Math.sign(expected) && Math.abs(value - expected) <= 64 * (ulp(value) + ulp(expected))
            && Math.abs(value - expected) / Math.max(Math.abs(value), Math.abs(expected)) <= 128 * Number.EPSILON;
    });
}
/** Ordinary INSERT or two-INSERT SVD factorization. Raw local coordinates and
 * block bases remain unchanged. Unreliable numeric reconstruction is refused. */
export function cadDxfAffinePlacement(xAxis: CadDxfAffinePoint, yAxis: CadDxfAffinePoint): CadDxfAffinePlacement {
    const matrix = [...xAxis, ...yAxis], source = perpendicular(matrix);
    if (!source || matrix.some(value => !Number.isFinite(value)))
        throw Error('Region DXF affine frame cannot be represented reliably');
    const outerDegrees = Math.atan2(xAxis[1], xAxis[0]) * 180 / Math.PI, scaleX = Math.hypot(...xAxis), scaleY = source.sign * Math.hypot(...yAxis);
    const angle = outerDegrees * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const single: CadDxfAffineFactors = { outerDegrees, innerDegrees: 0, scaleX, scaleY, rebuilt: [cos * scaleX, sin * scaleX, -sin * scaleY, cos * scaleY] };
    if (certified(matrix, single))
        return { ...single, singleInsert: true };
    const candidate = cadDxfAffineCandidate(matrix, source.height, source.sign);
    if (candidate && certified(matrix, candidate))
        return { ...candidate, singleInsert: false };
    // Equivalent DXF rotations have distinct received-double trig residues.
    // Retain the original matrix and qualify each alternate signed-scale form
    // against the same componentwise and perpendicular-height certificate.
    for (const [offset, direction] of [[180, -1], [-180, -1], [360, 1], [-360, 1]] as const) {
        const degrees = outerDegrees + offset, radians = degrees * Math.PI / 180;
        const alternateCos = Math.cos(radians), alternateSin = Math.sin(radians);
        const alternateScaleX = direction * scaleX, alternateScaleY = direction * scaleY;
        const alternate: CadDxfAffineFactors = {
            outerDegrees: degrees,
            innerDegrees: 0,
            scaleX: alternateScaleX,
            scaleY: alternateScaleY,
            rebuilt: [alternateCos * alternateScaleX, alternateSin * alternateScaleX, -alternateSin * alternateScaleY, alternateCos * alternateScaleY],
        };
        if (certified(matrix, alternate))
            return { ...alternate, singleInsert: true };
    }
    // atan2 can round across a quadrant boundary even when an exact cardinal
    // INSERT representation retains every received-double matrix component.
    // These are representation candidates, qualified by the unchanged gate.
    for (const degrees of [-360, -270, -180, -90, 0, 90, 180, 270, 360]) {
        const radians = degrees * Math.PI / 180;
        const cardinalCos = Math.cos(radians), cardinalSin = Math.sin(radians);
        for (const direction of [1, -1]) {
            const cardinalScaleX = direction * scaleX, cardinalScaleY = direction * scaleY;
            const cardinal: CadDxfAffineFactors = {
                outerDegrees: degrees,
                innerDegrees: 0,
                scaleX: cardinalScaleX,
                scaleY: cardinalScaleY,
                rebuilt: [cardinalCos * cardinalScaleX, cardinalSin * cardinalScaleX,
                    -cardinalSin * cardinalScaleY, cardinalCos * cardinalScaleY],
            };
            if (certified(matrix, cardinal))
                return { ...cardinal, singleInsert: true };
        }
    }
    throw Error('Region DXF affine frame cannot be represented reliably');
}
