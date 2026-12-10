import type {compileCadCameraPath} from '#shared/cad-camera-path';

export type CadViewportCameraMotion = {
  route: ReturnType<typeof compileCadCameraPath>;
  offsetSeconds: number;
  startedAt: number | null;
};

export function cadCameraMotionTime(motion: CadViewportCameraMotion, now = performance.now()) {
  const elapsed = motion.startedAt === null ? 0 : Math.max(0, now - motion.startedAt) / 1000;
  return Math.min(motion.route.durationSeconds, motion.offsetSeconds + elapsed);
}
