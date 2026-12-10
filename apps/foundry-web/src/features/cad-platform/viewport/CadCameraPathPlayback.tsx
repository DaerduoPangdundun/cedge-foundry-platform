import "../../../styles/vendor/blueprint-slider.scss";
import {Button, Slider} from '@blueprintjs/core';
import {useEffect, useMemo, useState} from 'react';
import {compileCadCameraPath, type CadCameraPath} from '#shared/cad-camera-path';
import {cadCameraMotionTime, type CadViewportCameraMotion} from './cadViewportCameraMotion';
import './CadCameraPathPlayback.css';

export function cadCameraPathCopy(locale: string) {
  return locale.startsWith('zh') ? {
    path: '镜头路线', capture: '记录当前视图', keyframe: '关键帧',
    play: '播放路线', pause: '暂停', exit: '退出相机预览', preview: '相机预览', time: '时间 (秒)',
    remove: '删除关键帧', mismatch: '请使用与第一个关键帧相同的投影方式。',
    waiting: '3D 视图就绪后可记录关键帧。', interpolation: '运动节奏', linear: '匀速', ease: '缓入缓出',
  } : {
    path: 'Camera path', capture: 'Capture current view', keyframe: 'Keyframe',
    play: 'Play path', pause: 'Pause', exit: 'Exit camera preview', preview: 'Camera preview', time: 'Time (s)',
    remove: 'Remove keyframe', mismatch: 'Use the projection of the first keyframe.',
    waiting: 'Wait for the 3D view before capturing keyframes.', interpolation: 'Motion', linear: 'Linear', ease: 'Ease in and out',
  };
}

export function useCadCameraPathPlayback(path: CadCameraPath | null | undefined, owner: string) {
  const route = useMemo(() => path ? compileCadCameraPath(path) : null, [path]);
  const [current, setCurrent] = useState<{owner: string; motion: CadViewportCameraMotion} | null>(null);
  const motion = current?.owner === owner && current.motion.route === route ? current.motion : undefined;
  useEffect(() => {setCurrent(null);}, [owner, route]);
  const start = (offsetSeconds: number, startedAt: number | null) => {
    if (route) setCurrent({owner, motion: {route, offsetSeconds, startedAt}});
  };
  return {
    motion,
    play: () => start(0, performance.now()),
    seek: (time: number) => start(time, null),
    toggle: () => {
      if (!motion) return;
      const time = cadCameraMotionTime(motion), ended = time >= motion.route.durationSeconds;
      if (motion.startedAt !== null && !ended) start(time, null);
      else start(ended ? 0 : time, performance.now());
    },
    exit: () => setCurrent(null),
  };
}

export type CadCameraPathPlayback = ReturnType<typeof useCadCameraPathPlayback>;

function CadCameraPathTransport({motion, playback, copy}: {
  motion: CadViewportCameraMotion;
  playback: CadCameraPathPlayback;
  copy: ReturnType<typeof cadCameraPathCopy>;
}) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    setNow(performance.now());
    if (motion.startedAt === null) return;
    const timer = window.setInterval(() => {
      const time = performance.now();
      setNow(time);
      if (cadCameraMotionTime(motion, time) >= motion.route.durationSeconds) window.clearInterval(timer);
    }, 50);
    return () => window.clearInterval(timer);
  }, [motion]);
  const time = cadCameraMotionTime(motion, now), duration = motion.route.durationSeconds;
  const playing = motion.startedAt !== null && time < duration;
  return <div className="cad-camera-path-transport">
    <Button small icon={playing ? 'pause' : 'play'} aria-label={playing ? copy.pause : copy.play}
      title={playing ? copy.pause : copy.play} onClick={playback.toggle}/>
    <span className="cad-camera-path-slider">
      <Slider min={0} max={duration} stepSize={Math.min(.01, duration / 10)} value={time}
        labelRenderer={false} onChange={playback.seek} aria-label={copy.time}/>
    </span>
    <output>{time.toFixed(2)} / {duration.toFixed(2)} s</output>
  </div>;
}

export function CadSceneCameraPreview({locale, playback, onExit}: {
  locale: string; playback: CadCameraPathPlayback; onExit: () => void;
}) {
  const copy = cadCameraPathCopy(locale);
  const motion = playback.motion;
  return <div className="cad-scene-preview" role="region" aria-label={copy.preview}>
    <Button small autoFocus icon="arrow-left" text={copy.exit} onClick={onExit}/>
    {motion && motion.route.durationSeconds > 0 ? <CadCameraPathTransport motion={motion} playback={playback} copy={copy}/> : null}
  </div>;
}
