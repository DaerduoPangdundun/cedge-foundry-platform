import {Button, Callout, Checkbox, Dialog, DialogBody, DialogFooter, HTMLSelect, InputGroup, ProgressBar} from '@blueprintjs/core';
import {useEffect, useRef, useState} from 'react';
import {Color} from 'three';
import {cadPathTraceFilmPixels} from '../lighting/cadPathTraceFilm';
import {cadPathTraceLimits, type CadPathTraceOptions, type CadPathTraceReply, type CadPathTraceRequest, type CadPathTraceScene} from '../lighting/cadPathTraceTypes';
import {downloadCadFile} from '../modeling/cadModelDownload';
import {SceneNumber} from './CadSceneFields';
import "../../../styles/vendor/blueprint-deferred-forms.scss";
import './CadPathTraceDialog.css';

type RenderStatus = 'ready' | 'working' | 'done' | 'stopped' | 'failed';
type LightGroups = NonNullable<Extract<CadPathTraceReply,{kind:'frame'}>['lightGroups']>;
type LightMix = {gain:number;tint:string};
const defaultMix:LightMix={gain:1,tint:'#ffffff'};

export function CadPathTraceDialog({scene, locale, close}: {scene: CadPathTraceScene; locale: string; close: () => void}) {
  const zh = locale.startsWith('zh');
  const local = (cn: string, en: string) => zh ? cn : en;
  const canvas = useRef<HTMLCanvasElement>(null);
  const job = useRef<Worker>();
  const [status, setStatus] = useState<RenderStatus>('ready');
  const [rendered, setRendered] = useState(0);
  const [averageSamples, setAverageSamples] = useState<number>();
  const [subdivision, setSubdivision] = useState<Extract<CadPathTraceReply,{kind:'frame'}>['subdivision']>();
  const [error, setError] = useState('');
  const [camera, setCamera] = useState<CadPathTraceOptions['camera']>(scene.sceneCamera ? 'scene' : 'viewport');
  const [width, setWidth] = useState(640);
  const [samples, setSamples] = useState(48);
  const [bounces, setBounces] = useState(4);
  const [denoise, setDenoise] = useState(true);
  const [adaptive, setAdaptive] = useState(false);
  const [groupPasses, setGroupPasses] = useState(false);
  const [lightGroups, setLightGroups] = useState<LightGroups>();
  const [mix, setMix] = useState<ReadonlyMap<string,LightMix>>(new Map());
  const hasGroups=scene.lighting.lights.some(light=>light.enabled&&light.group);
  const height = Math.min(cadPathTraceLimits.width, Math.max(1, Math.round(width / scene.aspect)));
  const rendering = status === 'working';

  useEffect(() => () => job.current?.terminate(), []);

  function retire() {
    job.current?.terminate();
    job.current = undefined;
  }
  function fail(reason: Extract<CadPathTraceReply, {kind: 'failed'}>['reason']) {
    retire();
    const messages = {
      limit: local('场景或输出尺寸超出渲染内存上限。', 'The scene or image size exceeds the render memory limit.'),
      asset: local('无法读取场景贴图或 HDR 环境。', 'A material texture or the HDR environment could not be loaded.'),
      scene: local('场景数据无法渲染。', 'This scene could not be rendered.'),
      engine: local('路径追踪引擎未能完成渲染。', 'The path tracer could not finish this render.'),
      displacementPreparing: local('置换网格正在生成。','The displaced mesh is being prepared.'),
      displacementFailed: local('置换网格未能生成。','The displaced mesh could not be built.'),
    };
    setError(messages[reason]);
    setStatus('failed');
  }
  function start() {
    retire();
    setError('');
    setRendered(0);
    setAverageSamples(undefined);
    setLightGroups(undefined);
    setMix(new Map());
    setSubdivision(undefined);
    setStatus('working');
    const target = canvas.current;
    if (!target) { fail('engine'); return; }
    target.width = width;
    target.height = height;
    const context = target.getContext('2d', {alpha:false,willReadFrequently:true});
    if (!context) { fail('engine'); return; }
    try {
      const worker = new Worker(new URL('../lighting/cadPathTrace.worker.ts', import.meta.url), {type: 'module'});
      job.current = worker;
      worker.onmessage = ({data}: MessageEvent<CadPathTraceReply>) => {
        if (job.current !== worker) return;
        if (data.kind === 'failed') {fail(data.reason); return;}
        context.putImageData(new ImageData(data.pixels, data.width, data.height), 0, 0);
        setRendered(data.samples);
        setAverageSamples(data.averageSamples);
        setSubdivision(data.subdivision);
        if(data.lightGroups)setLightGroups(data.lightGroups);
        if (data.done || data.samples === samples) {retire(); setStatus('done');}
      };
      worker.onerror = worker.onmessageerror = () => {if (job.current === worker) fail('engine');};
      const request: CadPathTraceRequest = {scene, options: {width, height, samples, bounces, camera, denoise, adaptive, lightGroupPasses:groupPasses}};
      worker.postMessage(request);
    } catch { fail('engine'); }
  }
  function save() {
    if (rendered) canvas.current?.toBlob(blob => {if (blob) downloadCadFile('cad-render.png', blob);}, 'image/png');
  }
  function applyLightMix(next:ReadonlyMap<string,LightMix>) {
    if(!lightGroups||!canvas.current)return;
    const target=canvas.current,context=target.getContext('2d');
    if(!context)return;
    const film=lightGroups.ungrouped.slice();
    const color=new Color();
    for(const {name,film:source} of lightGroups.groups){
      const settings=next.get(name)??defaultMix;
      color.set(settings.tint).multiplyScalar(settings.gain);
      for(let index=0;index<film.length;index+=3){
        film[index]+=source[index]*color.r;
        film[index+1]+=source[index+1]*color.g;
        film[index+2]+=source[index+2]*color.b;
      }
    }
    setMix(next);
    const pixels=cadPathTraceFilmPixels(film,lightGroups.scale,scene.lighting.colorManagement);
    context.putImageData(new ImageData(pixels,target.width,target.height),0,0);
  }
  const progress = rendered / samples;
  const statusText = status === 'working' && !rendered ? local('准备场景并计算首轮采样…', 'Preparing the scene and tracing the first sample…')
    : rendering ? local(`${rendered} / ${samples} 次采样`, `${rendered} of ${samples} samples`)
    : status === 'done' ? averageSamples === undefined ? local(`${rendered} 次采样完成`, `${rendered} samples complete`)
      : local(`渲染完成，平均每像素 ${averageSamples.toFixed(1)} 次采样`, `Render complete · ${averageSamples.toFixed(1)} samples per pixel on average`)
    : status === 'stopped' ? local('已停止渲染', 'Render stopped') : '';

  return <Dialog isOpen className="cad-path-trace-dialog bp6-dark" title={local('路径追踪渲染', 'Path-traced render')} icon="media" onClose={close}>
    <DialogBody className="cad-path-trace-body">
      <div className="cad-path-trace-controls">
        <label className="cad-scene-field"><span>{local('渲染相机', 'Render camera')}</span>
          <HTMLSelect fill aria-label={local('渲染相机', 'Render camera')} value={camera} disabled={rendering}
            options={[{value: 'viewport', label: local('当前视图', 'Current view')},
              ...(scene.sceneCamera ? [{value: 'scene', label: local('场景相机', 'Scene camera')}] : [])]}
            onChange={event => setCamera(event.currentTarget.value as typeof camera)}/>
        </label>
        <SceneNumber label={local('图像宽度 (px)', 'Image width (px)')} value={width} limits={[64, 1920]}
          disabled={rendering} onChange={value => setWidth(Math.round(value))}/>
        <SceneNumber label={adaptive ? local('每像素最大采样数', 'Maximum samples per pixel') : local('每像素采样数', 'Samples per pixel')}
          value={samples} limits={[1, cadPathTraceLimits.samples]}
          disabled={rendering} onChange={value => setSamples(Math.round(value))}/>
        <SceneNumber label={local('光线反弹次数', 'Light bounces')} value={bounces} limits={[0, cadPathTraceLimits.bounces]}
          disabled={rendering} onChange={value => setBounces(Math.round(value))}/>
      </div>
      <Checkbox className="cad-path-trace-denoise" label={local('自适应采样', 'Adaptive sampling')} checked={adaptive} disabled={rendering}
        onChange={event => setAdaptive(event.currentTarget.checked)}/>
      <Checkbox className="cad-path-trace-denoise" label={local('降噪', 'Denoise')} checked={denoise} disabled={rendering}
        onChange={event => setDenoise(event.currentTarget.checked)}/>
      {hasGroups&&<Checkbox className="cad-path-trace-denoise" label={local('灯光组通道','Light group passes')} checked={groupPasses}
        disabled={rendering} onChange={event=>setGroupPasses(event.currentTarget.checked)}/>}
      {error && <Callout role="alert" intent="danger" className="cad-model-error">{error}</Callout>}
      <div className="cad-path-trace-image" data-samples={rendered}>
        <canvas ref={canvas} hidden={!rendered} aria-label={local('渲染结果', 'Rendered image')}/>
        {!rendered && status === 'ready' ? <span>{width} × {height}</span> : null}
      </div>
      {lightGroups&&<div className="cad-render-light-groups" aria-label={local('灯光组调光','Light group mixer')}>
        {lightGroups.groups.map(({name})=>{
          const value=mix.get(name)??defaultMix;
          const update=(next:LightMix)=>applyLightMix(new Map(mix).set(name,next));
          return <div className="cad-render-light-group" key={name}>
            <SceneNumber label={local(`${name} 强度倍率`,`${name} intensity multiplier`)} value={value.gain} limits={[0,4]}
              onChange={gain=>update({...value,gain})} disabled={rendering}/>
            <label className="cad-scene-field"><span>{local('色调','Tint')}</span>
              <InputGroup small type="color" aria-label={local(`${name} 色调`,`${name} tint`)} value={value.tint}
                onChange={event=>update({...value,tint:event.currentTarget.value})}/>
            </label>
          </div>;
        })}
        <Button small minimal icon="reset" text={local('重置灯光组','Reset light groups')} disabled={!mix.size} onClick={()=>applyLightMix(new Map())}/>
      </div>}
      {rendering && <ProgressBar intent="primary" value={progress || undefined} stripes={!rendered} animate={!rendered}/>}
      {statusText ? <div className="cad-path-trace-status" role="status">{statusText}</div> : null}
      {subdivision&&<div className="cad-path-trace-status" data-rendered-triangles={subdivision.faces}>
        {local(`自适应细分后共 ${subdivision.faces.toLocaleString(locale)} 个三角面`,
          `${subdivision.faces.toLocaleString(locale)} triangles after adaptive subdivision`)}
        {subdivision.reduced&&local('（已按渲染容量降低细分）',' (reduced to fit the render mesh limit)')}
      </div>}
    </DialogBody>
    <DialogFooter actions={<>
      <Button text={local('保存 PNG', 'Save PNG')} icon="download" disabled={!rendered || rendering} onClick={save}/>
      {rendering ? <Button text={local('停止渲染', 'Stop render')} icon="stop" onClick={() => {retire(); setStatus('stopped');}}/>
        : <Button text={local('渲染', 'Render')} intent="primary" icon="play" onClick={start}/>}
    </>}/>
  </Dialog>;
}
