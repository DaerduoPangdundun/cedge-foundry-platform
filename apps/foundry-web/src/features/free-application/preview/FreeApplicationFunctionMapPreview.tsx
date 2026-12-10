import {lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {I18nProvider} from '../../../i18n/context';
import {useLocaleI18n} from '../../../i18n/useLocaleI18n';
import type {FreeApplicationFunctionMapPreview} from './freeApplicationFunctionMap';
import type {MapDrawing} from '../../map/model/tools/mapTools';
import './FreeApplicationFunctionMapPreview.css';
const MapApp=lazy(()=>import('../../map/app/MapApp').then(module=>({default:module.MapApp})));
const copies={
 'zh-CN':{loading:'正在加载原生地图',changed:'运行结果、访问权限或应用版本已变化，请关闭地图后重新计算。',routes:'路径与节点',details:'选中项明细',run:'运行编号',input:'输入版本',source:'合成方案示意 · 固定运行结果'},
 'en-US':{loading:'Loading native Map',changed:'The run, access or application publication changed. Close this map and recalculate.',routes:'Routes and nodes',details:'Selected item details',run:'Run ID',input:'Input version',source:'Synthetic plan schematic · Pinned run result'}
};
export function FreeApplicationFunctionMapPreviewView({preview}:{preview:FreeApplicationFunctionMapPreview}){
 const {i18n,ready}=useLocaleI18n(preview.locale),copy=copies[preview.locale],map=preview.presentation;
 const display=(value:string|{'zh-CN':string;'en-US':string})=>typeof value==='string'?value:value[preview.locale];
 const lifecycle=useRef<{preview:FreeApplicationFunctionMapPreview;generation:number}|undefined>(undefined);
 const [active,setActive]=useState(true),[selected,setSelected]=useState<string|null>(preview.selectedFeatureId??map.features.find(f=>f.geometry.type==='LineString')?.id??null);
 useEffect(()=>{let disposed=false,busy=false;const controller=new AbortController();
  const generation=(lifecycle.current?.generation??0)+1;lifecycle.current={preview,generation};
  const check=async()=>{if(disposed||busy)return;busy=true;try{await preview.revalidate(controller.signal);}catch{if(!disposed){setActive(false);preview.dispose();}}finally{busy=false;}};
  const foreground=()=>{if(document.visibilityState==='visible')void check();};
  const interval=setInterval(foreground,30000);document.addEventListener('visibilitychange',foreground);
  return()=>{disposed=true;controller.abort();clearInterval(interval);document.removeEventListener('visibilitychange',foreground);
   // StrictMode replays effects on the same preview; only a real removal releases it.
   queueMicrotask(()=>{if(lifecycle.current?.preview!==preview||lifecycle.current.generation===generation)preview.dispose();});};
 },[preview]);
 const feature=map.features.find(f=>f.id===selected),ordered=useMemo(()=>[...map.features].sort((a,b)=>Number(b.geometry.type==='LineString')-Number(a.geometry.type==='LineString')),[map.features]);
 const selection=feature?JSON.stringify({type:'Feature',geometry:feature.geometry,properties:{}}):'';
 const onMapSelection=useCallback((drawing:MapDrawing|null)=>{if(!drawing)return;const match=/^workshop-input-(\d+)$/.exec(drawing.id),feature=match?map.features[Number(match[1])-1]:undefined;if(feature)setSelected(feature.id);},[map.features]);
 if(!active)return <div role="alert" className="function-map-expired">{copy.changed}</div>;
 return <I18nProvider value={i18n}><div className="function-map-preview" lang={preview.locale}>
  <div className="function-map-preview__summary"><strong>{copy.source}</strong><p>{map.boundary[preview.locale]}</p><div>{map.summary.map((field,index)=><span key={index}>{field.label[preview.locale]} <b>{display(field.value)}</b></span>)}</div></div>
  <div className="function-map-preview__grid"><div className="function-map-preview__map">
   {ready?<Suspense fallback={<p role="status">{copy.loading}</p>}><MapApp embedded preferredProjectId={preview.projectId} resourceBinding={{projectId:preview.projectId}} availableActionIds={[]}
    embeddedOptions={{showBaseLayerPicker:true,showHistogram:false,showLegendPanel:false,showLayersPanel:false,showTimelinePanel:false,enableClipboardExport:false,saving:{enabled:false}}}
    drawingShapesInput={preview.footprintJson} selectedDrawingInput={selection} selectedDrawingIdInput={feature?`workshop-input-${map.features.indexOf(feature)+1}`:null} onSelectedDrawingChange={onMapSelection} viewportBoundsInput={preview.bounds}/></Suspense>:<p role="status">{copy.loading}</p>}
  </div><aside className="function-map-preview__list"><h3>{copy.routes}</h3><div className="function-map-preview__features">{ordered.map(item=><button key={item.id} aria-pressed={selected===item.id} onClick={()=>setSelected(selected===item.id?null:item.id)}>{item.label[preview.locale]}</button>)}</div>
   {feature&&<section aria-label={copy.details}><h3>{feature.label[preview.locale]}</h3><dl>{feature.details.map((field,index)=><div key={index}><dt>{field.label[preview.locale]}</dt><dd>{display(field.value)}</dd></div>)}</dl></section>}
  </aside></div><footer><span>{copy.run}: {preview.resultId}</span><span>{copy.input}: {preview.inputVersion}</span></footer>
 </div></I18nProvider>;
}
