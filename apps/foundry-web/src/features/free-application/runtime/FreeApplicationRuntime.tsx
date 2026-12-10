import type {FreeApplicationPublicAccess} from "../bridge/freeApplicationClient";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { PlatformApplicationLaunchResponse } from "#shared/applications";
import { useI18n } from "../../../i18n/context";
import { FreeApplicationFrame } from "../bridge/FreeApplicationFrame";
import type { CadPreviewArtifact } from "../../agent-studio/editor/AgentRunToolResultModel";
import type { CadEvidencePreview, CadPreviewPresentation } from "../../agent-studio/editor/CadAnnotationGeometry";
import { freeApplicationViewportPlacement, type FreeApplicationFrameBounds, type FreeApplicationPreviewViewport,
  type FreeApplicationViewportPlacement, type FreeApplicationViewportRect } from "../preview/freeApplicationPreviewViewport";
import type { FreeApplicationPendingTextDownload } from "../downloads/freeApplicationTextDownload";
import type {FreeApplicationMapPreview} from "../drawing/freeApplicationDrawingGeoreference";
import type {FreeApplicationDrawingUnitsSource} from "../drawing/freeApplicationDrawingUnits";
import "../preview/FreeApplicationPreview.css";
import "../downloads/FreeApplicationTextDownload.css";

const CadPreview = lazy(() => import("../../agent-studio/editor/AgentRunCadPreview").then(module => ({ default: module.AgentRunCadPreview })));
const MapPreview=lazy(()=>import("../preview/FreeApplicationMapPreview").then(module=>({default:module.FreeApplicationMapPreviewView})));
const DrawingUnitsDialog=lazy(()=>import("../drawing/FreeApplicationDrawingUnitsDialog").then(module=>({default:module.FreeApplicationDrawingUnitsDialog})));
type Preview = {kind:"drawing";artifact: CadPreviewArtifact | CadEvidencePreview; focusHandle?: string; presentation?: CadPreviewPresentation}
  | {kind:"map";artifact:FreeApplicationMapPreview};
type InlinePreview = Preview & { id: string; rect: FreeApplicationViewportRect | null };

/** The isolated app owns business layout; optional host previews share its bounded placement. */
export function FreeApplicationRuntime({ launch, html, publicAccess, onApplicationShareControl, onApplicationShareOpen }: { launch: PlatformApplicationLaunchResponse; html: string;publicAccess?:FreeApplicationPublicAccess; onApplicationShareControl?: (inline: boolean) => void; onApplicationShareOpen?: () => void }) {
  const i18n = useI18n();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [inline, setInline] = useState<InlinePreview | null>(null);
  const [download, setDownload] = useState<FreeApplicationPendingTextDownload | null>(null);
  const [drawingUnits,setDrawingUnits]=useState<FreeApplicationDrawingUnitsSource|null>(null),[unitsChanged,setUnitsChanged]=useState<{sourceSha256:string;revision:string;sequence:number}|null>(null);
  const openDrawingUnits=useCallback((source:FreeApplicationDrawingUnitsSource)=>setDrawingUnits(source),[]);
  const [bounds, setBounds] = useState<FreeApplicationFrameBounds>({ width: 0, height: 0, visible: true });
  const [sourceDetailsTarget,setSourceDetailsTarget]=useState<HTMLDivElement|null>(null);
  const lastPlacement = useRef<FreeApplicationViewportPlacement | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const reset = useCallback(() => { setPreview(null); setInline(null); setDownload(null); setDrawingUnits(null);setUnitsChanged(null); lastPlacement.current = null; }, []);
  const showPreview = useCallback((artifact: CadPreviewArtifact | CadEvidencePreview, focusHandle?: string, viewport?: FreeApplicationPreviewViewport, presentation?: CadPreviewPresentation) => {
    if (viewport) {
      setPreview(null);
      setInline({kind:"drawing", artifact, focusHandle, presentation, id: viewport.id, rect: { x: viewport.x, y: viewport.y, width: viewport.width, height: viewport.height } });
    } else { setInline(null); setPreview({kind:"drawing", artifact, focusHandle, presentation }); lastPlacement.current = null; }
  }, []);
  const showMapPreview=useCallback((artifact:FreeApplicationMapPreview,viewport?:FreeApplicationPreviewViewport)=>{
    if(viewport){setPreview(null);setInline({kind:"map",artifact,id:viewport.id,rect:{x:viewport.x,y:viewport.y,width:viewport.width,height:viewport.height}});}
    else{setInline(null);setPreview({kind:"map",artifact});lastPlacement.current=null;}
  },[]);
  const updateViewport = useCallback((id: string, rect: FreeApplicationViewportRect | null) => {
    setInline(old => old?.id === id ? { ...old, rect } : old);
  }, []);
  const clearViewport = useCallback((id: string) => {
    setInline(old => old?.id === id ? null : old); lastPlacement.current = null;
  }, []);
  const measureBounds = useCallback((next: FreeApplicationFrameBounds) => {
    setBounds(old => old.width === next.width && old.height === next.height && old.visible === next.visible ? old : next);
  }, []);
  useEffect(() => { if (preview && dialog.current && !dialog.current.open) dialog.current.showModal(); }, [preview]);
  const placement = freeApplicationViewportPlacement(inline?.rect ?? null, bounds);
  if (placement) lastPlacement.current = placement;
  const display = placement ?? lastPlacement.current;
  return <div className="free-application-runtime">
    <FreeApplicationFrame key={`${launch.artifact.sha256}:${i18n.locale}`} launch={launch} html={html} publicAccess={publicAccess} locale={i18n.locale}
      onPreview={showPreview} onMapPreview={showMapPreview} onViewportUpdate={updateViewport} onViewportClear={clearViewport}
      onTextDownloadChange={setDownload} onApplicationShareControl={publicAccess ? undefined : onApplicationShareControl} onApplicationShareOpen={publicAccess ? undefined : onApplicationShareOpen}
      onDrawingUnits={publicAccess?undefined:openDrawingUnits} unitsChanged={unitsChanged}
      onFrameBounds={measureBounds} onFrameReset={reset} />
    {drawingUnits&&!publicAccess?<Suspense fallback={<p className="free-loading" role="status">{i18n.t("freeApplication.loading")}</p>}>
      <DrawingUnitsDialog source={drawingUnits} onClose={()=>setDrawingUnits(null)} onChanged={(sourceSha256,revision)=>setUnitsChanged(previous=>({sourceSha256,revision,sequence:(previous?.sequence??0)+1}))}/>
    </Suspense>:null}
    {download ? <div className="free-application-text-download" role="status">
      <span className="free-application-text-download__name" title={download.fileName}>{download.fileName}</span>
      <a href={download.url} download={download.fileName} rel="noopener">{i18n.t("resourceManagement.download")}</a>
      <button type="button" aria-label={i18n.t("common.close")} onClick={download.dismiss}>×</button>
    </div> : null}
    {inline && display ? <div className="free-cad-inline" data-viewport-id={inline.id} data-preview-kind={inline.kind} aria-hidden={!placement}
      style={{ left: display.clip.x, top: display.clip.y, width: display.clip.width, height: display.clip.height,
        visibility: placement ? "visible" : "hidden", pointerEvents: placement ? "auto" : "none" }}>
      <div className="free-cad-inline__surface" style={{ left: display.content.x, top: display.content.y,
        width: display.content.width, height: display.content.height }}>
        <Suspense fallback={<p className="free-loading">{i18n.t("freeApplication.loading")}</p>}>
          {inline.kind==="map"?<MapPreview key={`map:${inline.artifact.resultId}:${inline.artifact.resultSha256}`} preview={inline.artifact}/>
            :<CadPreview key={inline.id} preview={inline.artifact} focusHandle={inline.focusHandle} presentation={inline.presentation} sourceDetailsTarget={sourceDetailsTarget} embedded />}
        </Suspense>
      </div>
    </div> : null}
    <div ref={setSourceDetailsTarget} className="free-application-source-details" hidden={!placement||inline?.kind!=="drawing"}/>
    {preview ? <dialog ref={dialog} className="free-cad-dialog" aria-label={preview.kind==="map"?preview.artifact.title:i18n.t("freeApplication.originalDrawing")} onCancel={() => setPreview(null)}>
      <header><div><strong>{preview.kind==="map"?preview.artifact.title:preview.artifact.fileName}</strong>{preview.kind==="drawing"&&preview.focusHandle ? <span>{i18n.t("freeApplication.sourceHandle", { handle: preview.focusHandle })}</span> : null}</div><button autoFocus aria-label={i18n.t("freeApplication.close")} onClick={() => setPreview(null)}>×</button></header>
      <Suspense fallback={<p className="free-loading">{i18n.t("freeApplication.loading")}</p>}>{preview.kind==="map"?<MapPreview preview={preview.artifact}/>:<CadPreview preview={preview.artifact} focusHandle={preview.focusHandle} presentation={preview.presentation} embedded />}</Suspense>
    </dialog> : null}
  </div>;
}
