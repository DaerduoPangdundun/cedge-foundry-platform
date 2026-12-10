import {cadNormalizeViewportOrientation} from './cadViewportOrientation';
import {cadCameraPathSchema, type CadCameraPath, type CadCameraPose} from '#shared/cad-camera-path';
import type {CadSurfaceStyle} from '../modeling/cadModelMaterials';
import {cadDefaultLighting, type CadSceneLighting} from '../lighting/cadSceneLighting';

export type CadScenePosition = readonly [number, number, number];
export type CadSceneCamera = CadCameraPose;

export type CadScenePointLight = {position: CadScenePosition; intensity: number};
export type CadViewportSceneSettings = {
  ambient: number;
  key: number;
  fill: number;
  point: CadScenePointLight | null;
  camera: CadSceneCamera | null;
  cameraPath: CadCameraPath | null;
  style?: CadSurfaceStyle;
  shadows?: boolean;
  lighting?: CadSceneLighting;
};

export const cadSceneLimits = {
  ambient: [0, 8], key: [0, 12], fill: [0, 12], intensity: [0, 1e12],
  position: [-1e12, 1e12], fov: [1, 170], frameHeight: [1e-6, 1e12],
} as const;

export const cadDefaultSceneSettings: CadViewportSceneSettings = Object.freeze({
  ambient: cadDefaultLighting.ambient, key: cadDefaultLighting.key, fill: cadDefaultLighting.fill, point: null, camera: null, cameraPath: null,
});

export function cadLegacySceneLighting(settings: CadViewportSceneSettings, pointName: string): CadSceneLighting {
  const {ambient, key, fill, point} = settings;
  return {ambient, key, fill, world: null, lights: point ? [{...point, kind:'point', id:'light-legacy-point', name:pointName,
    enabled:true, color:'#ffffff', temperature:null, distance:0, shadow:false}] : []};
}

function sceneRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function sceneNumber(value: unknown, [min, max]: readonly [number, number]): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && min <= value && value <= max ? value : undefined;
}

function scenePosition(value: unknown): CadScenePosition | undefined {
  if (!Array.isArray(value) || value.length !== 3) return;
  const [x, y, z] = value.map(coordinate => sceneNumber(coordinate, cadSceneLimits.position));
  if (x !== undefined && y !== undefined && z !== undefined) return [x, y, z];
}

export function readCadViewportSceneSettings(value: unknown): CadViewportSceneSettings {
  const data = sceneRecord(value);
  const savedPoint = sceneRecord(data.point);
  const pointPosition = scenePosition(savedPoint.position);
  const intensity = sceneNumber(savedPoint.intensity, cadSceneLimits.intensity);
  const point = pointPosition && intensity !== undefined ? {position: pointPosition, intensity} : null;

  const savedCamera = sceneRecord(data.camera);
  const position = scenePosition(savedCamera.position);
  const orientation = cadNormalizeViewportOrientation(savedCamera.orientation);
  let camera: CadSceneCamera | null = null;
  if (position && orientation) {
    const fov = sceneNumber(savedCamera.fov, cadSceneLimits.fov);
    const frameHeight = sceneNumber(savedCamera.frameHeight, cadSceneLimits.frameHeight);
    if (savedCamera.projection === 'perspective' && fov !== undefined) {
      camera = {position, orientation, projection: 'perspective', fov};
    } else if (savedCamera.projection === 'orthographic' && frameHeight !== undefined) {
      camera = {position, orientation, projection: 'orthographic', frameHeight};
    }
  }

  const path = cadCameraPathSchema.safeParse(data.cameraPath);
  const priorDefaults = data.shadingVersion !== 2 && data.ambient === 2 && data.key === 3 && data.fill === 1.4;
  return {
    ambient: (priorDefaults ? undefined : sceneNumber(data.ambient, cadSceneLimits.ambient)) ?? cadDefaultSceneSettings.ambient,
    key: (priorDefaults ? undefined : sceneNumber(data.key, cadSceneLimits.key)) ?? cadDefaultSceneSettings.key,
    fill: (priorDefaults ? undefined : sceneNumber(data.fill, cadSceneLimits.fill)) ?? cadDefaultSceneSettings.fill,
    camera, point, cameraPath: path.success ? path.data : null,
    ...(data.style === 'textured' || data.style === 'shaded' || data.style === 'monochrome' ? {style: data.style} : {}),
    ...(typeof data.shadows === 'boolean' ? {shadows: data.shadows} : {}),
  };
}
