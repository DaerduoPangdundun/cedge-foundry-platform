import {createCadViewportPlaneInput} from './cadViewportPlaneInput';
import {cadSetViewportColorManagement,createCadViewportRenderer,type CadViewportRenderer} from './cadViewportRenderer';
import type {CadViewportMouseNavigationPoint} from './cadViewportMouseNavigation';
import {cadCopyTransform} from '../modeling/cadObjectTransform';
import {createCadViewportTransformGuides} from './cadViewportTransformGuides';
import {createCadViewportTransformGizmo} from './cadViewportTransformGizmo';
import {cadIsViewportTransformTool} from './cadViewportTransformTools';
import {cadWithNavigationContextMenu} from './cadViewportNavigationContextMenu';
import {createCadViewportCursorInteraction} from './cadViewportCursorInteraction';
import {cadCenterViewportOnPoint} from './cadViewportCursorNavigation';
import {cadValid3dCursorPosition} from '../modeling/cad3dCursor';
import {createCadViewport3dCursor} from './cadViewport3dCursor';
import type {CadViewportAcceptedLocalMembers} from './cadViewportLocalView';
import {createCadViewportDuplicatePreview} from './cadViewportDuplicatePreview';
import {captureCadSceneCamera,createCadSceneCamera,createCadViewportLights,createCadViewportShadows,setCadSceneCameraPose} from './cadViewportScene';
import {createCadViewportLightingObjects,createCadViewportWorld,type CadViewportLightBudget} from './cadViewportLightingObjects';
import {cadEmptyLightMask,cadIndexLightLinks,type CadLightMask} from '../lighting/cadLightLinks';
import {cadCreateViewportLightLinkUniforms,cadSyncViewportLightLinkUniforms,type CadViewportLightLinkPresentation} from './cadViewportLightLinkShader';
import {cadCreateViewportShadowLinks} from './cadViewportShadowLinks';
import {createCadViewportAreaShadows} from './cadViewportAreaShadows';
import {createCadViewportVolumes} from './cadViewportVolumes';
import {cadCapturePathTraceScene} from './cadCapturePathTraceScene';
import {cadLightCastsShadow,type CadSceneLight} from '../lighting/cadSceneLighting';
import {cadCameraMotionTime} from './cadViewportCameraMotion';
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { cadAlignView, cadCameraClip, cadCameraSpan, cadDefaultBounds, cadFitBounds, cadResizeCamera, cadStepCamera, cadSwitchProjection, cadZoomCamera, type CadModelView, type CadViewportCamera, type CadViewportCommand, type CadViewportProjection } from "./cadViewportCamera";
import {createCadViewportLocalViewRuntime,cadRestartViewportControls} from './cadViewportLocalViewRuntime';
import {createCadViewportZoomInput} from './cadViewportZoomInput';
import {cadViewportZoomLimits} from './cadViewportZoom';
import {cadZoomViewportToAnchorByFactor} from './cadViewportZoomAnchor';
import { createCadViewportGrid } from "./cadViewportGrid";
import { createCadViewportMeshes, type CadViewportModel, type CadViewportPreparedModel } from "./cadViewportMeshes";
import {createCadViewportModelAdmission,type CadViewportAdmissionState} from './cadViewportModelAdmission';
import {cadViewportHasSmallDisplayInput} from './cadViewportSmallDisplay';
import { createCadViewportTransformInteraction, type CadViewportTransformState, type CadViewportTransformTerminalReason, type CadViewportTransformTerminalResult } from "./cadViewportTransformInteraction";
import {createCadViewportGroupTransformInteraction} from './cadViewportGroupTransformInteraction';
import { createCadViewportSelectionInput } from "./cadViewportInput";
import {createCadViewportBoxInteraction} from './cadViewportBoxInteraction';
import {cadViewportBoxCopy} from '../i18n/cadViewportBoxCopy';
import {cadNoteViewportFrame} from './cadViewportTaskYield';
import {createCadViewportFrameGate} from './cadViewportFrameGate';
import {createCadViewportTurntableInput} from './cadViewportTurntableInput';
import {createCadViewportInitialAxisInput} from './cadViewportInitialAxisInput';
import {cadViewportRelativeAxis} from './cadViewportRelativeAxis';
import {cadViewportAbsoluteAxis} from './cadViewportAbsoluteAxis';
import {normalizeCadViewportNavigationPreferences} from './cadViewportNavigationPreferences';
import {cadNormalizeViewportOrientation, type CadViewportOrientation} from './cadViewportOrientation';
import {cadApplyViewportOrbitPivot} from './cadViewportOrbitPivot';
import {cadViewportCenterDepth} from './cadViewportCenterDepth';
import {cadCenterViewportAtWorldPoint, cadResolveViewportDepthPoint} from './cadViewportPointNavigation';
import {cadViewportAxisViewQuaternion,type CadViewportAxisRoll} from './cadViewportAxisSnap';
import type { CadModelViewportProps, CadViewportRuntime, CadViewportRuntimeHandle } from "./cadViewportContracts";
/** Three.js scene, renderer and resource lifetime. No React state or transport dependencies. */
export function createCadViewportRuntime(element: HTMLDivElement, readProps: () => CadModelViewportProps, onTransformState: (state: CadViewportTransformState | null) => void, onError: (message: string) => void, onAdmissionState?: (state:CadViewportAdmissionState)=>void,
    onLightBudget?: (state:CadViewportLightBudget|undefined)=>void): CadViewportRuntimeHandle | null {
    let renderer: CadViewportRenderer;
    try {
        renderer = createCadViewportRenderer(readProps().vectorFallback ?? true);
    }
    catch (cause) {
        onError(cause instanceof Error ? cause.message : String(cause));
        return null;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const canvas = renderer.domElement;
    const drawGate = createCadViewportFrameGate();
    const drawEvents = ['pointermove', 'pointerleave', 'pointerdown', 'pointerup', 'wheel', 'webglcontextrestored'] as const;
    for (const event of drawEvents) canvas.addEventListener(event, drawGate.invalidate, {capture: true, passive: true});
    canvas.tabIndex = 0;
    // Observe cursor coordinates before interactive capture handlers can consume them.
    // Other duplicate listeners keep their existing registration order.
    let duplicatePointer: Readonly<{x: number; y: number}> | null = null;
    const observeDuplicatePointer = (event: PointerEvent) => {
        if (event.target !== canvas || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
        const rect = canvas.getBoundingClientRect();
        if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
        duplicatePointer = {x: event.clientX, y: event.clientY};
    };
    const forgetDuplicateWindowPointer = (event: Event) => {if (event.target === window) duplicatePointer = null;};
    window.addEventListener('pointermove', observeDuplicatePointer, {capture: true, passive: true});
    window.addEventListener('pointerdown', observeDuplicatePointer, {capture: true, passive: true});
    window.addEventListener('pointerup', observeDuplicatePointer, {capture: true, passive: true});
    window.addEventListener('blur', forgetDuplicateWindowPointer);

    element.append(canvas);
    const linkUniforms = cadCreateViewportLightLinkUniforms();
    const floatTextureLinear = renderer instanceof THREE.WebGLRenderer && renderer.extensions.has('OES_texture_float_linear');
    const scene = new THREE.Scene(), meshes = createCadViewportMeshes(scene, linkUniforms, floatTextureLinear), grid = createCadViewportGrid(renderer.vectorRendering);
    const transformGuides=createCadViewportTransformGuides(scene);
    let transformGuideState:CadViewportTransformState|null=null;
    let transformFeedbackSource: {owner: string | undefined; context: string | undefined} | undefined;
    const publishTransformState=(state:CadViewportTransformState|null)=>{
        const owner = readProps();
        const admitted = owner.viewportOwner === currentOwner && owner.model === currentModel;
        const sourceModel = owner.model;
        const source = state ? {owner: currentOwner, context: owner.transformContext} : transformFeedbackSource;
        transformGuideState=state;
        drawGate.invalidate();
        onTransformState(state);
        if (disposed) return;
        const latest = readProps();
        if (state && (!admitted || latest.viewportOwner !== source?.owner
            || latest.model !== sourceModel || latest.transformContext !== source?.context)) return;
        transformFeedbackSource = state ? source : undefined;
        if (source && latest.viewportOwner === source.owner) {
            latest.onTransformStateChange?.(state, source.owner, source.context);
        }
    };
    scene.add(grid.mesh, grid.axes);if(grid.vectors)scene.add(grid.vectors);
    const lights = createCadViewportLights(scene);
    const webgl = renderer instanceof THREE.WebGLRenderer ? renderer : undefined;
    const authoredLights = createCadViewportLightingObjects(scene,webgl?.capabilities.maxFragmentUniforms), world = createCadViewportWorld(scene,webgl);
    let reportedLightBudget:CadViewportLightBudget|undefined;
    const shadowMap = webgl?.shadowMap;
    const floorMask = {value:new Uint32Array(2)};
    const shadows = createCadViewportShadows(scene, lights.key, renderer.shadowMap, webgl ? {uniforms:linkUniforms,mask:floorMask} : undefined);
    const shadowLinks = shadowMap ? cadCreateViewportShadowLinks(scene, shadowMap) : undefined;
    const areaShadows = webgl && shadowMap ? createCadViewportAreaShadows(scene, webgl) : undefined;
    const volumes = webgl && areaShadows ? createCadViewportVolumes(webgl, areaShadows.uniforms) : undefined;
    let linkSource:readonly CadSceneLight[]|undefined;
    let linkPresentation:CadViewportLightLinkPresentation|undefined;
    let uniformBits:ReadonlyMap<THREE.Light,CadLightMask>|undefined, uniformLayers=-1, uniformStudioShadow=false;
    const presentationLinks=(props:CadModelViewportProps)=>{
        const source=props.sceneSettings?.lighting?.lights;
        if(source!==linkSource){
            linkSource=source;
            const index=source&&cadIndexLightLinks(source);
            if(index?.key!==linkPresentation?.index.key)linkPresentation=index?{index,uniforms:linkUniforms}:undefined;
        }
        return linkPresentation;
    };
    const style = (props:CadModelViewportProps) => renderer.vectorRendering && props.sceneSettings?.style==='textured' ? 'shaded' : props.sceneSettings?.style;
    const cursor=createCadViewport3dCursor();scene.add(cursor.root);
    let camera: CadViewportCamera = new THREE.PerspectiveCamera(38, 1, .001, 10000);
    camera.up.set(0, 0, 1);
    camera.position.set(10, -13.5, 9.5);
    let zoomMaximumDistance = 10000;
    const refreshZoomMaximum = (reset: boolean) => {
        // Derive navigation range from a fresh global fit. Render clipping tracks
        // the moving eye separately and must not enlarge this navigation budget.
        const reference = new THREE.PerspectiveCamera(38, aspect, .001, 10000);
        reference.up.set(0, 0, 1);
        reference.position.set(10, -13.5, 9.5);
        cadFitBounds(reference, new THREE.Vector3(), meshes.bounds(), aspect);
        const maximum = reference.far * 10;
        if (Number.isFinite(maximum) && maximum >= .001) {
            zoomMaximumDistance = reset ? maximum : Math.max(zoomMaximumDistance, maximum);
        }
    };
    let controls = cadWithNavigationContextMenu(canvas,()=>new OrbitControls(camera, canvas));
    controls.enableZoom = false;
    controls.enableDamping = true;
    controls.dampingFactor = .12;
    controls.screenSpacePanning = true;
    const diagnostics = new URLSearchParams(window.location.search).get("cadViewportDiagnostics") === "1";
    const diagnostic=(name:string,value:string)=>{if(canvas.getAttribute(name)!==value)canvas.setAttribute(name,value);};
    const modelIdentities=new WeakMap<CadViewportModel,number>();let modelIdentity=0;
    const identifyModel=(model:CadViewportModel|null)=>{if(!model)return 0;let key=modelIdentities.get(model);if(key===undefined){key=++modelIdentity;modelIdentities.set(model,key);}return key;};
    let lastDiagnostics = -Infinity, clipDirty = true;
    const markClipDirty = () => { clipDirty = true; drawGate.invalidate(); };
    controls.addEventListener("change", markClipDirty);
    let updateNavigation=()=>{controls.update();};
    const updateControls=()=>updateNavigation();
    let turntable:ReturnType<typeof createCadViewportTurntableInput>|undefined;
    let zoomInput:ReturnType<typeof createCadViewportZoomInput>|undefined;
    let initialAxis:ReturnType<typeof createCadViewportInitialAxisInput>|undefined;
    const mouseNavigationActive = () => Boolean(turntable?.active() || turntable?.ownsPointer(true) || initialAxis?.active());
    type TransformNavigationHandle = {
        beginNavigation: (point?: CadViewportMouseNavigationPoint) => boolean;
        endNavigation: (point: CadViewportMouseNavigationPoint, reason?: 'escape' | 'right-click' | 'confirm' | 'undo') => boolean;
        navigating: () => boolean;
        requestTerminal: (reason: CadViewportTransformTerminalReason) => CadViewportTransformTerminalResult;
        cancel: () => void;
    };
    let transformNavigation: {handle: TransformNavigationHandle; point: CadViewportMouseNavigationPoint} | undefined;
    let endingTransformNavigation = false;
    const ownsTransformNavigation = (handle: TransformNavigationHandle | undefined) => Boolean(handle && transformNavigation?.handle === handle);
    let transformPointerOwned = () => false;
    const rebuildControls = (target: THREE.Vector3) => {
        if(turntable?.active())turntable.cancel();
        const navigation=cadRestartViewportControls(controls,camera,canvas,target,markClipDirty,next=>{
            next.enableDamping=true;next.dampingFactor=.12;next.screenSpacePanning=true;next.enableZoom=false;
            next.mouseButtons.LEFT=readProps().tool==='pan'?THREE.MOUSE.PAN:readProps().tool==='orbit'?THREE.MOUSE.ROTATE:undefined;
            next.mouseButtons.MIDDLE=THREE.MOUSE.ROTATE;next.mouseButtons.RIGHT=undefined;
        });
        controls=navigation.controls;updateNavigation=navigation.update;clipDirty=true;
        if (mouseNavigationActive() || transformPointerOwned()) controls.enabled=false;
    };
    const cancelMouseNavigation = () => {
        const turning = turntable?.cancel() ?? false;
        const aligning = initialAxis?.cancel() ?? false;
        if (turning || aligning) rebuildControls(controls.target.clone());
    };
    let currentModel: CadViewportModel | null = null, currentOwner=readProps().viewportOwner, aspect = 1, height = 1, viewportWidth = 0, frame = 0, lastCommand: number | undefined, lastTransformRequest: number | undefined, blockedIsolation: string | undefined;
    let orbitPivotOwner = currentOwner;
    const lastOrbitPivot = new THREE.Vector3();
    const selectionOrbitPivot = (useLast: boolean): THREE.Vector3 | undefined => {
        if (orbitPivotOwner !== currentOwner) {
            orbitPivotOwner = currentOwner;
            lastOrbitPivot.set(0, 0, 0);
        }
        const props = readProps();
        if (!normalizeCadViewportNavigationPreferences(props.navigationPreferences).orbitAroundSelection
            || props.viewportOwner !== currentOwner || props.model !== currentModel || admission?.active()) return;
        const selectedCenter = meshes.selectedOrbitCenter();
        if (selectedCenter) {
            lastOrbitPivot.copy(selectedCenter);
            return selectedCenter.clone();
        }
        if (useLast) return lastOrbitPivot.clone();
    };
    let viewDesignation:Exclude<CadModelView,'isometric'>|null=readProps().view==='isometric'?null:readProps().view as Exclude<CadModelView,'isometric'>;
    let viewAxisRoll:CadViewportAxisRoll=0;
    const orientCamera=(quaternion:THREE.Quaternion)=>{
        const distance=camera.position.distanceTo(controls.target);
        camera.position.copy(controls.target).add(new THREE.Vector3(0,0,distance).applyQuaternion(quaternion));
        camera.quaternion.copy(quaternion);camera.up.set(0,1,0).applyQuaternion(quaternion).normalize();camera.updateMatrixWorld(true);
    };
    let navigationVersion=0;
    const projection=():CadViewportProjection=>camera instanceof THREE.OrthographicCamera?'orthographic':'perspective';
    const publishView=()=>{
        const props=readProps();
        if(!disposed&&props.viewportOwner===currentOwner)props.onProjectionChange?.(projection(),currentOwner,viewDesignation);
    };
    let admission:ReturnType<typeof createCadViewportModelAdmission<CadViewportModel,CadViewportPreparedModel>>|undefined,disposed=false;
    let afterAdmission:'fit'|'frame-selected'|null=null,resetProjection=false;
    const duplicateLocalAdditions=new WeakMap<CadViewportPreparedModel,CadViewportAcceptedLocalMembers>();
    const candidateGlobalBounds=new WeakMap<CadViewportPreparedModel,THREE.Box3|null>();let committedGlobalBounds:THREE.Box3|null=null;
    let pendingTransform: {
        sequence: number;
        model: CadViewportModel | null;
        selectedId: string;
        selection: string;
        context?:string;
    } | null = null;
    let cursorInput:ReturnType<typeof createCadViewportCursorInteraction>|undefined;
    let box:ReturnType<typeof createCadViewportBoxInteraction>|undefined;
    let selectionInput:ReturnType<typeof createCadViewportSelectionInput>|undefined;
    let selectionQueriesStarted=0,selectionQueriesSettled=0;
    const identityLists=new WeakMap<readonly string[],string>();
    const identityList=(ids:readonly string[]|undefined)=>{if(!ids)return '[]';let key=identityLists.get(ids);if(key===undefined){key=JSON.stringify(ids);identityLists.set(ids,key);}return key;};
    let duplicate:ReturnType<typeof createCadViewportDuplicatePreview>|undefined;
    const noteDuplicate=()=>{if(!diagnostics)return;const state=duplicate?.snapshot()??{phase:'none',copies:0,parts:0};diagnostic('data-duplicate-preview-phase',state.phase);diagnostic('data-duplicate-preview-copies',String(state.copies));diagnostic('data-duplicate-preview-parts',String(state.parts));};
    const readTransformSelection = (owner: CadModelViewportProps) => {
        const flags = owner.selectedIds ?? (owner.selectedId ? [owner.selectedId] : []);
        const objects = owner.transformObjects;
        const byId = new Map(objects?.map(object => [object.id, object]));
        if (objects === undefined && flags.length === 1 && flags[0] === owner.selectedId) {
            byId.set(owner.selectedId, {id: owner.selectedId, transform: owner.objectTransform});
        }
        const available = new Set(meshes.targets().filter(target => target instanceof THREE.Mesh).map(target => String(target.userData.componentId)));
        const accepted = new Set(meshes.allIds());
        const selectedFlags=new Set(flags);
        const ids=[...byId.keys()].filter(id=>selectedFlags.has(id)&&available.has(id));
        const members = ids.flatMap(id => {const member = byId.get(id); return member ? [member] : [];});
        const represented = ids.length > 0 && new Set(flags).size === flags.length && flags.every(id=>accepted.has(id)) && members.length === ids.length
            && (objects === undefined || objects.length === byId.size)
            && flags.every(id=>!available.has(id)||byId.has(id))
            && (!owner.selectedId||!accepted.has(owner.selectedId)||byId.has(owner.selectedId));
        const stored = accepted.has(owner.selectedId) ? byId.get(owner.selectedId) ?? null : null;
        const legacy = owner.selectedIds === undefined && objects === undefined;
        const storedReferences = legacy ? undefined : {active: stored, orientation: stored};
        const keyboardReferences = legacy ? undefined : {active: stored, orientation: stored && !owner.hiddenIds?.includes(stored.id) ? stored : null};
        const batch = owner.transformContext ? owner.onTransformObjectsCommit : undefined;
        const commit: CadModelViewportProps['onTransformObjectsCommit'] = batch ?? (ids.length === 1 && owner.onTransformCommit
            ? items => owner.onTransformCommit!(items[0]!.id, items[0]!.nextTransform) : undefined);
        return {ids, members, represented, storedReferences, keyboardReferences, commit};
    };
    let modalTransformsActive=()=>false;
    let gizmoError=false;
    const gizmo=createCadViewportTransformGizmo({
        scene,canvas,camera:()=>camera,target:()=>controls.target,
        read:()=>{
            const owner=readProps();
            const {members,represented,storedReferences,keyboardReferences,commit}=readTransformSelection(owner);
            const kind=cadIsViewportTransformTool(owner.tool)?owner.tool:null;
            return {
                enabled:Boolean(kind&&!disposed&&owner.canTransform&&represented&&commit
                    &&owner.viewportOwner===currentOwner&&owner.model===currentModel&&currentModel
                    &&!modalTransformsActive()&&!duplicate?.active()&&!duplicate?.ownsPointer()&&!admission?.active()&&!box?.active()&&!cursorInput?.active()&&(!mouseNavigationActive()||ownsTransformNavigation(gizmo))),
                kind,owner:owner.viewportOwner??owner.model,members,references:keyboardReferences,displayReferences:storedReferences,activeId:owner.selectedId,pivotMode:owner.transformPivot??'median',
                orientation:owner.transformOrientation??'global',cursorPosition:owner.cursorPosition,cursorRotation:owner.cursorRotation,
                context:[currentModel,owner.model,owner.viewportOwner,owner.transformContext,owner.tool,
                    JSON.stringify(owner.hiddenIds??[]),JSON.stringify(owner.localView??null)],
                onCommit:commit,
            };
        },
        prepare:()=>{
            selectionInput?.clearPending('gizmo-start');cursorInput?.cancel('gizmo-start');
            rebuildControls(controls.target.clone());
            cadCameraClip(camera,controls.target,displayClipBounds());clipDirty=false;
            if(gizmoError){gizmoError=false;onError('');}
        },
        navigation:enabled=>{controls.enabled=enabled&&!modalTransformsActive()&&!box?.active()&&!duplicate?.interacting()&&!duplicate?.ownsPointer()&&!mouseNavigationActive();},
        preview:items=>{meshes.previewObjectTransforms(items);clipDirty=true;},state:publishTransformState,
        navigationInput:event=>turntable?.handlePointerEvent(event)??false,
        error:cause=>{gizmoError=true;onError(cause instanceof Error?cause.message:String(cause));},
    });
    const groupTransforms=createCadViewportGroupTransformInteraction({canvas,camera:()=>camera,target:()=>controls.target,
        editing:()=>{
            const owner=readProps(),selection=readTransformSelection(owner);
            const valid=selection.represented&&(selection.ids.length>1||selection.ids.length===1&&owner.transformPivot==='cursor');
            return {enabled:Boolean(!singleTransforms?.ownsPointer()&&!gizmo.active()&&!gizmo.ownsPointer()&&!gizmo.pending()&&!duplicate?.active()&&!duplicate?.ownsPointer()&&!admission?.active()&&!box?.active()&&(!mouseNavigationActive()||ownsTransformNavigation(groupTransforms))&&owner.viewportOwner===currentOwner&&owner.canTransform&&owner.model===currentModel&&currentModel&&valid),activeId:owner.selectedId,references:selection.keyboardReferences,context:owner.transformContext??'',members:valid?selection.members:[],pivotMode:owner.transformPivot??'median',orientation:owner.transformOrientation??'global',cursorPosition:owner.cursorPosition,cursorRotation:owner.cursorRotation,onCommit:selection.commit};
        },previewMembers:items=>{meshes.previewObjectTransforms(items);clipDirty=true;},navigation:enabled=>{controls.enabled=enabled&&!modalTransformsActive()&&!gizmo.active()&&!gizmo.ownsPointer()&&!duplicate?.ownsPointer()&&!mouseNavigationActive();},state:publishTransformState});
    const singleTransforms = createCadViewportTransformInteraction({ canvas, camera: () => camera, target: () => controls.target,
        editing: () => {
            const owner=readProps(),selection=readTransformSelection(owner),member=selection.members[0];
            const batchCommit:NonNullable<CadModelViewportProps['onTransformCommit']>=(id,value)=>selection.commit?.([{id,originalTransform:cadCopyTransform(member?.transform),nextTransform:value}]);
            const commit=owner.selectedId===member?.id?owner.onTransformCommit??(selection.commit?batchCommit:undefined):(selection.commit?batchCommit:owner.onTransformCommit);
            return {enabled:Boolean(!groupTransforms.ownsPointer()&&!gizmo.active()&&!gizmo.ownsPointer()&&!gizmo.pending()&&!duplicate?.active()&&!duplicate?.ownsPointer()&&!admission?.active()&&!box?.active()&&(!mouseNavigationActive()||ownsTransformNavigation(singleTransforms))&&owner.viewportOwner===currentOwner&&owner.canTransform&&owner.transformPivot!=='cursor'&&selection.ids.length===1&&selection.represented&&owner.model===currentModel&&currentModel),id:member?.id??'',activeId:owner.selectedId,references:selection.keyboardReferences,pivotMode:owner.transformPivot??'median',cursorPosition:owner.cursorPosition,orientation:owner.transformOrientation??'global',cursorRotation:owner.cursorRotation,context:owner.transformContext,transform:member?.transform,onCommit:commit};
        },
        preview: (id, matrix) => { meshes.previewTransform(id, matrix); clipDirty = true; }, navigation: enabled => { controls.enabled = enabled&&!modalTransformsActive()&&!gizmo.active()&&!gizmo.ownsPointer()&&!duplicate?.ownsPointer()&&!mouseNavigationActive(); }, state: publishTransformState });
    modalTransformsActive=()=>groupTransforms.active()||groupTransforms.ownsPointer()||singleTransforms.active()||singleTransforms.ownsPointer();
    transformPointerOwned=()=>gizmo.ownsPointer()||groupTransforms.ownsPointer()||singleTransforms.ownsPointer()||Boolean(duplicate?.ownsPointer());
    const transforms={
        start:(kind:Parameters<typeof singleTransforms.start>[0],rotationMode?:'trackball')=>{
            if(gizmo.active()||gizmo.ownsPointer()||gizmo.pending()||duplicate?.active()||duplicate?.ownsPointer()||modalTransformsActive()||mouseNavigationActive())return false;
            return readTransformSelection(readProps()).ids.length>1||readProps().transformPivot==='cursor'
                ?groupTransforms.start(kind,rotationMode):singleTransforms.start(kind,rotationMode);
        },
        active:()=>gizmo.active()||gizmo.ownsPointer()||modalTransformsActive()||Boolean(duplicate?.active())||Boolean(duplicate?.ownsPointer()),
        cancel(){cancelMouseNavigation();gizmo.cancel();groupTransforms.cancel();singleTransforms.cancel();duplicate?.cancelGesture();},
        validate(){gizmo.update();groupTransforms.validate();singleTransforms.validate();},
        dispose(){gizmo.dispose();groupTransforms.dispose();singleTransforms.dispose();},
    };
    const duplicateFingerprint=()=>JSON.stringify([readProps().selectedId,readProps().selectedIds,readProps().hiddenIds,readProps().localView,readProps().tool,readProps().transformOrientation??'global',readProps().transformOrientation==='cursor'?readProps().cursorRotation:undefined]);
    duplicate=createCadViewportDuplicatePreview({
        pointerPosition:()=>duplicatePointer,
        scene,canvas,camera:()=>camera,target:()=>controls.target,
        read:()=>({request:readProps().duplicatePreview,model:readProps().model,owner:readProps().viewportOwner,context:readProps().transformContext,enabled:Boolean(currentModel&&!gizmo.active()&&!gizmo.ownsPointer()&&!gizmo.pending()&&!admission?.active()&&!box?.active()&&!modalTransformsActive()&&(!mouseNavigationActive()||ownsTransformNavigation(duplicate))),fingerprint:duplicateFingerprint(),admissionState:admission?.state().state,localView:readProps().localView,wire:readProps().wireframe,edges:readProps().showMeshEdges??true}),
        acceptedModel:()=>meshes.getCommittedModel(),
        rememberAccepted:addition=>{localView.rememberAcceptedMembers(addition,readProps().historyPresentation);},
        parts:()=>{const request=readProps().duplicatePreview;return request?meshes.borrowDuplicateParts(request.copies.map(copy=>copy.sourceId)):[];},
        navigation:enabled=>{controls.enabled=enabled&&!modalTransformsActive()&&!gizmo.active()&&!gizmo.ownsPointer()&&!duplicate?.ownsPointer()&&!mouseNavigationActive();},state:state=>{clipDirty=true;noteDuplicate();try{if(state?.duplicate&&!state.pending)meshes.select(readProps().selectedId,[]);else meshes.select(readProps().selectedId,readProps().selectedIds);}catch(cause){onError(cause instanceof Error?cause.message:String(cause));}publishTransformState(state);},error:onError,
    });
    function transformNavigationCandidate(): TransformNavigationHandle | undefined {
        if (admission?.active() || gizmo.pending()) return;
        if (gizmo.active()) return gizmo;
        if (gizmo.ownsPointer()) return;
        if (duplicate?.interacting()) return duplicate;
        if (groupTransforms.active()) return groupTransforms;
        if (singleTransforms.active()) return singleTransforms;
    }
    function beginTransformNavigation(point: CadViewportMouseNavigationPoint): boolean {
        if (transformNavigation) return false;
        const handle = transformNavigationCandidate();
        if (!handle) return false;
        transformNavigation = {handle, point};
        if (handle.beginNavigation(point)) return true;
        transformNavigation = undefined;
        return false;
    }
    function finishTransformNavigation(point?: CadViewportMouseNavigationPoint, reason?: 'escape' | 'right-click' | 'confirm' | 'undo'): boolean {
        const navigation = transformNavigation;
        if (!navigation || endingTransformNavigation) return true;
        if (point) navigation.point = point;
        if (!reason && (turntable?.active() || turntable?.ownsPointer(true))) return false;
        if (!navigation.handle.navigating()) {
            transformNavigation = undefined;
            return true;
        }
        endingTransformNavigation = true;
        try {
            const completed = navigation.handle.endNavigation(navigation.point, reason);
            const finished = !navigation.handle.navigating();
            if (finished && transformNavigation === navigation) transformNavigation = undefined;
            return completed || finished;
        } finally {endingTransformNavigation = false;}
    }
    const displayClipBounds=()=>{const bounds=meshes.clippingBounds(),preview=duplicate?.bounds();return preview?bounds.union(preview):bounds;};
    const fit = () => { navigationVersion++;transforms.cancel();cursorInput?.cancel('fit');if(admission?.active()){afterAdmission='fit';return;}selectionInput?.clearPending('runtime-clear');box?.cancel();const bounds=meshes.visibleBounds();if(bounds){cadFitBounds(camera, controls.target, bounds, aspect); updateControls();} };
    cadAlignView(camera, controls.target, readProps().view);
    cadFitBounds(camera, controls.target, cadDefaultBounds(), aspect);
    let projectionFence:CadViewportProjection|undefined;
    const localView=createCadViewportLocalViewRuntime({
        capture:()=>{const target=controls.target.clone();rebuildControls(target);return {camera:camera.clone() as CadViewportCamera,target,viewDesignation,viewAxisRoll};},
        restore:snapshot=>{navigationVersion++;camera=snapshot.camera.clone() as CadViewportCamera;viewDesignation=snapshot.viewDesignation;viewAxisRoll=snapshot.viewAxisRoll;cadResizeCamera(camera,aspect);rebuildControls(snapshot.target);const restored=projection();projectionFence=restored===(readProps().projection??'perspective')?undefined:restored;publishView();},
        cancel:()=>{selectionInput?.clearPending('local-view');box?.cancel();transforms.cancel();},setIds:ids=>{meshes.setLocalIds(ids);clipDirty=true;},allIds:()=>meshes.allIds(),fit,
        projection:()=>camera instanceof THREE.OrthographicCamera?'orthographic':'perspective',
        notify:event=>readProps().onLocalViewChange?.(event),ownerChanged:()=>{projectionFence=undefined;const target=controls.target.clone();camera=cadSwitchProjection(camera,readProps().projection??'perspective',target,aspect);rebuildControls(target);fit();},
    });
    box=createCadViewportBoxInteraction({canvas,readProps,enabled:()=>Boolean(!admission?.active()&&currentModel&&readProps().viewportOwner===currentOwner&&readProps().model===currentModel&&readProps().onSelectionChange&&!readProps().faceSelection&&!readProps().planeInput?.enabled&&!transforms.active()&&!mouseNavigationActive()),
        context:()=>{camera.updateMatrixWorld(true);const props=readProps(),local=props.localView;return [currentModel,props.model,props.viewportOwner,props.isolatedId,local?JSON.stringify([local.ownerKey,local.sessionId,identityList(local.ids)]):'',identityList(props.hiddenIds),identityList(props.selectedIds),props.selectedId,props.tool,camera,camera.matrixWorld.elements.join(','),camera.projectionMatrix.elements.join(',')];},
        query:async(rect,signal)=>{
            const queryId=++selectionQueriesStarted;let buildEvents=0,queryEvents=0,lastProgress=-Infinity,observedPositive=false;
            if(diagnostics){canvas.setAttribute('data-selection-query-started',String(queryId));canvas.setAttribute('data-selection-query-progress','null');canvas.setAttribute('data-selection-query-build-events','0');}
            let completed=false;
            try{const ids=await meshes.boxIdsAsync(camera,rect,{signal,onProgress:diagnostics?progress=>{
                if(progress.phase==='build')++buildEvents;else ++queryEvents;
                const now=performance.now(),firstPositive=progress.processed>0&&!observedPositive;if(progress.processed>0)observedPositive=true;
                if(queryId===selectionQueriesStarted&&(lastProgress===-Infinity||firstPositive||now-lastProgress>=40)){canvas.setAttribute('data-selection-query-progress',JSON.stringify(progress));lastProgress=now;}
            }:undefined});completed=true;return ids;}
            finally{++selectionQueriesSettled;if(diagnostics){canvas.setAttribute('data-selection-query-settled',String(selectionQueriesSettled));if(queryId===selectionQueriesStarted){canvas.setAttribute('data-selection-query-outcome',completed?'complete':signal.aborted?'aborted':'invalidated-or-failed');canvas.setAttribute('data-selection-query-build-events',String(buildEvents));canvas.setAttribute('data-selection-query-visit-events',String(queryEvents));}}}
        },available:()=>meshes.availableIds(),knownIds:()=>meshes.allIds(),
        clearClick:()=>selectionInput?.clearPending('runtime-clear'),click:(x,y,extend)=>selectionInput?.clickAt(x,y,extend),
        navigation:enabled=>{if(!enabled){rebuildControls(controls.target.clone());cadCameraClip(camera,controls.target,displayClipBounds());clipDirty=false;controls.enabled=false;}else controls.enabled=!transforms.active()&&!mouseNavigationActive();},
        copy:()=>cadViewportBoxCopy(readProps().locale??'en-US'),error:cause=>onError(cause instanceof Error?cause.message:String(cause)),
    });
    let displayError=false,modelBusy=false,previousBusy:string|null=null,lastUiState:CadViewportAdmissionState['state']|undefined,lastModelProgress=-Infinity,lastAcceptedGeneration=-1;
    const applyAccepted = (next:CadModelViewportProps,changed:boolean,previous:CadViewportModel|null) => {
        if(changed){cadCameraClip(camera,controls.target,meshes.bounds());if(!currentModel){blockedIsolation=next.isolatedId;if(previous&&next.selectedId)readProps().onSelect('');}}
        if (next.isolatedId !== blockedIsolation)
            blockedIsolation = undefined;
        const managedLocal=next.viewportOwner!==undefined||next.localView!==undefined;
        if(!managedLocal)meshes.isolate(blockedIsolation ? undefined : next.isolatedId);
        if(meshes.setHidden(next.hiddenIds??[]))clipDirty=true;
        if(changed&&currentModel&&!previous&&committedGlobalBounds){cadFitBounds(camera,controls.target,committedGlobalBounds,aspect);updateControls();}
        if(projectionFence===(next.projection??'perspective'))projectionFence=undefined;
        localView.update(next.viewportOwner,next.localView,Boolean(currentModel),changed,next.historyPresentation);
        rememberLocalMembers(next);
        const addition=localView.historicalAcceptedMembers(next.viewportOwner,next.localView,next.historyPresentation);
        if(addition)localView.includeAcceptedIds(addition,next.historyPresentation);
        const preview = Boolean(next.scenePreviewCamera || next.sceneCameraMotion);
        const shaped=next.displacement?.state==='ready'?next.displacement.meshes:undefined;
        const styled=meshes.surfaceStyle(style(next),next.materials,!renderer.vectorRendering,next.customMaterials,!renderer.vectorRendering&&Boolean(next.sceneEnvironmentPixels),presentationLinks(next),next.faceMaterials,shaped);
        if(styled)clipDirty=true;
        meshes.selectFaces(preview?undefined:next.faceSelection);
        if(preview || duplicate?.editing())meshes.select(next.selectedId,[],styled);else meshes.select(next.selectedId, next.selectedIds,styled);
        meshes.wire(!preview && next.wireframe);
        meshes.meshEdges(next.showMeshEdges ?? true);
        controls.mouseButtons.LEFT = next.tool === "pan" ? THREE.MOUSE.PAN : next.tool === "orbit" ? THREE.MOUSE.ROTATE : undefined;
        controls.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE;
        controls.mouseButtons.RIGHT = undefined;
        selectionInput?.validate();
        const latest = readProps();
        if (next.viewportOwner === currentOwner && next.model === meshes.getCommittedModel()
            && latest.viewportOwner === next.viewportOwner && latest.model === next.model
            && latest.historyPresentation === next.historyPresentation) {
            localView.rememberPresentedMembers(next.viewportOwner, next.localView, next.historyPresentation);
        }
    };
    // Initialize owner identity without consuming a pending Local request.
    localView.update(currentOwner,undefined,false,false);
    admission=createCadViewportModelAdmission<CadViewportModel,CadViewportPreparedModel>({
        read:()=>({model:readProps().model,owner:readProps().viewportOwner}),
        prepare:(model,options)=>cadViewportHasSmallDisplayInput(model)?meshes.prepareModel(model):meshes.prepareModelAsync(model,options),
        configure:prepared=>{
            const next=readProps(),display=prepared.presentation;
            display.setHidden(next.hiddenIds??[]);
            // Capture the new model's unhidden global frame before staging its
            // Local mask, so the first Local entry can restore a global view.
            candidateGlobalBounds.set(prepared,display.visibleBounds());
            const managed=next.viewportOwner!==undefined||next.localView!==undefined;
            const addition=duplicate?.acceptedLocalMembers(prepared.model,next.viewportOwner,next.localView)??localView.historicalAcceptedMembers(next.viewportOwner,next.localView,next.historyPresentation);
            if(addition)duplicateLocalAdditions.set(prepared,addition);
            const availableIds = display.allIds();
            const acceptedIds = addition
                ? localView.previewAcceptedIds(next.viewportOwner, next.localView, availableIds, addition)
                : null;
            const historicalIds = localView.historicalMemberIds(next.viewportOwner, next.localView, next.historyPresentation);
            const historicalAvailable = historicalIds ? new Set(availableIds) : null;
            let local: readonly string[] | null;
            if (historicalIds && historicalAvailable && historicalIds.every(id => historicalAvailable.has(id))) {
                const addedIds = addition && acceptedIds && addition.provenance?.entryId === next.historyPresentation?.entryId
                    ? addition.ids : [];
                local = [...new Set([...historicalIds, ...addedIds])];
            } else if (addition) {
                local = acceptedIds;
            } else if (managed) {
                local = localView.previewIds(next.viewportOwner, next.localView, availableIds);
            } else {
                local = next.isolatedId && availableIds.includes(next.isolatedId) ? [next.isolatedId] : null;
            }
            const preview = Boolean(next.scenePreviewCamera || next.sceneCameraMotion);
            const shaped=next.displacement?.state==='ready'?next.displacement.meshes:undefined;
            display.surfaceStyle(style(next),next.materials,!renderer.vectorRendering,next.customMaterials,!renderer.vectorRendering&&Boolean(next.sceneEnvironmentPixels),presentationLinks(next),next.faceMaterials,shaped);
            display.selectFaces(preview?undefined:next.faceSelection);
            display.setLocalIds(local?new Set(local):null);display.select(next.selectedId,preview?[]:next.selectedIds);display.wire(!preview&&next.wireframe);display.meshEdges(next.showMeshEdges??true);
        },
        commit:prepared=>{const addition=duplicateLocalAdditions.get(prepared),changed=meshes.commitModel(prepared);if(addition&&meshes.getCommittedModel()===prepared.model)localView.includeAcceptedIds(addition,readProps().historyPresentation);committedGlobalBounds=candidateGlobalBounds.get(prepared)??null;return changed;},discard:prepared=>meshes.disposePrepared(prepared),clear:()=>meshes.setModel(null),
        intent:()=>{cancelMouseNavigation();gizmo.cancel('model-intent');cursorInput?.cancel('model-intent');selectionInput?.clearPending('model-intent');box?.cancel();groupTransforms.cancel();singleTransforms.cancel();duplicate?.update();pendingTransform=null;afterAdmission=null;if(displayError){displayError=false;onError('');}},
        committed:(model,previous,ownerChanged)=>{
            if(disposed)return;currentModel=model;currentOwner=readProps().viewportOwner;refreshZoomMaximum(true);if(gizmoError){gizmoError=false;onError('');}
            if(ownerChanged){orbitPivotOwner=currentOwner;lastOrbitPivot.set(0,0,0);resetProjection=true;projectionFence=undefined;localView.update(currentOwner,undefined,false,false);blockedIsolation=undefined;project(readProps().projection??'perspective');viewDesignation=readProps().view==='isometric'?null:readProps().view as Exclude<CadModelView,'isometric'>;viewAxisRoll=0;cadAlignView(camera,controls.target,readProps().view);cadFitBounds(camera,controls.target,cadDefaultBounds(),aspect);rebuildControls(controls.target.clone());publishView();return;}
            if(displayError){displayError=false;onError('');}
            if(resetProjection){resetProjection=false;project(readProps().projection??'perspective');}
            applyAccepted(readProps(),true,previous);duplicate?.update();
            const deferred=afterAdmission;afterAdmission=null;
            if(deferred==='fit')fit();else if(deferred==='frame-selected'){const bounds=meshes.selectedBounds();if(bounds){cadFitBounds(camera,controls.target,bounds,aspect);updateControls();}}
            const retirementErrors=meshes.takeRetirementErrors();if(retirementErrors.length)onError(retirementErrors.map(cause=>cause instanceof Error?cause.message:String(cause)).join('; '));
        },
        error:cause=>{duplicate?.admissionFailed();displayError=admission?.state().state==='failed';onError(cause instanceof Error?cause.message:String(cause));},
        cleanupError:()=>{if(diagnostics)canvas.setAttribute('data-model-cleanup-error','true');},
        status:state=>{
            if(disposed)return;if(state.state==='cancelled')duplicate?.admissionCancelled();
            if(displayError&&(state.state==='committed'||state.state==='empty')){displayError=false;onError('');}
            if(canvas.getAttribute('data-model-admission')!==state.state)canvas.setAttribute('data-model-admission',state.state);
            if(state.state==='preparing'){if(!modelBusy){modelBusy=true;previousBusy=canvas.getAttribute('aria-busy');canvas.setAttribute('aria-busy','true');}}
            else if(modelBusy){modelBusy=false;if(canvas.getAttribute('aria-busy')==='true'){if(previousBusy===null)canvas.removeAttribute('aria-busy');else canvas.setAttribute('aria-busy',previousBusy);}}
            if(lastUiState!==state.state){lastUiState=state.state;onAdmissionState?.({...state,progress:undefined});}
            if(diagnostics){
                diagnostic('data-model-request-started',String(state.started));diagnostic('data-model-request-settled',String(state.settled));diagnostic('data-model-request-id',String(state.request));diagnostic('data-model-committed-generation',String(meshes.getCommittedGeneration()));
                diagnostic('data-model-requested-key',String(identifyModel(readProps().model)));diagnostic('data-model-accepted-key',String(identifyModel(meshes.getCommittedModel())));
                if(!state.progress||performance.now()-lastModelProgress>=40){diagnostic('data-model-admission-progress',JSON.stringify(state.progress??null));lastModelProgress=performance.now();}
                const generation=meshes.getCommittedGeneration();if(state.state!=='preparing'||generation!==lastAcceptedGeneration){diagnostic('data-model-accepted-ids',JSON.stringify(meshes.allIds()));lastAcceptedGeneration=generation;}
            }
        },
    });
    function rememberLocalMembers(next:CadModelViewportProps){
        for(const addition of next.acceptedLocalMembers??[]){
            if(addition.ownerKey===next.viewportOwner&&addition.ownerKey===next.localView?.ownerKey
              &&addition.sessionId===next.localView.sessionId){
                localView.rememberAcceptedMembers(addition,next.historyPresentation);
            }
        }
    }
    let lastDuplicateToken:object|undefined;
    let previewInputBlocked = false;
    const update = (next:CadModelViewportProps) => {
        if(next.duplicatePreview?.token&&next.duplicatePreview.token!==lastDuplicateToken){gizmo.cancel('duplicate-intent');groupTransforms.cancel();singleTransforms.cancel();box?.cancel();selectionInput?.clearPending('duplicate-intent');}lastDuplicateToken=next.duplicatePreview?.token;
        if(disposed)return;initialAxis?.validate();turntable?.validate();cursorInput?.validate();selectionInput?.validate();box?.validate();transforms.validate();canvas.setAttribute('aria-label',next.label);
        const preview = Boolean(next.scenePreviewCamera || next.sceneCameraMotion);
        if (preview !== previewInputBlocked) {
            previewInputBlocked = preview;
            canvas.tabIndex = preview ? -1 : 0;
            if (preview) {
                selectionInput?.clearPending('camera-preview');
                box?.cancel();
                rebuildControls(controls.target.clone());
            }
        }
        rememberLocalMembers(next);
        const generation=meshes.getCommittedGeneration();admission!.update();
        if(currentModel===next.model&&currentOwner===next.viewportOwner&&generation===meshes.getCommittedGeneration())applyAccepted(next,false,currentModel);
        duplicate?.update();
        controls.mouseButtons.LEFT=next.tool==='pan'?THREE.MOUSE.PAN:next.tool==='orbit'?THREE.MOUSE.ROTATE:undefined;
        controls.mouseButtons.MIDDLE=THREE.MOUSE.ROTATE;controls.mouseButtons.RIGHT=undefined;
    };
    const project = (mode: CadViewportProjection) => {
        if(projectionFence&&mode!==projectionFence)return;
        if(mode===projection()){
            if(mode===(readProps().projection??'perspective'))projectionFence=undefined;
            camera.updateMatrixWorld(true);return;
        }
        navigationVersion++;transforms.cancel();cursorInput?.cancel('projection');
        selectionInput?.clearPending('projection');box?.cancel();projectionFence=undefined;
        const target=controls.target.clone();camera=cadSwitchProjection(camera,mode,target,aspect);
        rebuildControls(target);cadCameraClip(camera,controls.target,meshes.bounds());updateControls();publishView();
    };
    const command = (value: CadViewportCommand) => { if (lastCommand === value.sequence)
        return; lastCommand = value.sequence;cursorInput?.cancel('runtime-command');
        if(value.kind==='center-cursor'){
            const owner=readProps();
            if(owner.viewportOwner!==currentOwner||!cadValid3dCursorPosition(owner.cursorPosition)||!cadValid3dCursorPosition(value.point))return;
            navigationVersion++;selectionInput?.clearPending('cursor-navigation');box?.cancel();transforms.cancel();
            if(cadCenterViewportOnPoint(camera,controls.target,value.point)){rebuildControls(controls.target.clone());cadCameraClip(camera,controls.target,displayClipBounds());clipDirty=true;updateControls();}
            return;
        }
        if(value.kind==='select-all'||value.kind==='deselect-all'||value.kind==='invert-selection'){selectionInput?.action(value.kind);return;}selectionInput?.clearPending('command');if(value.kind==='box-select'){transforms.cancel();box?.start();return;}navigationVersion++;box?.cancel();transforms.cancel(); if (value.kind === "fit")
        fit();
    else if (value.kind === "frame-selected") {
        if(admission?.active()){afterAdmission='frame-selected';return;}
        const bounds = meshes.selectedBounds();
        if (bounds) {
            cadFitBounds(camera, controls.target, bounds, aspect);
            updateControls();
        }
    }
    else if (value.kind === "zoom-in" || value.kind === "zoom-out") {
        const factor=value.kind === "zoom-in" ? 1.2 : 1 / 1.2;
        const anchor=value.useCursorInit?zoomInput?.anchor():null;
        if(anchor)cadZoomViewportToAnchorByFactor(camera,controls.target,factor,zoomMaximumDistance,anchor);
        else cadZoomCamera(camera,controls.target,factor,zoomMaximumDistance);
        updateControls();
    }
    else {
        const usesOrbitPivot = value.kind === 'opposite' || value.kind.startsWith('orbit-');
        const pivot = usesOrbitPivot ? selectionOrbitPivot(true) : undefined;
        const initialCamera = pivot ? camera.clone() as CadViewportCamera : undefined;
        const initialTarget = pivot ? controls.target.clone() : undefined;
        if(value.kind==='opposite'&&viewDesignation!==null){
            const opposite={top:'bottom',bottom:'top',front:'back',back:'front',left:'right',right:'left'} as const;
            viewDesignation=opposite[viewDesignation];
            orientCamera(cadViewportAxisViewQuaternion(viewDesignation,viewAxisRoll));
        }else{
            cadStepCamera(camera, controls.target, value.kind);
            if(value.kind.startsWith('orbit-'))viewDesignation=null;
        }
        const orientation = camera.quaternion.toArray() as [number, number, number, number];
        if (pivot && initialCamera && initialTarget) {
            cadApplyViewportOrbitPivot(camera, controls.target, initialCamera, initialTarget, pivot, orientation, false);
        }
        rebuildControls(controls.target.clone());
        if (pivot && initialCamera && initialTarget) {
            cadApplyViewportOrbitPivot(camera, controls.target, initialCamera, initialTarget, pivot, orientation, false);
        }
        publishView();
    } };
    const runtime: CadViewportRuntime = { update, fit, projection: project, command, retryModel:()=>admission?.retry(),cancelModel:()=>admission?.cancel(),
        dragNavigationGizmo: (down,move,mode) => {
            const owner=readProps();
            if (disposed || !currentModel || owner.model!==currentModel || owner.viewportOwner!==currentOwner
                || owner.scenePreviewCamera || owner.sceneCameraMotion || admission?.active()) return false;
            return turntable?.dragGizmo(down,move,mode) ?? false;
        },
        captureSceneCamera: () => {
            const owner = readProps();
            if (disposed || !currentModel || owner.model !== currentModel || owner.viewportOwner !== currentOwner ||
                admission?.active() || modalTransformsActive() || gizmo.active() || mouseNavigationActive()) return;
            return captureCadSceneCamera(camera);
        },
        capturePathTraceScene: () => {
            const owner = readProps();
            if (disposed || !currentModel || owner.model !== currentModel || owner.viewportOwner !== currentOwner || owner.planeInput?.enabled
                || admission?.active() || modalTransformsActive() || gizmo.active() || mouseNavigationActive() || duplicate?.active()) return;
            const origin = (meshes.visibleBounds() ?? meshes.bounds()).getCenter(new THREE.Vector3());
            return cadCapturePathTraceScene(owner, meshes.renderTargets(), captureCadSceneCamera(camera), origin, aspect);
        },
        transform: request => {
            if(request.rotationMode!==undefined&&(request.rotationMode!=='trackball'||request.kind!=='rotate')){
                lastTransformRequest=request.sequence;
                pendingTransform=null;
                return;
            }
            if(gizmo.active()||gizmo.ownsPointer()||gizmo.pending()||duplicate?.active()||duplicate?.ownsPointer()||modalTransformsActive()||mouseNavigationActive()||admission?.active()||readProps().model!==currentModel||readProps().viewportOwner!==currentOwner){lastTransformRequest=request.sequence;pendingTransform=null;return;}
            if (lastTransformRequest === request.sequence)
                return;
            selectionInput?.clearPending('runtime-clear');
            box?.cancel();
            const owner = readProps(), selection = JSON.stringify(owner.selectedIds ?? [owner.selectedId]);
            if (pendingTransform?.sequence !== request.sequence)
                pendingTransform = { sequence: request.sequence, model: owner.model, selectedId: owner.selectedId, selection,context:owner.transformContext };
            if (pendingTransform.model !== owner.model || pendingTransform.selectedId !== owner.selectedId || pendingTransform.selection !== selection||pendingTransform.context!==owner.transformContext) {
                lastTransformRequest = request.sequence;
                pendingTransform = null;
                return;
            }
            if (transforms.start(request.kind,request.rotationMode)) {
                lastTransformRequest = request.sequence;
                pendingTransform = null;
            }
        }, view: next => {
            navigationVersion++;cursorInput?.cancel('view');selectionInput?.clearPending('view');box?.cancel();transforms.cancel();
            viewDesignation=next==='isometric'?null:next;viewAxisRoll=0;
            const pivot = selectionOrbitPivot(false);
            const initialCamera = pivot ? camera.clone() as CadViewportCamera : undefined;
            const initialTarget = pivot ? controls.target.clone() : undefined;
            cadAlignView(camera,controls.target,next);
            const orientation = camera.quaternion.toArray() as [number, number, number, number];
            if (pivot && initialCamera && initialTarget) {
                cadApplyViewportOrbitPivot(camera, controls.target, initialCamera, initialTarget, pivot, orientation, false);
            }
            rebuildControls(controls.target.clone());
            if (pivot && initialCamera && initialTarget) {
                cadApplyViewportOrbitPivot(camera, controls.target, initialCamera, initialTarget, pivot, orientation, false);
            }
            publishView();
        } };
    const resize = () => {
        const width=element.clientWidth,nextHeight=element.clientHeight;
        if(!width||!nextHeight||width===viewportWidth&&nextHeight===height)return;
        navigationVersion++;transforms.cancel();cursorInput?.cancel('resize');selectionInput?.clearPending('resize');box?.cancel();
        viewportWidth=width;height=nextHeight;aspect=width/height;
        cadResizeCamera(camera,aspect);refreshZoomMaximum(false);clipDirty=true;renderer.setSize(width,height,false);drawGate.invalidate();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(element);
    resize();
    project(readProps().projection ?? "perspective");
    update(readProps());
    publishView();
    const initialCommand = readProps().command;
    if (initialCommand)
        command(initialCommand);
    cursorInput=createCadViewportCursorInteraction({
        canvas,camera:()=>camera,
        read:()=>({cursorPosition:readProps().cursorPosition,onChange:readProps().onCursorPositionChange,tool:readProps().tool}),
        ready:()=>readProps().model===currentModel&&readProps().viewportOwner===currentOwner&&!admission?.active(),
        busy:()=>modalTransformsActive()||groupTransforms.pending()||singleTransforms.pending()||Boolean(box?.active())||Boolean(duplicate?.active())||Boolean(duplicate?.ownsPointer())||mouseNavigationActive(),
        facts:()=>{const p=readProps(),local=p.localView;return [currentModel,p.model,currentOwner,p.viewportOwner,p.transformContext,p.isolatedId,p.wireframe,identityList(p.hiddenIds),local?JSON.stringify([local.ownerKey,local.sessionId,identityList(local.ids)]):''];},
        clear:()=>selectionInput?.clearPending('cursor-placement'),prepare:()=>rebuildControls(controls.target.clone()),
        query:(camera,ray,distanceRange,signal)=>meshes.pickSurfaceAsync(camera,ray,{distanceRange,signal}),
        error:cause=>onError(cause instanceof Error?cause.message:String(cause)),
    });
    let pointerQueriesStarted=0,pointerQueriesSettled=0;
    if(diagnostics){canvas.setAttribute('data-pointer-query-started','0');canvas.setAttribute('data-pointer-query-settled','0');}
    const planeInput=createCadViewportPlaneInput(canvas,()=>camera,()=>readProps().planeInput,()=>!disposed&&!mouseNavigationActive()&&readProps().viewportOwner===currentOwner);
    selectionInput = createCadViewportSelectionInput({ canvas, scene, readCamera: () => camera, targets: () => meshes.targets(), availableIds:()=>meshes.availableIds(),knownIds:()=>meshes.allIds(), readProps, enabled:()=>Boolean(!readProps().planeInput?.enabled&&currentModel&&readProps().model===currentModel&&readProps().viewportOwner===currentOwner), transforming: () => gizmo.active()||gizmo.ownsPointer()||modalTransformsActive()||Boolean(duplicate?.interacting())||Boolean(duplicate?.ownsPointer())||Boolean(box?.active())||Boolean(cursorInput?.active())||mouseNavigationActive()||Boolean(admission?.active())||readProps().model!==currentModel||readProps().viewportOwner!==currentOwner,
        context:()=>{const owner=readProps(),local=owner.localView;return [currentModel,owner.model,owner.viewportOwner,owner.transformContext,owner.isolatedId,identityList(owner.hiddenIds),local?JSON.stringify([local.ownerKey,local.sessionId,identityList(local.ids)]):''];},
        preparePick:()=>{rebuildControls(controls.target.clone());},
        onError:cause=>onError(cause instanceof Error?cause.message:String(cause)),
        onDiagnostic:diagnostics?event=>{
            canvas.setAttribute('data-pointer-intent-id',String(event.request));
            if(event.kind==='start'){canvas.setAttribute('data-pointer-query-abort-reason','');canvas.setAttribute('data-pointer-query-abort-at','null');canvas.setAttribute('data-pointer-query-context-mismatch','[]');canvas.setAttribute('data-pointer-query-rect-mismatch','[]');}
            else if(event.kind==='cancel'){canvas.setAttribute('data-pointer-query-abort-reason',event.reason??'unknown');canvas.setAttribute('data-pointer-query-abort-at',String(event.at));canvas.setAttribute('data-pointer-query-abort-elapsed-ms',String(event.elapsedMs));canvas.setAttribute('data-pointer-query-context-mismatch',JSON.stringify(event.contextIndices??[]));canvas.setAttribute('data-pointer-query-rect-mismatch',JSON.stringify(event.rectIndices??[]));}
        }:undefined,
        pickAsync:async(camera,ray,pointer,signal)=>{
            const queryId=++pointerQueriesStarted,startedAt=performance.now();let buildEvents=0,visitEvents=0,completed=false,firstProgressAt:number|undefined,lastProgressAt=-Infinity;
            if(diagnostics){canvas.setAttribute('data-pointer-query-started',String(queryId));canvas.setAttribute('data-pointer-query-started-at',String(startedAt));canvas.setAttribute('data-pointer-query-first-progress-at','null');canvas.setAttribute('data-pointer-query-settled-at','null');canvas.setAttribute('data-pointer-query-elapsed-ms','0');canvas.setAttribute('data-pointer-query-progress','null');canvas.setAttribute('data-pointer-query-build-events','0');}
            try{const result=await meshes.pickAsync(camera,ray,pointer,{signal,faceOnly:Boolean(readProps().faceSelection),onProgress:diagnostics?progress=>{
                if(progress.phase==='build')++buildEvents;else ++visitEvents;
                const now=performance.now();if(firstProgressAt===undefined){firstProgressAt=now;if(queryId===pointerQueriesStarted)canvas.setAttribute('data-pointer-query-first-progress-at',String(now));}
                if(queryId===pointerQueriesStarted&&(now-lastProgressAt>=100)){lastProgressAt=now;canvas.setAttribute('data-pointer-query-progress',JSON.stringify(progress));}
            }:undefined});completed=true;return result;}
            finally{++pointerQueriesSettled;if(diagnostics){canvas.setAttribute('data-pointer-query-settled',String(pointerQueriesSettled));if(queryId===pointerQueriesStarted){canvas.setAttribute('data-pointer-query-outcome',completed?'complete':signal.aborted?'aborted':'invalidated-or-failed');const settledAt=performance.now();canvas.setAttribute('data-pointer-query-settled-at',String(settledAt));canvas.setAttribute('data-pointer-query-elapsed-ms',String(Math.max(0,settledAt-startedAt)));canvas.setAttribute('data-pointer-query-build-events',String(buildEvents));canvas.setAttribute('data-pointer-query-visit-events',String(visitEvents));}}}
        },
    });
    zoomInput=createCadViewportZoomInput({
        canvas,readCamera:()=>camera,readTarget:()=>controls.target,readMaximumDistance:()=>zoomMaximumDistance,
        context:()=>[currentOwner,currentModel],
        zoomToMousePosition:()=>normalizeCadViewportNavigationPreferences(readProps().navigationPreferences).zoomToMousePosition===true,
        enabled:event=>!disposed&&!admission?.active()&&!mouseNavigationActive()
            &&readProps().viewportOwner===currentOwner&&readProps().model===currentModel
            &&(controls.enabled&&!transforms.active() || Boolean(event?.altKey&&transformNavigationCandidate())),
        beforeZoom:point=>{
            if (transformNavigationCandidate()) {
                if (!point || !beginTransformNavigation(point)) return false;
            }
            navigationVersion++;
            selectionInput?.clearPending('wheel-zoom');
        },
        afterZoom:source=>{clipDirty=true;if(source!=='touch'&&!transformNavigation)updateControls();},
        settled:point=>{
            const owned = Boolean(transformNavigation);
            if (owned) rebuildControls(controls.target.clone());
            finishTransformNavigation(point);
        },
    });
    turntable=createCadViewportTurntableInput({
        canvas,camera:()=>camera,target:()=>controls.target,maximumZoomDistance:()=>zoomMaximumDistance,
        zoomToMousePosition:()=>normalizeCadViewportNavigationPreferences(readProps().navigationPreferences).zoomToMousePosition===true,
        read:()=>{
            const props=readProps();
            const preferences=normalizeCadViewportNavigationPreferences(props.navigationPreferences);
            return {
                enabled:!disposed&&!props.scenePreviewCamera&&!props.sceneCameraMotion&&!initialAxis?.active()&&(controls.enabled||Boolean(turntable?.active())||Boolean(turntable?.ownsPointer())||Boolean(transformNavigationCandidate()))
                    &&(!gizmo.active()&&!gizmo.ownsPointer()||Boolean(transformNavigationCandidate())||ownsTransformNavigation(gizmo))
                    &&(!modalTransformsActive()||Boolean(transformNavigationCandidate()))
                    &&(!duplicate?.interacting()||Boolean(transformNavigationCandidate()))&&!duplicate?.ownsPointer()&&!box?.active(),
                transformNavigation:Boolean(transformNavigationCandidate()||transformNavigation),
                externalPointerCapture:Boolean(gizmo.active()||ownsTransformNavigation(gizmo)),
                expressionInput:transformGuideState?.numericFull===true,
                tool:props.tool,
                orbitStyle:preferences.orbitStyle,
                context:[navigationVersion,currentOwner,props.viewportOwner,currentModel,props.model,props.tool,
                    props.localView?.ownerKey,props.localView?.sessionId,
                    preferences.orbitStyle,preferences.initialAxisMode,preferences.autoPerspective,preferences.orbitAroundSelection,preferences.zoomToMousePosition,
                    props.selectedId,identityList(props.selectedIds),identityList(props.hiddenIds),props.transformContext,
                    props.localView?identityList(props.localView.ids):''],
            };
        },
        prepare:(mode,point)=>{
            if (transformNavigationCandidate() && (!point || !beginTransformNavigation(point))) return false;
            const previousCamera=camera.clone() as CadViewportCamera,previousTarget=controls.target.clone();
            const previousProjection=projection();
            const previousDesignation=viewDesignation,previousAxisRoll=viewAxisRoll,version=navigationVersion;
            const props=readProps(),owner=currentOwner,model=props.model;
            const autoPerspective=Boolean(normalizeCadViewportNavigationPreferences(props.navigationPreferences).autoPerspective
                &&props.onProjectionChange&&props.viewportOwner===owner);
            selectionInput?.clearPending('turntable');cursorInput?.cancel('turntable');
            if(mode==='orbit'&&viewDesignation!==null&&camera instanceof THREE.OrthographicCamera&&autoPerspective){
                camera=cadSwitchProjection(camera,'perspective',controls.target,aspect);projectionFence=undefined;
            }
            rebuildControls(controls.target.clone());
            if(mode==='orbit'&&viewDesignation!==null){
                const namedFrame=cadViewportAxisViewQuaternion(viewDesignation,viewAxisRoll);
                // SDK reconstruction can add round-off at a pole and flip the captured reverse sign.
                if(camera.quaternion.angleTo(namedFrame)<1e-7)orientCamera(namedFrame);
            }
            let ownedCamera=camera;
            const ownedControls=controls,initialProjection=projection();
            const owns=()=>!disposed&&navigationVersion===version&&currentOwner===owner&&readProps().viewportOwner===owner
                &&readProps().model===model&&camera===ownedCamera&&controls===ownedControls;
            publishView();
            return {
                orbitPivot: mode === 'orbit' ? selectionOrbitPivot(true) : undefined,
                rollback:()=>{
                    if(!owns())return;
                    if(projection()===previousProjection)(camera as THREE.Camera).copy(previousCamera);
                    else camera=previousCamera;
                    viewDesignation=previousDesignation;viewAxisRoll=previousAxisRoll;controls.target.copy(previousTarget);
                    cadResizeCamera(camera,aspect);
                    projectionFence=projection()===(readProps().projection??'perspective')?undefined:projection();
                    publishView();
                },
                orbitApplied:display=>{
                    if(!owns())return;
                    let nextProjection=projection();
                    if(autoPerspective){
                        if(!display.snapping||!display.directionMatched)nextProjection=initialProjection;
                        else if(display.designation!==null)nextProjection='orthographic';
                    }
                    if(nextProjection!==projection()){
                        camera=cadSwitchProjection(camera,nextProjection,controls.target,aspect);
                        ownedCamera=camera;
                        projectionFence=nextProjection===(readProps().projection??'perspective')?undefined:nextProjection;
                    }
                    viewDesignation=display.designation;
                    if(display.axisRoll!==undefined)viewAxisRoll=display.axisRoll;
                    clipDirty=true;publishView();
                    return owns()?camera:undefined;
                },
            };
        },
        started:()=>{controls.enabled=false;},
        applied:mode=>{if(mode==='orbit'&&viewDesignation!==null){viewDesignation=null;publishView();}},
        changed:markClipDirty,
        settled:point=>{
            rebuildControls(controls.target.clone());
            finishTransformNavigation(point);
        },
        released:point=>{
            finishTransformNavigation(point);
            rebuildControls(controls.target.clone());
        },
        interrupted:()=>{transformNavigation?.handle.cancel();},
        transformCommand:(reason,point)=>{
            const navigation=transformNavigation;
            if(!navigation)return true;
            if(reason==='escape'||reason==='undo')return finishTransformNavigation(point,reason);
            navigation.point=point;
            return navigation.handle.requestTerminal(reason)!=='rejected';
        },
    });
    const initialNavigationContext = () => {
        const props = readProps();
        const preferences = normalizeCadViewportNavigationPreferences(props.navigationPreferences);
        return [navigationVersion, currentOwner, props.viewportOwner, currentModel, props.model,
            meshes.getCommittedGeneration(), props.tool, props.transformContext, props.isolatedId,
            identityList(props.hiddenIds), props.wireframe, props.showMeshEdges,
            props.localView?.ownerKey, props.localView?.sessionId,
            props.localView ? identityList(props.localView.ids) : '',
            preferences.orbitStyle, preferences.initialAxisMode, preferences.autoPerspective, preferences.orbitAroundSelection, preferences.zoomToMousePosition,
            props.selectedId, identityList(props.selectedIds)];
    };
    const applyInitialAxis = (result: ReturnType<typeof cadViewportRelativeAxis>) => {
        if (!result) return;
        const props = readProps();
        const preferences = normalizeCadViewportNavigationPreferences(props.navigationPreferences);
        const target = controls.target.clone();
        navigationVersion++;
        if (preferences.autoPerspective && props.onProjectionChange
            && props.viewportOwner === currentOwner && projection() !== 'orthographic') {
            camera = cadSwitchProjection(camera, 'orthographic', target, aspect);
        }
        viewDesignation = result.designation;
        viewAxisRoll = result.axisRoll;
        const pivot = selectionOrbitPivot(false);
        const initialCamera = pivot ? camera.clone() as CadViewportCamera : undefined;
        const initialTarget = controls.target.clone();
        const orientation = result.quaternion.toArray() as [number, number, number, number];
        if (pivot && initialCamera) cadApplyViewportOrbitPivot(camera, controls.target, initialCamera, initialTarget, pivot, orientation, false);
        else orientCamera(result.quaternion);
        rebuildControls(controls.target.clone());
        // Keep the exact named frame after the SDK initializes its spherical state.
        if (pivot && initialCamera) cadApplyViewportOrbitPivot(camera, controls.target, initialCamera, initialTarget, pivot, orientation, false);
        else orientCamera(result.quaternion);
        projectionFence = projection() === (readProps().projection ?? 'perspective') ? undefined : projection();
        clipDirty = true;
        publishView();
    };
    initialAxis = createCadViewportInitialAxisInput({
        canvas,
        camera: () => camera,
        target: () => controls.target,
        read: () => {
            const props = readProps();
            return {
                enabled: !disposed && (controls.enabled || Boolean(initialAxis?.active()))
                    && currentModel === props.model && currentOwner === props.viewportOwner
                    && !admission?.active() && !turntable?.active()
                    && !gizmo.active() && !gizmo.ownsPointer() && !gizmo.pending()
                    && !modalTransformsActive()
                    && !groupTransforms.pending() && !singleTransforms.pending()
                    && !duplicate?.interacting() && !duplicate?.ownsPointer() && !box?.active(),
                context: initialNavigationContext(),
                initialAxisMode: normalizeCadViewportNavigationPreferences(props.navigationPreferences).initialAxisMode,
            };
        },
        prepare: () => {
            selectionInput?.clearPending('initial-axis');
            cursorInput?.cancel('initial-axis');
            rebuildControls(controls.target.clone());
        },
        relative: direction => {
            const preferences = normalizeCadViewportNavigationPreferences(readProps().navigationPreferences);
            applyInitialAxis(cadViewportRelativeAxis(camera.quaternion, direction, preferences.orbitStyle));
        },
        absolute: direction => applyInitialAxis(cadViewportAbsoluteAxis(direction)),
        queryCenter: async (clientX, clientY, signal) => {
            const queriedCamera = camera;
            queriedCamera.updateMatrixWorld(true);
            const world = queriedCamera.matrixWorld.clone();
            const projectionMatrix = queriedCamera.projectionMatrix.clone();
            const target = controls.target.clone();
            const context = initialNavigationContext();
            const assertCurrent = () => {
                signal.throwIfAborted();
                const current = initialNavigationContext();
                queriedCamera.updateMatrixWorld(true);
                if (disposed || camera !== queriedCamera || !world.equals(queriedCamera.matrixWorld)
                    || !projectionMatrix.equals(queriedCamera.projectionMatrix) || !target.equals(controls.target)
                    || current.length !== context.length || current.some((value, index) => !Object.is(value, context[index]))) {
                    throw new DOMException('Viewport changed during center depth query.', 'AbortError');
                }
            };
            const rect = canvas.getBoundingClientRect();
            const pointer = {x: clientX - rect.left, y: clientY - rect.top, width: rect.width, height: rect.height};
            const targets = meshes.depthTargets();
            assertCurrent();
            const point = targets.length&&renderer instanceof THREE.WebGLRenderer ? await cadViewportCenterDepth({
                renderer, camera: queriedCamera, targets, pointerCSS: pointer,
                signal, assertCurrent, pixelScale: renderer.getPixelRatio(),
            }) : undefined;
            assertCurrent();
            if (point !== undefined) return point;
            const raycaster = new THREE.Raycaster();
            raycaster.setFromCamera(new THREE.Vector2(pointer.x / pointer.width * 2 - 1, 1 - pointer.y / pointer.height * 2), queriedCamera);
            const normal = new THREE.Vector3().setFromMatrixColumn(queriedCamera.matrixWorld, 2);
            const resolved = cadResolveViewportDepthPoint(raycaster.ray, [target.x, target.y, target.z], normal);
            return resolved ? new THREE.Vector3(...resolved) : null;
        },
        centered: point => {
            if (cadCenterViewportAtWorldPoint(camera, controls.target, [point.x, point.y, point.z])) {
                navigationVersion++;
                rebuildControls(controls.target.clone());
                clipDirty = true;
            }
        },
        started: () => {controls.enabled = false;},
        settled: () => {if (!disposed) rebuildControls(controls.target.clone());},
        error: cause => onError(cause instanceof Error ? cause.message : String(cause)),
    });
    let lastDirection = 0, lastVector = new THREE.Vector3(Infinity, Infinity, Infinity);
    let lastOrientation: CadViewportOrientation | null = null;
    let lastOrientationOwner: string | undefined;
    let lastOrientationCallback: CadModelViewportProps['onCameraOrientation'];
    let lastOrientationTime = -Infinity;
    const worldOrientation = new THREE.Quaternion();
    const modelKey=(event:KeyboardEvent)=>{if((event.key==='Escape'||event.code==='Escape')&&admission?.active()&&!readProps().planeInput?.enabled){event.preventDefault();event.stopPropagation();admission.cancel();}};
    element.addEventListener('keydown',modelKey,true);
    const projectionView=new THREE.Matrix4();
    let lastProjectionFrame:import('./cadViewportContracts').CadViewportProjectionFrame|null=null;
    let lastProjectionCallback:CadModelViewportProps['onProjectionFrame'];
    let lastProjectionOwner:string|undefined;
    const dicingWorld=new THREE.Matrix4();
    let dicingWidth=0,dicingHeight=0,dicingZoom=0,dicingOrtho=false,dicingChangedAt=0,dicingSent=false,dicingPending=false;
    let sceneCameraFrame: {model: CadViewportModel; generation: number; revision: number; camera: CadViewportCamera;
        bounds: THREE.Box3; source: object; time: number; aspect: number} | undefined;
    let gridState: ReturnType<typeof grid.update> = {plane: 'XY', unit: 1};
    renderer.setAnimationLoop(frameTime => {
        if (disposed) return;
        const sceneProps = readProps();
        const lighting = sceneProps.sceneSettings?.lighting;
        const ownsView = sceneProps.viewportOwner === currentOwner && sceneProps.model === currentModel;
        const motion = ownsView ? sceneProps.sceneCameraMotion : undefined;
        const stillCamera = ownsView ? sceneProps.scenePreviewCamera : undefined;
        const source = motion?.route ?? stillCamera;
        if (source && currentModel) {
            const time = motion ? cadCameraMotionTime(motion, frameTime) : 0;
            const generation = meshes.getCommittedGeneration(), revision = meshes.displayRevision();
            const sameBounds = sceneCameraFrame?.model === currentModel && sceneCameraFrame.generation === generation
                && sceneCameraFrame.revision === revision;
            if (!sameBounds || sceneCameraFrame?.source !== source || sceneCameraFrame.time !== time || sceneCameraFrame.aspect !== aspect) {
                const settings = motion ? motion.route.sample(time) : stillCamera!;
                const bounds = sameBounds && sceneCameraFrame ? sceneCameraFrame.bounds : meshes.bounds();
                const existing = sceneCameraFrame?.camera;
                const reuse = existing && (existing instanceof THREE.PerspectiveCamera) === (settings.projection === 'perspective');
                const view = reuse ? existing : createCadSceneCamera(settings, aspect, bounds);
                if (reuse) setCadSceneCameraPose(view, settings, aspect, bounds);
                sceneCameraFrame = {model: currentModel, generation, revision, camera: view, bounds, source, time, aspect};
            }
        } else sceneCameraFrame = undefined;
        const renderCamera = sceneCameraFrame?.camera ?? camera;
        const preview = Boolean(sceneCameraFrame);
        admission?.validate();duplicate?.update();noteDuplicate();
        initialAxis?.validate();turntable?.validate();cursorInput?.validate();box?.validate();if(!preview&&!mouseNavigationActive()&&!gizmo.active()&&!gizmo.ownsPointer()&&!modalTransformsActive()&&!duplicate?.interacting()&&!duplicate?.ownsPointer()&&!box?.active()&&!selectionInput?.active()&&!cursorInput?.active())updateControls();
        planeInput.refresh();
        gizmo.update();
        if (clipDirty&&!initialAxis?.active()&&!gizmo.active()&&!selectionInput?.active()&&!cursorInput?.active()) {
            cadCameraClip(camera, controls.target, displayClipBounds());
            clipDirty = false;
        }
        selectionInput?.validate();
        const lightGeneration=meshes.getCommittedGeneration(), lightRevision=meshes.displayRevision();
        const sceneSettings = sceneProps.sceneSettings;
        const gridStep = sceneProps.planeInput?.gridStep?.(planeInput.zoom());
        const appearance = sceneProps.appearance ?? 'light';
        const presentation = [currentOwner, preview, sceneProps.showGrid, sceneProps.showAxes, sceneProps.wireframe,
            appearance, sceneProps.planeInput, gridStep, controls.target.x, controls.target.y, controls.target.z,
            sceneSettings?.style, sceneSettings?.shadows, sceneSettings?.ambient, sceneSettings?.key, sceneSettings?.fill,
            sceneSettings?.point, lighting, sceneProps.sceneEnvironmentPixels, sceneProps.displacement,
            sceneProps.sceneLightSelection?.activeId, sceneProps.cursorPosition, sceneProps.cursorRotation,
            sceneProps.canTransform, transformGuideState, meshes.selected(), ...meshes.selectedIds()];
        if (drawGate.shouldDraw(frameTime,renderCamera,presentation,lightGeneration,lightRevision)) {
            lights.update(sceneProps.sceneSettings);
            if (webgl) cadSetViewportColorManagement(webgl, lighting?.colorManagement);
            if (preview && !diagnostics) {
                grid.mesh.visible = false;
                grid.axes.visible = false;
                if (grid.vectors) grid.vectors.visible = false;
            } else {
                gridState = grid.update(camera, controls.target, height, renderer.getPixelRatio(), !preview && sceneProps.showGrid,
                    !preview && (sceneProps.showAxes ?? true), appearance, sceneProps.planeInput?'XY':undefined, gridStep);
            }
            cursor.update(camera,height,!preview&&sceneProps.viewportOwner===currentOwner?sceneProps.cursorPosition:undefined,
                appearance,sceneProps.cursorRotation);
            const guideEnabled=!preview&&sceneProps.viewportOwner===currentOwner&&sceneProps.model===currentModel
                &&(transformGuideState?.duplicate?duplicate?.interacting():sceneProps.canTransform);
            transformGuides.update(guideEnabled?transformGuideState:null,camera,viewportWidth,height,appearance);
            const lightShadows=Boolean(currentModel&&sceneProps.sceneSettings?.style&&(preview||!sceneProps.wireframe)&&renderer.shadowMap);
            const authoredShadows=lightShadows&&Boolean(lighting?.lights.some(cadLightCastsShadow));
            const lightBounds=()=>sceneProps.displacement?.state==='ready'?meshes.clippingBounds():meshes.bounds();
            const showShadows=lightShadows&&Boolean(sceneProps.sceneSettings?.shadows);
            const worldChanged=world.update(lighting?.world,renderer.vectorRendering?undefined:sceneProps.sceneEnvironmentPixels,
                showShadows,lightGeneration,lightRevision,lightBounds);
            authoredLights.update(lighting?.lights,authoredShadows,lightGeneration,lightRevision,lightBounds);
            const lightBudget=authoredLights.lightBudget();
            const limited=lightBudget.visible<lightBudget.active?lightBudget:undefined;
            if(limited?.visible!==reportedLightBudget?.visible||limited?.active!==reportedLightBudget?.active){
                reportedLightBudget=limited;
                onLightBudget?.(limited);
            }
            authoredLights.showGuide(preview ? undefined : sceneProps.sceneLightSelection?.activeId);
            const studioShadows=showShadows&&(!(lighting?.world?.sky||lighting?.world?.graph)||lights.key.intensity>0);
            shadows.update(studioShadows,authoredShadows||world.castsShadow(),lightGeneration,lightRevision,lightBounds);
            if(webgl){
                if(worldChanged){
                    linkUniforms.cadGlossyEnvironment.value=world.glossyEnvironment();
                    linkUniforms.cadDiffuseTransmissionEnvironment.value=world.diffuseTransmissionEnvironment();
                }
                const index=presentationLinks(sceneProps)?.index, bits=authoredLights.lightBits();
                const floorReceivers=index?.masks('').receivers??cadEmptyLightMask;
                floorMask.value.set(floorReceivers);
                shadowLinks?.update(bits,index?.blockerBits??cadEmptyLightMask);
                if(worldChanged||uniformBits!==bits||uniformLayers!==renderCamera.layers.mask||uniformStudioShadow!==lights.key.castShadow){
                    cadSyncViewportLightLinkUniforms(linkUniforms,scene,renderCamera,bits,authoredLights.photometry);
                    uniformBits=bits;uniformLayers=renderCamera.layers.mask;uniformStudioShadow=lights.key.castShadow;
                }
                areaShadows?.update(authoredLights.areaCasters(),lightGeneration,lightRevision,lightBounds,floorReceivers);
            }
            const texturing = sceneProps.sceneSettings?.style === 'textured' && (preview || !sceneProps.wireframe);
            if (!texturing) volumes?.deactivate();
            const volumeView = texturing && volumes?.render(scene, renderCamera, meshes.renderTargets, lightGeneration, lightRevision,
                authoredLights.lightBits(), sceneProps.sceneSettings, sceneProps.sceneEnvironmentPixels,authoredLights.photometry,lighting?.world?.graph);
            if (!volumeView) renderer.render(scene, renderCamera);
            cadNoteViewportFrame(frameTime);
            ++frame;
        }
        const dicingConsumer=sceneProps.onDisplacementView;
        if(dicingConsumer&&currentModel&&sceneProps.model===currentModel&&sceneProps.viewportOwner===currentOwner) {
            const dpr=renderer.getPixelRatio(),pixelWidth=Math.max(1,Math.round(viewportWidth*dpr)),pixelHeight=Math.max(1,Math.round(height*dpr));
            const zoom=renderCamera.projectionMatrix.elements[5],ortho=renderCamera instanceof THREE.OrthographicCamera;
            if(!dicingSent||dicingWidth!==pixelWidth||dicingHeight!==pixelHeight||dicingZoom!==zoom||dicingOrtho!==ortho
                ||!dicingWorld.equals(renderCamera.matrixWorld)) {
                dicingWidth=pixelWidth;dicingHeight=pixelHeight;
                dicingZoom=zoom;dicingOrtho=ortho;dicingWorld.copy(renderCamera.matrixWorld);
                dicingChangedAt=frameTime;dicingPending=true;
            }
            if(dicingPending&&(!dicingSent||frameTime-dicingChangedAt>=140)) {
                dicingSent=true;dicingPending=false;
                dicingConsumer({camera:captureCadSceneCamera(renderCamera),width:dicingWidth,height:dicingHeight});
            }
        }else {dicingSent=false;dicingPending=false;}
        const projectionProps=readProps(),projectionCallback=projectionProps.onProjectionFrame;
        if(projectionCallback&&projectionProps.viewportOwner===currentOwner){
            const matrix=projectionView.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).toArray();
            if(!lastProjectionFrame||projectionCallback!==lastProjectionCallback||currentOwner!==lastProjectionOwner||lastProjectionFrame.width!==viewportWidth||lastProjectionFrame.height!==height||matrix.some((value,index)=>value!==lastProjectionFrame!.matrix[index])){
                lastProjectionFrame=Object.freeze({matrix:Object.freeze(matrix),width:viewportWidth,height});lastProjectionCallback=projectionCallback;lastProjectionOwner=currentOwner;
                projectionCallback(lastProjectionFrame,currentOwner);
            }
        }else lastProjectionFrame=null;
        const direction = camera.position.clone().sub(controls.target).normalize(), now = performance.now();
        const orientationProps = readProps();
        const orientationCallback = orientationProps.onCameraOrientation;
        if (!orientationCallback || orientationProps.viewportOwner !== currentOwner || orientationProps.model !== currentModel) {
            lastOrientation = null;
            lastOrientationCallback = undefined;
        } else {
            const orientation = cadNormalizeViewportOrientation(camera.getWorldQuaternion(worldOrientation).toArray());
            const newChannel = orientationCallback !== lastOrientationCallback || currentOwner !== lastOrientationOwner;
            const changed = orientation && (!lastOrientation
                || 1 - Math.abs(orientation.reduce((dot, value, index) => dot + value * lastOrientation![index], 0)) > 1e-12);
            if (orientation && (newChannel || changed && now - lastOrientationTime >= 80)) {
                lastOrientation = orientation;
                lastOrientationOwner = currentOwner;
                lastOrientationCallback = orientationCallback;
                lastOrientationTime = now;
                orientationCallback(orientation, currentOwner);
            }
        }
        if (now - lastDirection >= 80 && direction.distanceToSquared(lastVector) > 1e-10) {
            lastDirection = now;
            lastVector.copy(direction);
            readProps().onCameraDirection?.(direction.toArray() as [
                number,
                number,
                number
            ]);
        }
        if (!diagnostics || now - lastDiagnostics < 100)
            return;
        lastDiagnostics = now;
        const attrs: Record<string, string> = { appearance: readProps().appearance ?? "light", projection: camera instanceof THREE.OrthographicCamera ? "orthographic" : "perspective", "camera-position": JSON.stringify(camera.position.toArray()), "camera-target": JSON.stringify(controls.target.toArray()), "camera-direction": JSON.stringify(direction.toArray()), "camera-span": String(cadCameraSpan(camera, controls.target)), "zoom-limits":JSON.stringify(cadViewportZoomLimits(camera,controls.target,zoomMaximumDistance)), "camera-matrix-world": JSON.stringify(camera.matrixWorld.toArray()), "camera-projection-matrix": JSON.stringify(camera.projectionMatrix.toArray()), "visible-components": JSON.stringify(meshes.visibleIds()), "isolated-id": meshes.isolated(), "local-ids":JSON.stringify(localView.ids()), "selected-id": meshes.selected(), "selected-ids": JSON.stringify(meshes.selectedIds()), "transform-active": String(transforms.active()), "grid-unit": String(gridState.unit), "grid-plane": gridState.plane, "render-frame": String(frame) };
        for (const [key, value] of Object.entries(attrs)) {
            const name = `data-${key}`;
            if (canvas.getAttribute(name) !== value)
                canvas.setAttribute(name, value);
        }
    });
    const dispose = () => {
        if(disposed)return;
        const statusCallback = readProps().onTransformStateChange;
        const statusSource = transformFeedbackSource;
        transformFeedbackSource = undefined;
        disposed=true;
        const errors:unknown[]=[];
        const retire=(work:()=>void)=>{try{work();}catch(error){errors.push(error);}};
        retire(()=>{
            duplicatePointer=null;
            for (const event of drawEvents) canvas.removeEventListener(event, drawGate.invalidate, true);
            window.removeEventListener('pointermove',observeDuplicatePointer,true);
            window.removeEventListener('pointerdown',observeDuplicatePointer,true);
            window.removeEventListener('pointerup',observeDuplicatePointer,true);
            window.removeEventListener('blur',forgetDuplicateWindowPointer);
        });

        retire(()=>{if(statusSource)statusCallback?.(null, statusSource.owner, statusSource.context);});
        retire(()=>zoomInput?.dispose());retire(()=>initialAxis?.dispose());retire(()=>turntable?.dispose());retire(()=>cursorInput?.cancel('dispose'));retire(()=>duplicate?.dispose());retire(()=>admission?.dispose());
        retire(()=>element.removeEventListener('keydown',modelKey,true));
        retire(()=>box?.dispose());retire(()=>localView.dispose());retire(()=>transforms.dispose());retire(()=>cursorInput?.dispose());
        retire(()=>planeInput.dispose());retire(()=>observer.disconnect());retire(()=>renderer.setAnimationLoop(null));
        retire(()=>controls.removeEventListener("change",markClipDirty));retire(()=>controls.dispose());
        retire(()=>selectionInput?.dispose());retire(()=>volumes?.dispose());retire(()=>shadowLinks?.dispose());retire(()=>areaShadows?.dispose());retire(()=>meshes.dispose());retire(()=>grid.dispose());
        retire(()=>cursor.dispose());retire(()=>transformGuides.dispose());retire(()=>authoredLights.dispose());retire(()=>world.dispose());retire(()=>shadows.dispose());retire(()=>renderer.dispose());retire(()=>renderer.forceContextLoss());retire(()=>canvas.remove());
        if(errors.length)throw new AggregateError(errors,'Viewport resources could not all retire.');
    };
    return { runtime, dispose, rendererMode: renderer.vectorRendering ? "vector" : "webgl" };
}
