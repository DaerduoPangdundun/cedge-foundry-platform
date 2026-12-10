import {useEffect, useRef, useState, type PointerEvent} from 'react';
import type {CadMaterialChannelsOf, CadMaterialImage, CadMaterialSurface} from './cadMaterialLibrary';
import type {CadMaterialPreviewReply, CadMaterialPreviewRequest} from './cadMaterialPreviewProtocol';
import type {CadShaderProgram} from './cadShaderProgram';

const size = 192;
type PreviewInput = CadMaterialPreviewRequest & Required<Pick<CadMaterialPreviewRequest,'images'|'graphImages'>>;
const noGraphImages: readonly (CadMaterialImage | undefined)[] = Object.freeze([]);

export function CadMaterialPreview({active, surface, images, graph, graphImages=noGraphImages, zh}: {
  active: boolean;
  surface: CadMaterialSurface;
  images: CadMaterialChannelsOf<CadMaterialImage>;
  graph?: CadShaderProgram;
  graphImages?: readonly (CadMaterialImage | undefined)[];
  zh: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const send = useRef<((request: PreviewInput) => void) | null>(null);
  const drag = useRef<{id: number; x: number; y: number} | null>(null);
  const [rotation, rotate] = useState({yaw: .45, pitch: -.24});
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    if (!active) return;
    setStatus('loading');
    let worker: Worker | undefined;
    let busy = false;
    let pending: PreviewInput | undefined;
    let bound: PreviewInput['images'] | undefined;
    let boundGraph: PreviewInput['graphImages'] | undefined;

    function stopWorker() {
      const previous = worker;
      worker = undefined;
      busy = false;
      bound = undefined;
      boundGraph = undefined;
      previous?.terminate();
    }

    function flush() {
      if (!pending || busy) return;
      const {images, graphImages, ...request} = pending;
      pending = undefined;
      try {
        const current = worker ?? startWorker();
        busy = true;
        const graphUnchanged=boundGraph?.length===graphImages.length&&graphImages.every((image,index)=>image===boundGraph?.[index]);
        current.postMessage({...request, ...(images===bound?{}:{images}), ...(graphUnchanged?{}:{graphImages})});
        bound = images;
        boundGraph = graphImages;
      } catch {
        stopWorker();
        setStatus('error');
      }
    }

    function startWorker() {
      const current = new Worker(new URL('./cadMaterialPreview.worker.ts', import.meta.url), {type: 'module'});
      worker = current;
      setStatus('loading');
      current.onmessage = ({data}: MessageEvent<CadMaterialPreviewReply>) => {
        if (worker !== current) return;
        busy = false;
        if ('error' in data) {
          bound = undefined;
          boundGraph = undefined;
          setStatus('error');
        } else {
          const context = canvas.current?.getContext('2d');
          if (context) {
            context.putImageData(new ImageData(data.rgba, data.size, data.size), 0, 0);
            setStatus('ready');
          } else setStatus('error');
        }
        flush();
      };
      const workerFailed = () => {
        if (worker !== current) return;
        stopWorker();
        setStatus('error');
        flush();
      };
      current.onerror = workerFailed;
      current.onmessageerror = workerFailed;
      return current;
    }

    send.current = request => {pending = request; flush();};
    return () => {
      send.current = null;
      drag.current = null;
      stopWorker();
    };
  }, [active]);

  useEffect(() => {
    if (active) send.current?.({surface, images, graph, graphImages, size, ...rotation});
  }, [active, surface, images, graph, graphImages, rotation]);

  function orbit(dx: number, dy: number) {
    rotate(previous => ({yaw: (previous.yaw + dx) % (2 * Math.PI), pitch: Math.min(1.45, Math.max(-1.45, previous.pitch + dy))}));
  }
  function move(event: PointerEvent<HTMLCanvasElement>) {
    const previous = drag.current;
    if (!previous || previous.id !== event.pointerId) return;
    orbit((event.clientX - previous.x) * .014, (event.clientY - previous.y) * .014);
    drag.current = {id: event.pointerId, x: event.clientX, y: event.clientY};
  }

  return <div className="cad-material-preview" data-preview-state={status}>
    <canvas width={size} height={size} ref={canvas} tabIndex={0} aria-label={zh ? '可旋转的材质球预览' : 'Rotatable material preview'}
      onPointerDown={event => {
        if (event.button !== 0 || drag.current) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {id: event.pointerId, x: event.clientX, y: event.clientY};
      }} onPointerMove={move} onLostPointerCapture={() => {drag.current = null;}}
      onDoubleClick={() => rotate({yaw: .45, pitch: -.24})}
      onKeyDown={event => {
        const delta = {ArrowLeft: [-.15, 0], ArrowRight: [.15, 0], ArrowUp: [0, -.15], ArrowDown: [0, .15]}[event.key];
        if (!delta) return;
        event.preventDefault();
        event.stopPropagation();
        orbit(delta[0], delta[1]);
      }} />
    {status !== 'ready' && <span role={status === 'error' ? 'alert' : 'status'}>
      {status === 'loading' ? (zh ? '正在渲染材质球…' : 'Rendering material…') : (zh ? '材质球预览加载失败' : 'Material preview failed to load')}
    </span>}
  </div>;
}
