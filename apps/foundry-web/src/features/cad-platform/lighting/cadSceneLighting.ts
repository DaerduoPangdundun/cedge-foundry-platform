import {cadReadEnvironmentImage,type CadEnvironmentImage} from './cadEnvironmentImageModel';
import {cadAuthoredLightLimit, cadReadLightLink, type CadLightLink} from './cadLightLinks';
import {cadIesGrid, cadReadIesProfile, type CadIesProfile} from './cadIesProfile';
import {cadReadSky, type CadSkySettings} from './cadSkySettings';
import {cadReadWorldGraph,type CadWorldGraph} from './cadWorldGraph';

export const cadLightKinds = ['point', 'sun', 'spot', 'area'] as const;
export type CadLightKind = typeof cadLightKinds[number];
export const cadAreaLightShapes = ['rectangle', 'square', 'disk', 'ellipse'] as const;
export type CadAreaLightShape = typeof cadAreaLightShapes[number];
export type CadLightVector = readonly [number, number, number];
type CadLightBase = Readonly<{
  id: string;
  name: string;
  position: CadLightVector;
  enabled: boolean;
  color: string;
  temperature: number | null;
  intensity: number;
  shadow: boolean;
  group?: string;
  receivers?: CadLightLink;
  blockers?: CadLightLink;
}>;
type CadLightOrientation = Readonly<{rotation: CadLightVector}>;
type CadPhotometricLight = Readonly<{distance: number; radius?: number; ies?: CadIesProfile}>;
export type CadSceneLight = CadLightBase & (
  | ({kind: 'point'; rotation?: CadLightVector} & CadPhotometricLight)
  | (CadLightOrientation & {kind: 'sun'; angularDiameter?: number})
  | (CadLightOrientation & CadPhotometricLight & {kind: 'spot'; angle: number; blend: number})
  | (CadLightOrientation & {kind: 'area'; width: number; height: number; shape?: CadAreaLightShape; normalize?: boolean; spread?: number})
);
export type CadSceneAreaLight = Extract<CadSceneLight, {kind:'area'}>;

export function cadLightIes(light: CadSceneLight | undefined) {
  return light?.kind === 'point' || light?.kind === 'spot' ? light.ies : undefined;
}

export function cadLightRenderIntensity(light: CadSceneLight) {
  const ies = cadLightIes(light);
  return ies?.mode === 'candela' ? cadIesGrid(ies).peak * ies.gain : light.intensity;
}

/** In metres for finite lamps and as the sine of the half-angle for sunlight. */
export function cadLightSourceSize(light: CadSceneLight) {
  if (light.kind === 'sun') return Math.sin((light.angularDiameter ?? 0) * Math.PI / 360);
  return light.kind === 'area' ? 0 : light.radius ?? 0;
}

export function cadAreaLightProfile(light: CadSceneAreaLight) {
  const shape = light.shape ?? 'rectangle';
  const round = shape === 'disk' || shape === 'ellipse';
  const equalSides = shape === 'square' || shape === 'disk';
  const width = light.width, height = equalSides ? width : light.height;
  const area = width * height * (round ? Math.PI / 4 : 1);
  const radiance = light.normalize ? light.intensity / (Math.PI * area) : light.intensity;
  return {shape, round, equalSides, width, height, area, radiance, spread:light.spread ?? 180};
}

/** Tangent of the half-angle and the gain needed to preserve emitted power. */
export function cadAreaLightBeam(spread: number): readonly [number, number] {
  if (spread >= 179.999) return [0, 1];
  if (spread <= .001) return [-1, 1];
  const half = spread * Math.PI / 360, tangent = Math.tan(half);
  const gain = half < .05
    ? 3 / (half * half * (1 + half * half / 15))
    : tangent / (tangent - half);
  return [tangent, gain];
}

export type {CadEnvironmentImage} from './cadEnvironmentImageModel';
export type CadSceneWorld = Readonly<{
  intensity: number;
  rotation: number;
  background: boolean;
}> & (
  | Readonly<{image:CadEnvironmentImage;sky?:never;graph?:never}>
  | Readonly<{sky:CadSkySettings;image?:never;graph?:never}>
  | Readonly<{graph:CadWorldGraph;sky?:never;image?:never}>
);
export const cadSceneViewTransforms = ['standard', 'agx', 'pbrNeutral'] as const;
export type CadSceneViewTransform = typeof cadSceneViewTransforms[number];
export type CadSceneColorManagement = Readonly<{viewTransform: CadSceneViewTransform; exposure: number}>;
export const cadDefaultSceneColorManagement: CadSceneColorManagement = Object.freeze({viewTransform: 'standard', exposure: 0});
export type CadSceneLighting = Readonly<{
  ambient: number;
  key: number;
  fill: number;
  lights: readonly CadSceneLight[];
  world: CadSceneWorld | null;
  colorManagement?: CadSceneColorManagement;
}>;

export const cadLightingLimits = {
  count: cadAuthoredLightLimit,
  groups: 8,
  shadowCount: 6,
  ambient: [0, 8], key: [0, 12], fill: [0, 12],
  intensity: [0, 1e12], distance: [0, 1e12], radius:[0, 1e9], angularDiameter:[0, 180],
  position: [-1e12, 1e12], angle: [1, 179], rotation: [-3600, 3600],
  blend: [0, 1], spread: [0, 180], dimensions: [.001, 1e9], temperature: [1000, 40000],
  environmentIntensity: [0, 16],
  exposure: [-20, 20],
} as const;

export const cadDefaultLighting: CadSceneLighting = Object.freeze({
  ambient: 1.5, key: 1.35, fill: .55, lights: Object.freeze([]), world: null,
});

const lightId = /^light-[0-9a-z-]{1,64}$/u;
const hexColor = /^#[0-9a-f]{6}$/iu;
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const validNumber = (value: unknown, [min, max]: readonly [number, number]): value is number => typeof value === 'number' && value >= min && value <= max;

export function cadLightingName(value: unknown) {
  return typeof value === 'string' && value.length <= 96 && !/[\x00-\x1f\x7f]/u.test(value) ? value.trim() : '';
}

export function cadSceneLightGroups(lights:readonly CadSceneLight[]) {
  return [...new Set(lights.flatMap(light=>light.group ? [light.group] : []))];
}

function vector(value: unknown, range: readonly [number, number]): CadLightVector | undefined {
  if (!Array.isArray(value) || value.length !== 3) return;
  const [x, y, z] = value;
  if (validNumber(x, range) && validNumber(y, range) && validNumber(z, range)) return [x, y, z];
}

export function cadReadSceneLight(value: unknown, previous?: CadSceneLight): CadSceneLight | undefined {
  if (!record(value)) return;
  const {id, enabled, color, temperature, intensity, kind, distance, angle, blend, radius, angularDiameter, width, height, shape, normalize, spread, shadow} = value;
  const name = cadLightingName(value.name), position = vector(value.position, cadLightingLimits.position);
  if (typeof id !== 'string' || !lightId.test(id) || !name || !position || typeof enabled !== 'boolean'
    || typeof color !== 'string' || !hexColor.test(color) || !validNumber(intensity, cadLightingLimits.intensity)
    || (temperature !== null && !validNumber(temperature, cadLightingLimits.temperature))) return;
  const receivers = cadReadLightLink(value.receivers), blockers = cadReadLightLink(value.blockers);
  if (receivers === null || blockers === null) return;
  const group = cadLightingName(value.group);
  if (value.group !== undefined && !group) return;
  const base = {id, name, position, enabled, color: color.toLowerCase(), temperature, intensity,
    ...(receivers ? {receivers} : {}), ...(blockers ? {blockers} : {}), ...(group ? {group} : {})};
  if ((kind === 'point' || kind === 'spot') && radius !== undefined && !validNumber(radius, cadLightingLimits.radius)) return;
  const lampRadius = typeof radius === 'number' ? {radius} : {};
  const ies = value.ies === undefined ? undefined : cadReadIesProfile(value.ies,cadLightIes(previous));
  if (value.ies !== undefined && (!ies || kind !== 'point' && kind !== 'spot')) return;
  const iesSetting = ies ? {ies} : {};
  const rotation = vector(value.rotation, cadLightingLimits.rotation);
  if (kind === 'point') {
    if (value.rotation !== undefined && !rotation) return;
    if (typeof shadow === 'boolean' && validNumber(distance, cadLightingLimits.distance))
      return {...base, kind, distance, shadow, ...lampRadius, ...iesSetting, ...(rotation ? {rotation} : {})};
    return;
  }
  if (!rotation) return;
  if (kind === 'area' && validNumber(width, cadLightingLimits.dimensions) && validNumber(height, cadLightingLimits.dimensions)
    && (shadow === undefined || typeof shadow === 'boolean')) {
    if (shape !== undefined && !cadAreaLightShapes.includes(shape as CadAreaLightShape)) return;
    if (normalize !== undefined && typeof normalize !== 'boolean') return;
    if (spread !== undefined && !validNumber(spread, cadLightingLimits.spread)) return;
    return {...base, kind, rotation, width, height, shadow: shadow ?? false,
      ...(shape === undefined ? {} : {shape:shape as CadAreaLightShape}),
      ...(normalize === undefined ? {} : {normalize}), ...(spread === undefined ? {} : {spread})};
  }
  if (typeof shadow !== 'boolean') return;
  if (kind === 'sun') {
    if (angularDiameter !== undefined && !validNumber(angularDiameter, cadLightingLimits.angularDiameter)) return;
    return {...base, kind, rotation, shadow, ...(angularDiameter === undefined ? {} : {angularDiameter})};
  }
  if (kind === 'spot' && validNumber(distance, cadLightingLimits.distance) && validNumber(angle, cadLightingLimits.angle)
    && validNumber(blend, cadLightingLimits.blend)) return {...base, kind, rotation, distance, angle, blend, shadow, ...lampRadius, ...iesSetting};
}

export function cadLightCastsShadow(light: CadSceneLight) {
  return light.enabled && light.shadow;
}

export function cadReadSceneLighting(value: unknown, previous?: CadSceneLighting): CadSceneLighting | undefined {
  if (value === undefined) return;
  if (!record(value)) throw Error('Invalid CAD lighting.');
  const {ambient, key, fill} = value;
  if (!validNumber(ambient, cadLightingLimits.ambient) || !validNumber(key, cadLightingLimits.key) || !validNumber(fill, cadLightingLimits.fill)
    || !Array.isArray(value.lights) || value.lights.length > cadLightingLimits.count) throw Error('Invalid CAD lighting.');
  const ids = new Set<string>();
  const previousLights = previous?.lights;
  const previousById = new Map(previousLights?.map(light => [light.id, light]));
  const lights = previousLights && value.lights === previousLights ? previousLights : value.lights.map(light => {
    const parsed = cadReadSceneLight(light, record(light) && typeof light.id === 'string' ? previousById.get(light.id) : undefined);
    if (!parsed || ids.has(parsed.id)) throw Error('Invalid or duplicate CAD light.');
    ids.add(parsed.id);
    return parsed;
  });
  if (lights.filter(cadLightCastsShadow).length > cadLightingLimits.shadowCount) throw Error('CAD shadow light limit exceeded.');
  if (cadSceneLightGroups(lights).length > cadLightingLimits.groups) throw Error('CAD light group limit exceeded.');
  let colorManagement: CadSceneColorManagement | undefined;
  if (value.colorManagement !== undefined) {
    if (!record(value.colorManagement)) throw Error('Invalid CAD color management.');
    const {viewTransform, exposure} = value.colorManagement;
    const transform = cadSceneViewTransforms.find(candidate => candidate === viewTransform);
    if (!transform || !validNumber(exposure, cadLightingLimits.exposure)) throw Error('Invalid CAD color management.');
    colorManagement = {viewTransform: transform, exposure};
  }
  let world: CadSceneWorld | null = null;
  if (value.world !== null) {
    if (!record(value.world)) throw Error('Invalid CAD environment lighting.');
    const {intensity, rotation, background} = value.world;
    if (!validNumber(intensity, cadLightingLimits.environmentIntensity) || !validNumber(rotation, cadLightingLimits.rotation)
      || typeof background !== 'boolean') throw Error('Invalid CAD environment lighting.');
    if (value.world.graph !== undefined) {
      const priorGraph=previous?.world?.graph;
      const graph=priorGraph&&value.world.graph===priorGraph?priorGraph:cadReadWorldGraph(value.world.graph,priorGraph);
      if(!graph||value.world.sky!==undefined||value.world.image!==undefined)throw Error('Invalid CAD world shader graph.');
      world={graph,intensity,rotation,background};
    } else if (value.world.sky !== undefined) {
      const priorSky = previous?.world?.sky;
      const sky = priorSky && value.world.sky === priorSky ? priorSky : cadReadSky(value.world.sky);
      if (!sky || value.world.image !== undefined) throw Error('Invalid CAD atmosphere settings.');
      world = {sky,intensity,rotation,background};
    } else {
      const priorImage = previous?.world?.image;
      const image = priorImage && value.world.image === priorImage ? priorImage : cadReadEnvironmentImage(value.world.image);
      if (!image) throw Error('Invalid CAD environment lighting.');
      world = {image,intensity,rotation,background};
    }
  }
  return {ambient, key, fill, lights, world, ...(colorManagement ? {colorManagement} : {})};
}

export function cadCreateSceneLight(kind: CadLightKind, name: string, bounds?: readonly number[], placement = 0): CadSceneLight {
  const [minX, minY, minZ, maxX, maxY, maxZ] = bounds?.length === 6 && bounds.every(Number.isFinite)
    ? bounds : [-1, -1, 0, 1, 1, 2];
  const span = Math.max(.1, maxX - minX, maxY - minY, maxZ - minZ);
  const bearing = -1.03 + placement * 2.3999632297;
  const offset = [span * .875 * Math.cos(bearing), span * .875 * Math.sin(bearing), span * .95] as const;
  const within = (value: number) => Math.max(cadLightingLimits.position[0], Math.min(cadLightingLimits.position[1], value));
  const position: CadLightVector = [within((minX + maxX) / 2 + offset[0]), within((minY + maxY) / 2 + offset[1]), within((minZ + maxZ) / 2 + offset[2])];
  const degrees = 180 / Math.PI;
  const rotation: CadLightVector = [Math.atan2(Math.hypot(offset[0], offset[1]), offset[2]) * degrees, 0, Math.atan2(offset[0], -offset[1]) * degrees];
  const base = {id: `light-${crypto.randomUUID()}`, name, position, enabled: true, color: '#ffffff', temperature: null,
    intensity: Math.min(cadLightingLimits.intensity[1], span * span * 1.5)};
  switch (kind) {
    case 'point': return {...base, kind, distance: 0, shadow: false};
    case 'sun': return {...base, kind, intensity: 1.2, rotation, shadow: false};
    case 'spot': return {...base, kind, rotation, distance: 0, angle: 62, blend: .25, shadow: false};
    case 'area': {
      const side = Math.min(cadLightingLimits.dimensions[1], span * .55);
      return {...base, kind, intensity: 4, rotation, width: side, height: side, shadow: false};
    }
  }
}
