import {z} from 'zod';

export const CAD_CAMERA_PATH_MAX_KEYFRAMES = 64;
export const CAD_CAMERA_PATH_MAX_SECONDS = 600;
export type CadCameraPosition = readonly [number, number, number];
export type CadCameraOrientation = readonly [number, number, number, number];
export type CadCameraPose = {position: CadCameraPosition; orientation: CadCameraOrientation} &
  ({projection: 'perspective'; fov: number} | {projection: 'orthographic'; frameHeight: number});

const coordinate = z.number().finite().min(-1e12).max(1e12);
const position = z.tuple([coordinate, coordinate, coordinate]);
const scalar = z.number().finite().min(-1).max(1);
const orientation = z.tuple([scalar, scalar, scalar, scalar]);
export const cadCameraPathTimeSchema = z.number().finite().min(0).max(CAD_CAMERA_PATH_MAX_SECONDS);

const keyframe = z.strictObject({
  timeSeconds: cadCameraPathTimeSchema,
  position: position.describe('World XYZ in metres. Z is up.'),
  target: position.describe('Look at this world XYZ at the keyframe. Supply target or orientation.').optional(),
  orientation: orientation.describe('Camera-to-world quaternion XYZW. The camera looks along local -Z.').optional(),
  fov: z.number().finite().min(1).max(170).describe('Perspective vertical field of view in degrees.').optional(),
  frameHeight: z.number().finite().min(1e-6).max(1e12).describe('Orthographic frame height in metres.').optional(),
});

export const cadCameraPathSchema = z.strictObject({
  name: z.string().trim().min(1).max(80).optional(),
  projection: z.enum(['perspective', 'orthographic']),
  interpolation: z.enum(['linear', 'ease-in-out']).optional(),
  keyframes: z.array(keyframe).min(1).max(CAD_CAMERA_PATH_MAX_KEYFRAMES)
    .describe('Start at 0 seconds and order keyframes by increasing time. Use two or more keyframes for motion.'),
}).superRefine((path, context) => {
  path.keyframes.forEach((frame, index) => {
    const issue = (field: string, message: string) =>
      context.addIssue({code: 'custom', path: ['keyframes', index, field], message});
    const time = frame.timeSeconds;
    if (index === 0 ? time !== 0 : time - path.keyframes[index - 1]!.timeSeconds < .001 - 1e-12) {
      issue('timeSeconds', 'Start at 0 and separate successive keyframes by at least 0.001 seconds.');
    }
    if (Boolean(frame.target) === Boolean(frame.orientation)) {
      issue('target', 'Provide exactly one of target and orientation.');
    } else if (frame.target && Math.hypot(...subtract(frame.position, frame.target)) < 1e-9) {
      issue('target', 'Camera position and target must be distinct.');
    } else if (frame.orientation && Math.hypot(...frame.orientation) < 1e-9) {
      issue('orientation', 'Camera orientation must be a nonzero quaternion.');
    }
    if (path.projection === 'perspective' ? frame.fov === undefined || frame.frameHeight !== undefined
      : frame.frameHeight === undefined || frame.fov !== undefined) {
      issue(path.projection === 'perspective' ? 'fov' : 'frameHeight', 'Supply lens settings for the path projection.');
    }
  });
});
export type CadCameraPath = z.infer<typeof cadCameraPathSchema>;

function subtract(a: CadCameraPosition, b: CadCameraPosition): CadCameraPosition {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function unitVector(v: CadCameraPosition): CadCameraPosition {
  const scale = 1 / Math.hypot(...v);
  return [v[0] * scale, v[1] * scale, v[2] * scale];
}

function cross(a: CadCameraPosition, b: CadCameraPosition): CadCameraPosition {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(q: CadCameraOrientation): CadCameraOrientation {
  const length = Math.hypot(...q);
  return [q[0] / length, q[1] / length, q[2] / length, q[3] / length];
}

function lookAt(eye: CadCameraPosition, target: CadCameraPosition): CadCameraOrientation {
  const back = unitVector(subtract(eye, target));
  const up: CadCameraPosition = Math.abs(back[2]) > .9999 ? [0, 1, 0] : [0, 0, 1];
  const right = unitVector(cross(up, back));
  const [a, d, g] = right, [b, e, h] = cross(back, right), [c, f, i] = back;
  const trace = a + e + i;
  if (trace > 0) return normalize([h - f, c - g, d - b, trace + 1]);
  if (a > e && a > i) return normalize([1 + a - e - i, b + d, c + g, h - f]);
  if (e > i) return normalize([b + d, 1 + e - a - i, f + h, c - g]);
  return normalize([c + g, f + h, 1 + i - a - e, d - b]);
}

function prepareRotation(a: CadCameraOrientation, b: CadCameraOrientation) {
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const sign = dot < 0 ? -1 : 1;
  const cosine = Math.min(1, Math.abs(dot));
  const angle = cosine < .9995 ? Math.acos(cosine) : 0;
  return {a, b, sign, angle, sine: Math.sin(angle)};
}

function slerp({a, b, sign, angle, sine}: ReturnType<typeof prepareRotation>, t: number): CadCameraOrientation {
  let before = 1 - t, after = t;
  if (angle) {
    before = Math.sin((1 - t) * angle) / sine;
    after = Math.sin(t * angle) / sine;
  }
  after *= sign;
  return normalize([a[0] * before + b[0] * after, a[1] * before + b[1] * after,
    a[2] * before + b[2] * after, a[3] * before + b[3] * after]);
}

/** Evaluate the same camera pose in a headless process and in a rendering viewport. */
export function compileCadCameraPath(input: CadCameraPath) {
  const path = cadCameraPathSchema.parse(input);
  const frames = path.keyframes.map(frame => ({
    time: frame.timeSeconds, position: frame.position,
    orientation: frame.orientation ? normalize(frame.orientation) : lookAt(frame.position, frame.target!),
    lens: path.projection === 'perspective' ? frame.fov! : frame.frameHeight!,
  }));
  const rotations = frames.slice(1).map((frame, index) => prepareRotation(frames[index]!.orientation, frame.orientation));
  const last = frames.at(-1)!;
  const pose = (position: CadCameraPosition, orientation: CadCameraOrientation, lens: number): CadCameraPose =>
    path.projection === 'perspective' ? {projection: path.projection, position, orientation, fov: lens}
      : {projection: path.projection, position, orientation, frameHeight: lens};
  return {
    durationSeconds: last.time,
    sample(timeSeconds: number): CadCameraPose {
      if (!Number.isFinite(timeSeconds)) throw new TypeError('Camera time must be finite.');
      if (timeSeconds >= last.time) return pose(last.position, last.orientation, last.lens);
      let start = 0, end = frames.length - 1;
      while (start < end) {
        const middle = (start + end) >>> 1;
        if (frames[middle]!.time > timeSeconds) end = middle;
        else start = middle + 1;
      }
      const a = frames[Math.max(0, end - 1)]!, b = frames[end]!;
      if (timeSeconds <= a.time) return pose(a.position, a.orientation, a.lens);
      const linear = (timeSeconds - a.time) / (b.time - a.time);
      const t = path.interpolation === 'ease-in-out' ? linear * linear * (3 - 2 * linear) : linear;
      const lerp = (start: number, finish: number) => start + (finish - start) * t;
      const view: CadCameraPosition = [lerp(a.position[0], b.position[0]), lerp(a.position[1], b.position[1]), lerp(a.position[2], b.position[2])];
      return pose(view, slerp(rotations[end - 1]!, t), lerp(a.lens, b.lens));
    },
  };
}
