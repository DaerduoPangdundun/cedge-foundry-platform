import assert from 'node:assert/strict';
import test from 'node:test';
import { cadDxfAffineCandidate, cadDxfAffinePlacement } from './cad_dxf_affine.js';
import { cadDxfTextFrame } from './cad_text_dxf.js';
test('the extracted affine candidate keeps the established text frame numeric output', () => {
    assert.deepEqual(cadDxfTextFrame({ text: 'baseline', anchor: [0, 0], height: .2, xAxis: [2, .25], yAxis: [1, 3] }), { height: .2, scaleX: 3.328359081698691, scaleY: 1.7275780223404797, outerDegrees: 60.06452132207099, innerDegrees: -68.59528693201914, referenceWidth: 0 });
});
test('generic matrix placement supports shear, reflection and ordinary scales directly', () => {
    for (const [x, y] of [[[2, .25], [1, 3]], [[-1, 0], [0, 2]], [[.0254, 0], [0, .0254]]] as const) {
        const frame = cadDxfAffinePlacement(x, y);
        for (const [index, value] of [...x, ...y].entries())
            assert.ok(Math.abs(frame.rebuilt[index]! - value) <= Number.EPSILON * 64 * Math.max(...x.map(Math.abs), ...y.map(Math.abs)));
    }
});
test('tiny off-axis matrix components survive the certificate without an absolute floor', () => {
    const frame = cadDxfAffinePlacement([1, 1e-300], [1, 2e-300]);
    assert.ok(frame.rebuilt[1] !== 0 && frame.rebuilt[3] !== 0);
    assert.ok(frame.rebuilt[3] > frame.rebuilt[1]);
});
test('near-collinear, singular and nonfinite matrices fail qualification explicitly', () => {
    assert.throws(() => cadDxfAffinePlacement([1, 1], [1, 1 + 1e-15]), /reliably/);
    assert.throws(() => cadDxfAffinePlacement([1, 1], [1, 1]), /reliably/);
    assert.throws(() => cadDxfAffinePlacement([Infinity, 0], [0, 1]), /reliably/);
    assert.equal(cadDxfAffineCandidate([0, 0, 0, 0], 1, 1), null);
});

test('original DWG quarter-turn and reflected frames retain every received-double component', () => {
    for (const scale of [0.001, 0.01]) {
        const small = -Math.cos(270 * Math.PI / 180) * scale;
        for (const direction of [-1, 1]) {
            const x = [direction * small, direction * scale] as const;
            const y = [scale, -small] as const;
            const plan = cadDxfAffinePlacement(x, y);
            assert.equal(plan.singleInsert, true);
            assert.equal(plan.outerDegrees, 270);
            assert.deepEqual(plan.rebuilt, [...x, ...y]);
            assert.equal(plan.scaleX, -direction * scale);
            assert.equal(plan.scaleY, scale);
        }
    }
});
test('alternate angle candidates preserve the ordinary previously supported result', () => {
    const plan = cadDxfAffinePlacement([0.0254, 0], [0, 0.0254]);
    assert.deepEqual(plan, {outerDegrees:0,innerDegrees:0,scaleX:0.0254,scaleY:0.0254,rebuilt:[0.0254,0, -0,0.0254],singleInsert:true});
});

test('original BD0B reflected quarter-turn frame has an exact cardinal INSERT representation', () => {
    const x = [-6.123233995736766e-20, -0.001] as const;
    const y = [-0.001, 6.123233995736766e-20] as const;
    const plan = cadDxfAffinePlacement(x, y);
    assert.deepEqual(plan, {
        outerDegrees: 90,
        innerDegrees: 0,
        scaleX: -0.001,
        scaleY: 0.001,
        rebuilt: [...x, ...y],
        singleInsert: true,
    });
    const bits = (value: number): string => {
        const bytes = Buffer.alloc(8);
        bytes.writeDoubleBE(value);
        return bytes.toString('hex');
    };
    assert.deepEqual(plan.rebuilt.map(bits), [...x, ...y].map(bits));
});
test('cardinal signed-scale frames retain nonzero components across tiny and subnormal scales', () => {
    for (const scale of [2 ** -1000, Number.MIN_VALUE * 1024, Number.MIN_VALUE]) {
        const small = Math.cos(Math.PI / 2) * scale;
        const x = [-small, -scale] as const;
        const y = [-scale, small] as const;
        const plan = cadDxfAffinePlacement(x, y);
        for (const [index, expected] of [...x, ...y].entries()) {
            if (expected === 0) assert.equal(Math.abs(plan.rebuilt[index]!), 0);
            else assert.equal(plan.rebuilt[index], expected);
        }
        assert(plan.scaleX !== 0 && plan.scaleY !== 0);
        assert(Math.sign(plan.scaleX * Math.sign(plan.scaleY)) === -1);
    }
});

test('cardinal candidates preserve the componentwise rejection of a tiny off-axis mismatch', () => {
    assert.throws(() => cadDxfAffinePlacement(
        [-6.123233995736766e-20, -0.001],
        [-0.001, 1.2246467991473532e-19],
    ), /reliably/);
    const shear = cadDxfAffinePlacement([2, .25], [1, 3]);
    assert.equal(shear.singleInsert, false);
});
