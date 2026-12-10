import {Button, Spinner} from '@blueprintjs/core';
import {lazy, Suspense, useLayoutEffect, useMemo, useState} from 'react';
import {
  cadDefaultSceneSettings, cadSceneLimits, readCadViewportSceneSettings,
  type CadViewportSceneSettings,
} from '../viewport/cadViewportSceneSettings';
import {CadBlenderPropertyPanel} from './CadBlenderProperties';
import {SceneNumber, ScenePosition} from './CadSceneFields';
import {CadSceneLightingPanel, type CadSceneLightingEditor} from './CadSceneLightingPanel';
import {CadPathTraceError, type CadPathTraceScene} from '../lighting/cadPathTraceTypes';

const CadPathTraceDialog = lazy(() => import('./CadPathTraceDialog').then(module => ({default: module.CadPathTraceDialog})));

export function cadSceneCopy(locale: string) {
  return locale.startsWith('zh') ? {
    scene: '场景', lights: '灯光', ambient: '环境光', key: '主光', fill: '补光',
    point: '点光源', addPoint: '添加点光源', removePoint: '删除点光源', intensity: '点光强度',
    camera: '相机', capture: '相机对齐到当前视图', preview: '相机预览', exit: '退出相机预览',
    perspective: '透视', orthographic: '正交', fov: '视场角 (°)', frameHeight: '取景高度 (m)',
    waiting: '3D 视图就绪后可设置相机。',
  } : {
    scene: 'Scene', lights: 'Lighting', ambient: 'Ambient light', key: 'Key light', fill: 'Fill light',
    point: 'Point light', addPoint: 'Add point light', removePoint: 'Remove point light', intensity: 'Point light intensity',
    camera: 'Camera', capture: 'Align camera to view', preview: 'Camera preview', exit: 'Exit camera preview',
    perspective: 'Perspective', orthographic: 'Orthographic', fov: 'Field of view (°)', frameHeight: 'Frame height (m)',
    waiting: 'You can set the camera once the 3D view is ready.',
  };
}

function loadSettings(key: string): CadViewportSceneSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    return readCadViewportSceneSettings(saved);
  } catch {
    return cadDefaultSceneSettings;
  }
}

export function useCadSceneSettings(projectId: string) {
  const key = `foundry:cad:scene-view:v1:${projectId}`;
  const [state, setState] = useState(() => ({key, settings: loadSettings(key)}));
  const settings = useMemo(() => state.key === key ? state.settings : loadSettings(key), [key, state]);
  useLayoutEffect(() => {
    if (state.key !== key) return;
    try { localStorage.setItem(key, JSON.stringify({...state.settings,shadingVersion:2})); } catch { /* The scene remains usable in memory. */ }
  }, [key, state]);
  return {
    settings,
    change: (update: Partial<CadViewportSceneSettings>) => setState(previous => ({
      key,
      settings: {...(previous.key === key ? previous.settings : settings), ...update},
    })),
  };
}

export function CadSceneProperties({copy, locale, settings, lightingEditor, canCapture, preview, captureFailed, change, onCapture, onPreview, renderScene}: {
  copy: ReturnType<typeof cadSceneCopy>; settings: CadViewportSceneSettings;
  locale: string; lightingEditor: CadSceneLightingEditor; canCapture: boolean; preview: boolean; captureFailed: boolean;
  change: (update: Partial<CadViewportSceneSettings>) => void; onCapture: () => void; onPreview: () => void;
  renderScene?: () => CadPathTraceScene | undefined;
}) {
  const {camera} = settings;
  const zh = locale.startsWith('zh');
  const [renderInput, setRenderInput] = useState<CadPathTraceScene>();
  const [renderError, setRenderError] = useState('');
  function openRender() {
    setRenderError('');
    try {
      const scene = renderScene?.();
      if (scene) setRenderInput(scene);
      else setRenderError(zh ? '等 3D 视图就绪后，确认有可见实体再渲染。' : 'Wait for the 3D view, then make sure a solid is visible.');
    } catch (error) {
      const reason=error instanceof CadPathTraceError?error.reason:undefined;
      setRenderError(reason==='limit'?(zh?'可见网格超出渲染上限。':'The visible mesh exceeds the render limit.'):
        reason==='displacementPreparing'?(zh?'置换网格正在生成，完成后可出图。':'The displaced mesh is being prepared.'):
        reason==='displacementFailed'?(zh?'置换网格未能生成。':'The displaced mesh could not be built.'):
        zh?'无法读取当前场景。':'The visible scene could not be captured.');
    }
  }
  return <>
    <CadSceneLightingPanel locale={locale} editor={lightingEditor}/>
    <CadBlenderPropertyPanel title={copy.camera} icon="camera"
      summary={camera ? copy[camera.projection] : undefined}>
      <div className="cad-scene-section">
        <div className="cad-scene-buttons">
          <Button small icon="camera" text={copy.capture} disabled={!canCapture || preview} onClick={onCapture}/>
          <Button small icon="eye-open" text={preview ? copy.exit : copy.preview} active={preview}
            disabled={!canCapture && !preview} onClick={onPreview}/>
        </div>
        {renderScene && <div className="cad-scene-buttons">
          <Button small icon="media" text={zh ? '渲染图像' : 'Render image'} disabled={!canCapture} onClick={openRender}/>
        </div>}
        {renderError && <span role="alert">{renderError}</span>}
        {captureFailed ? <span role="status">{copy.waiting}</span> : null}
        {camera ? <>
          <ScenePosition label={copy.camera} position={camera.position} onChange={position => change({camera: {...camera, position}})}/>
          {camera.projection === 'perspective'
            ? <SceneNumber label={copy.fov} value={camera.fov} limits={cadSceneLimits.fov}
                onChange={fov => change({camera: {...camera, fov}})}/>
            : <SceneNumber label={copy.frameHeight} value={camera.frameHeight} limits={cadSceneLimits.frameHeight}
                onChange={frameHeight => change({camera: {...camera, frameHeight}})}/>}
        </> : null}
      </div>
    </CadBlenderPropertyPanel>
    {renderInput && <Suspense fallback={<Spinner size={16}/>}>
      <CadPathTraceDialog scene={renderInput} locale={locale} close={() => setRenderInput(undefined)}/>
    </Suspense>}
  </>;
}
