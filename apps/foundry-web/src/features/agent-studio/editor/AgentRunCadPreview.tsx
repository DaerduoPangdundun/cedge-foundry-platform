import { useCadDrawingAppearance } from "./CadDrawingAppearanceContext";
import { useCadDrawingNavigation } from "./CadDrawingNavigationContext";
import { scheduleCadCanvasPaint, sameView, finiteBounds } from "./CadCanvasPaint";
import { useCadEmbeddedOleBitmaps } from "./CadEmbeddedOleRaster";
import { useCadScene } from "./useCadScene";
import { cadPdfNativePickAtPoint, samePdfFrame, sameNativeBinding, PDF_NATIVE_PICK_COPY, PDF_NATIVE_LAYER_COPY, type CadPdfNativePick } from "./CadPdfNativePicking";
export { cadPdfNativePickAtPoint, type CadPdfNativePick } from "./CadPdfNativePicking";
import { sceneBounds, drawItemsFor, paintItemsFor, type Scene, type DrawItem } from "./CadViewerScene";
import { Button, Checkbox, HTMLSelect, Icon } from "@blueprintjs/core";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../../i18n/context";
import { apiFetch } from "../../../shared/api";
import type { CadPreviewArtifact, CadPreviewFocusResult } from "../../../shared/cad-preview/contracts";
import {
  cadViewPresentationTransform,
  cadZoomViewAtPoint,
  createCadSegmentVisibilityPolicy
} from "./CadViewerRenderPolicy";
import "./AgentRunCadPreview.css";
import {cadPaintedPickCandidates,cadPickPaintedItem,type CadPaintHit} from "./CadViewerStrokeHit";
import {CAD_OBJECT_PICK_CURSOR,CAD_OBJECT_PICK_RADIUS,cadApplyObjectPick,cadCanFocusPickSurface,cadCloseObjectHits,cadObjectPick,type CadPickCycle} from "../../../shared/cad-preview/cadObjectPick";
import {CadOverlapChooser} from "../../../shared/cad-preview/CadOverlapChooser";
import {cadSelectSimilar} from "../../../shared/cad-preview/cadSelectSimilar";
import {CadSourceSelectionMeasurements} from "./CadSourceSelectionMeasurements";
import {CadLayerMark,CadLayerTools,cadLayerMatches,useCadLayerMarks,type CadLayerFilter} from "../../../shared/cad-preview/CadLayerTools";
import { cadDisplayText } from "../../../shared/cad-preview/CadTextPresentation";
import { cadViewerSourceEdge,cadViewerSourceEdgeHighlights } from "./CadViewerSourceEdge";

import { cadFitView as fitted, cadFocusView, cadComparisonFocusView } from "./CadViewerCamera";
import { cadInitialDrawingView } from "./CadViewerInitialView";
import { cadRelativeZoomLabel as zoomLabel, cadSelectionScreenRange } from "./CadViewerSelection";
import { cadPrimitiveAnnotationPath, cadAnnotationWorldBounds, cadNativeReviewPoints, type CadNativeReviewCandidate, type CadEvidencePreview, type CadPreviewPresentation, type CadNativePdfSelection } from "./CadAnnotationGeometry";
import { createCadViewerInteractionMetrics } from "./CadViewerInteractionMetrics";
import {CadReviewEditor} from "./CadReviewEditor";
import {cadReviewCapture} from "./CadReviewExport";
import {cadReviewRasterImage,type CadReviewRaster,type CadReviewRasterTransport} from "./CadReviewRaster";
import { searchCadHandles, type CadHandleMatch, type CadHandleSearchResult } from "./CadViewerHandleSearch";
import { prepareCadPreviewEvidence } from "./CadPreviewEvidence";
import { prepareCadNativeTextPreviewEvidence } from "./CadNativeTextPreviewEvidence";
import { prepareCadNativeRevisionPreviewEvidence } from "./CadNativeRevisionPreviewEvidence";
import {cadPreviewVisualComparisonCopy,cadPreviewVisualComparisonImages,cadPreviewVisualComparisonTile,cadPreviewVisualComparisonTiles,prepareCadPreviewVisualComparison,type CadPreviewVisualComparisonImages,type CadPreviewVisualComparisonTile} from "./CadPreviewVisualComparison";
import {CadComparisonLodCache,cadComparisonLodPlan,type CadComparisonLodState} from './CadPreviewComparisonLod';
import {cadPreviewDocumentRegionCopy,cadPreviewDocumentRegionImage,prepareCadPreviewDocumentRegion,prepareCadPreviewDocumentPageDisplay,cadPreviewDocumentPageDisplayTile,type CadPreviewDocumentPageDisplayTile} from "./CadPreviewDocumentRegion";

type Bounds = [number, number, number, number];
type View = { scale: number; x: number; y: number };
const SOURCE_VECTOR_CAMERA_INSETS={top:52,right:16,bottom:16,left:16} as const;
const chinesePickKinds:Readonly<Partial<Record<string,string>>>={LINE:'直线',LWPOLYLINE:'多段线',POLYLINE:'多段线',ARC:'圆弧',
  CIRCLE:'圆',ELLIPSE:'椭圆',SPLINE:'样条曲线',POINT:'点',HATCH:'填充',TEXT:'文字',MTEXT:'多行文字',INSERT:'块参照'};

function include(b: Bounds | null, p: [number, number]): Bounds {
  return b
    ? [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])]
    : [p[0], p[1], p[0], p[1]];
}

export type { CadPreviewFocusResult } from "../../../shared/cad-preview/contracts";
function CadCanvas({ scene, large, thumbnail = false, showOverview = false, focusHandle, focusMemberHandle, focusRequest, focusRevision, presentation, raster,rasterTransport,sourceSha256,coordinateFrame,sourceDetailsTarget,onMeasureEntity,onFocusResult,pickObjects=false }: { scene: Scene; large: boolean; thumbnail?: boolean; showOverview?: boolean; focusHandle?: string; focusMemberHandle?:string; focusRequest?: object; focusRevision?:number; presentation?: CadPreviewPresentation; raster?:CadReviewRaster;rasterTransport?:CadReviewRasterTransport;sourceSha256?:string;coordinateFrame?:CadEvidencePreview["documentPage"];sourceDetailsTarget?:HTMLElement|null;onMeasureEntity?:(handle:string,rootInsertHandle?:string)=>void;onFocusResult?:(result:CadPreviewFocusResult)=>void;pickObjects?:boolean }) {
  const i18n = useI18n();
  const appearance = useCadDrawingAppearance();
  const navigation = useCadDrawingNavigation();
  const [reviewToolbar,setReviewToolbar]=useState<HTMLDivElement|null>(null);
  const rootRef = useRef<HTMLDivElement>(null),
    stageRef = useRef<HTMLDivElement>(null),
    canvasRef = useRef<HTMLCanvasElement>(null),
    interactionRef = useRef<HTMLDivElement>(null),
    zoomLabelRef = useRef<HTMLSpanElement>(null),
    selectionOverlayRef = useRef<SVGSVGElement>(null),
    annotationViewRef = useRef<SVGGElement>(null),
    reviewViewRef = useRef<SVGGElement>(null),
    evidenceViewRef = useRef<SVGGElement>(null),sourceEdgeViewRef=useRef<SVGGElement>(null),
    selectionRef = useRef<DrawItem[]>([]),
    manualSelectionRef = useRef(false),
    manualCameraRef = useRef(false),
    focusSignatureRef = useRef<{ scene: Scene; handle?: string; request?: object; pageCameraKey: string | null } | null>(null),
    hitsRef = useRef<CadPaintHit[]>([]),
    dragRef = useRef<{
      pointerId: number;
      x: number;
      y: number;
      view: View;
      moved: boolean;
      mode: "pan" | "select" | "box";
      boxScene?: Scene;
      pickOnClick: boolean;
    } | null>(null),
    renderGenerationRef = useRef(0),
    redrawTimerRef = useRef<number | null>(null),
    interactiveFrameRef = useRef<number | null>(null),
    renderBusyRef = useRef(false),
    renderPaddingRef = useRef({ x: 0, y: 0 });
  const [size, setSize] = useState({ width: thumbnail ? 220 : 760, height: thumbnail ? 112 : large ? 760 : 360 });
  const [measured, setMeasured] = useState(false);
  const [renderReady, setRenderReady] = useState(false);
  const [rasterContent,setRasterContent]=useState<{key:string;image:HTMLImageElement}|null>(null),[rasterError,setRasterError]=useState("");
  const rasterKey=raster ? JSON.stringify([raster.payloadUrl,raster.payloadSha256,raster.width,raster.height]) : "";
  // Native queries replace the selection scene while retaining the authorized PDF page underneath it.
  const pageCameraKey = raster && coordinateFrame && sourceSha256 ? JSON.stringify([sourceSha256,
    coordinateFrame.coordinateSystem, coordinateFrame.pageNumber, coordinateFrame.pageFingerprint,
    coordinateFrame.width, coordinateFrame.height, coordinateFrame.rotation, coordinateFrame.cropBox,
    raster.width, raster.height]) : null;
  const rasterImage=rasterContent?.key===rasterKey ? rasterContent.image : null;
  useEffect(()=>{let active=true;setRasterError("");setRasterContent(null);if(!raster)return;const controller=new AbortController(),timeout=window.setTimeout(()=>controller.abort(),15_000);
    setRenderReady(false);if(canvasRef.current)canvasRef.current.dataset.renderStatus="loading-page";
    cadReviewRasterImage(raster,rasterTransport?.read??((url,signal)=>apiFetch(url,{signal})),{...rasterTransport,signal:controller.signal}).then(image=>{if(active)setRasterContent({key:rasterKey,image});}).catch(error=>{if(active){const failure=error instanceof Error?error:new Error(String(error));setRasterError(failure.message);rasterTransport?.onError?.(failure);}}).finally(()=>window.clearTimeout(timeout));
    return()=>{active=false;controller.abort();window.clearTimeout(timeout);};},[rasterKey,rasterTransport]);
  const interactionMetricsRef = useRef<ReturnType<typeof createCadViewerInteractionMetrics> | null>(null);
  useEffect(() => {
    if (!import.meta.env.DEV || new URLSearchParams(window.location.search).get("cadInteractionProfile") !== "1" || !canvasRef.current) return;
    const metrics = createCadViewerInteractionMetrics(canvasRef.current);
    interactionMetricsRef.current = metrics;
    return () => { metrics.dispose(); interactionMetricsRef.current = null; };
  }, []);
  const [hiddenLayers, setHidden] = useState<Set<number>>(() => new Set());
  const [layerQuery,setLayerQuery]=useState('');
  const [layerFilter,setLayerFilter]=useState<CadLayerFilter>('all');
  const marks=useCadLayerMarks<number>(scene);
  const [layerLocation,setLayerLocation]=useState<{scene:Scene;index:number}>();
  const [layerIsolation,setLayerIsolation]=useState<{scene:Scene;ids:ReadonlySet<number>}>();
  const layerList=useRef<HTMLDivElement>(null);
  const onlyLayers=layerIsolation?.scene===scene?layerIsolation.ids:undefined;
  const hidden=useMemo(()=>onlyLayers?new Set([...hiddenLayers].filter(index=>!onlyLayers.has(index))):hiddenLayers,[hiddenLayers,onlyLayers]);
  const filteredLayers=useMemo(()=>scene.layers.flatMap((name,index)=>{
    const visible=!hidden.has(index)&&(!onlyLayers||onlyLayers.has(index));
    return cadLayerMatches(name,layerQuery,visible,layerFilter)?[{name,index,visible}]:[];
  }),[scene,layerQuery,hidden,onlyLayers,layerFilter]);
  useLayoutEffect(()=>{
    if(layerLocation?.scene===scene)layerList.current?.querySelector(`[data-cad-layer="${layerLocation.index}"]`)?.scrollIntoView?.({block:'nearest'});
  },[layerLocation,scene]);
  const [visible, setVisible] = useState(large);
  const embeddedOleBitmaps = useCadEmbeddedOleBitmaps(visible ? scene : undefined);
  const bounds = useMemo(() => {
    if(raster)return [0,0,raster.width,raster.height] as Bounds;
    if(presentation?.review?.readOnly&&scene.model.length===0){let reviewBounds:Bounds|null=null;
      for(const mark of presentation.review.document.current.marks)for(const p of mark.points)reviewBounds=include(reviewBounds,p);
      if(reviewBounds)return reviewBounds;
    }return sceneBounds(scene,hidden,onlyLayers);
  }, [hidden, onlyLayers, scene,rasterKey,presentation?.review?.readOnly,presentation?.review?.document]);
  const drawItems = useMemo(() => onlyLayers ? drawItemsFor(scene).filter(item=>onlyLayers.has(item.entity[2])) : drawItemsFor(scene), [scene,onlyLayers]);
  const initialDrawingView = useMemo(() => raster ? null : cadInitialDrawingView(drawItems.filter(item =>
    !hidden.has(item.entity[2]) && !item.ancestorLayers.some(layer => hidden.has(layer))), bounds), [bounds, drawItems, hidden, raster]);
  const paintItems = useMemo(() => paintItemsFor(scene), [scene]);
  const pdfPage=Boolean(raster&&coordinateFrame);
  const layerTools=pickObjects&&!pdfPage;
  // Only this surface has the floating source-handle search above the drawing.
  const cameraInsets=!thumbnail&&!raster?SOURCE_VECTOR_CAMERA_INSETS:undefined;
  const sourceFileName=focusRequest&&"fileName" in focusRequest&&typeof focusRequest.fileName==="string"?focusRequest.fileName:"";
  const comparison=useMemo(()=>prepareCadPreviewVisualComparison(pdfPage?presentation?.visualComparison:undefined,sourceSha256,coordinateFrame),[pdfPage,presentation?.visualComparison,sourceSha256,coordinateFrame]);
  const nativeSelection=pdfPage&&!comparison?presentation?.nativeSelection:undefined;
  const comparisonFocusRef=useRef<{key:string;focusRegionId?:string;focusRevision?:number;pageCameraKey:string|null}|null>(null);
  const [comparisonContent,setComparisonContent]=useState<CadPreviewVisualComparisonImages|null>(null),[comparisonFailed,setComparisonFailed]=useState<string|null>(null);
  const comparisonImage=comparison&&comparisonContent?.key===comparison.key?comparisonContent:null;
  const comparisonCopy=cadPreviewVisualComparisonCopy(i18n.locale);
  const [devicePixelRatio,setDevicePixelRatio]=useState(()=>typeof window!=='undefined'&&Number.isFinite(window.devicePixelRatio)&&window.devicePixelRatio>0?window.devicePixelRatio:1);
  const [comparisonLodContent,setComparisonLodContent]=useState<CadComparisonLodState<CadPreviewVisualComparisonTile>|null>(null),comparisonLodRef=useRef<CadComparisonLodCache<CadPreviewVisualComparisonTile>|null>(null),comparisonLodDrain=useRef<Promise<void>>(Promise.resolve());
  // Display controls are separate from image identity. Switching modes during a read keeps that same authorized load alive.
  useEffect(()=>{let active=true,owned:readonly HTMLImageElement[]=[];setComparisonContent(null);setComparisonFailed(null);
    if(!comparison||thumbnail||!visible)return;const controller=new AbortController(),timeout=window.setTimeout(()=>controller.abort(),15_000);
    cadPreviewVisualComparisonImages(comparison,controller.signal).then(rendered=>{
      if(!active||controller.signal.aborted){for(const image of rendered.images)image.src="";return;}owned=rendered.images;setComparisonContent(rendered);
    }).catch(()=>{if(active)setComparisonFailed(comparison.key);}).finally(()=>window.clearTimeout(timeout));
    return()=>{active=false;controller.abort();window.clearTimeout(timeout);for(const image of owned)image.src="";};
  },[comparison?.key,thumbnail,visible]);
  const [nativePick,setNativePick]=useState<CadPdfNativePick|null>(null);
  const nativeCopy=PDF_NATIVE_PICK_COPY[i18n.locale];
  useLayoutEffect(()=>{setNativePick(null);},[scene,nativeSelection?.model,nativeSelection?.queryResultId,nativeSelection?.queryResultSha256,pageCameraKey]);
  const nativeLimitCodes=nativePick?.result?.limitations.map(value=>value.code)??nativeSelection?.model.limitations.map(value=>value.code)??[];
  const nativeBudget=nativeLimitCodes.some(code=>code==="pick_work_budget_exceeded"||code==="pick_time_budget_exceeded"||code==="pick_output_budget_exceeded");
  const nativeCurrent=Boolean(nativeSelection && sameNativeBinding(nativeSelection.binding,nativeSelection.model.binding)
    && sourceSha256===nativeSelection.binding.sourceSha256 && samePdfFrame(coordinateFrame,nativeSelection.viewFrame));
  const evidence = useMemo(() => prepareCadPreviewEvidence(presentation?.evidence, sourceSha256, coordinateFrame),
    [presentation?.evidence, sourceSha256, coordinateFrame]);
  const nativeTextEvidence = useMemo(() => prepareCadNativeTextPreviewEvidence(pdfPage ? presentation?.nativeTextEvidence : undefined, sourceSha256, coordinateFrame),
    [pdfPage, presentation?.nativeTextEvidence, sourceSha256, coordinateFrame]);
  const nativeRevisionEvidence = useMemo(() => prepareCadNativeRevisionPreviewEvidence(pdfPage ? presentation?.nativeRevisionEvidence : undefined, sourceSha256, coordinateFrame),
    [pdfPage, presentation?.nativeRevisionEvidence, sourceSha256, coordinateFrame]);
  const pageDisplay=useMemo(()=>prepareCadPreviewDocumentPageDisplay(pdfPage&&!comparison?presentation?.documentRegion:undefined,sourceSha256,coordinateFrame),[pdfPage,comparison,presentation?.documentRegion,sourceSha256,coordinateFrame]);
  const [pageDisplayContent,setPageDisplayContent]=useState<CadComparisonLodState<CadPreviewDocumentPageDisplayTile>|null>(null),pageDisplayRef=useRef<CadComparisonLodCache<CadPreviewDocumentPageDisplayTile>|null>(null),pageDisplayDrain=useRef<Promise<void>>(Promise.resolve());
  const documentRegion=useMemo(()=>prepareCadPreviewDocumentRegion(pdfPage?presentation?.documentRegion:undefined,sourceSha256,coordinateFrame,nativeRevisionEvidence??nativeTextEvidence??evidence,nativeSelection,presentation?.focusHandles,!!presentation?.review?.focusMarkId||!!focusHandle),
    [pdfPage,presentation?.documentRegion,sourceSha256,coordinateFrame,nativeRevisionEvidence,nativeTextEvidence,evidence,nativeSelection,presentation?.focusHandles,presentation?.review?.focusMarkId,focusHandle]);
  const [regionContent,setRegionContent]=useState<({key:string}&Awaited<ReturnType<typeof cadPreviewDocumentRegionImage>>)|null>(null);
  const [regionFailed,setRegionFailed]=useState<string|null>(null);
  const regionImage=documentRegion&&regionContent?.key===documentRegion.key?regionContent:null;
  const regionCopy=cadPreviewDocumentRegionCopy(i18n.locale);
  useEffect(()=>{
    let active=true,owned:HTMLImageElement|null=null;setRegionContent(null);setRegionFailed(null);
    if(!documentRegion||pageDisplay||thumbnail||!visible)return;
    const controller=new AbortController();
    cadPreviewDocumentRegionImage(documentRegion,controller.signal).then(rendered=>{
      if(!active||controller.signal.aborted){rendered.image.src="";return;}
      owned=rendered.image;setRegionContent({key:documentRegion.key,...rendered});
    }).catch(()=>{if(active&&!controller.signal.aborted)setRegionFailed(documentRegion.key);});
    return()=>{active=false;controller.abort();if(owned)owned.src="";};
  },[documentRegion,pageDisplay?.key,thumbnail,visible]);
  const evidenceBoxes = useMemo(() => [
    ...(evidence?.boxes ?? []).map(box => ({box,channel:"ocr" as const,focused:box.id===evidence?.focusId})),
    ...(nativeTextEvidence?.boxes ?? []).map(box => ({box,channel:"native-text" as const,focused:box.id===nativeTextEvidence?.focusId})),
    ...(nativeRevisionEvidence?.boxes ?? []).map(box => ({box,channel:"native-revision" as const,focused:box.id===nativeRevisionEvidence?.focusId}))
  ], [evidence,nativeTextEvidence,nativeRevisionEvidence]);
  const annotations = presentation?.annotations;
  const sourceAreaBoundary=sourceSha256&&presentation?.sourceAreaBoundary?.sourceSha256===sourceSha256?presentation.sourceAreaBoundary:undefined;
  const annotationPaths = useMemo(() => {
    if (!annotations) return [];
    const byHandle = new Map<string, DrawItem[]>();
    const requested = new Set(annotations.marks.map(m => m.handle.toUpperCase()));
    for (const item of drawItems) for (const h of [item.entity[0], ...item.ancestorHandles]) {
      const key = h.toUpperCase(); if (!requested.has(key)) continue;
      const existing = byHandle.get(key); if (existing) existing.push(item); else byHandle.set(key, [item]);
    }
    return annotations.marks.flatMap(mark => {
      if (annotations.hiddenGroupIds.includes(mark.groupId)) return [];
      return (byHandle.get(mark.handle.toUpperCase()) ?? []).flatMap(item => {
        if (hidden.has(item.entity[2]) || item.ancestorLayers.some(layer => hidden.has(layer))) return [];
        const path = mark.path ?? (mark.stationBased ? null : cadPrimitiveAnnotationPath(item.entity[4]));
        return path ? [{ mark, item, path, bounds: cadAnnotationWorldBounds(path.bounds, item.matrix) }] : [];
      });
    });
  }, [annotations, drawItems, hidden]);
  const nativeMeasurements=useMemo(()=>{
    const candidates:CadNativeReviewCandidate[]=[];if(!annotations)return candidates;
    for(const mark of annotations.marks){if(!mark.reviewSeed||mark.blocked||annotations.hiddenGroupIds.includes(mark.groupId))continue;
      const matches=drawItems.filter(item=>item.entity[0].toUpperCase()===mark.handle.toUpperCase()&&!hidden.has(item.entity[2])&&!item.ancestorLayers.some(layer=>hidden.has(layer)));
      // One row that refers to a repeated block definition is not an independently placed measurement.
      if(matches.length!==1)continue;const points=cadNativeReviewPoints(mark.reviewSeed,matches[0]!.matrix);if(!points)continue;
      candidates.push({id:`${mark.id}:${mark.handle}`,label:mark.label,color:mark.color,kind:mark.reviewSeed.kind,source:mark.reviewSeed.source,points});
    }return candidates;
  },[annotations,drawItems,hidden]);
  const unmappedAnnotations = useMemo(() => {
    if (!annotations) return 0;
    const hiddenGroups = new Set(annotations.hiddenGroupIds), mapped = new Set(annotationPaths.map(path => path.mark.id));
    return new Set(annotations.marks.filter(mark => !hiddenGroups.has(mark.groupId) && !mapped.has(mark.id)).map(mark => mark.id)).size;
  }, [annotations, annotationPaths]);
  const focusHandles = [...new Set([...(presentation?.focusHandles ?? []), ...(focusHandle ? [focusHandle] : [])].map(h => h.toUpperCase()))];
  const sourceEdge=useMemo(()=>focusHandle&&presentation?.sourceEdge&&!focusMemberHandle&&!raster
    ?cadViewerSourceEdge(drawItems,hidden,focusHandle,presentation.sourceEdge):undefined,
    [drawItems,hidden,focusHandle,focusMemberHandle,presentation?.sourceEdge,raster]);
  const sourceEdgeHighlights=useMemo(()=>sourceEdge?cadViewerSourceEdgeHighlights(sourceEdge,presentation?.sourceEdgeRanges):[],[sourceEdge,presentation?.sourceEdgeRanges]);
  const focusKey = JSON.stringify([focusHandles, focusMemberHandle, focusRevision, annotations?.focusIds ?? [],presentation?.review?.focusMarkId??null,evidence?.focusSignature??"",nativeTextEvidence?.focusSignature??"",nativeRevisionEvidence?.focusSignature??"",documentRegion?.key??"",presentation?.sourceEdge,presentation?.sourceEdgeRanges,sourceAreaBoundary?.spaceId]);
  const [renderView, setRenderView] = useState(() => fitted(initialDrawingView?.bounds ?? bounds, size.width, size.height,cameraInsets));
  const viewRef = useRef(renderView),
    renderedViewRef = useRef(renderView),
    fitScaleRef = useRef(renderView.scale);
  // The user's first located work area establishes one stable display reference for this drawing.
  // Full-source coordinates, complete extents and engineering units are unchanged.
  const workingZoomRef = useRef<{scene: Scene; bounds: Bounds; initial?: boolean} | null>(null), initialReferenceScene = useRef<Scene | null>(null);
  const fullZoomTitle = i18n.t("agentStudio.cad.zoomReference"), workingZoomTitle = i18n.t("agentStudio.cad.zoomWorkingReference"), initialZoomTitle = i18n.t("agentStudio.cad.zoomInitialReference");
  const [selectedItems, setSelectedItems] = useState<DrawItem[]>([]);
  const [selectionMeasurements,setSelectionMeasurements]=useState(false);
  const [locatedMeasurement,setLocatedMeasurement]=useState<DrawItem>();
  const [objectHover,setObjectHover]=useState<{hit:CadPaintHit;index:number;count:number}>();
  const [objectChoice,setObjectChoice]=useState<{hits:CadPaintHit[];anchor:[number,number];active:number}>();
  const objectPointer=useRef<[number,number]>(),objectCycle=useRef<CadPickCycle<DrawItem>>(),objectFrame=useRef<number>();
  const nativeObjectPicking=pickObjects&&!pdfPage&&!comparison&&!thumbnail;
  const [boxArmed,setBoxArmed]=useState(false),[selectionBox,setSelectionBox]=useState<Bounds|null>(null);
  useEffect(()=>{setBoxArmed(false);setSelectionBox(null);},[scene]);
  const visibleItems=useMemo(()=>new Set(drawItems.filter(item=>!hidden.has(item.entity[2])
    &&!item.ancestorLayers.some(layer=>hidden.has(layer))&&finiteBounds(item.bounds))),[drawItems,hidden]);
  const visibleSelection=useMemo(()=>selectedItems.filter(item=>visibleItems.has(item)),[selectedItems,visibleItems]);
  const samples=visibleSelection.filter(item=>!item.ancestorHandles.length&&!item.ancestorInstances?.length);
  function selectSimilarSource(){
    if(!samples.length)return;
    manualSelectionRef.current=true;setSelectedHandleMatch(null);
    setSelectedItems(cadSelectSimilar([...visibleItems].filter(item=>!item.ancestorHandles.length&&!item.ancestorInstances?.length),samples,item=>[item.entity[2],item.entity[1]]));
  }
  const uniqueSelection = visibleSelection.length === 1 ? visibleSelection[0]! : null;
  const selected = uniqueSelection ? { entity: uniqueSelection.entity, layer: scene.layers[uniqueSelection.entity[2]] ?? "0" } : null;
  const zh=i18n.locale.startsWith("zh");
  const measureEntityLabel=visibleSelection.length>1?(zh?"查看所选图元算量":"View selected quantities"):(zh?"查看图元算量":"View entity quantities");
  const rootInsertHandle=uniqueSelection?.ancestorInstances?.[0]?.handle.toUpperCase();
  const memberHandle=uniqueSelection?.entity[0].toUpperCase();
  const blockMeasurement=!pdfPage&&rootInsertHandle&&memberHandle&&[rootInsertHandle,memberHandle].every(handle=>/^[0-9A-F]{1,16}$/u.test(handle))
    ? {memberHandle,rootInsertHandle} : undefined;
  const measureHandles=onMeasureEntity&&!pdfPage&&visibleSelection.every(item=>!item.ancestorHandles.length&&!item.ancestorInstances?.length&&/^[0-9A-F]{1,16}$/iu.test(item.entity[0]))
    ? [...new Set(visibleSelection.map(item=>item.entity[0].toUpperCase()))] : [];
  const selectionTypes=[...new Set(visibleSelection.map(item=>item.entity[1]))].sort();
  const selectionLayers=[...new Set(visibleSelection.map(item=>item.entity[2]))].sort((a,b)=>a-b);
  const isolationTargets=marks.ids.length?marks.ids:selectionLayers;
  function setLayersVisible(indices:readonly number[],visible:boolean){
    setHidden(current=>{
      const next=new Set(current);
      for(const index of indices)if(visible)next.delete(index);else next.add(index);
      return next;
    });
  }
  const clearObjectHover=useCallback(()=>{
    if(objectFrame.current!==undefined){cancelAnimationFrame(objectFrame.current);objectFrame.current=undefined;}
    if(objectPointer.current){objectPointer.current=undefined;objectCycle.current=undefined;setObjectHover(undefined);}
  },[]);
  function pickObject(point:[number,number],advance=false){
    if(!renderReady)return {...cadObjectPick<DrawItem>([],point),hits:[],pixelsPerUnit:1};
    objectPointer.current=point;
    const rendered=renderedViewRef.current,transform=cadViewPresentationTransform(rendered,viewRef.current);
    const x=(point[0]-transform.x)/transform.scale,y=(point[1]-transform.y)/transform.scale;
    const hits=cadPaintedPickCandidates(hitsRef.current,rendered,x,y,CAD_OBJECT_PICK_RADIUS/transform.scale,true)
      .filter(candidate=>visibleItems.has(candidate.hit.item));
    const result=cadObjectPick(hits.map(candidate=>candidate.hit.item),point,objectCycle.current,advance);
    const hit=hits[result.index]?.hit;
    objectCycle.current=result.cycle;
    setObjectHover(previous=>!hit?undefined:previous?.hit===hit&&previous.index===result.index&&previous.count===result.count
      ?previous:{hit,index:result.index,count:result.count});
    return {...result,hits,pixelsPerUnit:transform.scale};
  }
  function previewObject(clientX:number,clientY:number){
    const rect=stageRef.current?.getBoundingClientRect();if(!rect)return;
    objectPointer.current=[clientX-rect.left,clientY-rect.top];
    if(objectFrame.current!==undefined)return;
    objectFrame.current=requestAnimationFrame(()=>{
      objectFrame.current=undefined;
      if(objectPointer.current&&!dragRef.current)pickObject(objectPointer.current);
    });
  }
  useLayoutEffect(()=>{clearObjectHover();setObjectChoice(undefined);},[nativeObjectPicking,visibleItems,boxArmed,clearObjectHover]);
  useEffect(()=>()=>{if(objectFrame.current!==undefined)cancelAnimationFrame(objectFrame.current);},[]);
  const hoverHit=objectChoice?.hits[objectChoice.active]??objectHover?.hit;
  const hoverPath=useMemo(()=>hoverHit?cadPrimitiveAnnotationPath(hoverHit.primitive):null,[hoverHit]);
  const hoverProjection=hoverHit&&!hoverPath?cadViewPresentationTransform(renderedViewRef.current,viewRef.current):undefined;
  function closeObjectChoice(){setObjectChoice(undefined);interactionRef.current?.focus({preventScroll:true});}
  function applyPickedObject(item:DrawItem|undefined,subtract:boolean){
    manualSelectionRef.current=true;setSelectedHandleMatch(null);
    setSelectedItems(current=>item?cadApplyObjectPick(current,item,subtract)??current:subtract?current:[]);
  }
  useLayoutEffect(() => {
    if (visibleSelection.length !== selectedItems.length) setSelectedItems(visibleSelection);
  }, [selectedItems, visibleSelection]);
  useLayoutEffect(() => { hitsRef.current = []; }, [drawItems, hidden]);
  const [search, setSearch] = useState("");
  const [searchPending, setSearchPending] = useState(false);
  const [searchResults, setSearchResults] = useState<CadHandleSearchResult>({ matches: [], truncated: false });
  const [selectedHandleMatch, setSelectedHandleMatch] = useState<CadHandleMatch | null>(null);
  function clearSourceSelection(){
    manualSelectionRef.current=true;
    setSelectedHandleMatch(null);
    setSelectedItems([]);
    setNativePick(null);
  }
  function selectVisibleSource(invert:boolean){
    const selectedSet=invert?new Set(visibleSelection):undefined;
    manualSelectionRef.current=true;
    setSelectedHandleMatch(null);
    setSelectedItems([...visibleItems].filter(item=>!selectedSet?.has(item)));
  }
  function narrowSourceSelection(value:string){
    if(!value)return;
    const key=value.slice(2);
    const kept=visibleSelection.filter(item=>value.startsWith("t:")?item.entity[1]===key:item.entity[2]===Number(key));
    if(!kept.length)return;
    manualSelectionRef.current=true;
    setSelectedHandleMatch(null);
    setSelectedItems(kept);
  }
  const searchAbortRef = useRef<AbortController | null>(null);
  useEffect(() => { setSearch(""); setSearchResults({ matches: [], truncated: false }); setSelectedHandleMatch(null); }, [scene]);
  useEffect(() => {
    if (selectedHandleMatch && (selectedHandleMatch.items.length !== visibleSelection.length
      || selectedHandleMatch.items.some((item, index) => item !== visibleSelection[index]))) setSelectedHandleMatch(null);
  }, [selectedHandleMatch, visibleSelection]);
  useEffect(() => {
    const controller = new AbortController(); searchAbortRef.current?.abort(); searchAbortRef.current = controller;
    if (thumbnail || raster || !search.trim()) { setSearchPending(false); setSearchResults({ matches: [], truncated: false }); return; }
    setSearchPending(true); setSearchResults({ matches: [], truncated: false });
    searchCadHandles(scene, drawItems, search, hidden, controller.signal).then(result => {
      if (!controller.signal.aborted) { setSearchResults(result); setSearchPending(false); }
    }).catch(() => { if (!controller.signal.aborted) setSearchPending(false); });
    return () => controller.abort();
  }, [scene, drawItems, hidden, search, thumbnail, raster]);
  const cancelSearch = () => { searchAbortRef.current?.abort(); setSearch(""); setSearchPending(false); setSearchResults({ matches: [], truncated: false }); };
  const updateSelectionOverlay = useCallback((view: View) => {
    selectionOverlayRef.current?.querySelectorAll<SVGRectElement>("[data-selection-range]").forEach(element => {
      const item = selectionRef.current[Number(element.dataset.selectionRange)], range = item?.bounds ? cadSelectionScreenRange(item.bounds, view) : null;
      element.setAttribute("visibility", range ? "visible" : "hidden");
      if (!range) return;
      element.setAttribute("x", String(range.left));
      element.setAttribute("y", String(range.top));
      element.setAttribute("width", String(range.width));
      element.setAttribute("height", String(range.height));
    });
  }, []);
  const presentView = useCallback((next: View) => {
    if(!sameView(viewRef.current,next)){clearObjectHover();setObjectChoice(undefined);}
    viewRef.current = next;
    const canvas = canvasRef.current;
    if (canvas) {
      const transform = cadViewPresentationTransform(renderedViewRef.current, next);
      const padding = renderPaddingRef.current;
      canvas.style.transform = `translate3d(${transform.x + padding.x * (1 - transform.scale)}px, ${transform.y + padding.y * (1 - transform.scale)}px, 0) scale(${transform.scale})`;
      canvas.dataset.presentationScale = String(transform.scale);
    }
    if (zoomLabelRef.current) {
      zoomLabelRef.current.textContent = zoomLabel(next.scale, fitScaleRef.current);
      zoomLabelRef.current.title = workingZoomRef.current?.initial ? initialZoomTitle : workingZoomRef.current ? workingZoomTitle : fullZoomTitle;
      zoomLabelRef.current.dataset.zoomReference = workingZoomRef.current ? "working-view" : "full-drawing";
    }
    annotationViewRef.current?.setAttribute("transform", `translate(${next.x} ${next.y}) scale(${next.scale} ${-next.scale})`);
    reviewViewRef.current?.setAttribute("transform", `translate(${next.x} ${next.y}) scale(${next.scale} ${-next.scale})`);
    evidenceViewRef.current?.setAttribute("transform", `translate(${next.x} ${next.y}) scale(${next.scale} ${-next.scale})`);
    sourceEdgeViewRef.current?.setAttribute("transform", `translate(${next.x} ${next.y}) scale(${next.scale} ${-next.scale})`);
    updateSelectionOverlay(next);
  }, [updateSelectionOverlay, fullZoomTitle, workingZoomTitle, initialZoomTitle,clearObjectHover]);
  useLayoutEffect(() => {
    selectionRef.current = visibleSelection;
    updateSelectionOverlay(viewRef.current);
    annotationViewRef.current?.setAttribute("transform", `translate(${viewRef.current.x} ${viewRef.current.y}) scale(${viewRef.current.scale} ${-viewRef.current.scale})`);
    evidenceViewRef.current?.setAttribute("transform", `translate(${viewRef.current.x} ${viewRef.current.y}) scale(${viewRef.current.scale} ${-viewRef.current.scale})`);
  }, [size, updateSelectionOverlay, visibleSelection, annotationPaths,evidence]);
  useLayoutEffect(() => {
    if (initialReferenceScene.current !== scene) {
      initialReferenceScene.current = scene;
      workingZoomRef.current = !raster && initialDrawingView?.focused ? {scene, bounds: [...initialDrawingView.bounds], initial: true} : null;
    }
    if (raster) workingZoomRef.current = null;
    fitScaleRef.current = workingZoomRef.current ? (workingZoomRef.current.initial ? fitted(workingZoomRef.current.bounds, size.width, size.height,cameraInsets)
      : cadFocusView(workingZoomRef.current.bounds, bounds, size.width, size.height,cameraInsets)).scale : fitted(bounds, size.width, size.height,cameraInsets).scale;
    if (zoomLabelRef.current) zoomLabelRef.current.textContent = zoomLabel(viewRef.current.scale, fitScaleRef.current);
  }, [bounds, size, scene, raster, initialDrawingView,cameraInsets]);
  const requestView = useCallback(
    (next: View, delay = 0) => {
      presentView(next);
      if (interactiveFrameRef.current !== null) cancelAnimationFrame(interactiveFrameRef.current);
      interactiveFrameRef.current = null;
      if (redrawTimerRef.current !== null) window.clearTimeout(redrawTimerRef.current);
      const commit = () => {
        redrawTimerRef.current = null;
        setRenderView((current) => (sameView(current, next) ? current : next));
      };
      if (delay > 0) redrawTimerRef.current = window.setTimeout(commit, delay);
      else commit();
    },
    [presentView]
  );
  const requestInteractiveView = useCallback((next: View) => {
    presentView(next);
    // Finish the current bounded render instead of cancelling it at every mouse move.
    // When it commits, the latest camera is rendered next. Continuous dragging cannot starve the painter.
    if (renderBusyRef.current || interactiveFrameRef.current !== null) return;
    interactiveFrameRef.current = requestAnimationFrame(() => {
      interactiveFrameRef.current = null;
      if (!renderBusyRef.current) setRenderView(current => sameView(current, viewRef.current) ? current : viewRef.current);
    });
  }, [presentView]);
  const fit = useCallback(() => { workingZoomRef.current = null; const next = fitted(bounds, size.width, size.height,cameraInsets); fitScaleRef.current = next.scale; requestView(next); }, [bounds, requestView, size,cameraInsets]);
  const startDrawingView = useCallback(() => {
    const next = fitted(initialDrawingView?.bounds ?? bounds, size.width, size.height,cameraInsets);
    workingZoomRef.current = !raster && initialDrawingView?.focused ? {scene, bounds: [...initialDrawingView.bounds], initial: true} : null;
    fitScaleRef.current = next.scale; requestView(next);
  }, [bounds, initialDrawingView, raster, requestView, scene, size,cameraInsets]);
  const focusSource = useCallback((target: Bounds) => {
    const next = cadFocusView(target, bounds, size.width, size.height,cameraInsets);
    if (!raster && workingZoomRef.current?.scene !== scene) { workingZoomRef.current = {scene, bounds: [...target]}; fitScaleRef.current = next.scale; }
    requestView(next);
  }, [bounds, raster, requestView, scene, size,cameraInsets]);
  useLayoutEffect(() => {
    // Do not consume page/focus identity until the visible stage has a valid size.
    if (!measured) return;
    const previous = focusSignatureRef.current;
    const previousComparison=comparisonFocusRef.current;
    if(comparison){
      comparisonFocusRef.current={key:comparison.key,focusRegionId:comparison.focusRegionId,focusRevision:comparison.focusRevision,pageCameraKey};
      focusSignatureRef.current={scene,handle:focusKey,request:focusRequest,pageCameraKey};
      setSelectedItems([]);setSelectedHandleMatch(null);setNativePick(null);
      const changedComparisonFocus=previousComparison?.key!==comparison.key||previousComparison.focusRegionId!==comparison.focusRegionId||previousComparison.focusRevision!==comparison.focusRevision;
      if(comparison.focusBounds&&changedComparisonFocus){
        manualCameraRef.current=false;requestView(cadComparisonFocusView(comparison.focusBounds,bounds,size.width,size.height,cameraInsets));
      }else if(changedComparisonFocus){
        manualCameraRef.current=false;requestView(fitted(comparison.coverageBounds,size.width,size.height,cameraInsets));
      }else if(previous?.pageCameraKey!==pageCameraKey)requestView(fitted(bounds,size.width,size.height,cameraInsets));
      return;
    }
    comparisonFocusRef.current=null;
    // A sealed query region is an explicit camera intent even when its result
    // contains no selectable row. Its context was independently verified above.
    if(documentRegion&&'kind' in documentRegion.binding&&documentRegion.binding.kind==='native-index-query-bounds'){
      const changedQueryBounds=!previous||previous.scene!==scene||previous.handle!==focusKey||previous.request!==focusRequest
        ||previous.pageCameraKey!==pageCameraKey;
      focusSignatureRef.current={scene,handle:focusKey,request:focusRequest,pageCameraKey};
      if(!changedQueryBounds&&(manualSelectionRef.current||manualCameraRef.current))return;
      manualSelectionRef.current=false;manualCameraRef.current=false;selectionRef.current=[];
      setSelectedItems([]);setSelectedHandleMatch(null);setNativePick(null);
      requestView(fitted(documentRegion.bounds,size.width,size.height,cameraInsets));return;
    }
    // Returning from the read-only comparison restores normal data, without replaying its old evidence focus over a manually positioned camera.
    if(previousComparison&&previousComparison.pageCameraKey===pageCameraKey&&presentation?.preserveCamera){focusSignatureRef.current={scene,handle:focusKey,request:focusRequest,pageCameraKey};return;}
    const changed = !previous || previous.scene !== scene || previous.handle !== focusKey || previous.request !== focusRequest
      || previous.pageCameraKey !== pageCameraKey;
    focusSignatureRef.current = { scene, handle: focusKey, request: focusRequest, pageCameraKey };
    const nativeFocusEvidence = nativeRevisionEvidence ?? nativeTextEvidence;
    const nativeTextFocus = nativeFocusEvidence?.boxes.find(box => box.id === nativeFocusEvidence.focusId);
    if (nativeTextFocus) {
      if (!changed && (manualSelectionRef.current || manualCameraRef.current)) return;
      manualSelectionRef.current=false;manualCameraRef.current=false;selectionRef.current=[];
      setSelectedItems([]);setSelectedHandleMatch(null);setNativePick(null);
      // This changes only the camera context; the original evidence bounds above stay exact.
      requestView(documentRegion?fitted(documentRegion.bounds,size.width,size.height,cameraInsets):cadFocusView(nativeTextFocus.bounds,bounds,size.width,size.height,cameraInsets));return;
    }
    const evidenceFocus = evidence?.boxes.find(box => box.id === evidence.focusId);
    if (evidenceFocus) {
      if (!changed && (manualSelectionRef.current || manualCameraRef.current)) return;
      setSelectedItems([]); setSelectedHandleMatch(null);
      focusSource(evidenceFocus.bounds); return;
    }
    if(sourceAreaBoundary){
      if(!changed&&(manualSelectionRef.current||manualCameraRef.current))return;
      if(changed){manualSelectionRef.current=false;manualCameraRef.current=false;setSelectedItems([]);setSelectedHandleMatch(null);setNativePick(null);}
      focusSource(sourceAreaBoundary.bounds);return;
    }
    const preserveCurrentCamera = Boolean(presentation?.preserveCamera && (pageCameraKey !== null ? previous?.pageCameraKey === pageCameraKey
      : previous?.scene === scene && previous.pageCameraKey === null));
    if (preserveCurrentCamera && !focusHandles.length) return;
    const reviewFocus=presentation?.review?.document.current.marks.find(mark=>mark.id===presentation.review?.focusMarkId);
    if(reviewFocus){if(!changed&&(manualSelectionRef.current||manualCameraRef.current))return;
      let target:Bounds|null=null;for(const p of reviewFocus.points)target=include(target,p);
      if(target){setSelectedItems([]);focusSource(target);}return;}
    const segmentFocus = annotationPaths.filter(p => annotations?.focusIds.includes(p.mark.id) && p.mark.stationBased);
    if (changed) {
      manualSelectionRef.current = false;
      manualCameraRef.current = false;
      if (!focusHandles.length && !segmentFocus.length) {
        setSelectedItems([]);
        startDrawingView();
        return;
      }
    }
    if (!changed && (manualSelectionRef.current || manualCameraRef.current)) return;
    if (!focusHandles.length && !segmentFocus.length) { startDrawingView(); return; }
    const available = changed ? drawItems.filter(item => (focusMemberHandle && focusHandle
      ? item.ancestorHandles[0]?.toUpperCase() === focusHandle.toUpperCase()
      : [item.entity[0], ...item.ancestorHandles].some(h => focusHandles.includes(h.toUpperCase())))
      && !hidden.has(item.entity[2]) && !item.ancestorLayers.some(layer => hidden.has(layer)) && finiteBounds(item.bounds))
      : selectionRef.current;
    const members = changed && focusMemberHandle && focusHandle
      ? drawItems.filter(item=>item.ancestorHandles[0]?.toUpperCase()===focusHandle.toUpperCase()&&item.entity[0].toUpperCase()===focusMemberHandle.toUpperCase()) : [];
    const matches = members.length===1 && available.includes(members[0]!) ? members : available;
    let target: Bounds | null = null;
    for (const b of segmentFocus.length ? segmentFocus.map(p => p.bounds) : matches.map(item => item.bounds!)) {
      target = include(include(target, [b[0], b[1]]), [b[2], b[3]]);
    }
    if(sourceEdge){target=null;for(const [a,b] of sourceEdgeHighlights)target=include(include(target,[...a]),[...b]);}
    if (changed && onFocusResult && focusHandles.length) {
      const found = presentation?.sourceEdge?Boolean(sourceEdge):focusMemberHandle ? members.length === 1 && available.includes(members[0]!)
        : focusHandles.every(handle => matches.some(item => [item.entity[0], ...item.ancestorHandles].some(value => value.toUpperCase() === handle)));
      onFocusResult(!target || !matches.length ? 'unavailable' : found ? 'found' : 'partial');
    }
    if (!target) { if (changed) setSelectedItems([]); return; }
    // The region is a display context, never a replacement for the source bbox.
    if (!preserveCurrentCamera) { if (documentRegion) requestView(fitted(documentRegion.bounds,size.width,size.height,cameraInsets)); else focusSource(target); }
    // A definition handle can occur in multiple inserts. Mark all actual ranges, retaining single-instance property semantics.
    if (changed) setSelectedItems(segmentFocus.length||sourceEdge ? [] : matches);
  }, [bounds, drawItems, focusKey, focusRequest, hidden, requestView, startDrawingView, focusSource, scene, size, annotationPaths, presentation?.preserveCamera,presentation?.review,presentation?.sourceEdge,sourceEdge,sourceEdgeHighlights,sourceAreaBoundary,evidence,nativeTextEvidence,nativeRevisionEvidence,pageCameraKey,documentRegion,comparison,measured,cameraInsets,onFocusResult]);
  // One original-page PNG uses the same tile planner, bounded cache, DPR and unchanged page camera as the comparison display.
  useEffect(()=>{let active=true;setPageDisplayContent(null);if(!pageDisplay||thumbnail||!visible)return;const value=pageDisplay,previousDrain=Promise.all([pageDisplayDrain.current,comparisonLodDrain.current]);
    const cache=new CadComparisonLodCache<CadPreviewDocumentPageDisplayTile>({read:(tile,signal)=>cadPreviewDocumentPageDisplayTile(value,tile,signal),revalidate:async signal=>{await previousDrain;signal.throwIfAborted();await value.revalidate(signal);},release:tile=>{tile.image.src='';},changed:()=>{if(active)setPageDisplayContent(cache.state);}});pageDisplayRef.current=cache;
    return()=>{active=false;if(pageDisplayRef.current===cache)pageDisplayRef.current=null;pageDisplayDrain.current=cache.close();};
  },[pageDisplay?.key,thumbnail,visible]);
  useEffect(()=>{const cache=pageDisplayRef.current;if(!cache||!pageDisplay||!measured||thumbnail||!visible)return;
    try{const frame=pageDisplay.binding.frame;cache.update(cadComparisonLodPlan({identity:pageDisplay.key,primaryFrame:frame,secondaryFrame:frame,canonicalToView:[1,0,0,1,0,0],parentBounds:[0,0,frame.width,frame.height],matrix:[1,0,0,1,0,0],view:renderView,viewport:size,devicePixelRatio,maxDensity:64}),100);}
    catch{setPageDisplayContent({identity:pageDisplay.key,planKey:null,tiles:[],pending:0,failed:true,limited:true});}
  },[pageDisplay?.key,renderView,size.width,size.height,measured,thumbnail,visible,devicePixelRatio]);
  // Resolution follows the existing camera. A tile commit only repaints; it never fits or resets zoom/pan.
  useEffect(()=>{let active=true;setComparisonLodContent(null);if(!comparison?.lod||thumbnail||!visible)return;const value=comparison,previousDrain=Promise.all([comparisonLodDrain.current,pageDisplayDrain.current]);
    const cache=new CadComparisonLodCache<CadPreviewVisualComparisonTile>({read:(tile,signal)=>cadPreviewVisualComparisonTile(value,tile,signal),...(value.lod?.readBatch?{readBatch:(tiles,signal)=>cadPreviewVisualComparisonTiles(value,tiles,signal)}:{}),revalidate:async signal=>{await previousDrain;signal.throwIfAborted();await value.revalidate(signal);},release:tile=>{for(const image of tile.images)image.src='';},changed:()=>{if(active)setComparisonLodContent(cache.state);}});comparisonLodRef.current=cache;
    return()=>{active=false;if(comparisonLodRef.current===cache)comparisonLodRef.current=null;comparisonLodDrain.current=cache.close();};
  },[comparison?.key,thumbnail,visible]);
  useEffect(()=>{const cache=comparisonLodRef.current;if(!cache||!comparison?.lod||!measured||thumbnail||!visible)return;
    try{let plan=cadComparisonLodPlan({identity:comparison.key,primaryFrame:comparison.lod.binding.primaryFrame,secondaryFrame:comparison.lod.binding.secondaryFrame,canonicalToView:comparison.lod.canonicalToView,parentBounds:comparison.lod.binding.parentBounds,matrix:comparison.lod.binding.renderPolicy.matrix,view:renderView,viewport:size,devicePixelRatio});
      const overviewDensity=1/Math.hypot(comparison.imageToView[0],comparison.imageToView[1]);if(plan.pixelsPerPagePoint<=overviewDensity)plan={...plan,key:JSON.stringify([plan.identity,plan.pixelsPerPagePoint,'overview']),tiles:[]};cache.update(plan,100);
    }catch{setComparisonLodContent({identity:comparison.key,planKey:null,tiles:[],pending:0,failed:true,limited:true});}
  },[comparison?.key,renderView,size.width,size.height,measured,thumbnail,visible,devicePixelRatio]);
  useEffect(
    () => () => {
      if (redrawTimerRef.current !== null) window.clearTimeout(redrawTimerRef.current);
      if (interactiveFrameRef.current !== null) cancelAnimationFrame(interactiveFrameRef.current);
    },
    []
  );
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(Boolean(entry?.isIntersecting && entry.intersectionRatio >= 0.05)),
      { rootMargin: "80px", threshold: [0, 0.05] }
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, [large]);
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let resizeFrame = 0;
    const readPixelRatio=()=>{const next=Number.isFinite(window.devicePixelRatio)&&window.devicePixelRatio>0?window.devicePixelRatio:1;setDevicePixelRatio(current=>current===next?current:next);return next;};
    let resolutionQuery:MediaQueryList|null=null;
    const observeResolution=()=>{resolutionQuery?.removeEventListener?.('change',resolutionChanged);resolutionQuery=typeof window.matchMedia==='function'?window.matchMedia('(resolution: '+readPixelRatio()+'dppx)'):null;resolutionQuery?.addEventListener?.('change',resolutionChanged);};
    const resolutionChanged=()=>{observeResolution();resize();};
    const resize = () => {
      readPixelRatio();
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        const measuredWidth = Math.round(stage.clientWidth), measuredHeight = Math.round(stage.clientHeight);
        if (![measuredWidth, measuredHeight].every(value => Number.isFinite(value) && value > 0)) return;
        setSize((current) => {
          // CSS controls the visible stage size. Retain the initial/last size while hidden.
          const width = measuredWidth > 0 ? measuredWidth : current.width,
            height = measuredHeight > 0 ? measuredHeight : current.height;
          return current.width === width && current.height === height ? current : { width, height };
        });
        setMeasured(true);
      });
    };
    observeResolution();resize();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(stage);
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(resizeFrame);
      observer?.disconnect();
      resolutionQuery?.removeEventListener?.("change",resolutionChanged);
      window.removeEventListener("resize", resize);
    };
  }, [large, thumbnail]);
  useEffect(() => scheduleCadCanvasPaint({
    appearance, originalPaper: Boolean(coordinateFrame),
    canvasRef, visible, measured, raster, rasterImage,
    embeddedOleBitmaps,
    renderView, renderGenerationRef, renderBusyRef, devicePixelRatio, size,
    large, thumbnail, paintItems, comparison, comparisonImage,
    comparisonLodContent, regionImage, pageDisplay, pageDisplayContent, hidden, onlyLayers,
    drawItems, renderedViewRef, renderPaddingRef, presentView, viewRef,
    hitsRef, interactionMetricsRef, setRenderReady, dragRef, interactionRef,
    requestInteractiveView
  }), [appearance, coordinateFrame, drawItems, paintItems, hidden, large, thumbnail, measured, presentView, requestInteractiveView, renderView, size, visible,rasterKey,rasterImage,regionImage,comparison,comparisonImage,comparisonLodContent,pageDisplay,pageDisplayContent,devicePixelRatio,embeddedOleBitmaps]);
  const zoom = useCallback(
    (factor: number, x = size.width / 2, y = size.height / 2, delay = 0) => {
      manualCameraRef.current = true;
      const baselineScale = fitted(bounds, size.width, size.height,cameraInsets).scale;
      requestView(cadZoomViewAtPoint(viewRef.current, factor, x, y, baselineScale / 8, Math.max(baselineScale * 512, fitScaleRef.current * 512)), delay);
    },
    [bounds, requestView, size,cameraInsets]
  );
  useEffect(() => {
    const surface = interactionRef.current;
    if (!surface) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if(dragRef.current?.mode==="box")return;
      const box = stageRef.current?.getBoundingClientRect() ?? surface.getBoundingClientRect();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1);
      const factor = Math.min(Math.max(Math.exp(-delta * 0.0015), 0.75), 4 / 3);
      surface.dataset.interaction = "wheel";
      if (canvasRef.current) canvasRef.current.dataset.interaction = "wheel";
      zoom(factor, event.clientX - box.left, event.clientY - box.top, 90);
    };
    surface.addEventListener("wheel", handleWheel, { passive: false });
    return () => surface.removeEventListener("wheel", handleWheel);
  }, [size.height, zoom]);
  return (
    <div
      ref={rootRef}
      data-drawing-appearance={appearance}
      data-drawing-navigation={navigation}
      className={`agent-studio-editor__cad-engine${large ? " is-large" : ""}${thumbnail ? " is-thumbnail" : ""}${pdfPage&&!thumbnail?" is-pdf":""}${presentation?.review && !presentation.review.readOnly && !thumbnail ? " has-review" : ""}${sourceDetailsTarget&&pdfPage&&!comparison&&!thumbnail?" has-external-source-details":""}`}
      aria-busy={!renderReady}
    >
      {presentation?.review && !presentation.review.readOnly && !thumbnail ? <div className="cad-review-toolbar-slot" ref={setReviewToolbar}/> : null}
      <div ref={stageRef} className="agent-studio-editor__cad-engine-stage">
        <canvas aria-label={i18n.t("agentStudio.cad.vectorCanvas")} ref={canvasRef} />
        {!thumbnail && presentation?.review ? <CadReviewEditor key={presentation.review.bindingKey??presentation.review.document.sourceSha256} document={presentation.review.document} onChange={presentation.review.onChange}
          nativeMeasurements={nativeMeasurements} focusMarkId={presentation.review.focusMarkId} readOnly={presentation.review.readOnly} editingRequest={presentation.review.editingRequest} applicationTools={presentation.review.applicationTools}
          locale={i18n.locale} view={renderView} viewRef={viewRef} transformRef={reviewViewRef} toolbarTarget={reviewToolbar}
          onZoom={(factor,x,y)=>zoom(factor,x,y)} exportPdf={async()=>{
            if(!stageRef.current||!canvasRef.current)throw new Error("Drawing export is unavailable.");
            return cadReviewCapture(stageRef.current,canvasRef.current,viewRef.current,renderedViewRef.current,presentation.review!.document.sourceSha256);
          }} /> : null}
        {rasterError ? <div className="agent-studio-editor__cad-engine-rendering" role="alert">{rasterError}</div> : !renderReady ? (
          <div className="agent-studio-editor__cad-engine-rendering" role="status">
            {i18n.t("agentStudio.cadViewer.loading")}
          </div>
        ) : null}
        <div
          aria-label={i18n.t("agentStudio.cad.interactionSurface")}
          className="agent-studio-editor__cad-engine-interaction"
          tabIndex={navigation==="blender"||nativeObjectPicking?0:undefined}
          data-box-armed={boxArmed||undefined}
          data-cad-drawing-navigation={navigation}
          data-object-pick={nativeObjectPicking||undefined}
          style={nativeObjectPicking?{"--cad-object-pick-cursor":CAD_OBJECT_PICK_CURSOR} as CSSProperties:undefined}
          ref={interactionRef}
          onPointerEnter={event=>{if(nativeObjectPicking&&cadCanFocusPickSurface(document.activeElement))event.currentTarget.focus({preventScroll:true});}}
          onPointerLeave={clearObjectHover}
          onBlur={clearObjectHover}
          onKeyDown={event=>{
            if(navigation!=="blender"&&!nativeObjectPicking||event.target!==event.currentTarget)return;
            if(boxArmed&&event.code==="Escape"){
              const drag=dragRef.current;
              if(drag?.mode==="box"){
                dragRef.current=null;
                interactionMetricsRef.current?.end();
                if(event.currentTarget.hasPointerCapture?.(drag.pointerId))event.currentTarget.releasePointerCapture(drag.pointerId);
                delete event.currentTarget.dataset.interaction;
                if(canvasRef.current)delete canvasRef.current.dataset.interaction;
              }
              setBoxArmed(false);setSelectionBox(null);
            }else if(dragRef.current)return;
            else if(nativeObjectPicking&&!boxArmed&&event.code==="Space"&&event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&objectPointer.current){
              if(pickObject(objectPointer.current,true).count<=1)return;
            }else if(nativeObjectPicking&&event.code==="Escape"&&!event.altKey){
              if(objectChoice)closeObjectChoice();else{clearObjectHover();clearSourceSelection();}
            }
            else if(onMeasureEntity&&!pdfPage&&!comparison&&!boxArmed&&!event.altKey&&!event.shiftKey&&
              (event.code==="KeyA"||event.code==="KeyI"&&(event.ctrlKey||event.metaKey))){
              selectVisibleSource(event.code==="KeyI");
            }else if(event.ctrlKey||event.metaKey)return;
            else if(onMeasureEntity&&!pdfPage&&!comparison&&event.code==="KeyB"&&!event.altKey&&!event.shiftKey){
              setBoxArmed(true);
            }else if(onMeasureEntity&&!pdfPage&&visibleSelection.length&&
              ((event.code==="KeyA"&&event.altKey&&!event.shiftKey)||(event.code==="Escape"&&!event.altKey))){
              clearSourceSelection();
            }else if(event.altKey)return;
            else if(event.code==="Home"){
              manualCameraRef.current=true;fit();
            }else if(event.code==="NumpadDecimal"){
              let selected:Bounds|null=null;
              for(const item of visibleSelection){if(!finiteBounds(item.bounds))continue;
                const b=item.bounds;selected=selected?[Math.min(selected[0],b[0]),Math.min(selected[1],b[1]),Math.max(selected[2],b[2]),Math.max(selected[3],b[3])]:[...b];}
              if(!selected)return;manualCameraRef.current=true;focusSource(selected);
            }else return;
            event.preventDefault();event.stopPropagation();
          }}
          onPointerDown={(event) => {
            if (event.button > 1 || dragRef.current) return;
            if(objectChoice)setObjectChoice(undefined);
            // Single-finger navigation remains usable without a middle mouse button.
            const mode=(navigation==="blender"||nativeObjectPicking)&&event.button===0&&event.pointerType!=="touch"?(boxArmed?"box":"select"):"pan";
            interactionMetricsRef.current?.begin();
            event.preventDefault();
            if(mode!=="select")clearObjectHover();
            if(navigation==="blender"||nativeObjectPicking)event.currentTarget.focus({preventScroll:true});
            event.currentTarget.setPointerCapture(event.pointerId);
            event.currentTarget.dataset.interaction = mode;
            if (canvasRef.current) canvasRef.current.dataset.interaction = mode;
            dragRef.current = {
              pointerId: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              view: viewRef.current,
              moved: false,
              mode,
              boxScene:mode==="box"?scene:undefined,
              pickOnClick:!nativeObjectPicking&&navigation==="legacy"||event.button===0
            };
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if(!drag){if(nativeObjectPicking&&!boxArmed&&event.pointerType!=="touch")previewObject(event.clientX,event.clientY);return;}
            if(drag.pointerId!==event.pointerId)return;
            interactionMetricsRef.current?.input(event.nativeEvent.timeStamp, event.nativeEvent.isTrusted);
            event.preventDefault();
            const dx = event.clientX - drag.x,
              dy = event.clientY - drag.y;
            if (Math.abs(dx) + Math.abs(dy) > 3) {
              drag.moved = true;
              clearObjectHover();
            }
            if(drag.mode==="box"&&drag.boxScene===scene&&drag.moved){
              const rect=stageRef.current!.getBoundingClientRect();
              const x=drag.x-rect.left,y=drag.y-rect.top;
              setSelectionBox([Math.min(x,x+dx),Math.min(y,y+dy),Math.max(x,x+dx),Math.max(y,y+dy)]);
            }
            if (drag.moved&&drag.mode==="pan") manualCameraRef.current = true;
            if (drag.moved&&drag.mode==="pan") requestInteractiveView({ ...drag.view, x: drag.view.x + dx, y: drag.view.y + dy });
          }}
          onPointerUp={(event) => {
            const drag = dragRef.current;
            if (!drag || drag.pointerId !== event.pointerId) return;
            interactionMetricsRef.current?.end();
            dragRef.current = null;
            if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
            delete event.currentTarget.dataset.interaction;
            if (canvasRef.current) delete canvasRef.current.dataset.interaction;
            if(drag.mode==="box"){
              setBoxArmed(false);setSelectionBox(null);
              if(!drag.moved||drag.boxScene!==scene)return;
              const rect=stageRef.current!.getBoundingClientRect(),view=viewRef.current;
              const minX=(Math.min(drag.x,event.clientX)-rect.left-view.x)/view.scale;
              const maxX=(Math.max(drag.x,event.clientX)-rect.left-view.x)/view.scale;
              const minY=(view.y-Math.max(drag.y,event.clientY)+rect.top)/view.scale;
              const maxY=(view.y-Math.min(drag.y,event.clientY)+rect.top)/view.scale;
              const enclosed=[...visibleItems].filter(({bounds})=>bounds&&
                bounds[0]>=minX&&bounds[1]>=minY&&bounds[2]<=maxX&&bounds[3]<=maxY);
              manualSelectionRef.current=true;setSelectedHandleMatch(null);
              const subtract=event.ctrlKey||event.metaKey,add=event.shiftKey;
              setSelectedItems(current=>{
                if(subtract){
                  const removed=new Set(enclosed);
                  return current.filter(item=>!removed.has(item));
                }
                return add?[...new Set([...current,...enclosed])]:enclosed;
              });
              return;
            }
            if (drag?.moved) {
              if(drag.mode==="pan")requestView(viewRef.current);
              return;
            }
            if(!drag.pickOnClick)return;
            const box = stageRef.current?.getBoundingClientRect() ?? event.currentTarget.getBoundingClientRect(),
              x = event.clientX - box.left,
              y = event.clientY - box.top;
            if(comparison)return;
            if(pdfPage){
              const picked=cadPdfNativePickAtPoint({native:nativeSelection,sourceSha256,coordinateFrame,drawItems,hidden,view:viewRef.current,screenPoint:[x,y]});
              manualSelectionRef.current=true;setSelectedHandleMatch(null);setNativePick(picked);setSelectedItems(picked.candidates[0]??[]);
              return;
            }
            if(nativeObjectPicking){
              const result=pickObject([x,y]);
              if(!event.shiftKey&&result.count>1&&(event.ctrlKey||event.metaKey||!result.cycle&&cadCloseObjectHits(result.hits,result.pixelsPerUnit))){
                setObjectChoice({hits:result.hits.map(candidate=>candidate.hit),anchor:[x,y],active:0});
              }else applyPickedObject(result.item,event.shiftKey);
              return;
            }
            const presentation = cadViewPresentationTransform(renderedViewRef.current, viewRef.current),
              hitX = (x - presentation.x) / presentation.scale,
              hitY = (y - presentation.y) / presentation.scale;
            const hit = cadPickPaintedItem(hitsRef.current,renderedViewRef.current,hitX,hitY,5/presentation.scale);
            manualSelectionRef.current = true;
            setSelectedHandleMatch(null);
            setSelectedItems(current=>event.shiftKey&&onMeasureEntity
              ? hit ? current.includes(hit)?current.filter(item=>item!==hit):[...current,hit] : current
              : hit ? [hit] : []);
          }}
          onPointerCancel={(event) => {
            if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return;
            if(dragRef.current.mode==="box"){setBoxArmed(false);setSelectionBox(null);}
            interactionMetricsRef.current?.end();
            dragRef.current = null;
            delete event.currentTarget.dataset.interaction;
            if (canvasRef.current) delete canvasRef.current.dataset.interaction;
            requestView(viewRef.current);
          }}
          onLostPointerCapture={(event) => {
            if (!dragRef.current || dragRef.current.pointerId !== event.pointerId) return;
            if(dragRef.current.mode==="box"){setBoxArmed(false);setSelectionBox(null);}
            interactionMetricsRef.current?.end();
            dragRef.current = null;
            delete event.currentTarget.dataset.interaction;
            if (canvasRef.current) delete canvasRef.current.dataset.interaction;
            requestView(viewRef.current);
          }}
        />
        {boxArmed&&<div className="cad-source-box-selection-hint" role="status">
          {zh?"拖框选中图元，Shift 追加，Ctrl／⌘ 减选，Esc 取消":"Drag to select enclosed entities. Shift adds, Ctrl/⌘ removes, Esc cancels."}
        </div>}
        {selectionBox&&<div aria-hidden="true" className="cad-source-box-selection" style={{left:selectionBox[0],top:selectionBox[1],
          width:selectionBox[2]-selectionBox[0],height:selectionBox[3]-selectionBox[1]}}/>}
        {nativeObjectPicking&&hoverHit&&<svg className="cad-source-object-hover" width={size.width} height={size.height} aria-hidden="true"
          data-review-transient="true" data-preselected-handle={hoverHit.item.entity[0]}>
          {hoverPath?<g transform={`translate(${viewRef.current.x} ${viewRef.current.y}) scale(${viewRef.current.scale} ${-viewRef.current.scale})`}>
            <path d={hoverPath.d} transform={`matrix(${hoverHit.item.matrix.join(" ")})`} fill="none" stroke="#1689b3" strokeWidth={3} vectorEffect="non-scaling-stroke"/>
          </g>:hoverProjection&&<rect x={hoverHit.bounds[0]*hoverProjection.scale+hoverProjection.x-2}
            y={hoverHit.bounds[1]*hoverProjection.scale+hoverProjection.y-2}
            width={(hoverHit.bounds[2]-hoverHit.bounds[0])*hoverProjection.scale+4}
            height={(hoverHit.bounds[3]-hoverHit.bounds[1])*hoverProjection.scale+4} fill="none" stroke="#1689b3" strokeWidth={2} strokeDasharray="4 3"/>}
        </svg>}
        {nativeObjectPicking&&!objectChoice&&objectHover&&objectHover.count>1&&<div className="cad-source-box-selection-hint cad-source-overlap-hint">
          {zh?`重叠候选 ${objectHover.index+1}/${objectHover.count} · Shift+空格切换 · Ctrl+单击看候选`:`Overlapping objects ${objectHover.index+1}/${objectHover.count} · Shift+Space to cycle · Ctrl-click for choices`}
        </div>}
        {nativeObjectPicking&&objectChoice&&<CadOverlapChooser label={zh?'选择重叠图元':'Choose overlapping object'}
          anchor={objectChoice.anchor} viewport={size} active={objectChoice.active}
          options={objectChoice.hits.map(({item},index)=>({id:`${item.entity[0]}:${index}`,
            label:`${(zh&&chinesePickKinds[item.entity[1]])||item.entity[1]} ${item.entity[0]}`,detail:scene.layers[item.entity[2]]}))}
          onPreview={active=>setObjectChoice(current=>current&&current.active!==active?{...current,active}:current)}
          onPick={index=>{const item=objectChoice.hits[index]?.item;if(item&&visibleItems.has(item))applyPickedObject(item,false);closeObjectChoice();}}
          onClose={closeObjectChoice}/>}
        {!thumbnail&&sourceEdge?<svg width={size.width} height={size.height} aria-hidden="true" data-review-transient="true"
          style={{position:"absolute",inset:0,pointerEvents:"none"}}>
          <g ref={sourceEdgeViewRef} transform={`translate(${viewRef.current.x} ${viewRef.current.y}) scale(${viewRef.current.scale} ${-viewRef.current.scale})`}>
            {sourceEdgeHighlights.map(([a,b],index)=><line key={index} data-cad-source-edge x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]}
              stroke="#e07815" strokeWidth={4} vectorEffect="non-scaling-stroke" strokeLinecap="butt"/>)}
          </g>
        </svg>:null}
        {!thumbnail && evidenceBoxes.length ? <svg width={size.width} height={size.height} aria-hidden="true"
          data-preview-evidence="display-only" data-review-transient="true" style={{position:"absolute",inset:0,pointerEvents:"none",overflow:"hidden"}}>
          <g ref={evidenceViewRef} transform={`translate(${viewRef.current.x} ${viewRef.current.y}) scale(${viewRef.current.scale} ${-viewRef.current.scale})`}>
            {evidenceBoxes.map(({box,channel,focused}) => <polygon key={`${channel}:${box.id}`} points={box.points.map(point => point.join(",")).join(" ")}
              fill="none" stroke={box.color} strokeWidth={focused?3:1.5} vectorEffect="non-scaling-stroke"
              data-preview-evidence-id={box.id} data-preview-evidence-channel={channel} data-preview-evidence-focused={focused?"true":undefined}
              data-world-bounds={box.bounds.join(",")}><title>{box.label}</title></polygon>)}
          </g>
        </svg> : null}
        {!thumbnail && (annotations||sourceAreaBoundary) ? <>
          <svg className="agent-studio-editor__cad-annotation-paths" width={size.width} height={size.height} aria-hidden="true"
            data-annotation-records={new Set(annotations?.marks.map(m => m.id)).size}
            data-annotation-mapped={new Set(annotationPaths.map(p => p.mark.id)).size}
            data-annotation-hidden={annotations?.hiddenGroupIds.length??0}>
            <g ref={annotationViewRef} transform={`translate(${viewRef.current.x} ${viewRef.current.y}) scale(${viewRef.current.scale} ${-viewRef.current.scale})`}>
              {annotations&&annotationPaths.map(({mark, item, path, bounds}, index) => <path key={`${mark.id}:${index}`} d={path.d}
                transform={`matrix(${item.matrix.join(" ")})`} stroke={mark.color} fill="none" vectorEffect="non-scaling-stroke"
                strokeWidth={annotations.focusIds.includes(mark.id) ? 5 : 3} strokeOpacity={annotations.focusIds.length && !annotations.focusIds.includes(mark.id) ? 0.5 : 0.95}
                strokeDasharray={mark.blocked ? "8 5" : undefined}
                data-annotation-id={mark.id} data-annotation-group={mark.groupId} data-annotation-handle={mark.handle}
                data-annotation-color={mark.color} data-annotation-blocked={mark.blocked ? "true" : undefined}
                data-station-start={mark.startStation} data-station-end={mark.endStation} data-world-bounds={bounds.join(",")} />)}
              {sourceAreaBoundary?<g data-cad-area-boundary={sourceAreaBoundary.spaceId}>
                {sourceAreaBoundary.rings.map((path,i)=><path key={i} d={path} stroke="#316bd4" strokeWidth={2} vectorEffect="non-scaling-stroke" fill="none"/>)}
                {sourceAreaBoundary.closures.map((path,i)=><path key={i} data-cad-area-inferred-closure d={path} stroke="#b95112" strokeWidth={4} strokeDasharray="5 3" vectorEffect="non-scaling-stroke" fill="none"/>)}
              </g>:null}
            </g>
          </svg>
          {annotations&&unmappedAnnotations ? <div className="agent-studio-editor__cad-annotation-warning" role="status">
            {annotations.labels.unmapped}: {unmappedAnnotations}
          </div> : null}
        </> : null}
        {!thumbnail && visibleSelection.length > 0 ? <>
          <svg className="agent-studio-editor__cad-selection-ranges" ref={selectionOverlayRef}
            width={size.width} height={size.height} aria-hidden="true">
            {visibleSelection.map((item, index) => {
              if((onMeasureEntity||nativeObjectPicking)&&index>=200&&item!==locatedMeasurement)return null;
              const range = cadSelectionScreenRange(item.bounds!, viewRef.current);
              return range ? <rect key={index} data-selection-range={index} data-selection-handle={item.entity[0]} data-measurement-located={locatedMeasurement===item||undefined}
                data-selection-type={item.entity[1]} data-world-bounds={item.bounds!.join(",")}
                x={range.left} y={range.top} width={range.width} height={range.height} /> : null;
            })}
          </svg>
          <div className="agent-studio-editor__cad-selection-label" role="status" aria-live="polite"
            aria-label={i18n.t("agentStudio.cadViewer.properties")}>
            <div>
              <span><strong>{i18n.t("agentStudio.cadViewer.entityHandle")}</strong> {[...new Set(((onMeasureEntity||nativeObjectPicking)?visibleSelection.slice(0,5):visibleSelection).map(item => item.entity[0]))].join(", ")}</span>
              <span><strong>{i18n.t("agentStudio.cadViewer.entityType")}</strong> {[...new Set(visibleSelection.map(item => item.entity[1]))].join(", ")}</span>
              {visibleSelection.length > 1 ? <span>{nativeObjectPicking?(zh?`已选 ${visibleSelection.length} 个图元`:`${visibleSelection.length} selected objects`):measureHandles.length>1
                ? zh?`已选 ${measureHandles.length} 个图元`:`${measureHandles.length} selected entities`
                : i18n.t("agentStudio.cadViewer.matchingRanges", { count: visibleSelection.length })}</span> : null}
            </div>
            {(onMeasureEntity||nativeObjectPicking)&&!pdfPage&&(selectionTypes.length>1||selectionLayers.length>1)?<HTMLSelect
              minimal className="cad-source-selection-filter" aria-label={zh?"筛选当前选区":"Filter current selection"} value="" onChange={event=>narrowSourceSelection(event.currentTarget.value)}>
              <option value="">{zh?"保留类型或图层":"Keep type or layer"}</option>
              {selectionTypes.length>1?<optgroup label={zh?"图元类型":"Entity type"}>
                {selectionTypes.map(type=><option key={type} value={`t:${type}`}>{type}</option>)}
              </optgroup>:null}
              {selectionLayers.length>1?<optgroup label={zh?"图层":"Layer"}>
                {selectionLayers.map(layer=><option key={layer} value={`l:${layer}`}>{scene.layers[layer]??"0"}</option>)}
              </optgroup>:null}
            </HTMLSelect>:null}
            {nativeObjectPicking&&<>
              <Button small minimal icon="multi-select" text={zh?'选择类似图元':'Select similar objects'} disabled={!samples.length} onClick={selectSimilarSource}/>
              <Button small minimal icon="calculator" active={selectionMeasurements} aria-expanded={selectionMeasurements}
                text={zh?'量测所选':'Measure selection'} onClick={()=>setSelectionMeasurements(open=>!open)}/>
              {selectionMeasurements&&<CadSourceSelectionMeasurements items={visibleSelection} layers={scene.layers} locale={i18n.locale}
                onLocate={item=>{if(!visibleItems.has(item)||!finiteBounds(item.bounds))return;manualCameraRef.current=true;setLocatedMeasurement(item);focusSource(item.bounds);}}/>}
            </>}
            {onMeasureEntity&&blockMeasurement?<Button small minimal icon="calculator"
              text={zh?"查看块内量测":"View block member quantities"}
              onClick={()=>onMeasureEntity(blockMeasurement.memberHandle,blockMeasurement.rootInsertHandle)}/>:null}
            {onMeasureEntity&&measureHandles.length?
              <Button small minimal icon="calculator" text={measureEntityLabel} aria-label={measureEntityLabel}
                disabled={measureHandles.length>20} title={measureHandles.length>20?(zh?"每次最多读取 20 个图元":"Select at most 20 entities per query"):undefined}
                onClick={()=>onMeasureEntity(measureHandles.join(","))}/>:null}
            <Button aria-label={i18n.t("agentStudio.lite.clearSelection")} icon="cross" minimal small
              onClick={clearSourceSelection} />
          </div>
        </> : null}
        {!thumbnail ? <div className="agent-studio-editor__cad-engine-toolbar">
          {onMeasureEntity&&navigation==="blender"&&!pdfPage&&!comparison?<Button
            aria-label={zh?"框选图元":"Box select entities"} title={zh?"框选图元（B）":"Box select entities (B)"}
            icon="selection" small minimal active={boxArmed} aria-pressed={boxArmed}
            onClick={()=>{if(!dragRef.current){setBoxArmed(previous=>!previous);interactionRef.current?.focus({preventScroll:true});}}}/>:null}
          <Button
            aria-label={i18n.t("agentStudio.cad.zoomIn")}
            icon="zoom-in"
            minimal
            small
            onClick={() => zoom(1.25, size.width / 2, size.height / 2, 90)}
          />
          <Button
            aria-label={i18n.t("agentStudio.cad.zoomOut")}
            icon="zoom-out"
            minimal
            small
            onClick={() => zoom(0.8, size.width / 2, size.height / 2, 90)}
          />
          <Button aria-label={i18n.t("agentStudio.cad.fitDrawing")} icon="zoom-to-fit" minimal small
            onClick={() => { manualCameraRef.current = true; fit(); }} />
          <span ref={zoomLabelRef} data-zoom-reference={workingZoomRef.current ? "working-view" : "full-drawing"} title={workingZoomRef.current?.initial ? initialZoomTitle : workingZoomRef.current ? workingZoomTitle : fullZoomTitle}>{zoomLabel(viewRef.current.scale, fitScaleRef.current)}</span>
        </div> : null}
        {!thumbnail && !raster ? <div className="agent-studio-editor__cad-handle-search" data-cad-handle-search="visible"
          data-search-status={searchPending ? "searching" : search.trim() ? "ready" : "idle"}>
          <div className="agent-studio-editor__cad-handle-search-input">
            <input type="search" aria-label={i18n.t("agentStudio.cadViewer.searchHandles")}
              placeholder={i18n.t("agentStudio.cadViewer.searchHandles")} value={search}
              onChange={event => setSearch(event.target.value)} />
            <Button icon="cross" small minimal disabled={!search} aria-label={i18n.t("common.cancel")} onClick={cancelSearch} />
          </div>
          {searchPending ? <div role="status">{i18n.t("agentStudio.cadViewer.searchPending")}</div> : search.trim() ?
            <div className="agent-studio-editor__cad-handle-search-results" aria-label={i18n.t("common.search")}>
              {searchResults.matches.length ? searchResults.matches.map(match => <div key={match.key}>
                <button type="button" disabled={!match.bounds} aria-pressed={selectedHandleMatch?.key === match.key} data-source-handle={match.handle} data-source-instance={match.key}
                  data-source-members={match.memberCount} onClick={() => {
                    if (!match.bounds) return;
                    manualSelectionRef.current = true; manualCameraRef.current = true;
                    setSelectedHandleMatch(match); setSelectedItems(match.items);
                    focusSource(match.bounds);
                  }}>
                  <strong>{match.handle} · {match.entityType}</strong>{match.blockName ? <span> · {match.blockName}</span> : null}
                  {match.kind !== "source-null" ? <small>{i18n.t("agentStudio.cadViewer.instance")} {match.instanceOrdinal + 1}
                    {match.ancestorInstances.length ? ` · ${i18n.t("agentStudio.cadViewer.ancestor")}: ${match.ancestorInstances.map(item => item.handle).join(" → ")}` : ""}
                    {` · ${i18n.t("agentStudio.cadViewer.members")}: ${match.memberCount}`}</small> : null}
                </button>
                {match.kind === "source-null" ? <small role="status">{i18n.t("agentStudio.cadViewer.sourceZeroTarget")}</small> : null}
              </div>) : <div role="status">{i18n.t("agentStudio.cadViewer.noHandleMatches")}</div>}
              {searchResults.truncated ? <small>{i18n.t("agentStudio.cadViewer.searchResultLimit", { count: 40 })}</small> : null}
            </div> : null}
          {selectedHandleMatch ? <div className="agent-studio-editor__cad-handle-search-selection" role="status"
            data-selected-source-handle={selectedHandleMatch.handle} data-selected-source-instance={selectedHandleMatch.key}
            data-source-member-ranges={selectedHandleMatch.items.length}
            data-source-instance-bounds={selectedHandleMatch.bounds?.join(",")}>
            <strong>{selectedHandleMatch.handle} · {selectedHandleMatch.entityType}</strong>
            <div>{i18n.t("agentStudio.cadViewer.matchingRanges", { count: selectedHandleMatch.items.length })}</div>
            <div>{i18n.t("agentStudio.cadViewer.members")}: {[...new Set(selectedHandleMatch.items.map(item => item.entity[0]))].slice(0,12).join(", ")}
              {selectedHandleMatch.memberCount > 12 ? " …" : ""}</div>
          </div> : null}
        </div> : null}
      </div>
      {large ? (
        <aside className={`agent-studio-editor__cad-engine-sidebar${showOverview&&!pdfPage ? " has-overview" : ""}`}>
          {showOverview&&!pdfPage ? <button type="button" className="agent-studio-editor__cad-overview"
            aria-label={i18n.t("agentStudio.cad.fitDrawing")} title={i18n.t("agentStudio.cad.fitDrawing")}
            onClick={() => { manualCameraRef.current = true; fit(); }}>
            <CadCanvas scene={scene} large={false} thumbnail />
          </button> : null}
          <h4>
            {pdfPage?PDF_NATIVE_LAYER_COPY[i18n.locale]:i18n.t("agentStudio.cadViewer.layers")} <span>{scene.layers.length}</span>
          </h4>
          <div className="agent-studio-editor__cad-engine-layers">
            {layerTools&&<CadLayerTools zh={zh} query={layerQuery} onQuery={setLayerQuery} shown={filteredLayers.length} total={scene.layers.length}
              filter={layerFilter} onFilter={setLayerFilter} marked={marks.ids.length} onMarkFiltered={()=>marks.mark(filteredLayers.map(layer=>layer.index))} onClearMarks={marks.clear}
              blocked={!!onlyLayers}
              onLocate={selectionLayers.length===1?()=>{setLayerQuery('');setLayerFilter('all');setLayerLocation({scene,index:selectionLayers[0]!});}:undefined}
              onIsolate={isolationTargets.length?()=>setLayerIsolation({scene,ids:new Set(isolationTargets)}):undefined}
              onRestore={onlyLayers?()=>setLayerIsolation(undefined):undefined}
              onVisibility={visible=>setLayersVisible(marks.ids.length?marks.ids:filteredLayers.map(layer=>layer.index),visible)}/>}
            <div className="cad-source-layer-list" ref={layerList} data-layer-isolated={onlyLayers?'true':undefined}>
              {filteredLayers.map(({name,index,visible})=><div className="cad-layer-row" data-cad-layer={index} data-layer-marked={marks.ids.includes(index)||undefined}
                data-layer-located={layerLocation?.scene===scene&&layerLocation.index===index?'true':undefined} key={`${index}-${name}`}>
                <Checkbox checked={visible} label={name} disabled={!!onlyLayers}
                  onChange={()=>setLayersVisible([index],hidden.has(index))}/>
                {layerTools&&<CadLayerMark name={name} zh={zh} marked={marks.ids.includes(index)} onToggle={()=>marks.toggle(index)}/>}
              </div>)}
              {!filteredLayers.length&&<p>{zh?'没有匹配的图层':'No matching layers'}</p>}
            </div>
          </div>
          <h4>{i18n.t("agentStudio.cadViewer.properties")}</h4>
          {selected ? (
            <dl>
              <dt>{i18n.t("agentStudio.cadViewer.entityType")}</dt>
              <dd>{selected.entity[1]}</dd>
              <dt>{i18n.t("agentStudio.cadViewer.entityHandle")}</dt>
              <dd>{selected.entity[0]}</dd>
              <dt>{i18n.t("agentStudio.cadViewer.entityLayer")}</dt>
              <dd>{selected.layer}</dd>
            </dl>
          ) : (
            <p>{i18n.t("agentStudio.cadViewer.selectEntity")}</p>
          )}
        </aside>
      ) : null}
      {!thumbnail&&comparison?<div className="agent-studio-editor__cad-annotation-warning" role="status" aria-live="polite" style={{position:"static",gridColumn:"1 / -1"}}
        data-visual-comparison={comparisonImage?"ready":comparisonFailed===comparison.key?"fallback":"loading"} data-comparison-result-id={comparison.binding.comparisonResultId}
        data-comparison-result-sha256={comparison.binding.comparisonResultSha256} data-comparison-mode={comparison.mode} data-comparison-opacity={comparison.opacity}
        data-comparison-grid={comparison.pixelWidth+","+comparison.pixelHeight} data-comparison-coverage-bounds={comparison.coverageBounds.join(",")}
        data-comparison-image-to-view={comparison.imageToView.join(",")} data-comparison-focus-region={comparison.focusRegionId}
        data-comparison-focus-bounds={comparison.focusBounds?.join(",")} data-comparison-page-fingerprint={comparison.binding.frame.pageFingerprint}
        data-comparison-read-only="true" data-comparison-quantity-eligible="false" data-comparison-resolution={comparison.lod?(comparisonLodContent?.failed?"fallback":comparisonLodContent?.pending?"loading":comparisonLodContent?.limited?"limited":comparisonLodContent?"ready":"loading"):"overview"} data-comparison-hd-transport={typeof comparison.lod?.readBatch==="function"?"batch":"single"} data-comparison-hd-tiles={comparisonLodContent?.tiles.length??0} data-comparison-hd-pending={comparisonLodContent?.pending??0}>
        <strong>{comparisonImage?comparisonCopy.ready:comparisonFailed===comparison.key?comparisonCopy.failed:comparisonCopy.loading}</strong>
        <span> · {comparisonCopy[comparison.mode]}</span>{comparison.lod?<span> · {comparisonLodContent?.failed?comparisonCopy.hdFailed:comparisonLodContent?.pending?comparisonCopy.hdLoading:comparisonLodContent?.limited?comparisonCopy.hdLimited:comparisonLodContent?comparisonCopy.hdReady:comparisonCopy.hdLoading}</span>:null}<div>{comparisonCopy.coverage}</div>
      </div>:null}
      {!thumbnail&&pdfPage&&!comparison?<CadSourceDetails target={sourceDetailsTarget}><div className="agent-studio-editor__cad-annotation-warning agent-studio-editor__cad-native-status" role="status" aria-live="polite"
        style={{position:"static",gridColumn:"1 / -1"}}
        data-native-point-selection={nativePick?.reason??(!nativeSelection?"unavailable":!nativeCurrent?"changed":nativePick?.result?.status??"ready")}
        data-native-loaded-records={nativeSelection?.model.coverage.loadedRecordCount}
        data-native-total-records={nativeSelection?.model.coverage.totalRecordCount}
        data-native-page-complete={nativeSelection?.model.coverage.loadedPageComplete?"true":"false"}
        data-native-candidate-count={nativePick?.candidates.length??0}
        data-native-selection-limitations={nativeLimitCodes.join(",")}
        data-native-source-rendering-faithful="false" data-native-quantity-eligible="false">
      <details open={Boolean(nativePick?.reason === "changed" || nativeSelection&&!nativeCurrent || nativeBudget || (nativePick?.candidates.length ?? 0) > 1 || pageDisplayContent?.failed)}>
        <summary>{regionCopy.details}</summary>
        <div className="cad-source-image-details-body">
        {sourceFileName?<strong className="cad-source-image-details-file">{sourceFileName}</strong>:null}
      {!thumbnail&&pageDisplay?<div role="status" aria-live="polite" data-page-display-resolution={pageDisplayContent?.failed?"fallback":pageDisplayContent?.pending?"loading":pageDisplayContent?.limited?"limited":pageDisplayContent?"ready":"loading"}
        data-page-display-hd-tiles={pageDisplayContent?.tiles.length??0} data-page-display-pending={pageDisplayContent?.pending??0}
        data-page-display-source-sha256={pageDisplay.binding.sourceSha256} data-page-display-page-fingerprint={pageDisplay.binding.frame.pageFingerprint}
        data-page-display-result-id={pageDisplay.binding.pageResultId} data-page-display-result-sha256={pageDisplay.binding.pageResultSha256}
        data-page-display-density={pageDisplayContent?.tiles.at(-1)?.value.metadata.pixelsPerPagePoint} data-page-display-camera-density={renderView.scale*devicePixelRatio}
        data-page-display-quantity-eligible="false">
        {pageDisplayContent?.failed?comparisonCopy.hdFailed:pageDisplayContent?.pending?comparisonCopy.hdLoading:pageDisplayContent?.limited?comparisonCopy.hdLimited:pageDisplayContent?comparisonCopy.hdReady:comparisonCopy.hdLoading}
      </div>:null}
      {!thumbnail&&documentRegion&&!pageDisplay?<div role="status" aria-live="polite"
        data-preview-document-region={regionImage?"ready":regionFailed===documentRegion.key?"fallback":"loading"}
        data-region-source-sha256={documentRegion.binding.sourceSha256}
        data-region-page-result-id={documentRegion.binding.pageResultId} data-region-page-result-sha256={documentRegion.binding.pageResultSha256}
        data-region-page-fingerprint={documentRegion.binding.frame.pageFingerprint} data-region-page-number={documentRegion.binding.frame.pageNumber}
        data-region-kind={'kind' in documentRegion.binding?documentRegion.binding.kind:'native-revision'}
        data-region-comparison-result-id={'kind' in documentRegion.binding?undefined:documentRegion.binding.comparisonResultId} data-region-comparison-result-sha256={'kind' in documentRegion.binding?undefined:documentRegion.binding.comparisonResultSha256}
        data-region-row-id={'kind' in documentRegion.binding?undefined:documentRegion.binding.rowId} data-region-side={'kind' in documentRegion.binding?undefined:documentRegion.binding.side}
        data-region-index-result-id={'kind' in documentRegion.binding?documentRegion.binding.indexResultId:undefined} data-region-index-result-sha256={'kind' in documentRegion.binding?documentRegion.binding.indexResultSha256:undefined}
        data-region-query-result-id={'kind' in documentRegion.binding?documentRegion.binding.queryResultId:undefined} data-region-query-result-sha256={'kind' in documentRegion.binding?documentRegion.binding.queryResultSha256:undefined}
        data-region-record-id={'kind' in documentRegion.binding?documentRegion.binding.recordId:undefined} data-region-record-ordinal={'kind' in documentRegion.binding?documentRegion.binding.ordinal:undefined}
        data-region-focus-bounds={documentRegion.binding.focusBounds.join(",")} data-region-fit-bounds={documentRegion.bounds.join(",")}
        data-region-render-bounds={regionImage?.metadata.renderBounds.join(",")} data-region-pixels-per-page-point={regionImage?.metadata.pixelsPerPagePoint}
        data-region-pixel-width={regionImage?.metadata.pixelWidth} data-region-pixel-height={regionImage?.metadata.pixelHeight} data-region-png-sha256={regionImage?.metadata.pngSha256}>
        <strong>{regionImage?regionCopy.ready:regionFailed===documentRegion.key?regionCopy.fallback:regionCopy.loading}</strong>
        {regionImage?<details><summary>{regionCopy.details}</summary><span>{regionImage.metadata.pixelsPerPagePoint} px/pt · {regionImage.metadata.pixelWidth} × {regionImage.metadata.pixelHeight} px</span></details>:null}
      </div>:null}
        {!sourceDetailsTarget||nativeSelection||nativeRevisionEvidence?.boxes.length||nativeTextEvidence?.boxes.length||nativePick?.reason==="changed"||nativePick?.reason==="mapping"?<><strong>{nativeCopy.title}</strong>{nativeSelection?<> · {nativeCopy.loaded} {i18n.number(nativeSelection.model.coverage.loadedRecordCount)} / {i18n.number(nativeSelection.model.coverage.totalRecordCount)}</>:null}
        <div>{!nativeSelection&&nativeRevisionEvidence?.boxes.length?nativeCopy.revisionOnly:!nativeSelection&&nativeTextEvidence?.boxes.length?nativeCopy.textOnly:!nativeSelection||nativePick?.reason==="unavailable"?nativeCopy.unavailable:!nativeCurrent||nativePick?.reason==="changed"?nativeCopy.changed:
          nativePick?.reason==="mapping"?nativeCopy.mapping:nativeBudget?nativeCopy.budget:
          nativePick?.result?.status==="partial"||nativePick?.result?.status==="unsupported"?nativeCopy.limits:
          !nativeSelection.model.coverage.loadedPageComplete?nativeCopy.partial:null}</div>
        {(nativePick?.candidates.length??0)>1?<div>{nativeCopy.ambiguous} ({i18n.number(nativePick!.candidates.length)})</div>:null}
        <small>{nativeCopy.raster}</small></>:null}
        </div>
      </details>
      </div></CadSourceDetails>:null}
    </div>
  );
}

function CadSourceDetails({target,children}:{target?:HTMLElement|null;children:import("react").ReactNode}) {
  return target?createPortal(children,target):children;
}

export function AgentRunCadThumbnail({ preview }: { preview: CadPreviewArtifact }) {
  const i18n = useI18n();
  const { scene, error } = useCadScene(preview);
  return (
    <div className="agent-studio-editor__cad-thumbnail-scene" aria-hidden="true">
      {scene ? <CadCanvas scene={scene} large={false} thumbnail /> : (
        <div className="agent-studio-editor__cad-thumbnail-loading">
          <Icon icon={error ? "error" : "draw"} />
          <span>{error || i18n.t("agentStudio.cadViewer.loading")}</span>
        </div>
      )}
    </div>
  );
}

export function AgentRunCadPreview({ preview, focusHandle, focusMemberHandle, focusRevision, embedded = false, showOverview = false, presentation,rasterTransport,sourceDetailsTarget,onMeasureEntity,coverageNotice,onFocusResult,pickObjects }: { preview: CadPreviewArtifact | CadEvidencePreview; coverageNotice?:ReactNode; focusHandle?: string; focusMemberHandle?:string; focusRevision?:number; embedded?: boolean; showOverview?: boolean; presentation?: CadPreviewPresentation;rasterTransport?:CadReviewRasterTransport;sourceDetailsTarget?:HTMLElement|null;onMeasureEntity?:(handle:string,rootInsertHandle?:string)=>void;onFocusResult?:(result:CadPreviewFocusResult)=>void;pickObjects?:boolean }) {
  const i18n = useI18n();
  const appearance = useCadDrawingAppearance();
  const [expanded, setExpanded] = useState(false);
  const { scene, error } = useCadScene(preview);
  const title = preview.relativePath || preview.fileName || i18n.t("agentStudio.cadPreview.title");
  const partial = preview.kind === "cad_partial_scene";
  const coverageNote = coverageNotice !== undefined ? coverageNotice : partial ? <div className="agent-studio-editor__cad-coverage-note" role="status">
    {i18n.t("agentStudio.cadViewer.partialBoundary")}
  </div> : null;
  const loadingStatus = <div className="agent-studio-editor__cad-engine-loading">
    {error ? <span role="alert">{error}</span> : <span>{i18n.t("agentStudio.cadViewer.loading")}</span>}
  </div>;
  if (embedded) return <section data-drawing-appearance={appearance} className={`agent-studio-editor__cad-preview is-embedded${partial ? " is-partial-scene" : ""}`} aria-label={i18n.t("agentStudio.cadPreview.title")}
    data-scene-completeness-scope={preview.kind !== "cad_evidence_scene" ? preview.completenessScope : undefined}
    data-scene-coverage={partial ? "partial" : undefined}>
    {coverageNote}
    {scene ? <CadCanvas scene={scene} large showOverview={showOverview} focusHandle={focusHandle} focusMemberHandle={focusMemberHandle} focusRequest={preview} focusRevision={focusRevision} presentation={presentation} raster={preview.kind==="cad_evidence_scene" ? preview.raster : undefined} rasterTransport={rasterTransport} sourceSha256={preview.drawingSourceSha256} coordinateFrame={preview.kind==="cad_evidence_scene"?preview.documentPage:undefined} sourceDetailsTarget={sourceDetailsTarget} onMeasureEntity={onMeasureEntity} onFocusResult={onFocusResult} pickObjects={pickObjects} /> : loadingStatus}
  </section>;
  return (
    <>
      <section data-drawing-appearance={appearance} className="agent-studio-editor__cad-preview" aria-label={i18n.t("agentStudio.cadPreview.title")}
        data-scene-completeness-scope={preview.kind !== "cad_evidence_scene" ? preview.completenessScope : undefined}
        data-scene-coverage={partial ? "partial" : undefined}>
        <header>
          <span>
            <Icon icon="draw" />
            <strong>{title}</strong>
            <em>{preview.kind === "cad_evidence_scene" ? preview.caption : i18n.t(partial ? "agentStudio.cadViewer.partialScene" : "agentStudio.cadViewer.vectorScene")}</em>
          </span>
          <Button
            icon="fullscreen"
            minimal
            small
            text={i18n.t("agentStudio.cadPreview.expand")}
            onClick={() => setExpanded(true)}
          />
        </header>
        {coverageNote}
        {scene && !expanded ? (
          <CadCanvas scene={scene} large={false} focusHandle={focusHandle} focusMemberHandle={focusMemberHandle} focusRequest={preview} focusRevision={focusRevision} presentation={presentation} raster={preview.kind==="cad_evidence_scene" ? preview.raster : undefined} rasterTransport={rasterTransport} sourceSha256={preview.drawingSourceSha256} coordinateFrame={preview.kind==="cad_evidence_scene"?preview.documentPage:undefined} />
        ) : expanded ? (
          <div className="agent-studio-editor__cad-engine-suspended" aria-hidden="true" />
        ) : (
          loadingStatus
        )}
        <footer>
          <span>
            {i18n.t(partial ? "agentStudio.cadViewer.partialSummary" : "agentStudio.cadViewer.summary", {
              entities: i18n.number(preview.reachableEntityCount),
              layers: i18n.number(preview.layerCount)
            })}
          </span>
          {preview.drawingSourceSha256 ? <code>{preview.drawingSourceSha256}</code> : null}
        </footer>
      </section>
      {expanded ? (
        <div data-drawing-appearance={appearance} className="agent-studio-editor__cad-preview-dialog" role="dialog" aria-modal="true" aria-label={title}>
          <button
            className="agent-studio-editor__cad-preview-backdrop"
            type="button"
            aria-label={i18n.t("common.close")}
            onClick={() => setExpanded(false)}
          />
          <section className={partial ? "is-partial-scene" : undefined}>
            <header>
              <strong>{title}</strong>
              <Button icon="cross" minimal text={i18n.t("common.close")} onClick={() => setExpanded(false)} />
            </header>
            {coverageNote}
            {scene ? (
              <CadCanvas scene={scene} large focusHandle={focusHandle} focusMemberHandle={focusMemberHandle} focusRequest={preview} focusRevision={focusRevision} presentation={presentation} raster={preview.kind==="cad_evidence_scene" ? preview.raster : undefined} rasterTransport={rasterTransport} sourceSha256={preview.drawingSourceSha256} coordinateFrame={preview.kind==="cad_evidence_scene"?preview.documentPage:undefined} />
            ) : (
              loadingStatus
            )}
          </section>
        </div>
      ) : null}
    </>
  );
}
