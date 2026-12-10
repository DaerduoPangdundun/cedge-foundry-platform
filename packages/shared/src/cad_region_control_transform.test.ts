import {expect, it} from 'vitest';
import {cadRegionControlFrameTransformCertificate, cadRegionTransformFrameAtOrigin} from './cad_region.js';
import type {CadRegionFrame, CadRegionPoint} from './cad_region.js';

const controls: readonly CadRegionPoint[] = [[0, 0], [1, 1], [2, 0]];
const identity: CadRegionFrame = {origin: [0, 0], anchor: [0, 0], xAxis: [1, 0], yAxis: [0, 1]};
function rotation(angle: number): CadRegionFrame {
  const cosine = Math.cos(angle), sine = Math.sin(angle);
  return {...identity, xAxis: [cosine, sine], yAxis: [-sine, cosine]};
}

it('certifies ordinary control-hull affine transforms with the existing relative policy', () => {
  const frame: CadRegionFrame = {...identity, anchor: [15, -8], xAxis: [0.001, 0], yAxis: [0, 0.001]};
  const transforms: CadRegionFrame[] = [rotation(0.3), {...identity, anchor: [0.001, 0]}, {...identity, xAxis: [-2, 0], yAxis: [0, 3]}];
  for (const transform of transforms) {
    const after = cadRegionTransformFrameAtOrigin(frame, transform, controls[0]!);
    expect(cadRegionControlFrameTransformCertificate(frame, controls, transform, after, 1e-7).acceptable).toBe(true);
  }
});

it.each([1e-14, 1e-15, 1e-16])('refuses thin support loss concealed by rounded world points at thickness%s', height => {
  const frame: CadRegionFrame = {...identity, yAxis: [1, height]}, transform = rotation(Math.PI / 4);
  const after = cadRegionTransformFrameAtOrigin(frame, transform, controls[0]!);
  const result = cadRegionControlFrameTransformCertificate(frame, controls, transform, after, 1e-7);
  expect(result.acceptable).toBe(false);
  expect(result.maximumPositionError).toBeGreaterThan(result.maximumAllowedError);
  expect(result.feature).toBeGreaterThan(0);
});

it('uses the actual line hull when its unused frame axis is thin', () => {
  const frame: CadRegionFrame = {...identity, yAxis: [1, 1e-16]}, transform = rotation(Math.PI / 4);
  const line: readonly CadRegionPoint[] = [[0, 0], [1, 1], [2, 2]];
  const after = cadRegionTransformFrameAtOrigin(frame, transform, line[0]!);
  expect(cadRegionControlFrameTransformCertificate(frame, line, transform, after, 1e-7).acceptable).toBe(true);
});

it('retains the control-hull test with a large intrinsic origin', () => {
  const origin: CadRegionPoint = [1e16, 1e16];
  const frame: CadRegionFrame = {...identity, origin, yAxis: [1, 1e-16]};
  const points: readonly CadRegionPoint[] = [origin, [1e16 + 2, 1e16 + 2], [1e16 + 4, 1e16]];
  const transform = rotation(Math.PI / 4), after = cadRegionTransformFrameAtOrigin(frame, transform, origin);
  expect(cadRegionControlFrameTransformCertificate(frame, points, transform, after, 1e-7).acceptable).toBe(false);
});

it('checks every control coefficient instead of accepting correct endpoints alone', () => {
  const incorrect: CadRegionFrame = {...identity, yAxis: [0, 2]};
  const result = cadRegionControlFrameTransformCertificate(identity, controls, identity, incorrect, 1e-7);
  expect(result.acceptable).toBe(false);
  expect(result.maximumPositionError).toBe(1);
});
