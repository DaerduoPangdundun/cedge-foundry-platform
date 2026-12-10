import assert from 'node:assert/strict';
import test from 'node:test';
import { CadRegionCurveError, cadRegionEdgeWorldLength, cadRegionFragmentWorldLength, cadRegionLocalBounds, cadRegionLocalPoint, cadRegionLoopArea, cadRegionLoopEdges, cadRegionWorldBounds, cadRegionWorldPoint, cadRegionWorldPointAtEdge } from './cad_region_curves.js';
import type { CadRegionFrame, CadRegionLoop } from './cad_region_types.js';
const identity: CadRegionFrame = { origin: [0, 0], anchor: [0, 0], xAxis: [1, 0], yAxis: [0, 1] };
const circle = (radius = 1): CadRegionLoop => ({ id: 'circle', points: [[-radius, 0], [radius, 0]], bulges: [1, 1] });
function near(actual: number, expected: number, tolerance = 1e-12) {
    assert.ok(Math.abs(actual - expected) <= Math.max(Math.abs(actual), Math.abs(expected)) * tolerance, `${actual} differs from ${expected}`);
}
function length(loop: CadRegionLoop, frame = identity) {
    return cadRegionLoopEdges(loop).reduce((sum, edge) => {
        const result = cadRegionEdgeWorldLength(edge, frame);
        assert.notEqual(result.value, null, result.reason);
        return sum + result.value!;
    }, 0);
}
test('two half circles preserve signed local area, full circle bounds and length', () => {
    const loop = circle();
    near(cadRegionLoopArea(loop).signedArea, Math.PI);
    near(length(loop), 2 * Math.PI);
    assert.deepEqual(cadRegionLocalBounds([loop]), { min: [-1, -1], max: [1, 1] });
});
test('negative bulges reverse signed circle area while preserving its support', () => {
    const positive = cadRegionLoopEdges(circle()), negative = cadRegionLoopEdges({ ...circle(), bulges: [-1, -1] });
    near(cadRegionLoopArea({ ...circle(), bulges: [-1, -1] }).signedArea, -Math.PI);
    assert.deepEqual(positive[0]!.support, negative[0]!.support);
});
test('same circle supports certify different semicircle source chords', () => {
    const first = cadRegionLoopEdges(circle())[0]!.support;
    const second = cadRegionLoopEdges({ id: 'other', points: [[0, -1], [0, 1]], bulges: [1, 1] })[0]!.support;
    assert.deepEqual(first, second);
});
test('rounded equal centres do not merge distinct exact circle supports', () => {
    const a = cadRegionLoopEdges({ id: 'a', points: [[0, 0], [1, 0]], bulges: [1e-100, 0] })[0]!;
    const b = cadRegionLoopEdges({ id: 'b', points: [[Number.MIN_VALUE, 0], [1, 0]], bulges: [1e-100, 0] })[0]!;
    assert.deepEqual(a.arc?.center, b.arc?.center);
    assert.notDeepEqual(a.support, b.support);
});
test('straight support is independent of traversal and preserves source index', () => {
    const edges = cadRegionLoopEdges({ id: 'repeat', points: [[0, 0], [0, 0], [2, 0], [0, 0]], bulges: [0, 0, 0, 0] });
    assert.equal(edges.length, 2);
    assert.equal(edges[0]!.sourceIndex, 1);
    assert.equal(edges[1]!.sourceIndex, 2);
    assert.deepEqual(edges[0]!.support, edges[1]!.support);
});
test('nonzero zero-chord bulges are rejected and zero straight duplicates are skipped', () => {
    assert.throws(() => cadRegionLoopEdges({ id: 'bad', points: [[0, 0], [0, 0]], bulges: [1, 0] }), error => error instanceof CadRegionCurveError && error.reason === 'invalid_geometry');
    assert.equal(cadRegionLoopEdges({ id: 'zero', points: [[0, 0], [0, 0]], bulges: [0, 0] }).length, 0);
});
test('endpoints, midpoint and rational quadratic parameterization retain exact geometry', () => {
    const edge = cadRegionLoopEdges(circle())[0]!;
    assert.deepEqual(cadRegionWorldPointAtEdge(edge, identity, 0), [-1, 0]);
    assert.deepEqual(cadRegionWorldPointAtEdge(edge, identity, 1), [1, 0]);
    assert.deepEqual(cadRegionWorldPointAtEdge(edge, identity, .5), [0, -1]);
    const quarter = cadRegionWorldPointAtEdge(edge, identity, .25);
    near(quarter[0], -.8);
    near(quarter[1], -.6);
});
test('Bezier fragment length agrees with true angle and fragments sum to the entire arc', () => {
    const edge = cadRegionLoopEdges(circle())[0]!;
    const first = cadRegionFragmentWorldLength(edge, identity, 0, .25);
    near(first.value!, Math.atan2(.6, .8));
    let sum = 0;
    for (let index = 0; index < 16; index++)
        sum += cadRegionFragmentWorldLength(edge, identity, index / 16, (index + 1) / 16).value!;
    near(sum, cadRegionEdgeWorldLength(edge, identity).value!);
    assert.equal(cadRegionFragmentWorldLength(edge, identity, .3, .3).value, 0);
    assert.equal(cadRegionFragmentWorldLength(edge, identity, .8, .2).value, null);
});
test('world circle reflection and translation use the original anchored frame', () => {
    const frame: CadRegionFrame = { origin: [0, 0], anchor: [7, -4], xAxis: [-2, 0], yAxis: [0, 2] };
    assert.deepEqual(cadRegionWorldBounds({ frame, loops: [circle()], hatchStyle: 0 }), { min: [5, -6], max: [9, -2] });
    near(length(circle(), frame), 4 * Math.PI);
});
test('affine ellipse analytic bounds include its extrema between the endpoints', () => {
    const frame: CadRegionFrame = { origin: [0, 0], anchor: [3, 4], xAxis: [2, 0], yAxis: [1, 3] };
    const bounds = cadRegionWorldBounds({ frame, loops: [circle()], hatchStyle: 0 });
    near(bounds.min[0], 3 - Math.sqrt(5));
    near(bounds.max[0], 3 + Math.sqrt(5));
    near(bounds.min[1], 1);
    near(bounds.max[1], 7);
});
test('ellipse length uses adaptive Simpson with an explicit numerical error estimate', () => {
    const frame: CadRegionFrame = { ...identity, xAxis: [2, 0] }, edge = cadRegionLoopEdges(circle())[0]!;
    const result = cadRegionEdgeWorldLength(edge, frame);
    assert.equal(result.method, 'adaptive-simpson-affine-ellipse-v1');
    assert.ok(result.errorEstimate! > 0);
    near(result.value! * 2, 9.688448220547675, 1e-10);
});
test('general sheared affine length agrees with independent dense Simpson integration', () => {
    const frame: CadRegionFrame = { ...identity, xAxis: [2, .25], yAxis: [1, 3] };
    const steps = 32768, h = 2 * Math.PI / steps;
    const speed = (angle: number) => Math.hypot(-2 * Math.sin(angle) + Math.cos(angle), -.25 * Math.sin(angle) + 3 * Math.cos(angle));
    let reference = speed(0) + speed(2 * Math.PI);
    for (let i = 1; i < steps; i++)
        reference += speed(i * h) * (i % 2 ? 4 : 2);
    reference *= h / 3;
    near(length(circle(), frame), reference, 1e-10);
});
test('integration budget exhaustion and invalid options return unavailable length', () => {
    const edge = cadRegionLoopEdges(circle())[0]!, frame: CadRegionFrame = { ...identity, xAxis: [2, 0] };
    const limited = cadRegionEdgeWorldLength(edge, frame, { maxEvaluations: 4 });
    assert.equal(limited.value, null);
    assert.equal(limited.reason, 'integration_budget');
    assert.equal(cadRegionEdgeWorldLength(edge, frame, { relativeTolerance: 0 }).reason, 'invalid_budget');
    const strict = cadRegionEdgeWorldLength(edge, frame, { relativeTolerance: 1e-30, maxDepth: 0 });
    assert.equal(strict.value, null);
    assert.equal(strict.reason, 'integration_not_converged');
});
test('tiny finite arcs do not inherit the Web chord threshold', () => {
    const loop = circle(1e-150);
    near(length(loop), 2 * Math.PI * 1e-150);
    near(cadRegionLoopArea(loop).area, Math.PI * 1e-300, 1e-12);
    const bounds = cadRegionLocalBounds([loop]);
    near(bounds.min[1], -1e-150);
    near(bounds.max[1], 1e-150);
});
test('subnormal circle extents remain nonzero and its underflowed local area is unavailable', () => {
    const loop = circle(Number.MIN_VALUE), bounds = cadRegionLocalBounds([loop]);
    assert.deepEqual(bounds, { min: [-Number.MIN_VALUE, -Number.MIN_VALUE], max: [Number.MIN_VALUE, Number.MIN_VALUE] });
    assert.throws(() => cadRegionLoopArea(loop), error => error instanceof CadRegionCurveError && error.reason === 'numeric_range');
});
test('a large frame recovers tiny local geometry without intermediate products', () => {
    const loop = circle(1e-200), frame: CadRegionFrame = { ...identity, xAxis: [1e200, 0], yAxis: [0, 1e200] };
    near(length(loop, frame), 2 * Math.PI);
    const bounds = cadRegionWorldBounds({ frame, loops: [loop], hatchStyle: 0 });
    near(bounds.min[0], -1);
    near(bounds.max[1], 1);
});
test('subnormal shallow curvature survives a large transverse frame', () => {
    const edge = cadRegionLoopEdges({ id: 'shallow', points: [[0, 0], [1, 0]], bulges: [Number.MIN_VALUE, 0] })[0]!;
    assert.equal(edge.arc, undefined);
    const frame: CadRegionFrame = { ...identity, yAxis: [0, 1e308] };
    const mid = cadRegionWorldPointAtEdge(edge, frame, .5);
    near(mid[1], -Number.MIN_VALUE * 1e308 / 2);
    const quarter = cadRegionWorldPointAtEdge(edge, frame, .25);
    near(quarter[1], -Number.MIN_VALUE * 1e308 * .375);
    const bounds = cadRegionWorldBounds({ frame, loops: [{ id: 'shallow', points: [[0, 0], [1, 0]], bulges: [Number.MIN_VALUE, 0] }], hatchStyle: 0 });
    near(bounds.min[1], mid[1]);
});
test('tiny sweep gives a finite chord-like length and stable circular segment area', () => {
    const loop: CadRegionLoop = { id: 'tiny', points: [[0, 0], [1, 0]], bulges: [1e-100, 0] };
    near(length(loop), 2);
    near(cadRegionLoopArea(loop).area, 1e-100 / 3);
    const bounds = cadRegionLocalBounds([loop]);
    near(bounds.min[1], -5e-101);
    assert.equal(bounds.max[1], 0);
});
test('large translated local endpoints cancel through an anchored frame', () => {
    const edge = cadRegionLoopEdges({ id: 'large', points: [[1e200, 1e200], [1e200 + 1e185, 1e200]], bulges: [0, 0] })[0]!;
    const frame: CadRegionFrame = { origin: [1e200, 1e200], anchor: [2, 3], xAxis: [1e-185, 0], yAxis: [0, 1e-185] };
    assert.deepEqual(cadRegionWorldPointAtEdge(edge, frame, 0), [2, 3]);
    assert.ok(cadRegionEdgeWorldLength(edge, frame).value! > 0);
});
test('major arcs retain finite analytic bounds and rational midpoint', () => {
    const loop: CadRegionLoop = { id: 'major', points: [[0, 0], [2, 0]], bulges: [2, 0] }, edge = cadRegionLoopEdges(loop)[0]!;
    assert.deepEqual(cadRegionWorldPointAtEdge(edge, identity, .5), [1, -2]);
    const bounds = cadRegionLocalBounds([loop]);
    near(bounds.min[0], -.25);
    near(bounds.max[0], 2.25);
    near(bounds.min[1], -2);
    assert.equal(bounds.max[1], 0);
});
test('forward and inverse use identical anchored rational arithmetic across large exponent ranges', () => {
    const frames: CadRegionFrame[] = [
        { ...identity, xAxis: [1e300, 0], yAxis: [0, 1e-300] },
        { ...identity, xAxis: [1, 1], yAxis: [1, 1 + Number.EPSILON] },
        { ...identity, xAxis: [1, 0], yAxis: [0, Number.MIN_VALUE] },
        { origin: [-1e308, -1e308], anchor: [0, 0], xAxis: [1e-308, 0], yAxis: [0, 1e-308] },
    ];
    for (const frame of frames.slice(0, 3)) {
        const point: readonly [
            number,
            number
        ] = [0, 1];
        assert.deepEqual(cadRegionLocalPoint(frame, cadRegionWorldPoint(frame, point)), point);
    }
    const world = cadRegionWorldPoint(frames[3]!, [1e308, 1e308]);
    near(world[0], 2);
    near(world[1], 2);
    assert.throws(() => cadRegionLocalPoint({ ...identity, yAxis: [1, 0] }, [1, 1]), error => error instanceof CadRegionCurveError && error.reason === 'invalid_geometry');
});
test('overflowing endpoint difference retains a finite shallow swept area and world length', () => {
    const loop: CadRegionLoop = { id: 'wide-shallow', points: [[-1e308, 0], [1e308, 0]], bulges: [Number.MIN_VALUE, 0] };
    const frame: CadRegionFrame = { ...identity, xAxis: [1e-308, 0], yAxis: [0, 1e-308] };
    near(length(loop, frame), 4);
    const area = cadRegionLoopArea(loop).area;
    assert.ok(area > 1e292 && Number.isFinite(area));
    const bounds = cadRegionLocalBounds([loop]);
    assert.equal(bounds.min[0], -1e308);
    assert.equal(bounds.max[0], 1e308);
    assert.ok(bounds.min[1] < 0 && Number.isFinite(bounds.min[1]));
});
test('global length budgets can be exhausted at zero without returning a zero metric', () => {
    const edge = cadRegionLoopEdges(circle())[0]!, result = cadRegionEdgeWorldLength(edge, { ...identity, xAxis: [2, 0] }, { maxEvaluations: 0 });
    assert.equal(result.value, null);
    assert.equal(result.reason, 'integration_budget');
    assert.equal(result.evaluations, 0);
});
test('small circular segment corrections remain stable across the native bulge series threshold', () => {
    for (const b of [.000999999, .001, .001000001, .01]) {
        const expected = b / 3 + b ** 3 / 15 - b ** 5 / 105 + b ** 7 / 315;
        near(cadRegionLoopArea({ id: 'small-segment', points: [[0, 0], [1, 0]], bulges: [b, 0] }).area, expected, 1e-14);
    }
});
test('edge construction preserves frozen authored arrays and freezes every derived support', () => {
    const loop: CadRegionLoop = Object.freeze({ id: 'frozen', points: Object.freeze([Object.freeze([-1, 0] as const), Object.freeze([1, 0] as const)]), bulges: Object.freeze([1, 1]) });
    const before = JSON.stringify(loop), edges = cadRegionLoopEdges(loop);
    assert.equal(JSON.stringify(loop), before);
    assert.ok(Object.isFrozen(edges));
    for (const edge of edges) {
        assert.ok(Object.isFrozen(edge));
        assert.ok(Object.isFrozen(edge.start));
        assert.ok(Object.isFrozen(edge.end));
        assert.ok(Object.isFrozen(edge.support));
        assert.ok(Object.isFrozen(edge.support.coefficients));
    }
});
