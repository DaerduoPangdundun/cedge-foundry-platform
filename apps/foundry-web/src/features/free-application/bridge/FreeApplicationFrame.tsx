import type {FreeApplicationPublicAccess} from "./freeApplicationClient";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PlatformApplicationLaunchResponse } from "#shared/applications";
import { createFreeApplicationBridge, FREE_APPLICATION_CHANNEL, FREE_APPLICATION_SANDBOX } from "./freeApplicationClient";
import { serializeFreeApplicationError } from "./freeApplicationErrors";
import type { CadPreviewArtifact } from "../../agent-studio/editor/AgentRunToolResultModel";
import type { CadEvidencePreview, CadPreviewPresentation } from "../../agent-studio/editor/CadAnnotationGeometry";
import type { FreeApplicationFrameBounds, FreeApplicationPreviewViewport, FreeApplicationViewportRect } from "../preview/freeApplicationPreviewViewport";
import type { FreeApplicationPendingTextDownload } from "../downloads/freeApplicationTextDownload";
import type {FreeApplicationMapPreview} from "../drawing/freeApplicationDrawingGeoreference";
import { freeApplicationFrameUrl } from "./freeApplicationFrameUrl";
import { verifyFreeApplicationSealedDocument } from "../documents/freeApplicationSealedDocument";
import {useI18n} from "../../../i18n/context";
import type {FreeApplicationDrawingUnitsSource} from "../drawing/freeApplicationDrawingUnits";

export function FreeApplicationFrame({ launch, html, publicAccess, locale, onPreview, onMapPreview, onViewportUpdate, onViewportClear, onTextDownloadChange, onFrameBounds, onFrameReset, onApplicationShareControl, onApplicationShareOpen, onDrawingUnits, unitsChanged }: {
  launch: PlatformApplicationLaunchResponse;
  html: string;
  publicAccess?:FreeApplicationPublicAccess;
  locale: string;
  onPreview: (preview: CadPreviewArtifact | CadEvidencePreview, focusHandle?: string, viewport?: FreeApplicationPreviewViewport, presentation?: CadPreviewPresentation) => void;
  onMapPreview?: (preview:FreeApplicationMapPreview,viewport?:FreeApplicationPreviewViewport)=>void;
  onViewportUpdate?: (id: string, rect: FreeApplicationViewportRect | null) => void;
  onViewportClear?: (id: string) => void;
  onTextDownloadChange?: (download: FreeApplicationPendingTextDownload | null) => void;
  onFrameBounds?: (bounds: FreeApplicationFrameBounds) => void;
  onFrameReset?: () => void;
  onApplicationShareControl?: (inline: boolean) => void;
  onApplicationShareOpen?: () => void;
  onDrawingUnits?: (source:FreeApplicationDrawingUnitsSource) => void;
  unitsChanged?: {sourceSha256:string;revision:string;sequence:number}|null;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const loaded = useRef(false);
  const [generation, setGeneration] = useState(0);
  const [sessionId] = useState(() => crypto.randomUUID());
  const connected = useRef(false);
  const [attempt,setAttempt]=useState(0),[connectionStatus,setConnectionStatus]=useState<"loading"|"failed"|"ready">("loading");
  const i18n=useI18n();
  // Keep the existing origin/resource/path gate in both delivery modes.
  const documentUrl = publicAccess ? publicAccess.frameUrl : freeApplicationFrameUrl(launch);
  if(publicAccess&&!/^\/api\/public\/application-shares\/[a-f0-9-]{36}\/artifact$/u.test(documentUrl))throw new Error("Invalid shared application frame URL");
  const binding = JSON.stringify([documentUrl, launch.binding.applicationId, launch.binding.applicationVersion,
    launch.binding.projectId, launch.binding.resourceId, launch.artifact.sha256]);
  const [documentSeal, setDocumentSeal] = useState<{
    launch: PlatformApplicationLaunchResponse; binding: string; html: string; attempt: number; valid: boolean;
  } | null>(null);
  const currentSeal = documentSeal?.launch === launch && documentSeal.binding === binding
    && documentSeal.html === html && documentSeal.attempt === attempt;
  const deliveryReady = !import.meta.env.DEV || Boolean(currentSeal && documentSeal.valid);
  const sealFailed = import.meta.env.DEV && Boolean(currentSeal && !documentSeal.valid);
  const status = sealFailed ? "failed" : !deliveryReady ? "loading" : connectionStatus;

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    let active = true;
    loaded.current = false; connected.current = false; setConnectionStatus("loading");
    void verifyFreeApplicationSealedDocument(html, launch.artifact.sha256).then(valid => {
      if (active) setDocumentSeal({ launch, binding, html, attempt, valid });
    });
    return () => { active = false; };
  }, [launch, binding, html, attempt]);

  useEffect(() => {
    if (!deliveryReady) return;
    // Recreate an unresponsive browsing context once, before any bridge request;
    // a connected application and its user state are never auto-reloaded.
    const timer = setTimeout(() => {
      if(connected.current)return;
      if(attempt===0){loaded.current=false;setAttempt(1);}
      else setConnectionStatus("failed");
    }, attempt===0?1000:5000);
    return () => clearTimeout(timer);
  }, [launch,attempt,deliveryReady]);

  useLayoutEffect(() => {
    if (!deliveryReady) return;
    let active = true;
    const pending = new Set<string>();
    const execute = createFreeApplicationBridge(launch, { locale, publicAccess, onPreview, onMapPreview, onViewportUpdate, onViewportClear, onTextDownloadChange, onApplicationShareControl, onApplicationShareOpen, onDrawingUnits,
      onCadApplicationTools: payload => {if(active)frame.current?.contentWindow?.postMessage({channel:FREE_APPLICATION_CHANNEL,sessionId,type:"event",operation:"cadApplicationTools",payload},"*");},
      onReviewChange: payload => {if (active) frame.current?.contentWindow?.postMessage({channel: FREE_APPLICATION_CHANNEL,
        sessionId, type: "event", operation: "cadReviewChanged", payload}, "*");} });
    onFrameReset?.();
    function receive(event: MessageEvent) {
      const data = event.data;
      if (!active || event.source !== frame.current?.contentWindow || !data || data.channel !== FREE_APPLICATION_CHANNEL
        || data.sessionId !== sessionId || data.type !== "request" || typeof data.operation !== "string"
        || typeof data.requestId !== "string" || data.requestId.length > 80 || pending.has(data.requestId) || pending.size >= 20) return;
      pending.add(data.requestId);
      connected.current = true;
      setConnectionStatus("ready");
      if (frame.current) frame.current.dataset.connectionStatus = "connected";
      void execute(data.operation, data.payload).then(
        result => respond(data.requestId, { ok: true, result }),
        error => respond(data.requestId, { ok: false, ...serializeFreeApplicationError(error, data.operation, data.requestId) })
      ).finally(() => pending.delete(data.requestId));
    }
    function respond(requestId: string, result: Record<string, unknown>) {
      if (active) frame.current?.contentWindow?.postMessage({ channel: FREE_APPLICATION_CHANNEL, sessionId, type: "response", requestId, ...result }, "*");
    }
    window.addEventListener("message", receive);
    return () => { active = false; execute.dispose(); window.removeEventListener("message", receive); onFrameReset?.(); onApplicationShareControl?.(false); };
  }, [launch, locale, publicAccess, onPreview, onMapPreview, onViewportUpdate, onViewportClear, onTextDownloadChange, onFrameReset, onApplicationShareControl, onApplicationShareOpen, onDrawingUnits, sessionId, generation,attempt,deliveryReady]);

  useEffect(()=>{
    if(!unitsChanged||publicAccess||!connected.current)return;
    frame.current?.contentWindow?.postMessage({channel:FREE_APPLICATION_CHANNEL,sessionId,type:"event",operation:"cadUnitsChanged",
      payload:{sourceSha256:unitsChanged.sourceSha256,revision:unitsChanged.revision}},"*");
  },[unitsChanged,publicAccess,sessionId]);

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element || !onFrameBounds) return;
    let intersecting = true;
    function measure() {
      if (!element) return;
      onFrameBounds?.({ width: element.clientWidth, height: element.clientHeight,
        visible: intersecting && document.visibilityState !== "hidden" });
    }
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    const intersection = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([entry]) => {
      intersecting = Boolean(entry?.isIntersecting); measure();
    });
    resize?.observe(element); intersection?.observe(element);
    window.addEventListener("resize", measure); window.addEventListener("scroll", measure, true);
    document.addEventListener("visibilitychange", measure); element.addEventListener("load", measure);
    measure();
    return () => {
      resize?.disconnect(); intersection?.disconnect();
      window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true);
      document.removeEventListener("visibilitychange", measure); element.removeEventListener("load", measure);
    };
  }, [onFrameBounds,attempt,deliveryReady]);

  return <>{deliveryReady ? <iframe key={import.meta.env.DEV ? `${binding}:${attempt}` : attempt} className="free-application-frame" ref={frame} title={launch.application.title}
    name={sessionId} sandbox={FREE_APPLICATION_SANDBOX} referrerPolicy="no-referrer" src={import.meta.env.DEV ? undefined : `${documentUrl}${documentUrl.includes("?")?"&":"?"}navigationAttempt=${attempt}`}
    srcDoc={import.meta.env.DEV ? html : undefined}
    onLoad={() => { if (loaded.current) setGeneration(value => value + 1); else loaded.current = true; }} /> : null}
    {status!=="ready"?<div role="status" style={{position:"absolute",top:12,left:12,zIndex:4,background:"#fff",padding:"12px 16px",border:"1px solid #d8e0ec",borderRadius:5}}>
      <span>{i18n.t(status==="failed"?"freeApplication.failed":"freeApplication.loading")}</span>{status==="failed"?<button style={{marginLeft:12}} onClick={()=>{connected.current=false;loaded.current=false;setConnectionStatus("loading");setAttempt(n=>n+1);}}>{i18n.t("freeApplication.retry")}</button>:null}
    </div>:null}</>;
}
