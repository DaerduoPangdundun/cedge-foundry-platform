import {expect, it} from 'vitest';
import {cadValidateRegionGeometry, cadRegionPointState, cadRegionIntersectsSegment} from './cad_region.js';
import {cadRegionTopology} from './cad_region_topology.js';

const segment = (bulge: number, offset = 0) => cadValidateRegionGeometry({
  loops: [{id: 'arc', points: [[offset - 1, offset], [offset + 1, offset]], bulges: [bulge, 0]}],
});

it('classifies separated short arcs within the existing exact-predicate budget', () => {
  const loops = Array.from({length: 8}, (_, index) => ({
    id: `short-arc-${index}`,
    points: [[index * 3, 0], [index * 3 + 2, 0]] as const,
    bulges: [0.01, 0],
  }));
  const topology = cadRegionTopology(loops, {maximumWork: 100_000});
  expect(topology.contours).toHaveLength(8);
});

it('retains finite minor-arc interiors outside their endpoint rectangle', () => {
  for (const bulge of [0.01, 0.5, 1 - Number.EPSILON / 2]) {
    const geometry = segment(bulge);
    expect(cadRegionPointState(geometry, [0, -bulge / 2])).toBe('inside');
    expect(cadRegionIntersectsSegment(geometry, [0, -bulge * 2], [0, -bulge / 2])).toBe(true);
  }
});

it('retains reflected minor arcs and exact endpoint contacts', () => {
  const geometry = segment(-0.5);
  expect(cadRegionPointState(geometry, [0, 0.25])).toBe('inside');
  expect(cadRegionPointState(geometry, [-1, 0])).toBe('boundary');
  expect(cadRegionPointState(geometry, [1, 0])).toBe('boundary');
  expect(cadRegionIntersectsSegment(geometry, [0, 0.5], [0, 1])).toBe(true);
});

it('retains semicircle and major-arc domains beyond endpoint coordinate ranges', () => {
  expect(cadRegionPointState(segment(1), [0, -0.5])).toBe('inside');
  expect(cadRegionPointState(segment(-1), [0, 0.5])).toBe('inside');
  expect(cadRegionPointState(segment(2), [1.1, -0.75])).toBe('inside');
  expect(cadRegionPointState(segment(-2), [-1.1, 0.75])).toBe('inside');
});

it('retains translated exact source support and bounded query refusal', () => {
  const geometry = segment(0.5, 1e9);
  expect(cadRegionPointState(geometry, [1e9, 1e9 - 0.25])).toBe('inside');
  expect(cadRegionIntersectsSegment(geometry, [1e9, 1e9 - 1], [1e9, 1e9])).toBe(true);
  expect(() => cadRegionPointState(geometry, [1e9, 1e9 - 0.25], {maximumWork: 1})).toThrow();
});
