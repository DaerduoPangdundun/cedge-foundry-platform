import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { CadTransformHud } from "./CadTransformHud";
import type { CadViewportTransformState } from "./cadViewportTransformInteraction";
import type { CadModelViewportProps as Props, CadViewportProjectionFrame, CadViewportRuntime as Runtime } from "./cadViewportContracts";
import {CadViewportLightMarkers} from './CadViewportLightMarkers';
import type {CadViewportLightBudget} from './cadViewportLightingObjects';
import { createCadViewportRuntime } from "./cadViewportRuntime";
import {Button,Spinner} from '@blueprintjs/core';
import type {CadViewportAdmissionState} from './cadViewportModelAdmission';
import {cadViewportAdmissionCopy} from '../i18n/cadViewportAdmissionCopy';
import {useCadViewportMaterials} from './useCadViewportMaterials';
import {cadViewportDisplacementSource,useCadViewportDisplacement} from './useCadViewportDisplacement';
import type {CadDisplacementView} from './cadDisplacementGrid';
import {useCadWorldEnvironment} from '../lighting/useCadWorldEnvironment';
export type { CadModelView, CadViewportCommand, CadViewportProjection, CadViewportTool } from "./cadViewportCamera";
export type { CadViewportModel } from "./cadViewportMeshes";
/** Presents accepted geometry with an optional render mesh derived from the material graph. */
export function CadModelViewport(input: Props) {
    const customMaterials = useCadViewportMaterials(input.materials, input.materialLibrary, input.sceneSettings?.style,input.faceMaterials);
    const displacementSource=useMemo(()=>cadViewportDisplacementSource(input.model,input.materials,input.materialLibrary,input.faceMaterials),
        [input.model,input.materials,input.materialLibrary,input.faceMaterials]);
    const [displacementView,setDisplacementView]=useState<CadDisplacementView>();
    const adaptiveDisplacement=displacementSource?.adaptive?displacementSource:undefined;
    const displacement=useCadViewportDisplacement(displacementSource,adaptiveDisplacement?displacementView:undefined);
    const sceneEnvironmentPixels=useCadWorldEnvironment(input.sceneSettings?.lighting?.world);
    const [lightProjection, setLightProjection] = useState<{owner: string | undefined; frame: CadViewportProjectionFrame}>();
    const projectionConsumer = input.onProjectionFrame;
    const projectLights = useCallback((frame: CadViewportProjectionFrame, owner: string | undefined) => {
        setLightProjection({owner,frame});
        projectionConsumer?.(frame,owner);
    },[projectionConsumer]);
    const sceneLights=input.sceneSettings?.lighting?.lights;
    const showLightMarkers=Boolean(sceneLights?.length&&input.sceneLightSelection&&!input.scenePreviewCamera&&!input.sceneCameraMotion);
    const props = {...input, customMaterials, displacement, adaptiveDisplacement, sceneEnvironmentPixels,
        onDisplacementView:adaptiveDisplacement?setDisplacementView:undefined,
        onProjectionFrame:showLightMarkers?projectLights:projectionConsumer};
    const host = useRef<HTMLDivElement>(null), runtime = useRef<Runtime | null>(null), latest = useRef(props);
    useLayoutEffect(()=>{latest.current=props;});
    const [error, setError] = useState("");
    const [rendererMode, setRendererMode] = useState<"webgl" | "vector" | "failed">();
    const [rendererAttempt, retryRenderer] = useState(0);
    const [admission,setAdmission]=useState<CadViewportAdmissionState|null>(null);
    const [lightBudget,setLightBudget]=useState<CadViewportLightBudget>();
    const [transformState, setTransformState] = useState<CadViewportTransformState | null>(null);
    useEffect(() => {
        const element = host.current;
        if (!element)
            return;
        setError("");
        setAdmission(null);
        setTransformState(null);
        setLightBudget(undefined);
        const mounted = createCadViewportRuntime(element, () => latest.current, setTransformState, setError,setAdmission,setLightBudget);
        setRendererMode(mounted ? mounted.rendererMode ?? "webgl" : "failed");
        if (!mounted)
            return;
        runtime.current = mounted.runtime;
        return () => { runtime.current = null; mounted.dispose(); };
    }, [rendererAttempt]);
    useEffect(() => {
        const source = props.sceneCameraSource;
        const capture = runtime.current?.captureSceneCamera;
        if (!source || !capture) return;
        source.current = capture;
        return () => { if (source.current === capture) source.current = null; };
    }, [props.sceneCameraSource, rendererAttempt]);
    useEffect(() => {
        const source = props.pathTraceSource;
        const capture = runtime.current?.capturePathTraceScene;
        if (!source || !capture) return;
        source.current = capture;
        return () => { if (source.current === capture) source.current = null; };
    }, [props.pathTraceSource, rendererAttempt]);
    useEffect(() => {
        const source = props.navigationGizmoSource;
        const drag = runtime.current?.dragNavigationGizmo;
        if (!source || !drag) return;
        source.current = drag;
        return () => {if (source.current === drag) source.current = null;};
    }, [props.navigationGizmoSource,rendererAttempt]);
    const previewingCamera = Boolean(props.scenePreviewCamera || props.sceneCameraMotion);
    useEffect(() => { runtime.current?.update(props); }, [previewingCamera,props.onCameraOrientation,props.navigationPreferences,props.acceptedLocalMembers,props.historyPresentation,props.duplicatePreview,props.model, props.selectedId, props.selectedIds, props.isolatedId, props.viewportOwner, props.localView, props.hiddenIds, props.tool, props.wireframe, props.showMeshEdges, props.label, props.canTransform, props.objectTransform,props.transformObjects,props.transformContext,props.transformPivot,props.transformOrientation,props.cursorPosition,props.cursorRotation,props.onCursorPositionChange,props.sceneSettings?.style,props.materials,props.faceMaterials,props.faceSelection,customMaterials,displacement,sceneEnvironmentPixels]);
    useEffect(() => { runtime.current?.view(props.view); }, [props.view, props.viewRequest]);
    useEffect(() => { runtime.current?.fit(); }, [props.fitRequest]);
    useEffect(() => {
        if(latest.current.viewportOwner===props.viewportOwner&&latest.current.projection===props.projection)
            runtime.current?.projection(props.projection ?? "perspective");
    }, [props.projection]);
    useEffect(() => { if (props.command)
        runtime.current?.command(props.command); }, [props.command]);
    useEffect(() => { if (props.transformRequest)
        runtime.current?.transform(props.transformRequest); }, [props.transformRequest, props.canTransform, props.model, props.selectedId, props.selectedIds]);
    const copy=cadViewportAdmissionCopy(props.locale??'en-US');
    const zh=(props.locale??'en-US').startsWith('zh');
    const displacementMessage=displacement?.state==='preparing'?(zh?'正在生成置换网格':'Preparing displaced mesh'):
        displacement?.state==='failed'?(zh?'无法生成置换网格':'Unable to build the displaced mesh'):
        displacement?.state==='ready'&&displacement.reduced?(zh?'渲染网格达到上限，已降低置换细分级别':'Displacement subdivision reduced to fit the render mesh limit'):'';
    return <div className="cad-native-model-canvas" ref={host} data-testid="cad-model-canvas" data-cad-renderer={rendererMode}>
        {showLightMarkers&&lightProjection&&lightProjection.owner===props.viewportOwner&&sceneLights&&props.sceneLightSelection?
            <CadViewportLightMarkers key={props.viewportOwner} frame={lightProjection.frame} lights={sceneLights} interaction={props.sceneLightSelection} zh={zh}/>:null}
        {rendererMode==='vector'?<div className="cad-native-canvas-render-mode" role="status">
            <span>{zh?'兼容预览':'Compatibility preview'}</span>
            <Button small minimal onClick={()=>retryRenderer(value=>value+1)}>{zh?'重试 WebGL':'Retry WebGL'}</Button>
        </div>:null}
        {displacementMessage&&<div className="cad-native-canvas-render-mode" role={displacement?.state==='failed'?'alert':'status'}
            data-testid="cad-displacement-status">{displacementMessage}</div>}
        {lightBudget&&<div className="cad-native-canvas-render-mode cad-native-canvas-light-budget" role="status">
            {zh?`视口预览 ${lightBudget.visible}/${lightBudget.active} 盏灯，路径追踪使用全部`:
                `Viewport previews ${lightBudget.visible} of ${lightBudget.active} lights. Path tracing uses all lights.`}
        </div>}
        {error ? <p role="alert" className="cad-native-canvas-error">{error}{rendererMode==='failed'?
            <Button small onClick={()=>retryRenderer(value=>value+1)} style={{marginLeft:8}}>{copy.retry}</Button>:
            admission?.state==='failed'?<Button small onClick={()=>runtime.current?.retryModel?.()} style={{marginLeft:8}}>{copy.retry}</Button>:null}</p> : null}
        {admission?.state==='preparing'||admission?.state==='cancelled'?<div role="status" aria-live="polite" data-testid="cad-model-admission-status" style={{position:'absolute',bottom:12,left:12,zIndex:12,display:'flex',alignItems:'center',gap:8,padding:'6px 10px',borderRadius:4,background:props.appearance==='dark'?'#202b33ed':'#f5f8faed',color:props.appearance==='dark'?'#f5f8fa':'#182026',fontSize:12}}>
            {admission.state==='preparing'?<><Spinner size={14}/><span>{copy.loading}</span><Button small minimal style={{color:'inherit'}} onClick={()=>runtime.current?.cancelModel?.()}>{copy.cancel}</Button></>:<><span>{copy.cancelled}</span><Button small minimal style={{color:'inherit'}} onClick={()=>runtime.current?.retryModel?.()}>{copy.retry}</Button></>}
        </div>:null}<CadTransformHud state={transformState} locale={props.locale}/></div>;
}
