import * as THREE from 'three';
import {
  cadValid3dCursorPosition, cadValid3dCursorRotation,
  type Cad3dCursorPosition, type Cad3dCursorRotation,
} from '../modeling/cad3dCursor';
import type {CadViewportCamera} from './cadViewportCamera';

/** Runtime-only marker. Its children never join model targets or fit bounds. */
export function createCadViewport3dCursor() {
  const root = new THREE.Group();
  root.name = 'cad-3d-cursor';
  root.visible = false;
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.LineBasicMaterial[] = [];
  let orientationAxes: THREE.Group | undefined;
  let disposed = false;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    root.removeFromParent();
    root.clear();
    orientationAxes?.clear();
    const errors: unknown[] = [];
    for (const resource of [...geometries, ...materials]) {
      try { resource.dispose(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, '3D cursor resources could not all retire.');
  };
  const add = (positions: number[], color: number, parent: THREE.Group = root) => {
    const geometry = new THREE.BufferGeometry();
    geometries.push(geometry);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({color, depthTest: false, depthWrite: false, toneMapped: false});
    materials.push(material);
    const line = new THREE.LineSegments(geometry, material);
    line.renderOrder = 20;
    line.frustumCulled = false;
    line.raycast = () => {};
    parent.add(line);
  };
  const createOrientationAxes = () => {
    const axes = new THREE.Group();
    axes.name = 'cad-3d-cursor-orientation';
    try {
      add([0, 0, 0, 18, 0, 0], 0xd94b4b, axes);
      add([0, 0, 0, 0, 18, 0], 0x47a85a, axes);
      add([0, 0, 0, 0, 0, 18], 0x428bd4, axes);
      orientationAxes = axes;
      root.add(axes);
    } catch (error) {
      axes.clear();
      try { dispose(); } catch {}
      throw error;
    }
    return axes;
  };

  try {
    const red: number[] = [];
    const contrast: number[] = [];
    for (let i = 0; i < 32; i++) {
      const points = i % 2 ? red : contrast;
      for (const angle of [i * Math.PI / 16, (i + 1) * Math.PI / 16]) {
        points.push(8 * Math.cos(angle), 8 * Math.sin(angle), 0);
      }
    }
    add(red, 0xd23c3c);
    add(contrast, 0xffffff);
    add([-12, 0, 0, 12, 0, 0, 0, -12, 0, 0, 12, 0], 0x202b33);
  } catch (error) {
    try { dispose(); } catch {}
    throw error;
  }

  const local = new THREE.Vector3();
  const cursorQuaternion = new THREE.Quaternion();
  const cursorEuler = new THREE.Euler(0, 0, 0, 'ZYX');
  return {
    root,
    update(
      camera: CadViewportCamera,
      height: number,
      position: Cad3dCursorPosition | undefined,
      appearance: 'light' | 'dark',
      rotation?: Cad3dCursorRotation,
    ) {
      root.visible = false;
      if (disposed || !cadValid3dCursorPosition(position) || !Number.isFinite(height) || height <= 0) return;
      camera.updateMatrixWorld(true);
      local.set(...position).applyMatrix4(camera.matrixWorldInverse);
      const depth = -local.z;
      if (!Number.isFinite(depth) || depth < camera.near || depth > camera.far) return;
      const span = camera instanceof THREE.OrthographicCamera
        ? (camera.top - camera.bottom) / camera.zoom
        : 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2));
      const pixel = span / height;
      if (!Number.isFinite(pixel) || pixel <= 0) return;
      root.position.set(...position);
      root.quaternion.copy(camera.quaternion);
      root.scale.setScalar(pixel);
      materials[1]!.color.setHex(appearance === 'dark' ? 0xffffff : 0xf5f8fa);
      materials[2]!.color.setHex(appearance === 'dark' ? 0xf5f8fa : 0x202b33);

      if (cadValid3dCursorRotation(rotation)) {
        const axes = orientationAxes ?? createOrientationAxes();
        cursorEuler.set(...rotation.map(THREE.MathUtils.degToRad) as [number, number, number], 'ZYX');
        cursorQuaternion.setFromEuler(cursorEuler);
        // The ring remains a billboard while the triad uses the world Cursor frame.
        axes.quaternion.copy(root.quaternion).invert().multiply(cursorQuaternion);
        axes.visible = true;
      } else if (orientationAxes) {
        orientationAxes.visible = false;
      }
      root.visible = true;
    },
    dispose,
  };
}
