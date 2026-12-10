import {Matrix4} from 'three';
import type {CadViewportCamera} from './cadViewportCamera';

// A slow refresh covers renderer-owned changes that arrive outside the CAD presentation state.
const idleRefreshMs = 1000;
const sameMatrix = (a: Matrix4, b: Matrix4) => a.elements.every((value, index) => {
  const next = b.elements[index]!;
  // OrbitControls can reconstruct the same view a few floating-point steps away.
  return Math.abs(value - next) <= 32 * Number.EPSILON * Math.max(1, Math.abs(value), Math.abs(next));
});

export function createCadViewportFrameGate() {
  const world = new Matrix4();
  const projection = new Matrix4();
  let previousCamera: CadViewportCamera | undefined;
  let previousPresentation: readonly unknown[] = [];
  let previousGeneration = -1;
  let previousRevision = -1;
  let lastDraw = -Infinity;

  return {
    invalidate() { lastDraw = -Infinity; },
    shouldDraw(now: number, camera: CadViewportCamera, presentation: readonly unknown[], generation: number, revision: number) {
      camera.updateMatrixWorld();
      if (now - lastDraw < idleRefreshMs && previousCamera === camera && previousGeneration === generation
        && previousRevision === revision && previousPresentation.length === presentation.length
        && presentation.every((value, index) => Object.is(value, previousPresentation[index]))
        && sameMatrix(world, camera.matrixWorld) && sameMatrix(projection, camera.projectionMatrix)) return false;

      lastDraw = now;
      previousCamera = camera;
      previousPresentation = presentation;
      previousGeneration = generation;
      previousRevision = revision;
      world.copy(camera.matrixWorld);
      projection.copy(camera.projectionMatrix);
      return true;
    },
  };
}
