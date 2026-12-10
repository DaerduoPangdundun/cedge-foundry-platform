import {lazy,Suspense,useEffect,useMemo,useState} from "react";
import {useI18n} from "../../../i18n/context";
import type {FreeApplicationMapPreview,DrawingGeoreferenceMapPreview} from "../drawing/freeApplicationDrawingGeoreference";
import {freeApplicationMapCopy} from "./freeApplicationMapCopy";
import "./FreeApplicationMapPreview.css";
const MapApp=lazy(()=>import("../../map/app/MapApp").then(module=>({default:module.MapApp})));
const FunctionMapPreview=lazy(()=>import('./FreeApplicationFunctionMapPreview').then(module=>({default:module.FreeApplicationFunctionMapPreviewView})));

/** An optional presentation of the same Map app, with temporary authorized images and saving disabled. */
export function FreeApplicationMapPreviewView({preview}:{preview:FreeApplicationMapPreview}){
  return preview.kind==='function_map_presentation'?<Suspense fallback={null}><FunctionMapPreview preview={preview}/></Suspense>:<DrawingMapPreview preview={preview}/>;
}
function DrawingMapPreview({preview}:{preview:DrawingGeoreferenceMapPreview}){
  const i18n=useI18n(),copy=freeApplicationMapCopy(i18n.locale),[active,setActive]=useState(true),[opacity,setOpacity]=useState(0.7);
  useEffect(()=>{
    let disposed=false,busy=false;const controller=new AbortController();setActive(true);
    const check=async()=>{if(disposed||busy)return;busy=true;try{await preview.revalidate(controller.signal);}catch{if(!disposed){setActive(false);preview.dispose();}}finally{busy=false;}};
    const foreground=()=>{if(document.visibilityState==="visible")void check();};
    const interval=setInterval(()=>{if(document.visibilityState==="visible")void check();},30_000);document.addEventListener("visibilitychange",foreground);
    return()=>{disposed=true;controller.abort();clearInterval(interval);document.removeEventListener("visibilitychange",foreground);preview.dispose();};
  },[preview]);
  const images=useMemo(()=>preview.image?[{...preview.image,opacity}]:[],[preview,opacity]);
  const number=useMemo(()=>new Intl.NumberFormat(i18n.locale,{maximumSignificantDigits:6}),[i18n.locale]);
  if(!active)return <div className="free-application-map-preview__expired" role="alert">{copy.changed}</div>;
  return <div className="free-application-map-preview">
    <div className="free-application-map-preview__summary">
      <strong>{preview.title}</strong><span>{copy.anchors}: {preview.residuals.anchorCount} · {copy.residual}: RMS {number.format(preview.residuals.rms)} {preview.residuals.unit} · {copy.maximum}: {number.format(preview.residuals.max)} {preview.residuals.unit}</span>
      {preview.image&&<label>{copy.opacity}<input type="range" min="0" max="1" step="0.05" value={opacity} onChange={event=>setOpacity(Number(event.target.value))}/></label>}
      <span>{copy.boundary}</span>
    </div>
    <div className="free-application-map-preview__map"><Suspense fallback={<div role="status">{copy.loading}</div>}>
      <MapApp embedded preferredProjectId={preview.projectId} resourceBinding={{projectId:preview.projectId}} availableActionIds={[]}
        embeddedOptions={{showBaseLayerPicker:true,showHistogram:false,showLegendPanel:false,showLayersPanel:false,showTimelinePanel:false,enableClipboardExport:false,saving:{enabled:false}}}
        presentationImages={images} drawingShapesInput={preview.footprintJson} viewportBoundsInput={preview.bounds}/>
    </Suspense></div>
  </div>;
}
