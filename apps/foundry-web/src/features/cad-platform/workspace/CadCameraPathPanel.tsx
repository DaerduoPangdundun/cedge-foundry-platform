import {Button, HTMLSelect, InputGroup} from '@blueprintjs/core';
import {useState} from 'react';
import {CAD_CAMERA_PATH_MAX_KEYFRAMES,CAD_CAMERA_PATH_MAX_SECONDS,cadCameraPathSchema,type CadCameraPath,type CadCameraPose} from '#shared/cad-camera-path';
import {cadCameraPathCopy,type CadCameraPathPlayback} from '../viewport/CadCameraPathPlayback';
import {CadBlenderPropertyPanel} from './CadBlenderProperties';

export function CadCameraPathPanel({locale,path,write,capture,canCapture,previewing,playback,onPreview}: {
  locale: string; path: CadCameraPath | null; write: (path: CadCameraPath | null) => void;
  capture: () => CadCameraPose | undefined; canCapture: boolean; previewing: boolean;
  playback: CadCameraPathPlayback; onPreview: () => void;
}) {
  const copy = cadCameraPathCopy(locale);
  const [captureError, setCaptureError] = useState('');
  const frames = path?.keyframes ?? [];
  const nextTime = frames.length ? Math.min(CAD_CAMERA_PATH_MAX_SECONDS, frames.at(-1)!.timeSeconds + 2) : 0;
  const canAppend = frames.length < CAD_CAMERA_PATH_MAX_KEYFRAMES && (!frames.length || nextTime > frames.at(-1)!.timeSeconds + .000999);

  function record() {
    const pose = capture();
    if (!pose) {setCaptureError(copy.waiting);return;}
    if (path && path.projection !== pose.projection) {setCaptureError(copy.mismatch);return;}
    const {projection,...camera} = pose;
    const frame = {...camera, position: [...pose.position], orientation: [...pose.orientation], timeSeconds: nextTime};
    const result = cadCameraPathSchema.safeParse({...path, projection, keyframes: [...frames, frame]});
    if (!result.success) {setCaptureError(result.error.issues[0]?.message ?? copy.waiting);return;}
    setCaptureError('');
    write(result.data);
  }

  function remove(index: number) {
    if (!path) return;
    const kept = frames.filter((_, frameIndex) => frameIndex !== index);
    if (!kept.length) {write(null);return;}
    const origin = kept[0]!.timeSeconds;
    write({...path, keyframes: kept.map(frame => ({...frame, timeSeconds: frame.timeSeconds - origin}))});
  }

  return <CadBlenderPropertyPanel title={copy.path} icon="timeline-line-chart">
    <div className="cad-scene-section">
      <div className="cad-scene-buttons">
        <Button small icon="add" text={copy.capture} disabled={!canCapture || previewing || !canAppend} onClick={record}/>
        <Button small icon="play" text={copy.play} disabled={frames.length < 2 || !canCapture || previewing}
          onClick={() => {onPreview();playback.play();}}/>
      </div>
      {captureError ? <span role="status">{captureError}</span> : null}
      {path && frames.length > 1 ? <label className="cad-scene-field"><span>{copy.interpolation}</span>
        <HTMLSelect className="bp6-small" disabled={previewing} aria-label={copy.interpolation}
          options={[{value:'linear',label:copy.linear},{value:'ease-in-out',label:copy.ease}]} value={path.interpolation ?? 'linear'}
          onChange={event => write({...path, interpolation: event.currentTarget.value === 'ease-in-out' ? 'ease-in-out' : 'linear'})}/>
      </label> : null}
      {path ? frames.map((frame,index) => {
        const label = `${copy.keyframe} ${index + 1}`;
        return <div key={index} className="cad-camera-keyframe">
          <Button small minimal icon="camera" text={label} disabled={!canCapture || previewing}
            onClick={() => {onPreview();playback.seek(frame.timeSeconds);}}/>
          <InputGroup key={frame.timeSeconds} small type="number" min={0} max={CAD_CAMERA_PATH_MAX_SECONDS} step="any"
            aria-label={`${label} ${copy.time}`} disabled={previewing || index === 0} defaultValue={String(frame.timeSeconds)}
            onKeyDown={event => {if (event.key === 'Enter') event.currentTarget.blur();}}
            onBlur={event => {
              const timeSeconds = event.currentTarget.valueAsNumber;
              const updated = cadCameraPathSchema.safeParse({...path,keyframes:frames.map((frame, i) =>
                i === index ? {...frame,timeSeconds} : frame)});
              if (updated.success) write(updated.data);
              else event.currentTarget.value = String(frame.timeSeconds);
            }}/>
          <Button small minimal icon="trash" disabled={previewing} title={copy.remove} aria-label={`${copy.remove} ${index + 1}`}
            onClick={() => remove(index)}/>
        </div>;
      }) : null}
    </div>
  </CadBlenderPropertyPanel>;
}
