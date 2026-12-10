import * as THREE from 'three';
import {LineSegments2} from 'three/addons/lines/LineSegments2.js';
import {LineSegmentsGeometry} from 'three/addons/lines/LineSegmentsGeometry.js';
import {LineMaterial} from 'three/addons/lines/LineMaterial.js';
import {cadTransformGuideLines, type CadTransformGuideContext} from '../modeling/cadTransformGuideContext';
import {cadClipTransformGuideLine} from './cadTransformGuideClip';
import type {CadViewportCamera} from './cadViewportCamera';
import type {CadViewportTransformState} from './cadViewportTransformInteraction';
import type {CadObjectGroupMember} from '../modeling/cadObjectGroupTransform';

const palette = {
  light: {x: [0xa65b57, 0xe13f36], y: [0x588449, 0x248f37], z: [0x547fa6, 0x267bdb]},
  dark: {x: [0xae6864, 0xff8278], y: [0x729764, 0x9ee581], z: [0x6489ad, 0x83bdff]},
} as const;
type Batch = {line: LineSegments2; geometry: LineSegmentsGeometry; material: LineMaterial; positions: Float32Array; colors: Float32Array; capacity: number};
type Segment = {start: readonly number[]; end: readonly number[]; axis: 'x' | 'y' | 'z'};

export function createCadViewportTransformGuides(scene: THREE.Scene) {
  let disposed = false;
  let root: THREE.Group | undefined;
  const batches: Array<Batch | undefined> = [];
  const immutableContexts = new WeakSet<CadTransformGuideContext>();
  let previous: {context: unknown; constraint: string; camera: CadViewportCamera; matrix: number[]; projection: number[]; width: number; height: number; appearance: string} | undefined;
  const color = new THREE.Color();
  const anchor = new THREE.Vector3();
  const frozenMember=(member:CadObjectGroupMember|null)=>member===null||Object.isFrozen(member)&&(!member.transform||Object.isFrozen(member.transform)
    &&[member.transform.location,member.transform.rotation,member.transform.scale].every(Object.isFrozen));

  const contextKey = (context: CadTransformGuideContext) => {
    if (immutableContexts.has(context)) return context;
    if (Object.isFrozen(context) && Object.isFrozen(context.members)
      && context.members.every(frozenMember)
      && (context.references===undefined||Object.isFrozen(context.references)&&frozenMember(context.references.active)&&frozenMember(context.references.orientation))
      && (!context.cursorPosition || Object.isFrozen(context.cursorPosition))
      && (!context.cursorRotation || Object.isFrozen(context.cursorRotation))) {
      immutableContexts.add(context);
      return context;
    }
    return JSON.stringify(context);
  };
  const batch = (index: number, count: number) => {
    let current = batches[index];
    if (!current) {
      if (!root) {
        root = new THREE.Group();
        root.name = 'cad-transform-guides';
        scene.add(root);
      }
      const material = new LineMaterial({vertexColors: true, linewidth: index ? 2 : 1.5, worldUnits: false, depthTest: false, depthWrite: false, toneMapped: false});
      const geometry = new LineSegmentsGeometry();
      const line = new LineSegments2(geometry, material);
      line.frustumCulled = false;
      line.renderOrder = 100;
      line.raycast = () => {};
      root.add(line);
      current = {line, geometry, material, positions: new Float32Array(), colors: new Float32Array(), capacity: 0};
      batches[index] = current;
    }
    if (current.capacity < count) {
      current.capacity = 2 ** Math.ceil(Math.log2(count));
      current.positions = new Float32Array(current.capacity * 6);
      current.colors = new Float32Array(current.capacity * 6);
      // Attribute replacement retires the previous GPU allocation.
      if (current.geometry.hasAttribute('instanceStart')) current.geometry.dispose();
      current.geometry.setPositions(current.positions).setColors(current.colors);
      (current.geometry.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute).data.setUsage(THREE.DynamicDrawUsage);
      (current.geometry.getAttribute('instanceColorStart') as THREE.InterleavedBufferAttribute).data.setUsage(THREE.DynamicDrawUsage);
    }
    return current;
  };

  return {
    update(state: CadViewportTransformState | null, camera: CadViewportCamera, width: number, height: number, appearance: 'light' | 'dark') {
      if (disposed) return;
      if (!state?.guideContext || !state.constraint || state.pending || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        previous = undefined;
        if (root) root.visible = false;
        return;
      }
      camera.updateWorldMatrix(true, false);
      const context = contextKey(state.guideContext), constraint = JSON.stringify(state.constraint);
      if (previous && previous.context === context && previous.constraint === constraint && previous.camera === camera
        && previous.width === width && previous.height === height && previous.appearance === appearance
        && previous.matrix.every((value, index) => value === camera.matrixWorld.elements[index])
        && previous.projection.every((value, index) => value === camera.projectionMatrix.elements[index])) return;
      const segments: Segment[][] = [[], []];
      anchor.setFromMatrixPosition(camera.matrixWorld);
      for (const definition of cadTransformGuideLines(state.guideContext, state.constraint)) {
        const clipped = cadClipTransformGuideLine(definition.origin, definition.direction, camera);
        if (clipped && [...clipped.start, ...clipped.end].every((value, index) => Number.isFinite(Math.fround(value - anchor.getComponent(index % 3))))) {
          segments[definition.active ? 1 : 0]!.push({...clipped, axis: definition.axis});
        }
      }
      for (let index = 0; index < 2; index++) {
        const entries = segments[index]!;
        if (!entries.length) {
          if (batches[index]) batches[index]!.line.visible = false;
          continue;
        }
        const current = batch(index, entries.length);
        current.line.position.copy(anchor);
        for (let entry = 0; entry < entries.length; entry++) {
          const segment = entries[entry]!;
          color.setHex(palette[appearance][segment.axis][index]!);
          color.toArray(current.colors, entry * 6);
          color.toArray(current.colors, entry * 6 + 3);
          for (let axis = 0; axis < 3; axis++) {
            current.positions[entry * 6 + axis] = segment.start[axis]! - anchor.getComponent(axis);
            current.positions[entry * 6 + axis + 3] = segment.end[axis]! - anchor.getComponent(axis);
          }
        }
        (current.geometry.getAttribute('instanceStart') as THREE.InterleavedBufferAttribute).data.needsUpdate = true;
        (current.geometry.getAttribute('instanceColorStart') as THREE.InterleavedBufferAttribute).data.needsUpdate = true;
        current.geometry.instanceCount = entries.length;
        // Three's onBeforeRender also obtains its viewport in CSS pixels.
        current.material.resolution.set(width, height);
        current.line.visible = true;
      }
      if (root) root.visible = segments.some(entries => entries.length > 0);
      previous = {context, constraint, camera, matrix: [...camera.matrixWorld.elements], projection: [...camera.projectionMatrix.elements], width, height, appearance};
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      previous = undefined;
      const errors: unknown[] = [];
      if (root) root.visible = false;
      try {root?.removeFromParent();} catch (cause) {errors.push(cause);}
      try {root?.clear();} catch (cause) {errors.push(cause);}
      for (const current of batches) {
        if (!current) continue;
        try {current.geometry.dispose();} catch (cause) {errors.push(cause);}
        try {current.material.dispose();} catch (cause) {errors.push(cause);}
      }
      batches.length = 0;
      root = undefined;
      if (errors.length) throw new AggregateError(errors, 'Transform guide resources could not all retire.');
    },
  };
}
