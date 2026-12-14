import {useCadTransformStatus} from './useCadTransformStatus';
import {useCadClearObjectTransforms} from './useCadClearObjectTransforms';
import {useCadDraftActivation} from '../modeling/useCadDraftActivation';
import {cadUniqueModelObjectName} from '../modeling/cadModelObjectName';
import {cadClearTransformActions} from '../viewport/cadClearTransformActions';
import {useCadPrimitiveCreation} from './useCadPrimitiveCreation';
import {cad3dCursorNavigationActions} from '../viewport/cad3dCursorNavigationActions';
import {cad3dCursorActions} from '../viewport/cad3dCursorActions';
import {useCad3dCursorCommands} from './useCad3dCursorCommands';
import {cadTransformOrientationActions} from '../viewport/cadTransformOrientationActions';
import {cadTransformPivotActions} from "../viewport/cadTransformPivotActions";
import {CadStablePopover as Popover} from '../viewport/CadStablePopover';
import {CadStablePopoverButton} from '../viewport/CadStablePopoverButton';
import {cadViewportModelObjectIds} from '../viewport/cadViewportModelObjectIds';
import {useCadDrawingSourceCopy} from '../drawing/useCadDrawingSourceCopy';
import type {ComponentProps} from 'react';
import {createCadDeferredView} from '../loading/createCadDeferredView';
import type {CadDrawingPreviewController} from './useCadDrawingPreview';
import type {CadObjectGroupTransformItem} from '../modeling/cadObjectGroupTransformContracts';
import {useCadViewportObjectVisibility} from '../viewport/useCadViewportObjectVisibility';
import {cadTrackballCopy} from '../i18n/cadTrackballCopy';
import type {CadBlockInsert,CadDrawingToolContext} from '../drawing/cadDrawingBlocks';
import {CadDrawingToolWindow,type CadDrawingDockTool} from '../drawing/CadDrawingMeasurementDock';
import {CadDrawingWorkspace,type CadDrawingWorkspaceActions} from '../drawing/CadDrawingWorkspace';
import {cadEmptyDrawingDocument,type CadDrawingDocument} from '../drawing/cadDrawingDocument';
import {cadDrawingDxf} from '../drawing/cadDrawingDxf';
import {cadDraftCommandAliases} from '../drafting/cadDraftCommandAliases';
import {cadResolveObjectAnnotations} from '../drafting/cadDraftObjectAnnotations';
import {useCadObjectSelection} from './useCadObjectSelection';
import {useCadObjectDuplicateInteraction} from './useCadObjectDuplicateInteraction';
import {CadDuplicatePreviewItems} from './CadDuplicatePreviewItems';
import {cadDuplicatePreviewCopy} from '../i18n/cadDuplicatePreviewCopy';
import {cadDraftPath} from '../drafting/cadDraftGeometry';
import {cadProjectDrawingIdentity} from '../modeling/cadProjectDrawingIdentity';
import { Button, Callout, Dialog, DialogBody, DialogFooter, Icon, InputGroup, Menu, MenuItem,  Spinner } from "@blueprintjs/core";
import { Children, useCallback, useMemo, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cadRoomParameters } from "../modeling/cadModelFactories";
import { downloadCadFile } from "../modeling/cadModelDownload";
import type {CadProjectDrawing} from "../modeling/cadModelingContracts";
import { CadModelInspector } from "../modeling/CadModelInspector";
import type {CadSourceComponentLink} from "../modeling/cadSourceComponentLink";
import { CadModelViewport, type CadModelView } from "../viewport/CadModelViewport";
import {useI18n} from "../../../i18n/context";
import {cadViewportCopy} from "../i18n/cadViewportCopy";
import {useCadViewportControls} from "../viewport/useCadViewportControls";
import {CadViewportToolbar} from "../viewport/CadViewportToolbar";
import {CadViewportProperties,CadViewportState} from "../viewport/CadViewportInfo";
import {CadDrawingNavigationProvider} from "../../../shared/cad-preview/CadDrawingNavigationContext";
import {CadDrawingAppearanceProvider} from "../../../shared/cad-preview/CadDrawingAppearanceContext";
import {CadViewportNavigationWidget} from "../viewport/CadViewportNavigationWidget";
import type {CadViewportGizmoDrag} from "../viewport/cadViewportGizmoDrag";
import { CadBlankDrawing } from "./CadBlankDrawing";
import {cadBlenderCopy} from "../i18n/cadBlenderCopy";
import {cadEditorCopy,cadDisplayObjectName,cadEditorObjectName} from "../i18n/cadEditorCopy";
import {parseCadScene,serializeCadScene,type CadSceneDraftingState} from "../modeling/cadSceneDocument";
import {cadVerifySceneMaterialImages} from '../materials/cadMaterialImages';
import {CadBlenderOutliner} from "./CadBlenderOutliner";
import {useCadModelObjectRename} from './useCadModelObjectRename';
import {useCadModelDeletion} from './useCadModelDeletion';
import {CadObjectRenameDialog} from './CadObjectRenameDialog';
import type {CadRenameSession} from './cadRenameSession';
import type {CadViewportFocusLease} from '../viewport/useCadViewportFocusTarget';
import {cadScheduleViewportFocusReturn} from "../viewport/cadScheduleViewportFocusReturn";
import {useCadBlenderLayout,CadBlenderPanelResizer} from "./useCadBlenderLayout";
import {CadBlenderHistoryEditor} from "./CadBlenderHistoryEditor";
import {CadBlenderProperties} from "./CadBlenderProperties";
import {CadModelArrayDialog} from './CadModelArrayDialog';
import {CadMaterialProperties} from './CadMaterialProperties';
import {useCadFaceSelection} from './useCadFaceSelection';
import {cadComponentFaceLayout} from '../modeling/cadModelFaceMaterials';
import {CAD_ASSEMBLY_COMPONENT_LIMIT,CAD_FUSED_COMPONENT_LIMIT,cadModelComponentLimit} from '#shared/cad-model-preview';
import type {CadModelArrayInput} from '../modeling/cadModelArray';
import {CadSceneProperties,cadSceneCopy,useCadSceneSettings} from "./CadSceneProperties";
import {cadLightLabels} from './CadSceneLightingPanel';
import {cadCreateSceneLight,cadLightCastsShadow,cadLightingLimits,cadLightKinds,type CadLightKind,type CadSceneLighting,type CadSceneLight} from '../lighting/cadSceneLighting';
import {cadFusedLightObject} from '../lighting/cadLightLinks';
import {cadEnvironmentPixels} from '../lighting/cadEnvironmentImage';
import {cadVerifyEnvironmentImage} from '../lighting/cadEnvironmentDecoder';
import {CadCameraPathPanel} from "./CadCameraPathPanel";
import {CadSceneCameraPreview,useCadCameraPathPlayback} from "../viewport/CadCameraPathPlayback";
import {cadLegacySceneLighting,type CadSceneCamera} from "../viewport/cadViewportSceneSettings";
import type {CadPathTraceScene} from '../lighting/cadPathTraceTypes';
import {cadViewerContextActions,useCadViewportContextMenu,CadBlenderMenus,CadBlenderTools,CadBlenderSearch,cadViewerActions,type CadWorkbenchAction} from "./CadBlenderWorkbench";

import { CadWorkspaceTopBar } from "./CadWorkspaceTopBar";
import { type CadWorkspaceCopy } from "../i18n/cadWorkspaceCopy";
import type { CadModelingController } from "../modeling/useCadModeling";
import type { CadWorkspaceModel } from "../workflow/hooks/useCadWorkspace";
import type {CadSourceUnitPolicyChange} from './CadSourceQuantitiesDialog';
import type {CadSourceFocusFeedback} from './CadProjectDrawingPreview';
import type {CadLocateSourceEntity} from './cadSourceFocus';
import type {CadWallCandidateFocus} from '../native/cadWallCandidateOverlap';
import {downloadCadMcpProjectFile} from '../native/cadMcpFileDownload';
import {cadDraftCopy} from '../drafting/cadDraftCopy';
import {cadDraftDxf} from '../drafting/cadDraftDxf';
import {saveCadDraftProjectFile,CadDraftProjectFileError} from '../drafting/cadDraftProjectFile';
import {cadSourceViewAllowsCommand,type CadReadonlySourceView} from './useCadSourcePresentation';

const CadDrawingSourceCopyDialog=createCadDeferredView<ComponentProps<typeof import('../drawing/CadDrawingSourceCopyDialog')['CadDrawingSourceCopyDialog']>>(()=>import('../drawing/CadDrawingSourceCopyDialog').then(module=>({default:module.CadDrawingSourceCopyDialog})));
const CadSourceModelDialog=createCadDeferredView<ComponentProps<typeof import('../modeling/CadSourceModelDialog')['CadSourceModelDialog']>>(()=>import('../modeling/CadSourceModelDialog').then(module=>({default:module.CadSourceModelDialog})));
const CadSourceQuantitiesDialog=createCadDeferredView<ComponentProps<typeof import('./CadSourceQuantitiesDialog')['CadSourceQuantitiesDialog']>>(()=>import('./CadSourceQuantitiesDialog').then(module=>({default:module.CadSourceQuantitiesDialog})));

export function CadDesktopWorkspace({ projectId, projectName, copy, model, workflow, files, mode, setMode, drawingContent, drawingTool, sourceViewContext, drawingSource,
  onOpenFile, onOpenPartialFile, onLocateSource, onUpload, onRefresh, onSourceUnitPolicyChange, loading, workflowMessage, canEdit, onFitDrawing, drawingName, drawingFileKey, drawingStats, drawingBusy, onCompare, historyExtras, onHistoryOpen, entityQuantity, onCloseEntityQuantity, onLocateQuantityEntity, sourceFocusFeedback }: {
  projectId: string; projectName: string; copy: CadWorkspaceCopy; model: CadModelingController; workflow: CadWorkspaceModel | null;
  files: CadProjectDrawing[]; mode: "drawing" | "model"; setMode: (mode: "drawing" | "model") => void; drawingContent?: ReactNode;
  drawingTool?: Omit<CadDrawingDockTool,'content'> & {render:(insert:CadBlockInsert|undefined,drawing:CadDrawingToolContext)=>React.ReactNode};
  sourceViewContext?:CadReadonlySourceView|null;drawingSource?:CadDrawingPreviewController['drawing'];
  onOpenFile: (file?: CadProjectDrawing) => void; onOpenPartialFile?: (file:CadProjectDrawing)=>void; onUpload: () => void; onRefresh: () => void;
  onLocateSource?:(link:CadSourceComponentLink)=>void;
  onSourceUnitPolicyChange?:(change:CadSourceUnitPolicyChange)=>void;
  entityQuantity?:{file:CadProjectDrawing;handle?:string;rootInsertHandle?:string;initialTable?:'source_hatch_failures'|'building_quantity_objects';initialUnitsOpen?:true;wallFocus?:CadWallCandidateFocus}; onCloseEntityQuantity?:()=>void;
  onLocateQuantityEntity?:CadLocateSourceEntity;
  sourceFocusFeedback?:CadSourceFocusFeedback;
  loading?: boolean; workflowMessage?: ReactNode; canEdit: boolean; onFitDrawing?: () => void; drawingName?: string; drawingFileKey?:string;
  drawingStats?: {entities:number;layers:number}; drawingBusy?: boolean;
  onCompare?: () => void; historyExtras?: ReactNode; onHistoryOpen?: () => void;
}) {
  const [treeTab, setTreeTab] = useState<"files" | "modelTree" | "history">("modelTree");
  const [showTree, setShowTree] = useState(() => typeof window === "undefined" || window.innerWidth >= 760), [clean, setClean] = useState(false);
  const {locale}=useI18n(),viewportCopy=cadViewportCopy(locale);
  const objectLabels=useMemo(()=>new Map((model.parameters?.components??[]).map(component=>[component.id,cadDisplayObjectName(model.objectNames,component,locale)])),[model.parameters?.components,model.objectNames,locale]);
  const linkObjects=useMemo(()=>model.parameters?.composition!=='assembly'&&objectLabels.size>1
    ? new Map([[cadFusedLightObject,locale.startsWith('zh')?'合并模型':'Fused model']])
    : objectLabels,[model.parameters?.composition,objectLabels,locale]);
  const draftScope=model.historyContext?.scopeId;
  const {selectedIds,setSelectedIds}=useCadObjectSelection({projectId,history:model.historyContext,componentIds:model.parameters?.components.map(item=>item.id)??[],activeId:model.selectedId,selectedIds:model.selectedIds,onSelectedIdsChange:model.setSelectedIds});
  const selection=selectedIds;
  const modelVisibility=useCadViewportObjectVisibility({scope:JSON.stringify([projectId,draftScope]),ids:model.source?[]:model.parameters?.components.map(component=>component.id)??[],selectedIds:mode==='model'?selection:[],activeId:model.selectedId,onSelectionChange:(ids,activeId)=>{if(!sceneCallbackCurrent()||mode!=='model')return;publishObjectSelection(ids,activeId);}});
  const activeComponent=model.parameters?.components.find(component=>component.id===model.selectedId);
  const activeObject=activeComponent&&!modelVisibility.hiddenIds.includes(activeComponent.id)?{id:activeComponent.id,transform:activeComponent.transform}:null;
  const modelObjectIds=useMemo(()=>cadViewportModelObjectIds(model.result),[model.result]);
  const modelHiddenKey=JSON.stringify(modelVisibility.hiddenIds);
  const localAvailableIds=useMemo(()=>{const hidden=new Set(modelVisibility.hiddenIds);return modelObjectIds.filter(id=>!hidden.has(id));},[modelObjectIds,modelHiddenKey]);
  const viewport = useCadViewportControls(
    model.selectedId, model.setSelectedId, Boolean(model.result), {
      ownerKey: JSON.stringify([projectId, draftScope]),
      selectedIds: selection,
      availableIds: localAvailableIds,
      selectionEnabled: true,
      transformControls: mode === 'model' && !model.source,
      transformToolsEnabled: canEdit && !model.source,
      focusOwnerKey: JSON.stringify([projectId, draftScope, model.historyContext?.navigationVersion, mode, canEdit]),
      active: mode === 'model',
      visibilityActions: mode === 'model' && !model.source ? {
        hideSelected: () => changeModelVisibility('hide-selected'),
        hideUnselected: () => changeModelVisibility('hide-unselected'),
        showAll: () => changeModelVisibility('show-all'),
        canHideSelected: modelVisibility.canHideSelected,
        canHideUnselected: modelVisibility.canHideUnselected,
        canShowAll: modelVisibility.canShowAll,
        hiddenCount: modelVisibility.hiddenIds.length,
      } : undefined,
    },
  );
  const {view,fitRequest,showGrid,setShowGrid,wireframe,setWireframe,showProperties,setShowProperties}=viewport;
  const selectedFlags=new Set(selection),hiddenObjects=new Set(modelVisibility.hiddenIds),localObjects=viewport.localView?new Set(viewport.localView.ids):undefined;
  const contextSelection=(model.parameters?.components??[]).filter(component=>selectedFlags.has(component.id)&&!hiddenObjects.has(component.id)&&(!localObjects||localObjects.has(component.id))).map(component=>component.id);
  const bcopy=cadBlenderCopy(locale);
  const sceneCopy = cadSceneCopy(locale);
  const scene = useCadSceneSettings(projectId);
  const surfaceStyle = scene.settings.style ?? 'textured';
  const lighting = useMemo(() => model.lighting ?? cadLegacySceneLighting(scene.settings,sceneCopy.point), [model.lighting,scene.settings,sceneCopy.point]);
  const sceneSettings = useMemo(() => ({...scene.settings, style: surfaceStyle, lighting}), [scene.settings, surfaceStyle, lighting]);
  const surfaceShadows = scene.settings.shadows ?? false;
  const materialLabel = locale.startsWith('zh') ? '材质' : 'Materials';
  const arrayLabel = locale.startsWith('zh') ? '三维阵列' : '3D array';
  const sceneCameraSource = useRef<(() => CadSceneCamera | undefined) | null>(null);
  const pathTraceSource = useRef<(() => CadPathTraceScene | undefined) | null>(null);
  const navigationGizmoSource = useRef<CadViewportGizmoDrag | null>(null);
  const sceneViewScope = JSON.stringify([projectId, draftScope, mode]);
  const [selectedLight,setSelectedLight]=useState<{scope:string;id:string}|null>(null);
  const activeLight=selectedLight?.scope===sceneViewScope?lighting.lights.find(light=>light.id===selectedLight.id):undefined;
  const lightRow=(light:CadSceneLight)=>`scene-light:${light.id}`;
  const lightRows=mode==='model'?new Map(lighting.lights.map(light=>[lightRow(light),light])):new Map<string,CadSceneLight>();
  const [previewScope, setPreviewScope] = useState<string | null>(null);
  const [cameraCaptureFailed, setCameraCaptureFailed] = useState(false);
  const cameraPathPlayback = useCadCameraPathPlayback(scene.settings.cameraPath, sceneViewScope);
  const staticCameraPreview = previewScope === sceneViewScope && Boolean(scene.settings.camera);
  const cameraPreview = mode === 'model' && Boolean(model.result && (staticCameraPreview || cameraPathPlayback.motion));
  useEffect(() => {
    setPreviewScope(null);
    setCameraCaptureFailed(false);
  }, [sceneViewScope]);
  const contextMenu=useCadViewportContextMenu({...viewport,actions:cadViewerContextActions(viewport,viewportCopy,bcopy),isDarkTheme:viewport.appearance==='dark'});
  const dcopy=cadDraftCopy(locale);
  const [drawingSurface,setDrawingSurface]=useState<'draft'|'source'>(sourceViewContext?'source':'draft');
  const sourceReadOnly=mode==='drawing'&&drawingSurface==='source'&&Boolean(sourceViewContext);
  const commandKey=JSON.stringify([projectId,sourceReadOnly?sourceViewContext?.key:null,canEdit]);
  const commandScope=useMemo(()=>({}),[projectId,draftScope]);
  const {token:commandToken,isCurrent:isCommandCurrent}=useCadDraftActivation(commandScope);
  const commandOwner=useRef({key:commandKey,revision:0});
  const commandRevision=commandOwner.current.key===commandKey?commandOwner.current.revision:commandOwner.current.revision+1;

  const [draftSettings,setDraftSettings]=useState<CadSceneDraftingState&{projectId:string;scopeId?:string}>({projectId,scopeId:draftScope,cursor:[0,0],pivotMode:'geometry'});
  const draftSettingsProject=useRef(projectId),sceneIntent=useRef(0);
  const sceneAccess=useRef({canEdit:canEdit&&!sourceReadOnly,model,sourceReadOnly,commandRevision});
  const sceneAccessActive=useRef(false);
  useLayoutEffect(()=>{
    commandOwner.current={key:commandKey,revision:commandRevision};
    sceneAccess.current={canEdit:canEdit&&!sourceReadOnly,model,sourceReadOnly,commandRevision};
    sceneAccessActive.current=true;
    return()=>{sceneAccessActive.current=false;};
  },[commandKey,commandRevision,canEdit,model,sourceReadOnly]);
  const callbackRevision=commandRevision;
  const sceneCallbackCurrent=()=>sceneAccessActive.current&&!sceneAccess.current.sourceReadOnly&&sceneAccess.current.commandRevision===callbackRevision;
  const sceneCanMutate=()=>sceneCallbackCurrent()&&sceneAccess.current.canEdit;
  const childModel:CadModelingController={...model,
    generate:(...args)=>sceneCanMutate()?model.generate(...args):Promise.resolve(false),
    updateComponent:(...args)=>{if(sceneCanMutate())model.updateComponent(...args);},
    renameComponent:(...args)=>{if(sceneCanMutate())model.renameComponent(...args);},
    commitInspectorComponent:model.commitInspectorComponent?input=>{
      const commit=model.commitInspectorComponent;if(!sceneCanMutate()||!commit)return false;
      const guard=input.publishGuard;
      return commit({...input,publishGuard:()=>sceneCanMutate()&&(guard===undefined||guard()===true)&&sceneCanMutate()});
    }:undefined
  };
  const currentDraftScope=useRef(draftScope);currentDraftScope.current=draftScope;

  function flushDrawingProperty(){
    if(sceneAccess.current.sourceReadOnly)return null;
    const owner={projectId:draftSettingsProject.current,scopeId:currentDraftScope.current,intent:sceneIntent.current,canEdit:sceneAccess.current.canEdit,commandRevision:sceneAccess.current.commandRevision};
    const active=document.activeElement;if(active instanceof HTMLElement&&workspaceElement.current?.contains(active))active.blur();
    const current=()=>owner.projectId!==draftSettingsProject.current||owner.scopeId!==currentDraftScope.current||owner.intent!==sceneIntent.current||owner.canEdit&&!sceneAccess.current.canEdit||sceneAccess.current.sourceReadOnly||owner.commandRevision!==sceneAccess.current.commandRevision?null:sceneAccess.current.model;
    return current();
  }

  const importedDrafting=useRef<{intent:number;projectId:string;beforeScope?:string;settings:CadSceneDraftingState}|null>(null);
  if(draftSettingsProject.current!==projectId){draftSettingsProject.current=projectId;sceneIntent.current++;}
  useEffect(()=>()=>{sceneIntent.current++;},[]);
  useEffect(()=>{
    const imported=importedDrafting.current;
    if(imported&&imported.intent===sceneIntent.current&&imported.projectId===projectId&&imported.beforeScope!==draftScope){setDraftSettings({projectId,scopeId:draftScope,...imported.settings});importedDrafting.current=null;}
    else setDraftSettings(previous=>previous.projectId===projectId&&previous.scopeId===draftScope?previous:{projectId,scopeId:draftScope,cursor:[0,0],pivotMode:'geometry'});
    if(imported&&(imported.intent!==sceneIntent.current||imported.projectId!==projectId))importedDrafting.current=null;
  },[projectId,draftScope]);
  const drafting:CadSceneDraftingState=draftSettings.projectId===projectId&&draftSettings.scopeId===draftScope?draftSettings:{cursor:[0,0],pivotMode:'geometry'};

  const projectSaveObjectAnnotations=useRef(drafting.objectAnnotations);projectSaveObjectAnnotations.current=drafting.objectAnnotations;
  const pendingImportedFit=useRef<{intent:number;projectId:string;parametersKey:string;annotationsKey:string;drawingKey:string}|null>(null);

  const projectSaveAnnotations=useRef(drafting.annotations);projectSaveAnnotations.current=drafting.annotations;
  const projectSaveDimensions=useRef(drafting.dimensions);projectSaveDimensions.current=drafting.dimensions;
  function changeDrafting(next:Partial<CadSceneDraftingState>){
    if(model.busy)return;
    const annotationsChanged=Object.prototype.hasOwnProperty.call(next,"annotations");
    const dimensionsChanged=Object.prototype.hasOwnProperty.call(next,"dimensions");
    const objectsChanged=Object.prototype.hasOwnProperty.call(next,"objectAnnotations");
    if((annotationsChanged||dimensionsChanged||objectsChanged)&&model.recordDraftAnnotations){
      const before={annotations:drafting.annotations??[],dimensions:drafting.dimensions??[],...(drafting.objectAnnotations!==undefined?{objectAnnotations:drafting.objectAnnotations}:{})};
      const after={...model.draftAnnotations,annotations:annotationsChanged?next.annotations??[]:before.annotations,dimensions:dimensionsChanged?next.dimensions??[]:before.dimensions,...(objectsChanged?{objectAnnotations:next.objectAnnotations??[]}:before.objectAnnotations!==undefined?{objectAnnotations:before.objectAnnotations}:{})};
      if(!model.recordDraftAnnotations(after,before,locale.startsWith('zh')?'编辑图纸标注':'Edit drawing annotations'))return;
    }
    if(objectsChanged)projectSaveObjectAnnotations.current=next.objectAnnotations;
    if(annotationsChanged)projectSaveAnnotations.current=next.annotations;
    if(dimensionsChanged)projectSaveDimensions.current=next.dimensions;
    importedDrafting.current=null;setDraftSettings({...drafting,...next,projectId,scopeId:draftScope});
  }
  useLayoutEffect(()=>{
    if(!model.draftAnnotations&&!model.historyContext?.navigationVersion)return;
    const {annotations=[],dimensions=[],objectAnnotations}=model.draftAnnotations??{};
    projectSaveAnnotations.current=annotations;projectSaveDimensions.current=dimensions;projectSaveObjectAnnotations.current=objectAnnotations;
    setDraftSettings(previous=>{
      if(previous.projectId!==projectId||previous.scopeId!==draftScope)return previous;
      // Controller snapshots may detach their arrays on every read. Publishing
      // an equal drafting object from this layout effect would feed shell
      // renders back into the effect indefinitely.
      const same=(a:unknown,b:unknown)=>a===b||JSON.stringify(a)===JSON.stringify(b);
      if(same(previous.annotations??[],annotations)&&same(previous.dimensions??[],dimensions)&&same(previous.objectAnnotations,objectAnnotations))return previous;
      return {...previous,annotations,dimensions,objectAnnotations};
    });
  },[model.draftAnnotations,model.historyContext?.navigationVersion,projectId,draftScope]);

  function resetDrafting(){sceneIntent.current++;importedDrafting.current=null;setDraftSettings({projectId,scopeId:draftScope,cursor:[0,0],pivotMode:'geometry'});}

  const isGeneric=mode==='drawing'&&drawingSurface==='draft';
  // Keep unsaved work across tool and layout changes after first use.
  const [toolOpen,setToolOpen]=useState<boolean>();

  const sourceCopy=useCadDrawingSourceCopy({projectId,source:drawingSource??null,model,canEdit,locale,canReplace:()=>!isGeneric||genericActions.current?.isPending()!==true,onApplied:()=>{setDrawingSurface('draft');setMode('drawing');setTreeTab('modelTree');}});
  const genericActions=useRef<CadDrawingWorkspaceActions|null>(null);
  const [genericState,setGenericState]=useState({canFrameSelected:false,canHideSelected:false,canHideUnselected:false,canShowHidden:false,tool:'select',pending:false,canUndoDraft:false,canRedoDraft:false,canEditSelection:false,canJoinSelection:false,canExtrudeEndpoint:false,canSplitPath:false,canToggleClosed:false,canCloseEndpoints:false,canChamferVertex:false,canFilletVertex:false,canSubdivide:false,canDissolve:false,canConvertToPath:false,canReversePath:false,canConnectEndpoints:false,canSelectVertices:false,canEditVertices:false,canCreateRegion:false,canMakeSegment:false,canAddAngularDimension:false,canExtend:false,selectedCount:0});
  // Keep the child action subscription stable across shell/status renders.
  const receiveGenericActions=useCallback((value:CadDrawingWorkspaceActions|null)=>{genericActions.current=value;if(value)setGenericState(previous=>previous.canFrameSelected===(value.canFrameSelected??false)&&previous.canHideSelected===(value.canHideSelected??false)&&previous.canHideUnselected===(value.canHideUnselected??false)&&previous.canShowHidden===(value.canShowHidden??false)&&previous.tool===value.tool&&previous.pending===value.pending&&previous.canUndoDraft===value.canUndoDraft&&previous.canRedoDraft===value.canRedoDraft&&previous.canEditSelection===value.canEditSelection&&previous.canJoinSelection===value.canJoinSelection&&previous.canExtrudeEndpoint===value.canExtrudeEndpoint&&previous.canSplitPath===value.canSplitPath&&previous.canToggleClosed===value.canToggleClosed&&previous.canCloseEndpoints===value.canCloseEndpoints&&previous.canChamferVertex===value.canChamferVertex&&previous.canFilletVertex===value.canFilletVertex&&previous.canSubdivide===value.canSubdivide&&previous.canDissolve===value.canDissolve&&previous.canConvertToPath===value.canConvertToPath&&previous.canReversePath===value.canReversePath&&previous.canConnectEndpoints===value.canConnectEndpoints&&previous.canSelectVertices===value.canSelectVertices&&previous.canEditVertices===value.canEditVertices&&previous.canCreateRegion===value.canCreateRegion&&previous.canMakeSegment===value.canMakeSegment&&previous.canAddAngularDimension===value.canAddAngularDimension&&previous.canExtend===value.canExtend&&previous.selectedCount===value.selectedCount?previous:{canFrameSelected:value.canFrameSelected??false,canHideSelected:value.canHideSelected??false,canHideUnselected:value.canHideUnselected??false,canShowHidden:value.canShowHidden??false,tool:value.tool,pending:value.pending,canUndoDraft:value.canUndoDraft,canRedoDraft:value.canRedoDraft,canEditSelection:value.canEditSelection,canJoinSelection:value.canJoinSelection,canExtrudeEndpoint:value.canExtrudeEndpoint,canSplitPath:value.canSplitPath,canToggleClosed:value.canToggleClosed,canCloseEndpoints:value.canCloseEndpoints,canChamferVertex:value.canChamferVertex,canFilletVertex:value.canFilletVertex,canSubdivide:value.canSubdivide,canDissolve:value.canDissolve,canConvertToPath:value.canConvertToPath,canReversePath:value.canReversePath,canConnectEndpoints:value.canConnectEndpoints,canSelectVertices:value.canSelectVertices,canEditVertices:value.canEditVertices,canCreateRegion:value.canCreateRegion,canMakeSegment:value.canMakeSegment,canAddAngularDimension:value.canAddAngularDimension,canExtend:value.canExtend,selectedCount:value.selectedCount});},[]);
  const emptyGenericDocument=useMemo(()=>cadEmptyDrawingDocument(),[projectId,draftScope]);
  const genericDocument=model.draftAnnotations?.drawing??emptyGenericDocument;
  const genericReferencePaths=useMemo(()=>(model.parameters?.components??[]).flatMap(component=>{
    const path=cadDraftPath(component);
    return path?[path]:[];
  }),[model.parameters?.components]);
  function changeGenericDrawing(drawing:CadDrawingDocument,label:string){
    const context=model.historyContext,commit=model.commitDrawingDocument;
    if(!sceneCanMutate()||model.busy||model.source||!context||!commit)return false;
    const current=()=>{
      const live=sceneAccess.current.model.historyContext;
      return sceneCanMutate()&&live?.scopeId===context.scopeId&&live.entryId===context.entryId&&live.navigationVersion===context.navigationVersion;
    };
    return commit({drawing,scopeId:context.scopeId,entryId:context.entryId,navigationVersion:context.navigationVersion,label,publishGuard:current});
  }
  useEffect(()=>{
    const pending=pendingImportedFit.current;if(!pending)return;
    if(pending.projectId!==projectId||pending.intent!==sceneIntent.current){pendingImportedFit.current=null;return;}
    if(((!isGeneric))||model.historyContext?.ready===false||JSON.stringify(model.parameters)!==pending.parametersKey||isGeneric&&!genericActions.current)return;
    const annotationsKey=JSON.stringify([drafting.annotations??[],drafting.dimensions??[],drafting.objectAnnotations??[]]);
    if(annotationsKey!==pending.annotationsKey||JSON.stringify(model.draftAnnotations?.drawing??null)!==pending.drawingKey)return;
    pendingImportedFit.current=null;genericActions.current?.fit();
  },[projectId,isGeneric,model.parameters,model.draftAnnotations,model.historyContext?.ready,drafting]);
  function sourceMode(){if(pendingFileOperation())return false;setDrawingSurface('source');setMode('drawing');return true;}
  function locateSource(link:CadSourceComponentLink){if(!sourceMode())return;setTreeTab('files');setSelectedFileKey(cadProjectDrawingIdentity(link.file));onLocateSource?.(link);}

  const editor=cadEditorCopy(locale),layout=useCadBlenderLayout(projectId);
  const workspaceElement=useRef<HTMLElement>(null);

  const modelFile=useRef<HTMLInputElement>(null);
  const [addOpen,setAddOpen]=useState(false);
  const rename = useCadModelObjectRename({projectId,model,locale,enabled:canEdit&&!sourceReadOnly&&!isGeneric});
  const [renameDialog,setRenameDialog]=useState<{session:CadRenameSession;key:string;focusLease:CadViewportFocusLease|null}>();
  const closeRename=(session:CadRenameSession)=>setRenameDialog(previous=>previous?.session===session?undefined:previous);
  useLayoutEffect(()=>{
    if(renameDialog&&!renameDialog.session.isCurrent()){
      renameDialog.session.release?.();
      closeRename(renameDialog.session);
    }
  });
  useLayoutEffect(()=>()=>{renameDialog?.session.release?.();},[renameDialog]);
  const fileOwnerKey=JSON.stringify([projectId,draftScope]),portableFileViewKey=JSON.stringify([drafting.cursor,drafting.pivotMode,scene.settings.cameraPath,surfaceStyle,surfaceShadows]);
  const [fileNoticeState,setFileNoticeState]=useState<{text:string;inline:boolean;owner:string;kind:'message'|'blocked'|'saved';snapshotKey?:string;viewKey?:string}>({text:"",inline:false,owner:fileOwnerKey,kind:'message'});
  const fileNotice=fileNoticeState.owner===fileOwnerKey?fileNoticeState.text:"";
  function fileSnapshotKey(snapshot:ReturnType<CadModelingController['getDocumentSnapshot']>){return JSON.stringify(snapshot?{parameters:snapshot.parameters,source:snapshot.source,draftAnnotations:snapshot.draftAnnotations,names:snapshot.names,materials:snapshot.materials,faceMaterials:snapshot.faceMaterials,materialLibrary:snapshot.materialLibrary,lighting:snapshot.lighting}:null);}
  function setFileNotice(text:string,inline=false,details:{kind?:'message'|'blocked'|'saved';snapshotKey?:string;viewKey?:string}={}){setFileNoticeState({text,inline,owner:fileOwnerKey,...details,kind:details.kind??'message'});}
  function pendingFileOperation(){const duplicate=duplicateInteractionAccess.current;if(duplicate.active&&duplicate.view?.phase!=='accepted'){setFileNotice(duplicate.view?.phase==='editing'?cadDuplicatePreviewCopy(locale).settle:editor.generating,true,{kind:'blocked'});return true;}if(!genericActions.current?.isPending())return false;setFileNotice(locale.startsWith('zh')?'请先完成或取消当前绘制操作。':'Finish or cancel the current drawing operation first.',true,{kind:'blocked'});return true;}
  function requestOpenModelFile(){if(!sceneCanMutate()||pendingFileOperation())return;modelFile.current?.click();}
  useEffect(()=>{setFileNoticeState(previous=>{
    if(!previous.text)return previous;
    const clear=previous.owner!==fileOwnerKey||previous.kind==='blocked'&&!genericActions.current?.isPending()&&(!duplicateInteraction.active||duplicateInteraction.view?.phase==='accepted')||previous.kind==='saved'&&(previous.viewKey!==portableFileViewKey||previous.snapshotKey!==fileSnapshotKey(model.getDocumentSnapshot()));
    return clear?{text:'',inline:false,owner:fileOwnerKey,kind:'message'}:previous;
  });},[fileNoticeState,fileOwnerKey,portableFileViewKey,isGeneric,genericState.pending,model.historyContext?.entryId,model.historyContext?.navigationVersion,model.parameters,model.source,model.draftAnnotations,model.objectNames,model.materials,model.faceMaterials,model.materialLibrary,model.lighting]);
  const [savingProjectDrawing,setSavingProjectDrawing]=useState(false);
  const [downloadingFile,setDownloadingFile]=useState(false);
  const downloadFlight=useRef<AbortController>();
  useEffect(()=>{setDownloadingFile(false);return()=>downloadFlight.current?.abort();},[projectId]);
  const projectSaveFlight=useRef<{projectId:string;scopeId?:string;intent:number;accessVersion:number;commandRevision:number;abort:AbortController}|null>(null);
  const projectSaveContext=useRef(projectId);projectSaveContext.current=projectId;
  const projectSaveAccess=useRef({canEdit,version:0});
  if(projectSaveAccess.current.canEdit!==canEdit)projectSaveAccess.current={canEdit,version:projectSaveAccess.current.version+1};
  function currentProjectSave(flight:NonNullable<typeof projectSaveFlight.current>){return projectSaveFlight.current===flight&&!flight.abort.signal.aborted&&projectSaveContext.current===flight.projectId&&currentDraftScope.current===flight.scopeId&&sceneIntent.current===flight.intent&&sceneAccess.current.canEdit&&projectSaveAccess.current.version===flight.accessVersion&&sceneAccess.current.commandRevision===flight.commandRevision;}
  useEffect(()=>{setSavingProjectDrawing(false);return()=>{const flight=projectSaveFlight.current;if(flight?.projectId===projectId){flight.abort.abort();projectSaveFlight.current=null;}};},[projectId]);
  const [propertyTab,setPropertyTab]=useState("object");
  useEffect(()=>{if(mode!=="model"||!model.result)return;const active=document.activeElement;if(active?.matches('input,textarea,select,[contenteditable="true"]')||active?.closest('.cad-blender-history-editor'))return;workspaceElement.current?.querySelector<HTMLCanvasElement>('canvas')?.focus({preventScroll:true});},[model.result,mode]);
  const [sourceOpen, setSourceOpen] = useState(false), [selectedFileKey, setSelectedFileKey] = useState("");
  // Upload/save/open may start outside the browser tree. Follow that exact
  // resource+file identity once, while allowing subsequent manual selection.
  useEffect(()=>{
    setSelectedFileKey(drawingFileKey??"");
    if(drawingFileKey)setDrawingSurface('source');
  },[projectId,drawingFileKey]);
  const [quantitySelection,setQuantitySelection]=useState<{projectId:string;file:CadProjectDrawing}>();
  useEffect(()=>{
    setQuantitySelection(current=>current&&(current.projectId!==projectId||
      (drawingFileKey&&drawingFileKey!==cadProjectDrawingIdentity(current.file)))?undefined:current);
  },[projectId,drawingFileKey]);
  const drawingAppearance=viewport.appearance,setDrawingAppearance=viewport.setAppearance;
  const [query, setQuery] = useState("");
  const selectedFile = files.find(file => cadProjectDrawingIdentity(file) === selectedFileKey);
  const quantityFile=entityQuantity?.file??(quantitySelection?.projectId===projectId?quantitySelection.file:undefined);
  const inSourceDrawing=mode==='drawing'&&drawingSurface==='source';
  const quantityPaneOpen=inSourceDrawing&&Boolean(quantityFile);
  useEffect(()=>{
    if(inSourceDrawing)return;
    setQuantitySelection(undefined);
  },[inSourceDrawing]);
  function openSourceQuantities(){
    if(!selectedFile||!sourceMode())return;
    if(drawingFileKey!==cadProjectDrawingIdentity(selectedFile))onOpenFile(selectedFile);
    setQuantitySelection({projectId,file:selectedFile});
  }
  async function downloadSelectedFile(){
    if(!selectedFile||downloadFlight.current)return;
    const abort=new AbortController();downloadFlight.current=abort;setDownloadingFile(true);setFileNotice('');
    try{await downloadCadMcpProjectFile(projectId,selectedFile,abort.signal);}
    catch(error){if(!abort.signal.aborted)setFileNotice(error instanceof Error?error.message:String(error));}
    finally{if(!abort.signal.aborted)setDownloadingFile(false);if(downloadFlight.current===abort)downloadFlight.current=undefined;}
  }
  const filteredFiles = files.filter(file => !query || file.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
  const componentCount = model.parameters?.components.length ?? 0;
  const leftVisible = !isGeneric && showTree && !clean, rightVisible = quantityPaneOpen || (!isGeneric && showProperties && !clean);
  function newRoom() {
    if(!isCommandCurrent(commandToken)||!sceneCanMutate())return;
    const parameters=cadRoomParameters(),usedNames=new Set<string>();
    const names=Object.fromEntries(parameters.components.map(component=>{
      const base=cadEditorObjectName(component,locale);
      const name=cadUniqueModelObjectName(base,usedNames,base);
      usedNames.add(name);
      return [component.id,name] as const;
    }));
    resetDrafting();
    model.newDocument(parameters,names);
    setMode("model");
    setTreeTab("modelTree");
  }
  function newScene(){if(!isCommandCurrent(commandToken)||!sceneCanMutate()||isGeneric&&genericActions.current?.isPending())return;if(duplicateInteractionAccess.current.active&&pendingFileOperation())return;resetDrafting();scene.change({cameraPath:null});model.newScene();if(!isGeneric)setMode('model');setTreeTab('modelTree');}
  function openHistoryPane() { setTreeTab("history"); if (workflow) void workflow.refreshHistory(true); onHistoryOpen?.(); }
  function changeView(next: CadModelView | "fit") {
    if(sceneAccess.current.sourceReadOnly&&next!=='fit')return;
    if (mode === "drawing" && next === "fit") { if(isGeneric){genericActions.current?.fit();return;}  if (onFitDrawing) onFitDrawing(); else if (workflow?.run) void workflow.perform(() => workflow.locate()); return; }
    setMode("model"); if (next !== "fit") viewport.changeView(next); else viewport.send("fit");
  }
  useEffect(() => { if ((mode === "drawing")) setTreeTab(previous => previous === "modelTree" ? "files" : previous); }, [mode]);
  async function exportModel(format: "step" | "obj" | "parameters") {
    if(!sceneCallbackCurrent()||pendingFileOperation())return;
    const owner=sceneAccess.current.commandRevision;
    const pending=flushDrawingProperty(),live=pending instanceof Promise?await pending:pending;if(!live||sceneAccess.current.sourceReadOnly||owner!==sceneAccess.current.commandRevision)return;
    if (format === "parameters") { if (live.parameters) downloadCadFile("cad-model.parameters.json", JSON.stringify(live.parameters, null, 2), "application/json"); return; }
    if (!live.result || live.dirty || live.busy) return;
    downloadCadFile(`cad-model.${format}`, live.result[format]);
  }
  const busy = model.busy || Boolean(workflow?.busy);
  const status = model.busy ? copy.generating : mode === "model" && model.parameters && model.dirty ? copy.changed : copy.ready;
  const locked=!canEdit||sourceReadOnly||model.busy,sourceBound=Boolean(model.source),activeRun=workflow?.screen==="workspace"?workflow.run:undefined;
  type ArrayIntent = {owner: string; entry: string; ids: readonly string[]};
  const [arrayIntent, setArrayIntent] = useState<ArrayIntent | null>(null);
  const activeArray = useRef<ArrayIntent | null>(null);
  const arrayCapacity = model.capabilities?.assemblyComponentLimit === CAD_ASSEMBLY_COMPONENT_LIMIT ? CAD_ASSEMBLY_COMPONENT_LIMIT : CAD_FUSED_COMPONENT_LIMIT;
  const inAssembly = model.parameters?.composition === 'assembly';
  const activeMaterial = model.selectedId && model.materials && Object.hasOwn(model.materials,model.selectedId) ? model.materials[model.selectedId] : undefined;
  const faceLayout=cadComponentFaceLayout(model.result?.componentMeshes,model.selectedId);
  const faceEditable=mode==='model'&&propertyTab==='materials'&&!locked&&!cameraPreview
    &&Boolean(faceLayout&&model.historyContext?.ready&&model.editFaceMaterial&&contextSelection.includes(model.selectedId));
  const faceEditor=useCadFaceSelection(JSON.stringify([sceneViewScope,model.historyContext?.navigationVersion]),model.selectedId,faceLayout,faceEditable);
  const faceSelection=faceEditor.selection;
  const toggleFaceSelection=()=>{
    if(!sceneCanMutate()||duplicateInteractionAccess.current.active)return;
    if(!faceSelection){viewport.setTool('select');setWireframe(false);}
    faceEditor.toggle();
  };
  const arrayAvailable = mode === 'model' && !locked && !sourceBound && !cameraPreview && Boolean(model.arrayModelObjects && model.historyContext?.ready && contextSelection.length);
  function openModelArray() {
    const entry = model.historyContext?.entryId;
    if (!arrayAvailable || !entry || !sceneCanMutate() || duplicateInteractionAccess.current.active) return;
    const intent = {owner:sceneViewScope, entry, ids:[...contextSelection]};
    activeArray.current = intent;
    setArrayIntent(intent);
  }
  function closeModelArray(intent:ArrayIntent) {
    if(activeArray.current!==intent)return;
    activeArray.current=null;
    setArrayIntent(null);
  }
  async function applyModelArray(intent:ArrayIntent,input:CadModelArrayInput) {
    const isCurrent=()=>activeArray.current===intent && intent.owner===sceneViewScope && sceneCanMutate()
      && sceneAccess.current.model.historyContext?.entryId===intent.entry && !duplicateInteractionAccess.current.active;
    if(!isCurrent())return false;
    const accepted=await sceneAccess.current.model.arrayModelObjects?.(intent.ids,input,isCurrent) ?? false;
    if(accepted&&activeArray.current===intent&&sceneCallbackCurrent())viewport.send('fit');
    return accepted;
  }

  const {deleteIntent,requestDelete,confirmDelete,closeDelete}=useCadModelDeletion({
    projectId,mode,canEdit,sourceReadOnly,sourceBound,model,canMutate:sceneCanMutate,
  });

  function changeModelVisibility(action:'hide-selected'|'hide-unselected'|'show-all'){
    if(!sceneCallbackCurrent()||mode!=='model'||model.source)return false;
    return action==='hide-selected'?modelVisibility.hideSelected():action==='hide-unselected'?modelVisibility.hideUnselected():modelVisibility.showAll();
  }
  const modelTransformContext=JSON.stringify([projectId,model.historyContext?.scopeId,model.historyContext?.entryId,model.historyContext?.navigationVersion]);
  const transformStatus = useCadTransformStatus({viewportOwner: viewport.viewportOwner, transformContext: modelTransformContext, active: mode === 'model', locale});
  const duplicateInteraction=useCadObjectDuplicateInteraction({
    model,ownerKey:JSON.stringify([projectId,draftScope]),canEdit:canEdit&&!sourceBound,
    editingEnabled:mode==='model'&&!sourceReadOnly,selectedIds:selection,activeId:model.selectedId,activeObject,
    viewportOwner:viewport.viewportOwner,transformOrientation:viewport.transformOrientation,cursorRotation:viewport.cursorRotation,
    pivotMode:viewport.transformPivot,cursorPosition:viewport.cursorPosition,
    context:model.historyContext??{scopeId:'',entryId:null,navigationVersion:0,retainedEntryIds:[],ready:false},
    transformContext:modelTransformContext,onSelectCopies:ids=>setSelectedIds([...ids]),
  });
  const duplicateInteractionAccess=useRef(duplicateInteraction);
  useLayoutEffect(()=>{duplicateInteractionAccess.current=duplicateInteraction;});
  useEffect(()=>{if(!duplicateInteraction.active||duplicateInteraction.view?.phase==='accepted')setFileNoticeState(previous=>previous.kind==='blocked'&&!genericActions.current?.isPending()?{text:'',inline:false,owner:fileOwnerKey,kind:'message'}:previous);},[duplicateInteraction.active,duplicateInteraction.view?.phase,fileOwnerKey]);
  const modelGroupKey=JSON.stringify([modelTransformContext,mode,selection,model.selectedId,canEdit,Boolean(model.source),viewport.localView?.sessionId,viewport.localView?.ids]);
  const modelGroupOwner=useRef({key:modelGroupKey,revision:0});
  const modelGroupRevision=modelGroupOwner.current.key===modelGroupKey?modelGroupOwner.current.revision:modelGroupOwner.current.revision+1;
  useLayoutEffect(()=>{modelGroupOwner.current={key:modelGroupKey,revision:modelGroupRevision};},[modelGroupKey,modelGroupRevision]);
  const singleSelectedObject=contextSelection.length===1?model.parameters?.components.find(component=>component.id===contextSelection[0]):undefined;
  const legacySingleTransform=singleSelectedObject&&singleSelectedObject.id===model.selectedId&&viewport.transformPivot!=='cursor';
  const canTransform=mode==='model'&&!cameraPreview&&!faceSelection&&contextSelection.length>0&&contextSelection.length<=CAD_FUSED_COMPONENT_LIMIT&&!locked&&!sourceBound&&!model.dirty&&Boolean(model.result)&&(legacySingleTransform?true:Boolean(model.commitObjectTransforms&&model.historyContext?.ready&&model.historyContext.entryId));
  const canSetCamera = mode === 'model' && Boolean(model.result) && !model.busy &&
    !duplicateInteraction.active && !transformStatus.hint;

  function alignSceneCamera() {
    if (!canSetCamera || cameraPreview) return false;
    const camera = sceneCameraSource.current?.();
    setCameraCaptureFailed(!camera);
    if (!camera) return false;
    scene.change({camera});
    return true;
  }

  function toggleSceneCamera() {
    if (cameraPreview) {
      setPreviewScope(null);
      cameraPathPlayback.exit();
      viewport.captureFocusLease()?.target.focus({preventScroll:true});
    } else if (canSetCamera && (scene.settings.camera || alignSceneCamera())) {
      setCameraCaptureFailed(false);
      setPreviewScope(sceneViewScope);
    }
  }

  function onModelStageKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    const target = event.target as HTMLElement;
    const stageFocused = target === event.currentTarget || target.tagName === 'CANVAS';
    if ((stageFocused || cameraPreview) && event.code === 'Numpad0' && !event.shiftKey && !event.metaKey) {
      if (!event.ctrlKey && !event.altKey) {
        if (!event.repeat) toggleSceneCamera();
        event.preventDefault();
        return;
      }
      if (event.ctrlKey && event.altKey && !cameraPreview) {
        if (!event.repeat) alignSceneCamera();
        event.preventDefault();
        return;
      }
    }
    if (cameraPreview) {
      if (event.key === 'Escape') {
        toggleSceneCamera();
        event.preventDefault();
      }
      event.stopPropagation();
      return;
    }
    if (duplicateInteractionAccess.current.active && ["KeyG","KeyR","KeyS"].includes(event.code)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    viewport.onStageKeyDown(event);
  }
  function commitModelGroup(items:readonly CadObjectGroupTransformItem[]){
    const context=model.historyContext,selected=new Set(contextSelection);
    if(duplicateInteractionAccess.current.active||!canTransform||!model.commitObjectTransforms||!context?.ready||!context.entryId||items.length!==selected.size||items.some(item=>!selected.has(item.id)))return Promise.resolve(false);
    return model.commitObjectTransforms({scopeId:context.scopeId,entryId:context.entryId,navigationVersion:context.navigationVersion,items,publishGuard:()=>sceneCanMutate()&&modelGroupOwner.current.key===modelGroupKey&&modelGroupOwner.current.revision===modelGroupRevision});
  }

  const selectedTransformMembers=contextSelection.flatMap(id=>{
    const component=model.parameters?.components.find(item=>item.id===id);
    return component?[{id,transform:component.transform}]:[];
  });
  const clearTransformCommands=useCadClearObjectTransforms({
    ownerKey:JSON.stringify([modelGroupKey,modelHiddenKey,model.busy,model.dirty]),
    enabled:mode==='model'&&!sourceBound&&!duplicateInteraction.active,
    canEdit:canTransform&&Boolean(model.commitObjectTransforms&&model.historyContext?.ready&&model.historyContext.entryId),
    members:selectedTransformMembers,activeId:model.selectedId,
    isCurrent:()=>sceneCanMutate()&&viewport.isFocusOwnerCurrent()&&!duplicateInteractionAccess.current.active
      &&modelGroupOwner.current.key===modelGroupKey&&modelGroupOwner.current.revision===modelGroupRevision
      &&workspaceElement.current?.querySelector<HTMLCanvasElement>('.cad-native-model-stage canvas')?.dataset.transformActive!=='true',
    commit:commitModelGroup,
  });
  const clearTransformActions=mode==='model'&&!sourceBound?cadClearTransformActions(clearTransformCommands,locale):[];

  const cursorCommands=useCad3dCursorCommands({
    ownerKey:JSON.stringify([modelGroupKey,viewport.cursorPosition,model.busy,model.dirty,modelHiddenKey]),
    enabled:mode==='model'&&!sourceBound&&!duplicateInteraction.active,
    canEdit:canTransform&&Boolean(model.commitObjectTransforms&&model.historyContext?.ready&&model.historyContext.entryId),
    members:selectedTransformMembers,
    activeId:model.selectedId,activeObject,pivotMode:viewport.transformPivot,cursorPosition:viewport.cursorPosition,setCursorPosition:viewport.setCursorPosition,
    isCurrent:()=>sceneCallbackCurrent()&&viewport.isFocusOwnerCurrent()&&!duplicateInteractionAccess.current.active&&modelGroupOwner.current.key===modelGroupKey&&modelGroupOwner.current.revision===modelGroupRevision,
    commit:commitModelGroup,
  });
  const cursorActions=mode==='model'&&!sourceBound?cad3dCursorActions(cursorCommands,locale):[];
  const cursorNavigationActions=mode==='model'&&!sourceBound?cad3dCursorNavigationActions({
    centerViewToCursor:viewport.centerViewToCursor,centerCursorAndFrameAll:viewport.centerCursorAndFrameAll,isCurrent:cursorCommands.isCurrent,
  },locale):[];
  const primitiveCreation=useCadPrimitiveCreation({
    ownerKey:JSON.stringify([projectId,draftScope]),
    commandKey:JSON.stringify([modelGroupKey,viewport.cursorPosition,model.busy,model.capabilities?.ready,modelHiddenKey]),
    enabled:canEdit&&!sourceBound&&!sourceReadOnly,
    canBegin:!locked&&!sourceBound&&model.capabilities?.ready===true&&!duplicateInteraction.active&&(!isGeneric||!genericState.pending)&&(model.parameters?.components.length??0)<cadModelComponentLimit(model.parameters?.composition),
    position:viewport.cursorPosition,create:model.addPrimitive,isCurrent:()=>sceneCanMutate(),
    viewportOwner:viewport.viewportOwner,localView:viewport.localView,
    beforeCreate:()=>{if(!sceneCanMutate()||pendingFileOperation())return false;setMode('model');setTreeTab('modelTree');return true;},
  });

  function publishObjectSelection(ids:readonly string[],activeId:string){
    setSelectedLight(null);
    if(model.setObjectSelection)model.setObjectSelection(ids,activeId);
    else{setSelectedIds(ids);model.setSelectedId(activeId);}
  }
  function selectObject(id:string){
    if(!sceneCallbackCurrent())return;
    const visible=Boolean(model.source)||modelVisibility.isVisible(id);
    publishObjectSelection(id&&visible?[id]:[],id);
  }
  function selectObjects(ids:readonly string[],activeId:string){
    if(!sceneCallbackCurrent())return;
    const light=lightRows.get(activeId);
    if(light){selectLight(ids.includes(activeId)?light.id:'');return;}
    const valid=new Set(model.parameters?.components.map(item=>item.id)??[]),next=[...new Set(ids)].filter(id=>valid.has(id)&&(Boolean(model.source)||modelVisibility.isVisible(id)));
    setMode('model');
    publishObjectSelection(next,valid.has(activeId)?activeId:'');
  }

  const canEditLighting=mode==='model'&&!locked&&!cameraPreview&&!duplicateInteraction.active&&Boolean(model.historyContext?.ready&&model.commitSceneLighting);
  const zhLight=locale.startsWith('zh');
  function selectLight(id:string){
    if(!sceneCallbackCurrent()||cameraPreview||duplicateInteractionAccess.current.active)return;
    if(id&&!lighting.lights.some(light=>light.id===id))return;
    focusLight(id);
  }
  function focusLight(id:string){
    publishObjectSelection([], '');
    if(id){setSelectedLight({scope:sceneViewScope,id});setPropertyTab('scene');setShowProperties(true);}
  }
  function commitLighting(next:CadSceneLighting,label:string){
    const history=model.historyContext;
    if(!history||!canEditLighting||!sceneCanMutate()||duplicateInteractionAccess.current.active)return false;
    return sceneAccess.current.model.commitSceneLighting?.(next,history,label)??false;
  }
  function uniqueLightName(label:string){
    const names=new Set(lighting.lights.map(light=>light.name));
    let name=label;
    for(let index=2;names.has(name);index++)name=`${label} ${index}`;
    return name;
  }
  function addSceneLight(kind:CadLightKind){
    if(!canEditLighting||lighting.lights.length>=cadLightingLimits.count)return;
    const light=cadCreateSceneLight(kind,uniqueLightName(cadLightLabels[kind][zhLight?0:1]),model.result?.geometry.boundsMetres,lighting.lights.length);
    if(commitLighting({...lighting,lights:[...lighting.lights,light]},zhLight?'添加灯光':'Add light'))focusLight(light.id);
  }
  function duplicateSceneLight(id:string){
    if(!canEditLighting||lighting.lights.length>=cadLightingLimits.count)return;
    const light=lighting.lights.find(item=>item.id===id);
    if(!light)return;
    const clone={...light,id:`light-${crypto.randomUUID()}`,name:uniqueLightName(`${light.name.slice(0,76)} ${zhLight?'副本':'Copy'}`),
      ...(lighting.lights.filter(cadLightCastsShadow).length>=cadLightingLimits.shadowCount?{shadow:false}:{})};
    if(commitLighting({...lighting,lights:[...lighting.lights,clone]},zhLight?'复制灯光':'Duplicate light'))focusLight(clone.id);
  }
  function removeSceneLight(id:string){
    if(!lighting.lights.some(light=>light.id===id))return;
    if(commitLighting({...lighting,lights:lighting.lights.filter(light=>light.id!==id)},zhLight?'删除灯光':'Delete light')&&activeLight?.id===id)setSelectedLight(null);
  }
  function selectOutlinerObject(id:string){
    if(!sceneCallbackCurrent())return;
    const light=lightRows.get(id);
    if(light)selectLight(light.id);
    else{setMode('model');selectObject(id);}
  }
  function toggleOutlinerVisibility(id:string){
    if(!sceneCallbackCurrent())return;
    const light=lightRows.get(id);
    if(!light){if(!model.source)modelVisibility.toggle(id);return;}
    const shadowLimit=lighting.lights.filter(cadLightCastsShadow).length>=cadLightingLimits.shadowCount;
    if(!light.enabled&&light.shadow&&shadowLimit)return;
    commitLighting({...lighting,lights:lighting.lights.map(item=>item.id===light.id?{...light,enabled:!light.enabled}:item)},zhLight?'切换灯光':'Toggle light');
  }

  function duplicateObjects(ids:readonly string[]){
    if(!sceneCanMutate())return;
    if((locked||sourceBound))return;
    const valid=new Set(model.parameters?.components.map(item=>item.id)??[]),next=[...new Set(ids)].filter(id=>valid.has(id));

    if(mode==='model'&&duplicateInteractionAccess.current.canBegin&&next.length>0&&next.length<=100)duplicateInteractionAccess.current.begin(next);
  }
  function duplicateSelection(){duplicateObjects(contextSelection);}
  const jumpSceneHistory=(index:number)=>{if(!sceneCallbackCurrent())return Promise.resolve(false);if(duplicateInteractionAccess.current.active)duplicateInteractionAccess.current.cancel();if(isGeneric&&genericActions.current?.isPending()){genericActions.current.cancelPending();return Promise.resolve(false);}return model.jumpToHistory(index);};

  const undoScene=()=>{if(!sceneCallbackCurrent())return;if(duplicateInteractionAccess.current.interceptUndo())return;if(isGeneric&&!genericActions.current)return;if(isGeneric&&genericActions.current?.undoDraft?.())return;return jumpSceneHistory(model.activeHistoryIndex-1);};
  const redoScene=()=>{if(!sceneCallbackCurrent())return;if(duplicateInteractionAccess.current.active)duplicateInteractionAccess.current.cancel();if(isGeneric&&!genericActions.current)return;if(isGeneric&&genericActions.current?.redoDraft?.())return;return jumpSceneHistory(model.activeHistoryIndex+1);};
  const canUndoScene=isGeneric?(genericState.canUndoDraft||!genericState.pending&&model.canUndo):model.canUndo;
  const canRedoScene=isGeneric?(genericState.canRedoDraft||!genericState.pending&&model.canRedo):(model.canRedo);
  function startRename(id:string){const session=rename.beginRename(id);if(!session)return;renameDialog?.session.release?.();setRenameDialog({session,key:crypto.randomUUID(),focusLease:viewport.captureFocusLease()});}

  async function saveScene(){
    if(!sceneCallbackCurrent())return;
    if(pendingFileOperation())return;
    const owner=sceneAccess.current.commandRevision;
    const pending=flushDrawingProperty(),live=pending instanceof Promise?await pending:pending;if(!live||sceneAccess.current.sourceReadOnly||owner!==sceneAccess.current.commandRevision)return;
    const snapshot=live.getDocumentSnapshot();
    if(!snapshot)return;
    const portableDrafting=isGeneric?{...drafting,annotations:snapshot.draftAnnotations?.annotations??[],dimensions:snapshot.draftAnnotations?.dimensions??[],objectAnnotations:snapshot.draftAnnotations?.objectAnnotations??[],drawing:snapshot.draftAnnotations?.drawing}:drafting;
    const portable=isGeneric?snapshot:{...snapshot,lighting:snapshot.lighting??lighting};
    downloadCadFile(`${projectName.replace(/[\\/:*?"<>|]/g,"_")}.cedge-cad.json`,serializeCadScene(portable,snapshot.names??{},projectId,isGeneric?'draft':'model',portableDrafting,scene.settings.cameraPath,isGeneric?undefined:{style:surfaceStyle,shadows:surfaceShadows}),"application/json");
    setFileNotice(editor.saved,true,{kind:'saved',snapshotKey:fileSnapshotKey(snapshot),viewKey:portableFileViewKey});
  }
  async function openScene(file:File){
    if(!sceneCanMutate()||model.busy||pendingFileOperation())return;
    const intent=++sceneIntent.current,importProject=projectId,beforeScope=currentDraftScope.current,commandRevision=sceneAccess.current.commandRevision,current=()=>sceneIntent.current===intent&&draftSettingsProject.current===importProject&&sceneAccess.current.canEdit&&sceneAccess.current.commandRevision===commandRevision;
    const beforeEntry=sceneAccess.current.model.historyContext?.entryId,beforeNavigation=sceneAccess.current.model.historyContext?.navigationVersion,beforeFallback=beforeEntry===undefined?fileSnapshotKey(sceneAccess.current.model.getDocumentSnapshot()):undefined;
    function stillOwnsFileRead(){
      if(!current()||sceneAccess.current.model.busy||currentDraftScope.current!==beforeScope||pendingFileOperation())return false;
      const context=sceneAccess.current.model.historyContext;
      if(beforeEntry!==undefined?context?.entryId!==beforeEntry||context?.navigationVersion!==beforeNavigation:fileSnapshotKey(sceneAccess.current.model.getDocumentSnapshot())!==beforeFallback){setFileNotice(locale.startsWith('zh')?'读取文件期间当前图纸已变化，请重新打开文件。':'The drawing changed while the file was being read. Open the file again.');return false;}
      return true;
    }
    try{
      const text=await file.text();if(!stillOwnsFileRead())return;
      const loaded=parseCadScene(text,importProject);
      const world=loaded.document.lighting?.world;
      for(const image of Object.values(world?.graph?.images??{}))cadVerifyEnvironmentImage(image);
      if(loaded.document.materialLibrary||world?.image){
        await Promise.all([loaded.document.materialLibrary&&cadVerifySceneMaterialImages(loaded.document.materialLibrary),
          world?.image&&cadEnvironmentPixels(world.image)]);
        if(!stillOwnsFileRead())return;
      }
      setFileNotice(editor.imported);
      const document=loaded.drafting?{...loaded.document,draftAnnotations:{
        annotations:loaded.drafting.annotations??[],dimensions:loaded.drafting.dimensions??[],...(loaded.drafting.drawing?{drawing:loaded.drafting.drawing}:{}),...(loaded.drafting.objectAnnotations!==undefined?{objectAnnotations:loaded.drafting.objectAnnotations}:{}),
      }}:loaded.document;
      const ok=await sceneAccess.current.model.importDocument(document,loaded.names);if(!current())return;
      if(ok)scene.change({cameraPath:loaded.cameraPath??null,...loaded.presentation});
      if(ok){const settings=loaded.drafting??{cursor:[0,0] as [number,number],pivotMode:'geometry' as const};if(beforeScope!==undefined&&currentDraftScope.current===beforeScope)importedDrafting.current={intent,projectId:importProject,beforeScope,settings};setDraftSettings({projectId:importProject,scopeId:currentDraftScope.current,...settings});if(loaded.view==='draft'){pendingImportedFit.current={intent,projectId:importProject,parametersKey:JSON.stringify(sceneAccess.current.model.getDocumentSnapshot()?.parameters),annotationsKey:JSON.stringify([settings.annotations??[],settings.dimensions??[],settings.objectAnnotations??[]]),drawingKey:JSON.stringify(sceneAccess.current.model.getDocumentSnapshot()?.draftAnnotations?.drawing??null)};setDrawingSurface('draft');setMode('drawing');}else setMode('model');setTreeTab('modelTree');setFileNotice('');}
      else setFileNotice(editor.importFailed);
    }catch(error){if(current())setFileNotice(`${editor.importFailed} ${error instanceof Error?error.message:''}`);}
  }

  function onEditorKeyDown(event:KeyboardEvent<HTMLElement>){
    if(event.defaultPrevented)return;
    const target=event.target as HTMLElement,typing=Boolean(target.closest('input,textarea,select,[contenteditable="true"]'));
    if(sceneAccess.current.sourceReadOnly&&!typing){
      if((event.ctrlKey||event.metaKey)&&['KeyS','KeyO','KeyN','KeyZ'].includes(event.code)||['Delete','Backspace','KeyX','KeyG','KeyR','KeyS','F2'].includes(event.code)||event.shiftKey&&['KeyA','KeyD'].includes(event.code)){event.preventDefault();return;}
    }
    if(sceneAccess.current.sourceReadOnly&&(event.ctrlKey||event.metaKey)&&event.code==='KeyS'){event.preventDefault();return;}
    if((event.ctrlKey||event.metaKey)&&event.code==="KeyS"){event.preventDefault();if(isGeneric&&target.closest('.cad-drawing-properties')&&target instanceof HTMLInputElement)target.blur();saveScene();return;}
    if((event.ctrlKey||event.metaKey)&&event.code==="KeyO"){event.preventDefault();if(!locked)requestOpenModelFile();return;}
    if(typing)return;

    if((event.ctrlKey||event.metaKey)&&event.code==="KeyN"){event.preventDefault();if(!locked)newScene();return;}
    if((event.ctrlKey||event.metaKey)&&event.code==="Space"){event.preventDefault();setClean(value=>!value);return;}
    if((event.ctrlKey||event.metaKey)&&event.code==="KeyZ"&&((mode==='model')||isGeneric)){event.preventDefault();if(!locked||duplicateInteractionAccess.current.active){if(event.shiftKey)redoScene();else undoScene();}return;}
    if(mode==='model'&&event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey){
      const channel=({KeyG:'location',KeyR:'rotation',KeyS:'scale'} as const)[event.code as 'KeyG'|'KeyR'|'KeyS'];
      if(channel&&target instanceof HTMLCanvasElement&&target.closest('.cad-native-model-stage')&&document.activeElement===target){
        event.preventDefault();
        if(!event.repeat)void clearTransformCommands.clear(channel);
        return;
      }
    }
    if(isGeneric){
      if((event.ctrlKey||event.metaKey)&&event.shiftKey&&!event.altKey&&event.code==='KeyB'){event.preventDefault();if(!locked&&!genericState.pending&&genericState.canChamferVertex)genericActions.current?.showChamfer();return;}
      if(event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&event.code==='KeyC'&&!locked&&genericState.canToggleClosed){event.preventDefault();genericActions.current?.toggleClosed();return;}
      if(!event.ctrlKey&&!event.metaKey&&!event.altKey){
        if(!event.shiftKey&&event.code==='Period'&&!genericState.pending){event.preventDefault();genericActions.current?.openPivotMenu();return;}
        if(event.shiftKey&&event.code==='KeyS'&&!genericState.pending){event.preventDefault();genericActions.current?.openSnapMenu();return;}
        if(!event.shiftKey&&['KeyG','KeyR','KeyS'].includes(event.code)&&!locked&&!genericState.pending&&genericState.canEditSelection){event.preventDefault();genericActions.current?.transform(event.code==='KeyG'?'translate':event.code==='KeyR'?'rotate':'scale');return;}
        if(event.code==='KeyN'){event.preventDefault();setShowProperties(value=>!value);}
        if(event.code==='KeyT'){event.preventDefault();setShowTree(value=>!value);}
        if(event.code==='F3'){event.preventDefault();viewport.setSearchOpen(true);}
        if(!event.shiftKey&&event.code==='KeyY'&&!locked&&genericState.canSplitPath){event.preventDefault();genericActions.current?.splitPath();}
        if(!event.shiftKey&&event.code==='KeyF'&&!locked&&!genericState.pending&&genericState.canCreateRegion){event.preventDefault();genericActions.current?.showCreateRegion();}
        if(!event.shiftKey&&event.code==='KeyF'&&!locked&&!genericState.pending&&genericState.canMakeSegment){event.preventDefault();genericActions.current?.makeSegment();}
        if(!event.shiftKey&&event.code==='KeyE'&&!locked&&genericState.canExtrudeEndpoint){event.preventDefault();genericActions.current?.extrude();}
        if(event.shiftKey&&event.code==='KeyA'){event.preventDefault();setAddOpen(true);}
      }
      return;
    }

    if(event.ctrlKey||event.metaKey||event.altKey||(mode!=="model"))return;

    if(faceSelection&&(event.code==='Delete'||event.code==='KeyX'||event.shiftKey&&event.code==='KeyD')){
      event.preventDefault();return;
    }
    if(event.shiftKey&&event.code==="KeyA"&&((mode==='model'))){event.preventDefault();setAddOpen(true);}
    else if((event.shiftKey&&event.code==="KeyD"&&!locked&&!sourceBound&&contextSelection.length)){event.preventDefault();duplicateSelection();}
    else if(event.code==="F2"&&!locked&&model.selectedId){event.preventDefault();startRename(model.selectedId);}
    else if(((event.code==="Delete"||event.code==="KeyX")&&!locked&&!sourceBound&&contextSelection.length)){event.preventDefault();requestDelete(contextSelection);}
    else if(event.code==="F3"){event.preventDefault();viewport.setSearchOpen(true);}
  }
  const action=(id:string,label:string,group:string,run:()=>void,disabled=false):CadWorkbenchAction=>({id,label,group,run,disabled,reason:disabled?bcopy.unavailable:undefined});
  const openDrawingAnalysis=(kind:"candidates"|"measurements"|"evidence"|"electrical")=>{if(!sourceMode())return;void workflow?.launchHomeTool(kind);};
  function resolvedDrawing(snapshot:NonNullable<ReturnType<CadModelingController['getDocumentSnapshot']>>){
    const stored=snapshot.draftAnnotations??{annotations:[],dimensions:[]};
    const automatic=cadResolveObjectAnnotations(stored.objectAnnotations??[],snapshot.parameters.components,snapshot.names??{},locale,{dimensions:1000-stored.dimensions.length,annotations:1000-stored.annotations.length});
    return {annotations:[...stored.annotations,...automatic.annotations],dimensions:[...stored.dimensions,...automatic.dimensions]};
  }

  function drawingDxf(snapshot:NonNullable<ReturnType<CadModelingController['getDocumentSnapshot']>>,includeWallFootprints=false){
    if(!snapshot||snapshot.source)throw new Error(dcopy.saveProjectUnavailable);
    const legacy=resolvedDrawing(snapshot),components=snapshot.parameters.components;
    const baseDxf=components.length||legacy.annotations.length||legacy.dimensions.length?cadDraftDxf(components,legacy.annotations,legacy.dimensions,includeWallFootprints):undefined;
    return cadDrawingDxf(snapshot.draftAnnotations?.drawing??cadEmptyDrawingDocument(),{baseDxf});
  }
  async function exportDraft(){try{if(sceneAccess.current.sourceReadOnly)return;const owner=sceneAccess.current.commandRevision,pending=flushDrawingProperty(),live=pending instanceof Promise?await pending:pending;if(sceneAccess.current.sourceReadOnly||owner!==sceneAccess.current.commandRevision||!live)return;const snapshot=live.getDocumentSnapshot();if(snapshot&&!snapshot.source)downloadCadFile('cad-draft.dxf',drawingDxf(snapshot),'application/dxf');}catch(error){setFileNotice(error instanceof Error ? error.message:String(error));}}
  async function saveDrawingToProject(includeWallFootprints=false){
    if(pendingFileOperation())return;
    if(projectSaveFlight.current||!sceneAccess.current.canEdit||sourceBound||model.busy)return;
    const flight={projectId,scopeId:draftScope,intent:sceneIntent.current,accessVersion:projectSaveAccess.current.version,commandRevision:sceneAccess.current.commandRevision,abort:new AbortController()};projectSaveFlight.current=flight;setSavingProjectDrawing(true);
    try{
      const pending=flushDrawingProperty(),live=pending instanceof Promise?await pending:pending;if(!live||!currentProjectSave(flight))return;
      const snapshot=live.getDocumentSnapshot();if(!snapshot||snapshot.source)throw new Error(dcopy.saveProjectUnavailable);
      const dxf=drawingDxf(snapshot,includeWallFootprints);
      const fileName=`${includeWallFootprints?'cad-wall-footprints':'cad-draft'}-${Date.now()}-${crypto.randomUUID()}.dxf`;
      setFileNotice(dcopy.savingProject);
      const file=await saveCadDraftProjectFile(projectId,fileName,dxf,flight.abort.signal);
      if(!currentProjectSave(flight))return;
      const current=sceneAccess.current.model.getDocumentSnapshot();
      let savedVersionIsCurrent=false;
      if(current&&!current.source){
        try{savedVersionIsCurrent=drawingDxf(current,includeWallFootprints)===dxf;}
        catch{/* The current edit can be outside the DXF export contract. */}
      }
      if(!savedVersionIsCurrent){
        onRefresh();
        setFileNotice(`${dcopy.savedEarlierDraft} ${file.name}`);
        return;
      }
      if(!sourceMode())return;setSelectedFileKey(cadProjectDrawingIdentity(file));onRefresh();onOpenFile(file);setFileNotice('');
    }catch(error){if(currentProjectSave(flight))setFileNotice(error instanceof CadDraftProjectFileError?`${dcopy.saveProjectUnverified} ${error.fileName} · ${error.resourceId}`:`${dcopy.saveProjectFailed} ${error instanceof Error?error.message:String(error)}`);}
    finally{if(projectSaveFlight.current===flight){projectSaveFlight.current=null;setSavingProjectDrawing(false);}}
  }
  let actions:CadWorkbenchAction[]=[
    ...cadLightKinds.map(kind=>({...action(`add-light-${kind}`,zhLight?`添加${cadLightLabels[kind][0]}`:`Add ${cadLightLabels[kind][1].toLowerCase()}`,editor.add,()=>addSceneLight(kind),!canEditLighting||lighting.lights.length>=cadLightingLimits.count),menu:'add' as const,icon:'lightbulb' as const,keywords:['lighting',kind,'灯光']})),
    ...clearTransformActions,
    ...cursorActions,
    ...cursorNavigationActions,
    {...action('create-source-copy',locale.startsWith('zh')?'创建二维图纸副本':'Create editable 2D copy',copy.file,()=>{if(!pendingFileOperation())sourceCopy.open();},!canEdit||model.busy||!drawingSource||!model.createDrawingSourceCopy||!sourceCopy.canCreate),reason:sourceCopy.reason,menu:'file',icon:'duplicate'},
    action("open",copy.open,copy.file,()=>{if(!sourceMode())return;onOpenFile(selectedFile);}),action("upload",copy.upload,copy.file,()=>{if(!sourceMode())return;onUpload();},!canEdit||Boolean(workflow?.busy)),
    {...action('save-draft-project',savingProjectDrawing?dcopy.savingProject:dcopy.saveProject,copy.file,()=>void saveDrawingToProject(),!canEdit||sourceBound||model.busy||savingProjectDrawing||(!componentCount&&!drafting.annotations?.length&&!drafting.dimensions?.length)),menu:'file',icon:'cloud-upload',reason:dcopy.saveProjectHint},
    {...action('save-wall-footprints',locale.startsWith('zh')?'保存含墙体占地和门窗投影的 DXF':'Save DXF with wall and opening footprints',copy.file,
      ()=>void saveDrawingToProject(true),!canEdit||sourceBound||model.busy||
      savingProjectDrawing||!model.parameters?.components.some(component=>component.kind==='wall')),menu:'file',icon:'cloud-upload',
      reason:locale.startsWith('zh')?'保留中心线，将各墙段占地写入独立图层。':'Keeps centerlines and writes individual wall footprints to a separate layer.'},
    {...action('export-draft',locale.startsWith('zh')?'导出二维 DXF':'Export 2D DXF',copy.file,exportDraft,sourceBound||(!model.parameters?.components.length&&!drafting.annotations?.length&&!drafting.dimensions?.length)||model.busy),menu:'file'},
    ...(["step","obj","parameters"] as const).map(format=>action("export-"+format,format==="parameters"?copy.parameters:format.toUpperCase(),copy.file,()=>exportModel(format),format==="parameters"?!model.parameters||model.busy:!model.result||model.dirty||model.busy)),
    {...action("undo",copy.undo,copy.edit,undoScene,locked||!canUndoScene||(mode!=="model")),shortcut:"Ctrl Z",menu:"edit"},{...action("redo",copy.redo,copy.edit,redoScene,locked||!canRedoScene||(mode!=="model")),shortcut:"Ctrl Shift Z",menu:"edit"},
    {...action("remove",editor.delete,copy.edit,()=>requestDelete(contextSelection),(locked||sourceBound||!contextSelection.length)),shortcut:"X / Delete",menu:"object"},
    {...action('model-array',arrayLabel,editor.object,openModelArray,!arrayAvailable||duplicateInteraction.active),menu:'object',icon:'grid-view',keywords:['array','grid','阵列']},
    {...action('model-materials',materialLabel,copy.view,()=>{if(sceneCallbackCurrent()){setShowProperties(true);setPropertyTab('materials');}},mode!=='model'),menu:'view',icon:'tint',keywords:['material','texture','材质','渲染']},
    {...action("save-model",editor.save,copy.file,saveScene,!model.parameters),shortcut:"Ctrl S",menu:"file",icon:"floppy-disk"},
    {...action("open-model",editor.open,copy.file,requestOpenModelFile,locked),shortcut:"Ctrl O",menu:"file",icon:"document-open"},
    {...action("new-scene",editor.newScene,copy.file,newScene,locked),shortcut:"Ctrl N",menu:"file",icon:"document"},
    ...((["cube","sphere","cylinder","cone","torus"] as const).map(kind=>({...action(`primitive-${kind}`,editor[kind],editor.add,()=>{void primitiveCreation.create(kind);},!primitiveCreation.canCreate),menu:"add" as const,icon:"cube" as const,keywords:[kind],afterSearchClose:{isCurrent:primitiveCreation.isCurrent},focusAfterClose:true}))),
    ...(["translate","rotate","scale"] as const).map((kind,index)=>({...action(kind,[editor.move,editor.rotate,editor.resize][index],editor.object,()=>{if(!duplicateInteractionAccess.current.active)viewport.beginTransform(kind);},(!canTransform||duplicateInteraction.active)),shortcut:["G","R","S"][index],menu:"object" as const,afterSearchClose:({isCurrent:()=>sceneCallbackCurrent()&&modelGroupOwner.current.key===modelGroupKey&&modelGroupOwner.current.revision===modelGroupRevision})})),
    {
      ...action('trackball-rotate', cadTrackballCopy(locale).label, editor.object, () => {
        if (!duplicateInteractionAccess.current.active) viewport.beginTransform('rotate', 'trackball');
      }, !canTransform || duplicateInteraction.active),
      shortcut: 'R R', menu: 'object' as const,
      keywords: ['trackball', 'rotation', '轨迹球', '軌跡球'],
      afterSearchClose: {isCurrent: () => sceneCallbackCurrent()
        && modelGroupOwner.current.key === modelGroupKey && modelGroupOwner.current.revision === modelGroupRevision},
    },
    ...(mode==='model'&&!sourceBound?cadTransformOrientationActions(viewport,locale,{disabled:duplicateInteraction.active,isCurrent:()=>sceneCallbackCurrent()&&!duplicateInteractionAccess.current.active&&modelGroupOwner.current.key===modelGroupKey&&modelGroupOwner.current.revision===modelGroupRevision}):[]),
    ...(mode==='model'&&!sourceBound?cadTransformPivotActions(viewport,locale,{disabled:duplicateInteraction.active,isCurrent:()=>sceneCallbackCurrent()&&!duplicateInteractionAccess.current.active&&modelGroupOwner.current.key===modelGroupKey&&modelGroupOwner.current.revision===modelGroupRevision}):[]),
    {...action("duplicate",editor.duplicate,editor.object,duplicateSelection,(!duplicateInteraction.canBegin||contextSelection.length===0||contextSelection.length>100||contextSelection.some(id=>!model.parameters?.components.some(item=>item.id===id)))),shortcut:"Shift D",menu:"object",afterSearchClose:({isCurrent:()=>sceneCallbackCurrent()&&modelGroupOwner.current.key===modelGroupKey&&modelGroupOwner.current.revision===modelGroupRevision})},
    {...action("rename",editor.rename,editor.object,()=>startRename(model.selectedId),locked||!model.selectedId),shortcut:"F2",menu:"object"},
    {...action("maximize",editor.maximize,copy.view,()=>setClean(value=>!value)),shortcut:"Ctrl Space",menu:"view"},
    {...action("source",copy.fromSource,copy.modeling,()=>setSourceOpen(true),locked),menu:'add'},
    ...(sourceBound&&model.createEditableSourceCopy?[{...action('editable-source-copy',locale.startsWith('zh')?'创建可编辑副本':'Create editable copy',copy.edit,()=>{void model.createEditableSourceCopy?.();},locked||model.dirty||model.capabilities?.ready!==true),menu:'object' as const,reason:locale.startsWith('zh')?'保留当前米制几何，复制后可独立编辑；可撤销返回源模型。':'Copy the current metre geometry for independent editing; undo returns to the source model.'}]:[]),
    ...([action("room",copy.newModel,copy.modeling,newRoom,locked),
    ...(["wall","slab","profile_extrusion"] as const).map(kind=>action(kind,kind==="profile_extrusion"?copy.profile:copy[kind],copy.components,()=>{setMode("model");model.addComponent(kind);},locked||sourceBound)),
    ...(["door","window"] as const).map(kind=>action(kind,copy[kind],copy.components,()=>{const component=model.selectedComponent;if(component?.kind==="wall")model.updateComponent({...component,openings:[...(component.openings??[]),{kind,offset:.5,width:1,sill:kind==="window"?1:0,height:kind==="window"?1:2}]});},locked||sourceBound||model.selectedComponent?.kind!=="wall"))]),
    action("generate",copy.generate,copy.modeling,()=>{setMode("model");void model.generate();},locked||!model.parameters||model.capabilities?.ready!==true),
    action("mcp-source-quantities",locale.startsWith('zh')?'量测与算量':'Measurements and quantities',copy.analyze,openSourceQuantities,!selectedFile||!/\.(dwg|dxf)$/iu.test(selectedFile.name)),
    ...(workflow?[
    ...(["candidates","measurements","evidence","electrical"] as const).map(kind=>action(kind,kind==="candidates"?copy.takeoff:copy[kind],copy.analyze,()=>openDrawingAnalysis(kind),!workflow||Boolean(workflow.busy))),
    action("ocr",copy.ocr,copy.analyze,()=>{if(!sourceMode())return;workflow?.setDrawer("ocr");},activeRun?.inspection.result.kind!=="drawing_document"||Boolean(workflow?.busy)),
    action("pdf",copy.pdfIndex,copy.analyze,()=>{if(!sourceMode())return;workflow?.setDrawer("pdf");},activeRun?.inspection.result.kind!=="drawing_document"||Boolean(workflow?.busy)),
    action("compare",copy.compare,copy.analyze,()=>{if(!sourceMode())return;onCompare?.();},!onCompare||Boolean(workflow?.busy)),
    action("tools",copy.analyze,copy.analyze,()=>workflow?.setToolsOpen(true),!workflow||Boolean(workflow.busy)),
    action("results",copy.showResults,copy.results,()=>{if(!sourceMode())return;workflow?.setDrawer("results");},!activeRun||Boolean(workflow?.busy)),
    action("history",copy.history,copy.results,openHistoryPane,!workflow),action("share",copy.share,copy.results,()=>void workflow?.openSharing(),!activeRun||!workflow?.visibleMarks.length||Boolean(workflow.busy))]:[]),
    ...(mode==="model"?[
      ...cadViewerActions(viewport,viewportCopy,bcopy).filter(action=>!['hide-selected','hide-unselected','show-hidden'].includes(action.id))
        .map(action=>cameraPreview?{...action,disabled:true}:action),
      {...action('align-scene-camera',sceneCopy.capture,copy.view,alignSceneCamera,!canSetCamera||cameraPreview),
        menu:'view' as const, shortcut:'Ctrl Alt Num 0', icon:'camera' as const},
      {...action('preview-scene-camera',cameraPreview?sceneCopy.exit:sceneCopy.preview,copy.view,toggleSceneCamera,!canSetCamera&&!cameraPreview),
        menu:'view' as const, shortcut:'Num 0', icon:'eye-open' as const},
    ]:[action("fit-drawing",copy.fit,copy.view,()=>changeView("fit")),action("theme",viewportCopy.drawingTheme,copy.view,()=>setDrawingAppearance(value=>value==="light"?"dark":"light"))])];
  if(mode==='model'&&!model.source)actions.push(
    {...action('model-hide-selected',locale.startsWith('zh')?'隐藏选中物体':'Hide selected',copy.view,()=>changeModelVisibility('hide-selected'),!modelVisibility.canHideSelected),menu:'view',shortcut:'H',icon:'eye-off'},
    {...action('model-hide-unselected',locale.startsWith('zh')?'隐藏未选物体':'Hide unselected',copy.view,()=>changeModelVisibility('hide-unselected'),!modelVisibility.canHideUnselected),menu:'view',shortcut:'Shift H',icon:'eye-off'},
    {...action('model-show-all',locale.startsWith('zh')?'显示隐藏物体':'Show hidden',copy.view,()=>changeModelVisibility('show-all'),!modelVisibility.canShowAll),menu:'view',shortcut:'Alt H',icon:'eye-open'});
  if(isGeneric){
    const common=new Set(['create-source-copy','open','upload','save-model','open-model','new-scene','undo','redo','export-draft','save-draft-project','theme']);
    actions=actions.filter(item=>common.has(item.id)).map(item=>({...item,disabled:item.id==='new-scene'?locked||sourceBound||genericState.pending:item.id==='undo'?locked||!canUndoScene:item.id==='redo'?locked||!canRedoScene:item.id==='export-draft'?model.busy||!genericDocument.entities.length&&!(model.parameters?.components.length):item.id==='save-draft-project'?locked||sourceBound||genericState.pending||savingProjectDrawing||!genericDocument.entities.length:item.disabled}));
    actions.push(
      {...action('drawing-frame-all',locale.startsWith('zh')?'显示全部':'Frame all',copy.view,()=>genericActions.current?.fit(),model.busy||genericState.pending),menu:'view',shortcut:'Home',icon:'zoom-to-fit'},
      {...action('drawing-frame-selected',locale.startsWith('zh')?'聚焦选中':'Frame selected',copy.view,()=>genericActions.current?.frameSelected?.(),model.busy||genericState.pending||!genericState.canFrameSelected),menu:'view',shortcut:'Num .',icon:'zoom-to-fit'});
    actions.push(
      {...action('drawing-hide-selected',locale.startsWith('zh')?'隐藏选中图元':'Hide selected objects',copy.view,()=>genericActions.current?.hideSelected?.(),!genericState.canHideSelected),menu:'view',shortcut:'H',icon:'eye-off'},
      {...action('drawing-hide-unselected',locale.startsWith('zh')?'隐藏未选图元':'Hide unselected objects',copy.view,()=>genericActions.current?.hideUnselected?.(),!genericState.canHideUnselected),menu:'view',shortcut:'Shift H',icon:'eye-off'},
      {...action('drawing-show-hidden',locale.startsWith('zh')?'显示隐藏图元':'Show hidden objects',copy.view,()=>genericActions.current?.showHidden?.(),!genericState.canShowHidden),menu:'view',shortcut:'Alt H',icon:'eye-open'});
    actions.push({...action('drawing-grid',locale.startsWith('zh')?'切换网格':'Toggle grid',copy.view,()=>genericActions.current?.toggleGrid?.()),menu:'view',icon:'grid-view',keywords:['grid','网格']});
    const drawingLabels=locale.startsWith('zh')?{text:'\u6587\u5b57',line:'直线',polyline:'多段线',path:'连续线弧路径',rectangle:'矩形轮廓',circle:'圆',ellipse:'椭圆',arc:'圆弧（三点）',slot:'长圆槽轮廓',polygon:'正多边形'}:{text:'Text',line:'Line',polyline:'Polyline',path:'Line / arc path',rectangle:'Rectangle contour',circle:'Circle',ellipse:'Ellipse',arc:'Arc (3 points)',slot:'Slot contour',polygon:'Regular polygon'};
    actions.push(...(['line','polyline','path','rectangle','circle','ellipse','arc','slot','polygon','text'] as const).map(tool=>({
      ...action(`drawing-${tool}`,drawingLabels[tool],editor.add,()=>genericActions.current?.setTool(tool),locked||sourceBound||genericState.pending),
      aliases:cadDraftCommandAliases(`draft-${tool}`),
      menu:'add' as const,
      focusAfterClose:true,
      ...(tool==='polygon'?{keywords:['polygon','regular','ngon','hexagon','pentagon','inscribed','circumscribed']}
        :tool==='slot'?{keywords:['slot','capsule','obround','width','长圆槽']}:{}),
    })),
      {...action('drawing-select-all',genericState.tool==='vertex'?(locale.startsWith('zh')?'\u5168\u9009\u9876\u70b9':'Select all vertices'):(locale.startsWith('zh')?'\u5168\u9009\u56fe\u5143':'Select all entities'),copy.edit,()=>genericActions.current?.selectAll(),locked||sourceBound||genericState.pending||genericState.tool==='vertex'&&!genericState.canSelectVertices),menu:'edit' as const,shortcut:'A'},
      ...([{operation:'none',cn:'\u53d6\u6d88\u9009\u62e9\u9876\u70b9',en:'Deselect vertices',shortcut:'Alt A'},{operation:'invert',cn:'\u53cd\u9009\u9876\u70b9',en:'Invert vertex selection',shortcut:'Ctrl I'},{operation:'more',cn:'\u6269\u9009\u9876\u70b9',en:'Select more vertices',shortcut:'Ctrl Numpad +'},{operation:'less',cn:'\u7f29\u9009\u9876\u70b9',en:'Select fewer vertices',shortcut:'Ctrl Numpad -'},{operation:'linked',cn:'\u9009\u62e9\u76f8\u8fde\u9876\u70b9',en:'Select linked vertices',shortcut:'Ctrl L'}] as const).map(item=>({...action('drawing-select-'+item.operation,locale.startsWith('zh')?item.cn:item.en,copy.edit,()=>genericActions.current?.selectVertices(item.operation),locked||sourceBound||genericState.pending||!genericState.canSelectVertices),menu:'edit' as const,shortcut:item.shortcut,keywords:['vertex','selection',item.operation]})),
      {...action('drawing-delete',editor.delete,copy.edit,()=>genericActions.current?.deleteSelection(),locked||sourceBound||genericState.pending||!genericState.canEditSelection||genericState.tool==='vertex'),menu:'object' as const},
      {...action('drawing-edit-vertices',locale.startsWith('zh')?'顶点编辑':'Edit vertices',copy.edit,()=>genericActions.current?.setTool('vertex'),locked||sourceBound||genericState.pending||!genericState.canEditVertices),menu:'edit' as const,shortcut:'Tab'},
      {...action('drawing-split-path',locale.startsWith('zh')?'按顶点切开路径':'Split path at vertex',copy.edit,()=>genericActions.current?.splitPath(),locked||sourceBound||genericState.pending||!genericState.canSplitPath),menu:'edit' as const,shortcut:'Y'},
      {...action('drawing-toggle-closed',locale.startsWith('zh')?'切换路径闭合':'Toggle cyclic path',copy.edit,()=>genericActions.current?.toggleClosed(),locked||sourceBound||genericState.pending||!genericState.canToggleClosed),menu:'edit' as const,shortcut:'Alt C'},
      {...action('drawing-create-region',locale.startsWith('zh')?'创建填充区域':'Create filled region',editor.add,()=>genericActions.current?.showCreateRegion(),locked||sourceBound||genericState.pending||!genericState.canCreateRegion),menu:'add' as const,shortcut:'F',icon:'polygon-filter' as const,keywords:['fill','region','hatch','填充区域']},
      {...action('drawing-make-segment',locale.startsWith('zh')?'\u751f\u6210\u7ebf\u6bb5':'Make segment',copy.edit,()=>genericActions.current?.makeSegment(),locked||sourceBound||genericState.pending||!genericState.canMakeSegment),menu:'edit' as const,shortcut:'F',icon:'link' as const,keywords:['connect','endpoints','segment','close','\u8fde\u63a5\u7aef\u70b9']},
      {...action('drawing-extrude-endpoint',locale.startsWith('zh')?'挤出端点':'Extrude endpoint',copy.edit,()=>genericActions.current?.extrude(),locked||sourceBound||genericState.pending||!genericState.canExtrudeEndpoint),menu:'edit' as const,shortcut:'E'},
      {...action('drawing-trim',locale.startsWith('zh')?'修剪':'Trim',copy.edit,()=>genericActions.current?.setTool('trim'),locked||sourceBound||genericState.pending),menu:'edit' as const,icon:'cut' as const},
      {...action('drawing-box-select',genericState.tool==='vertex'?(locale.startsWith('zh')?'\u6846\u9009\u9876\u70b9':'Box select vertices'):(locale.startsWith('zh')?'\u6846\u9009\u56fe\u5143':'Box select'),copy.edit,()=>genericActions.current?.boxSelect(),locked||sourceBound||genericState.pending||genericState.tool==='vertex'&&!genericState.canSelectVertices),menu:'edit' as const,shortcut:'B'},
      {...action('drawing-circle-select',genericState.tool==='vertex'?(locale.startsWith('zh')?'\u5706\u5f62\u5237\u9009\u9876\u70b9':'Circle select vertices'):(locale.startsWith('zh')?'\u5706\u5f62\u5237\u9009':'Circle select'),copy.edit,()=>genericActions.current?.circleSelect({focus:false}),locked||sourceBound||genericState.pending||genericState.tool!=='select'&&genericState.tool!=='vertex'||genericState.tool==='vertex'&&!genericState.canSelectVertices),menu:'edit' as const,shortcut:'C',focusAfterClose:true,icon:'select' as const,keywords:['circle','brush','select','vertex','\u5706\u5f62\u5237\u9009'],aliases:['circle select','circle select vertices','\u5706\u5f62\u5237\u9009','\u5706\u5f62\u5237\u9009\u9876\u70b9']},
      {...action('drawing-duplicate',editor.duplicate,editor.object,()=>genericActions.current?.duplicate(),locked||sourceBound||genericState.pending||!genericState.canEditSelection||genericState.tool==='vertex'),menu:'object' as const,shortcut:'Shift D'},
      ...(['x','y'] as const).map(axis=>({...action('drawing-mirror-'+axis,`${locale.startsWith('zh')?'沿轴镜像':'Mirror across axis'} ${axis.toUpperCase()}`,editor.object,()=>genericActions.current?.mirror(axis),locked||sourceBound||genericState.pending||!genericState.canEditSelection||genericState.tool==='vertex'),menu:'object' as const})),
      ...(['translate','rotate','scale'] as const).map((mode,index)=>({...action('drawing-transform-'+mode,[editor.move,editor.rotate,editor.resize][index],editor.object,()=>genericActions.current?.transform(mode),locked||sourceBound||genericState.pending||!genericState.canEditSelection),menu:'object' as const,shortcut:['G','R','S'][index]})),
      {...action('drawing-extend',locale.startsWith('zh')?'延伸到边界':'Extend to boundary',copy.edit,()=>genericActions.current?.showExtend(),locked||sourceBound||genericState.pending||!genericState.canExtend),menu:'edit' as const,icon:'arrow-top-right' as const,keywords:['extend','boundary','endpoint','arc','repair']},
      {...action('drawing-angular-dimension',locale.startsWith('zh')?'添加角度标注':'Add angular dimension',copy.edit,()=>genericActions.current?.addAngularDimension(),locked||sourceBound||genericState.pending||!genericState.canAddAngularDimension),menu:'edit' as const,icon:'annotation' as const,keywords:['angle','dimension','corner','degrees']},
      {...action('drawing-chamfer',locale.startsWith('zh')?'顶点直线倒角':'Vertex chamfer',copy.edit,()=>genericActions.current?.showChamfer(),locked||sourceBound||genericState.pending||!genericState.canChamferVertex),menu:'edit' as const,icon:'cut' as const,shortcut:'Ctrl Shift B',keywords:['bevel','chamfer','corner','vertex']},
      {...action('drawing-fillet',locale.startsWith('zh')?'顶点圆角':'Fillet selected vertices',copy.edit,()=>genericActions.current?.showFillet(),locked||sourceBound||genericState.pending||!genericState.canFilletVertex),menu:'edit' as const,icon:'curved-range-chart' as const,keywords:['round','fillet','radius','corner','vertex']},
      {...action('drawing-subdivide',locale.startsWith('zh')?'\u7ec6\u5206\u8fb9':'Subdivide edges',copy.edit,()=>genericActions.current?.showSubdivide(),locked||sourceBound||genericState.pending||!genericState.canSubdivide),menu:'edit' as const,icon:'insert' as const,keywords:['subdivide','edge','cuts','segments','vertices']},
      {...action('drawing-dissolve',locale.startsWith('zh')?'\u6d88\u89e3\u591a\u4f59\u9876\u70b9':'Dissolve redundant vertices',copy.edit,()=>genericActions.current?.showDissolve(),locked||sourceBound||genericState.pending||!genericState.canDissolve),menu:'edit' as const,icon:'remove' as const,shortcut:'Ctrl X',keywords:['dissolve','redundant','cleanup','collinear','vertices']},
      {...action('drawing-convert-path',locale.startsWith('zh')?'\u8f6c\u6362\u4e3a\u53ef\u7f16\u8f91\u8def\u5f84':'Convert to editable path',copy.edit,()=>genericActions.current?.showConvertToPath(),locked||sourceBound||genericState.pending||!genericState.canConvertToPath),menu:'edit' as const,icon:'edit' as const,keywords:['convert','circle','arc','path','curve','editable']},
      {...action('drawing-reverse-path',locale.startsWith('zh')?'\u53cd\u5411':'Switch direction',copy.edit,()=>genericActions.current?.showReversePath(),locked||sourceBound||genericState.pending||!genericState.canReversePath),menu:'edit' as const,icon:'exchange' as const,keywords:['reverse','switch','direction','path','curve','start','end']},
      {...action('drawing-connect-endpoints',locale.startsWith('zh')?'\u8865\u7ebf\u8fde\u63a5\u7aef\u70b9':'Connect endpoints',copy.edit,()=>genericActions.current?.showConnectEndpoints(),locked||sourceBound||genericState.pending||!genericState.canConnectEndpoints),menu:'edit' as const,icon:'link' as const,keywords:['connect','bridge','endpoints','segment','gap','close']},
      {...action('drawing-array',locale.startsWith('zh')?'线性阵列':'Linear array',editor.object,()=>genericActions.current?.showArray(),locked||sourceBound||genericState.pending||!genericState.canEditSelection||genericState.tool==='vertex'),menu:'object' as const,icon:'duplicate' as const,keywords:['array','repeat','copies','spacing']},
      {...action('drawing-radial-array',locale.startsWith('zh')?'圆周阵列':'Circular array',editor.object,()=>genericActions.current?.showRadialArray(),locked||sourceBound||genericState.pending||!genericState.canEditSelection||genericState.tool==='vertex'),menu:'object' as const,icon:'circle' as const,keywords:['array','polar','radial','ring','bolt pattern','copies']},
      {...action('drawing-join',locale.startsWith('zh')?'连接路径':'Join paths',editor.object,()=>genericActions.current?.showJoin(),locked||sourceBound||genericState.pending||!genericState.canJoinSelection),menu:'object' as const},
      {...action('drawing-offset',locale.startsWith('zh')?'偏移副本':'Offset copies',editor.object,()=>genericActions.current?.showOffset(),locked||sourceBound||genericState.pending||!genericState.canEditSelection),menu:'object' as const},
      {...action('drawing-net-regions',locale.startsWith('zh')?'净区域量测':'Net region measurements',copy.analyze,()=>genericActions.current?.showNetRegions(),model.busy||genericState.pending||!genericDocument.entities.length),menu:'analyze' as const,icon:'polygon-filter' as const},
      {...action('drawing-measurements',locale.startsWith('zh')?'量测明细':'Measurements',copy.analyze,()=>genericActions.current?.showQuantities(),!genericDocument.entities.length),menu:'analyze' as const,icon:'calculator' as const});
  }
  for(const command of actions){
    const run=command.run;
    command.run=()=>{if(!isCommandCurrent(commandToken)||!cadSourceViewAllowsCommand(command.id)&&!sceneCallbackCurrent())return;return run();};
    if(sourceReadOnly&&!cadSourceViewAllowsCommand(command.id)){command.disabled=true;command.reason=copy.source3dNeutral;}

  }
  const browserModeMenu=<Popover placement="bottom-start" popoverClassName={drawingAppearance==="dark"?"bp6-dark":""} content={<Menu>{(workflow?["modelTree","files","history"] as const:["modelTree","files"] as const).map(item=><MenuItem key={item} text={copy[item]} icon={item==="modelTree"?"diagram-tree":item==="files"?"folder-open":"history"} active={treeTab===item} onClick={()=>item==="history"?openHistoryPane():setTreeTab(item)}/>)}</Menu>} renderTarget={targetProps=><CadStablePopoverButton targetProps={targetProps} buttonProps={{minimal:true,small:true,className:"cad-native-browser-mode",icon:treeTab==="modelTree"?"diagram-tree":treeTab==="files"?"folder-open":"history",rightIcon:"caret-down",title:copy[treeTab],"aria-label":copy.modelTree,"aria-haspopup":"menu"}}/>}/>;
  const browserRefresh=<Button small minimal icon="refresh" aria-label={copy.refresh} title={copy.refresh} disabled={busy || loading} onClick={onRefresh}/>;

  const propertyContext=(mode==="model")?(propertyTab==='scene'?activeLight?.name??sceneCopy.scene:propertyTab==='materials'?materialLabel:model.selectedComponent?cadDisplayObjectName(model.objectNames,model.selectedComponent,locale):copy.properties):drawingName||copy.drawingView;
  return <section ref={workspaceElement} className={`cad-native-workspace cad-blender-workspace ${mode === "model" ? "is-modeling" : "is-drafting"}${drawingAppearance==="dark"?" bp6-dark":""}${clean ? " is-clean" : ""}${!showProperties ? " is-properties-hidden" : ""}`} aria-label={copy.title} data-testid="cad-workspace" data-workspace-kind="native-cad" data-source-view-readonly={sourceReadOnly||undefined} data-cad-drawing-appearance={drawingAppearance} data-cad-appearance={drawingAppearance} onKeyDown={onEditorKeyDown}>
    <CadWorkspaceTopBar projectName={projectName} copy={copy} ready={isGeneric?true:model.capabilities?.ready ?? null} showTree={showTree} showProperties={showProperties}
      onToggleTree={() => setShowTree(value => !value)} onToggleProperties={() => setShowProperties(value => !value)} />
    <CadBlenderMenus actions={actions} controls={isGeneric?{...viewport,captureFocusLease:()=>genericActions.current?.captureFocusLease?.()??null}:viewport} copy={bcopy} mode={faceSelection?bcopy.faceMode:mode==="model"?bcopy.objectMode:bcopy.drawing} addOpen={addOpen} onAddOpenChange={setAddOpen}
      layoutOptions={[{id:'draft',label:locale.startsWith('zh')?'通用二维':'2D Drawing',active:isGeneric,onSelect:()=>{setDrawingSurface('draft');setMode('drawing');setTreeTab('modelTree');genericActions.current?.fit();}},{id:"drawing",label:dcopy.source,active:mode==="drawing"&&drawingSurface==="source",onSelect:sourceMode},{id:"model",label:copy.modelView,active:mode==="model",onSelect:()=>{if(pendingFileOperation())return;setMode("model");setTreeTab('modelTree');}}]}/>
    <input ref={modelFile} type="file" accept=".json,.cedge-cad.json" hidden aria-label={editor.open} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value="";if(file)void openScene(file);}}/>
    {mode==='model'&&canEdit&&<div className="cad-native-step-actions">
      <CadStepWorkbench key={projectId} zh={locale.startsWith('zh')} projectId={projectId} files={files} selectedFile={selectedFile} onRefresh={onRefresh}/>
      <CadRecipeStepEditor key={projectId+":"+selectedFile?.fileId} selectedFile={selectedFile} zh={locale.startsWith('zh')} projectId={projectId}/>
    </div>}
    {fileNotice&&!fileNoticeState.inline?<Callout className="cad-native-editor-notice" onClick={()=>setFileNotice("")}>{fileNotice}</Callout>:null}
    {model.error ? <Callout role="alert" className="cad-model-error cad-native-operation-error" intent="danger" icon={<Icon icon="error" size={14}/>}><span>{model.error}</span></Callout> : null}
    {workflow?.error ? <Callout className="cad-native-operation-error" intent="danger" icon="error">{workflow.copy[workflow.error]}</Callout> : null}
    <div className={`cad-native-desktop${leftVisible ? " has-tree" : ""}${rightVisible ? " has-properties" : ""}`} data-source-layout={inSourceDrawing||undefined} style={layout.style}>
      {leftVisible||rightVisible?<CadBlenderPanelResizer layout={layout} copy={bcopy} split={leftVisible&&rightVisible}/>:null}
      {leftVisible ? <>
        <aside className="cad-native-tree-pane">
          {treeTab!=="modelTree"?<div className="cad-native-browser-header" role="toolbar" aria-label={copy[treeTab]}>{browserModeMenu}<InputGroup small leftIcon="search" aria-label={copy[treeTab]} placeholder={copy[treeTab]} value={treeTab==="files"?query:workflow?.historyQuery??""} disabled={treeTab==="history"&&!workflow} onChange={event=>treeTab==="files"?setQuery(event.currentTarget.value):workflow?.changeHistoryQuery(event.currentTarget.value)}/>{browserRefresh}</div>:null}
          {treeTab === "files" ? <>
            <div className="cad-native-tree-root"><Icon icon="folder-open" size={14} /><span>{projectName}</span><small>{files.length}</small></div>
            <div className="cad-native-tree-items" role="tree" aria-label={copy.files}>
              {filteredFiles.map(file => <Button key={`${file.resourceId}:${file.fileId}`} minimal alignText="left" className="cad-native-tree-item" active={cadProjectDrawingIdentity(file) === selectedFileKey} role="treeitem" aria-selected={cadProjectDrawingIdentity(file) === selectedFileKey}
                onClick={() => { setSelectedFileKey(cadProjectDrawingIdentity(file)); const drawing = workflow?.drawings.find(item => item.fileId === file.fileId); if (drawing) workflow?.setSelectedDrawingId(drawing.id); }}
                onDoubleClick={() => { if(!sourceMode())return; onOpenFile(file); }}>
                <Icon icon="document" size={15} /><span title={file.name}>{file.name}</span><small>{file.name.split(".").at(-1)?.toUpperCase()}</small>
              </Button>)}
              {loading ? <div className="cad-native-tree-empty"><Spinner size={16} /></div> : !filteredFiles.length ? <p className="cad-native-tree-empty">{copy.noFiles}</p> : null}
            </div>
            <div className="cad-native-file-actions"><Button small icon="folder-open" text={copy.open} disabled={!selectedFile} onClick={() => { if(!selectedFile)return;if(!sourceMode())return;onOpenFile(selectedFile); }} />{onOpenPartialFile?<Button small text={locale.startsWith('zh')?'\u67e5\u770b\u53ef\u7528\u90e8\u5206':'View available parts'} disabled={!canEdit||!selectedFile||drawingBusy||!/\.(dwg|dxf)$/iu.test(selectedFile.name)} onClick={()=>{if(!selectedFile||!sourceMode())return;onOpenPartialFile(selectedFile);}}/>:null}<Button small minimal icon="download" text="下载文件" loading={downloadingFile} disabled={!selectedFile||!sourceReadOnly&&busy||downloadingFile} onClick={()=>void downloadSelectedFile()}/><Button small minimal icon="link" text={copy.fromSource} disabled={!selectedFile||!canEdit||model.busy||!/\.(dwg|dxf)$/iu.test(selectedFile.name)} onClick={() => setSourceOpen(true)} /><Button small minimal icon="calculator" text="量测与算量" disabled={!selectedFile||!/\.(dwg|dxf)$/iu.test(selectedFile.name)} onClick={openSourceQuantities}/></div>
          </> : treeTab === "modelTree" ? <>
            <CadBlenderOutliner copy={bcopy} headerControls={browserModeMenu} trailingControls={<>{browserRefresh}<CadDuplicatePreviewItems view={duplicateInteraction.view} locale={locale}/></>} items={[...(model.parameters?.components??[]).map(component=>({id:component.id,label:cadDisplayObjectName(model.objectNames,component,locale),kind:component.kind==="primitive"?component.primitive:component.kind,detail:component.id})),
              ...[...lightRows].map(([id,light])=>({id,label:light.name,kind:'light',detail:cadLightLabels[light.kind][zhLight?0:1]}))]}
              onHideSelection={mode==='model'&&!model.source?request=>{if(sceneCallbackCurrent())modelVisibility.hideObjects(request);}:undefined} onShowAll={mode==='model'&&!model.source?()=>{if(sceneCallbackCurrent())modelVisibility.unhideAll();}:undefined}
              hiddenIds={mode==='model'?[...modelVisibility.hiddenIds,...[...lightRows].filter(([,light])=>!light.enabled).map(([id])=>id)]:undefined}
              onVisibility={mode==='model'&&(!model.source||lightRows.size)?toggleOutlinerVisibility:undefined}
              selectedId={activeLight?lightRow(activeLight):model.selectedId} selectedIds={activeLight?[lightRow(activeLight)]:selection} onSelect={selectOutlinerObject} onSelectionChange={selectObjects} disabled={locked}
              onDuplicateSelection={activeLight?(canEditLighting?()=>duplicateSceneLight(activeLight.id):undefined):duplicateInteraction.canBegin?duplicateObjects:undefined}
              onRemoveSelection={activeLight?(canEditLighting?()=>removeSceneLight(activeLight.id):undefined):!locked&&!sourceBound?requestDelete:undefined}
              beginRename={activeLight?undefined:rename.beginRename} renameOwnerKey={rename.ownerKey}
              onDuplicate={!activeLight&&duplicateInteraction.canBegin?id=>duplicateObjects([id]):undefined}
              onRemove={!activeLight&&!locked&&!sourceBound?id=>requestDelete([id]):undefined}/>
          </> : <div className="cad-native-history-list">
            {workflow?.jobs.filter(job => job.status === "completed").map(job => <Button minimal alignText="left" key={job.jobId} icon="tick-circle" disabled={workflow.busy} text={job.draft.outputName} onClick={() => { if(!sourceMode())return; void workflow.openBackgroundResult(job); }} />)}
            {workflow?.history.map(item => <Button minimal alignText="left" key={item.taskId} icon="history" disabled={workflow.busy} title={item.title} text={item.title} onClick={() => { if(!sourceMode())return; void workflow.openHistory(item); }} />)}
            {workflow?.historyLoading ? <div className="cad-native-tree-empty"><Spinner size={16} /></div> : !workflow?.history.length && !workflow?.jobs.length && Children.count(historyExtras) === 0 ? <p className="cad-native-tree-empty">{copy.noHistory}</p> : null}
            {workflow ? <div className="cad-native-history-pagination"><Button small minimal icon="chevron-left" aria-label="Previous" disabled={workflow.historyLoading || workflow.historyPageIndex === 0} onClick={() => void workflow.previousHistoryPage()} /><span>{workflow.historyPageIndex + 1}</span><Button small minimal icon="chevron-right" aria-label="Next" disabled={workflow.historyLoading || !(workflow.historyPage.hasNext || workflow.historyPage.cursor || workflow.historyPage.legacyCursor)} onClick={() => void workflow.nextHistoryPage(workflow.historyPage)} /></div> : null}
          </div>}
        </aside>
        
      </> : null}
      <main className="cad-native-drawing-area">
        {isGeneric?<CadDrawingWorkspace dockTool={drawingTool&&{label:drawingTool.label,icon:drawingTool.icon,open:!!toolOpen,setOpen:setToolOpen}} appearance={drawingAppearance} panelLayout={layout} historyContext={model.historyContext} controlContextKey={JSON.stringify([projectId,draftScope])} key={JSON.stringify([projectId,draftScope])} document={genericDocument} cursor={drafting.cursor} pivotMode={drafting.pivotMode} onCursorChange={cursor=>{if(!sceneCallbackCurrent()||genericActions.current?.isPending()||model.busy)return false;changeDrafting({cursor});return true;}} onPivotModeChange={pivotMode=>{if(!sceneCallbackCurrent()||genericActions.current?.isPending()||model.busy)return false;changeDrafting({pivotMode});return true;}} historyEntryId={model.historyContext?.entryId} onChange={changeGenericDrawing} canEdit={canEdit&&!sourceBound&&Boolean(model.commitDrawingDocument&&model.historyContext)} busy={model.busy} locale={locale} showTree={showTree&&!clean} showProperties={showProperties&&!clean} referencePaths={genericReferencePaths} onActions={receiveGenericActions}/>:(mode === "model" ? <div ref={viewport.focusTargetRef} className="cad-native-model-stage" tabIndex={0} aria-label={copy.modelView}
          data-cad-surface-style={surfaceStyle} onContextMenu={cameraPreview ? event => event.preventDefault() : contextMenu.onContextMenu} onKeyDown={onModelStageKeyDown}>
        {!cameraPreview ? <>
          {contextMenu.element}
          <CadBlenderTools controls={viewport} copy={viewportCopy} bcopy={bcopy} canTransform={canTransform&&!duplicateInteraction.active}/>
          <CadViewportToolbar compactHeader cursorActions={cursorActions} transformOptions={!sourceBound} locale={locale} controls={viewport} copy={viewportCopy} legacy={copy} hasModel={Boolean(model.result)} selectedId={model.selectedId}/>
        </> : null}
          <CadModelViewport acceptedLocalMembers={primitiveCreation.acceptedLocalMembers} duplicatePreview={duplicateInteraction.request} historyPresentation={model.historyContext} hiddenIds={model.source?undefined:modelVisibility.hiddenIds} onVisibilityAction={model.source?undefined:changeModelVisibility} model={model.result} selectedId={model.selectedId} selectedIds={selection} onSelect={selectObject} onSelectionChange={(ids,activeId)=>{if(sceneCallbackCurrent())publishObjectSelection(ids,activeId);}} view={view} viewRequest={viewport.viewRequest} fitRequest={fitRequest} showGrid={showGrid} wireframe={wireframe} showMeshEdges={viewport.showMeshEdges} label={copy.modelView} onCameraDirection={viewport.setCameraDirection} onCameraOrientation={viewport.onCameraOrientation}
            sceneSettings={sceneSettings} materials={model.materials} faceMaterials={model.faceMaterials} materialLibrary={model.materialLibrary}
            faceSelection={faceSelection} onFacePick={(face,extend)=>{if(sceneCallbackCurrent())faceEditor.pick(face,extend);}}
            onFaceSelectionAction={action=>{if(sceneCallbackCurrent())faceEditor.action(action);}} onExitFaceSelection={faceEditor.clear}
            sceneCameraSource={sceneCameraSource} pathTraceSource={pathTraceSource} navigationGizmoSource={navigationGizmoSource}
            sceneLightSelection={{activeId:activeLight?.id??'',canMove:canEditLighting,onSelect:selectLight,onMove:(id,position)=>{
              const light=lighting.lights.find(item=>item.id===id);
              if(light&&commitLighting({...lighting,lights:lighting.lights.map(item=>item.id===id?{...light,position}:item)},zhLight?'移动灯光':'Move light'))focusLight(id);
            }}}
            scenePreviewCamera={staticCameraPreview ? scene.settings.camera ?? undefined : undefined}
            sceneCameraMotion={cameraPathPlayback.motion}
            projection={viewport.projection} onProjectionChange={viewport.onProjectionChange} navigationPreferences={viewport.navigationPreferences} tool={viewport.tool} showAxes={viewport.showAxes} command={viewport.command} viewportOwner={viewport.viewportOwner} localView={viewport.localView} onLocalViewChange={viewport.onLocalViewChange} appearance={viewport.appearance}
            onTransformStateChange={transformStatus.onTransformStateChange} canTransform={canTransform} transformObjects={model.parameters?.components.map(component=>({id:component.id,transform:component.transform}))} transformContext={modelTransformContext} transformPivot={viewport.transformPivot} transformOrientation={viewport.transformOrientation} cursorPosition={!sourceBound?viewport.cursorPosition:undefined} cursorRotation={!sourceBound?viewport.cursorRotation:undefined} onCursorPositionChange={!sourceBound?viewport.setCursorPosition:undefined} onTransformObjectsCommit={!sourceBound&&model.commitObjectTransforms?commitModelGroup:undefined} objectTransform={singleSelectedObject?.transform} onTransformCommit={(id,next)=>contextSelection.length===1&&contextSelection[0]===id&&!duplicateInteractionAccess.current.active&&sceneCanMutate()?model.commitTransform(id,next):Promise.resolve(false)} transformRequest={viewport.transformRequest} locale={locale}/>
          {cameraPreview ? <CadSceneCameraPreview locale={locale} playback={cameraPathPlayback} onExit={toggleSceneCamera}/> : <>
            <CadViewportNavigationWidget controls={viewport} copy={viewportCopy} source={navigationGizmoSource}
              onView={changeView} disabled={!model.result||model.busy||duplicateInteraction.active||Boolean(transformStatus.hint)}
              onCamera={toggleSceneCamera} cameraLabel={sceneCopy.preview}/>
            <CadViewportState controls={viewport} copy={viewportCopy} model={model.result} selectedId={model.selectedId} selectedIds={selection} objectLabels={objectLabels} activeLightName={activeLight?.name}/>
          </>}
          {model.parameters && !model.result ? <div className="cad-native-regenerate-prompt"><Button intent="primary" icon="refresh" text={copy.generate} disabled={!canEdit || model.busy || model.capabilities?.ready !== true} loading={model.busy} onClick={() => void model.generate()} /></div> : null}
          {model.busy ? <div className="cad-native-model-progress" role="status"><Spinner size={22} /><span>{copy.generating}</span></div> : null}
        </div> : <div className="cad-native-workflow-stage" tabIndex={0} onKeyDown={event=>{if(["KeyT","KeyN","F3"].includes(event.code))viewport.onStageKeyDown(event);else if(event.code==="Home"&&(event.target===event.currentTarget||(event.target as HTMLElement).tagName==="CANVAS")){event.preventDefault();changeView("fit");}}} data-cad-toolbar-visible={viewport.showToolbar} data-cad-drawing-appearance={drawingAppearance}><CadDrawingNavigationProvider navigation="blender"><CadDrawingAppearanceProvider appearance={drawingAppearance}>{drawingContent ?? <><CadBlankDrawing copy={copy} />{workflowMessage ? <div className="cad-native-workflow-message">{workflowMessage}</div> : null}</>}</CadDrawingAppearanceProvider></CadDrawingNavigationProvider></div>)}
        {drawingTool&&toolOpen!==undefined&&<CadDrawingToolWindow {...drawingTool} locale={locale}
          content={drawingTool.render(isGeneric&&canEdit&&!sourceBound&&model.commitDrawingDocument&&model.historyContext?.ready!==false&&model.historyContext&&!model.busy?
            stamp=>genericActions.current?.startBlock(stamp)??false:undefined,{
              document:genericDocument,
              seedEmpty:isGeneric&&canEdit&&!sourceBound&&!model.busy&&!genericDocument.entities.length&&!genericDocument.dimensions.length&&model.historyContext?.ready?
                (doc,label)=>genericActions.current?.seedEmpty(doc,label)??false:undefined
            })}
          hidden={!isGeneric||!toolOpen} onClose={()=>setToolOpen(false)}/>}
    {!clean?<CadBlenderHistoryEditor copy={bcopy} entries={model.historyEntries} activeIndex={model.activeHistoryIndex} onSelect={jumpSceneHistory}
       interceptUndo={mode==='model'&&duplicateInteraction.active?()=>duplicateInteractionAccess.current.interceptUndo():undefined} canUndo={canUndoScene} canRedo={canRedoScene} onUndo={undoScene} onRedo={redoScene} disabled={!canEdit||sourceReadOnly} busy={model.busy} storageKey={`foundry:cad:history-editor:v1:${projectId}`} tasks={<><span role="status">{busy?<Spinner size={12}/>:null}{status}</span>{historyExtras}
      {workflow?.jobs.map(job=><Button key={job.jobId} minimal small text={`${job.draft.outputName} \u00b7 ${job.status}`} disabled={job.status!=="completed"||workflow.busy} onClick={()=>{if(!sourceMode())return;void workflow.openBackgroundResult(job);}}/>)}
      {workflow?.history.map(item=><Button key={item.taskId} minimal small icon="history" text={item.title} disabled={workflow.busy} onClick={()=>{if(!sourceMode())return;void workflow.openHistory(item);}}/>)}
    </>}/>:null}
      </main>
      {rightVisible ? <>
        <aside className={quantityPaneOpen?"cad-native-property-pane cad-native-quantity-pane":"cad-native-property-pane"}>
          <div className="cad-native-pane-heading cad-native-properties-heading" aria-label={`${copy.properties}: ${propertyContext}`}><Icon icon={mode==="model"?"cube":"document"} size={13}/><strong title={propertyContext}>{propertyContext}</strong><Button small minimal icon="cross" aria-label={copy.close} onClick={() => setShowProperties(false)} /></div>{mode==="model"?<CadBlenderProperties copy={bcopy} active={propertyTab} onChange={setPropertyTab} tabs={[
          {id:"object",label:editor.object,icon:"cube",content:<div className="cad-blender-inspector"><CadModelInspector editingFocus={{captureFocusLease:viewport.captureFocusLease,onEditingExit:({lease,origin})=>{cadScheduleViewportFocusReturn(lease,origin);}}} ownerKey={JSON.stringify([projectId,mode,draftScope,sourceReadOnly,callbackRevision])} transformVisibleIds={modelVisibility.visibleIds} model={childModel} copy={copy} canEdit={canEdit&&!sourceReadOnly&&!duplicateInteraction.active} onLocateSource={onLocateSource?locateSource:undefined}/></div>},
          {id:"statistics",label:viewportCopy.statistics,icon:"properties",content:<CadViewportProperties copy={viewportCopy} model={model.result} selectedId={model.selectedId} selectedIds={selection} objectLabels={objectLabels} modelIdentity={model.result?.modelDigest}/>},
          {id:'materials',label:materialLabel,icon:'tint',content:<CadMaterialProperties key={JSON.stringify([sceneViewScope,model.historyContext?.navigationVersion,model.selectedId,activeMaterial])}
            locale={locale} selected={contextSelection.length} activeMaterial={activeMaterial} style={surfaceStyle} shadows={surfaceShadows}
            visible={propertyTab==='materials'} library={model.materialLibrary} assignments={model.materials} faceAssignments={model.faceMaterials}
            facePanel={faceLayout&&model.editFaceMaterial?{id:model.selectedId,layout:faceLayout,slots:model.faceMaterials?.[model.selectedId],
              selection:faceSelection,enabled:faceEditable&&!duplicateInteraction.active,onToggle:toggleFaceSelection,onSelect:faceEditor.select,
              onEdit:edit=>sceneCanMutate()&&!duplicateInteractionAccess.current.active&&!cameraPreview&&Boolean(sceneAccess.current.model.editFaceMaterial?.(edit))}:undefined}
            canApply={!faceSelection&&!locked&&!duplicateInteraction.active&&!cameraPreview&&Boolean(contextSelection.length&&model.applyObjectMaterial&&model.historyContext?.ready)}
            canApplyNamed={faceSelection?faceEditable&&!duplicateInteraction.active&&Boolean(faceSelection.faces.length):undefined}
            canEditLibrary={!locked&&!duplicateInteraction.active&&!cameraPreview&&Boolean(model.saveNamedMaterial&&model.historyContext?.ready)}
            onSaveMaterial={(material,images,apply)=>sceneCanMutate()&&!duplicateInteractionAccess.current.active&&!cameraPreview
              && (!apply||(faceSelection?faceSelection.faces.length:contextSelection.length)>0)
              && Boolean(sceneAccess.current.model.saveNamedMaterial?.(material,images,apply&&!faceSelection?contextSelection:[],apply?faceSelection:undefined))}
            onDeleteMaterial={id=>sceneCanMutate()&&!duplicateInteractionAccess.current.active&&!cameraPreview&&Boolean(sceneAccess.current.model.removeNamedMaterial?.(id))}
            onStyle={style=>scene.change({style})} onShadows={shadows=>scene.change({shadows})}
            onApply={material=>{if(sceneCanMutate()&&!duplicateInteractionAccess.current.active)sceneAccess.current.model.applyObjectMaterial?.(contextSelection,material);}}/>},
          {id:"scene",label:sceneCopy.scene,icon:"lightbulb",content:<div key={projectId}>
            <CadSceneProperties copy={sceneCopy} locale={locale} settings={scene.settings}
              lightingEditor={{lighting,activeId:activeLight?.id??'',canEdit:canEditLighting,objects:linkObjects,selectedObjects:selection,
                select:selectLight,commit:commitLighting,add:addSceneLight,duplicate:duplicateSceneLight,remove:removeSceneLight}}
              canCapture={canSetCamera} preview={cameraPreview} captureFailed={cameraCaptureFailed}
              change={scene.change} onCapture={alignSceneCamera} onPreview={toggleSceneCamera} renderScene={()=>pathTraceSource.current?.()}/>
            <CadCameraPathPanel locale={locale} path={scene.settings.cameraPath} write={cameraPath=>scene.change({cameraPath})}
              capture={()=>sceneCameraSource.current?.()} canCapture={canSetCamera} previewing={cameraPreview}
              playback={cameraPathPlayback} onPreview={()=>setPreviewScope(null)}/>
          </div>},
        ]}/>:<CadBlenderProperties copy={bcopy} active={quantityPaneOpen?'quantity':'drawing'} onChange={tab=>{if(tab==='quantity'){if(!quantityPaneOpen)openSourceQuantities();}else {setQuantitySelection(undefined);onCloseEntityQuantity?.();}}} tabs={[
          {id:'drawing',label:copy.properties,icon:'document',content:<section className="cad-native-property-section"><strong>{drawingName||copy.drawingView}</strong><p>{workflow?.declaredUnit||copy.drawingUnits}</p></section>},
          ...(inSourceDrawing&&(selectedFile&&/\.(dwg|dxf)$/iu.test(selectedFile.name)||quantityFile)?[{
            id:'quantity',label:locale.startsWith('zh')?'量测与算量':'Measurements and quantities',icon:'calculator' as const,
            content:quantityPaneOpen?<CadSourceQuantitiesDialog key={`${projectId}:${quantityFile?.resourceId}:${quantityFile?.fileId}:${quantityFile?.sha256}:${entityQuantity?.handle??''}:${entityQuantity?.rootInsertHandle??''}:${entityQuantity?.initialTable??''}`} projectId={projectId} file={quantityFile} initialHandle={entityQuantity?.handle} rootInsertHandle={entityQuantity?.rootInsertHandle} initialTable={entityQuantity?.initialTable} initialUnitsOpen={entityQuantity?.initialUnitsOpen} inline isOpen onUnitPolicyChange={onSourceUnitPolicyChange} onClose={()=>{setQuantitySelection(undefined);onCloseEntityQuantity?.();}}
      sourceFocusFeedback={sourceFocusFeedback} initialWallFocus={entityQuantity?.wallFocus}
      onLocateEntity={onLocateQuantityEntity?(...request)=>{if(!sourceMode())return;
        onLocateQuantityEntity(...request);
      }:undefined}/>:null,
          }]:[]),
        ]}/>}</aside></> : null}
    </div>
    <CadBlenderSearch controls={isGeneric?{...viewport,captureFocusLease:()=>genericActions.current?.captureFocusLease?.()??null}:viewport} copy={bcopy} actions={actions} />
    <footer className="cad-native-statusbar"><span>{projectName}</span><span>{isGeneric?(genericDocument.originMetres?.some(value=>value!==0)?(locale.startsWith('zh')?'局部坐标 · m':'Local coordinates · m'):'WCS · m'):(mode === "model") ? "WCS · m" : (workflow?.screen === "workspace" ? workflow.declaredUnit : undefined) || copy.drawingUnits}</span>
      {isGeneric?<><span>{genericDocument.entities.length} {locale.startsWith('zh')?'图元':'entities'}</span><span>{genericDocument.layers.length} {locale.startsWith('zh')?'图层':'layers'}</span></>:(mode==='model')?<><span>{componentCount} {copy.components}</span><span>{activeLight?1:selection.length} {viewportCopy.selected}</span></>
        :<span>{drawingStats?locale.startsWith('zh')?`${drawingStats.entities} 原图图元 · ${drawingStats.layers} 图层`:`${drawingStats.entities} source entities · ${drawingStats.layers} layers`
          :drawingBusy?locale.startsWith('zh')?'正在读取原图…':'Reading source drawing…':locale.startsWith('zh')?'原图查看':'Source viewer'}</span>}
      {fileNotice&&fileNoticeState.inline?<span className="cad-native-editor-notice" role="status" title={fileNotice} style={{display:'inline-flex',alignItems:'center',gap:4}}>{fileNotice}<Button small minimal icon="cross" aria-label={locale.startsWith('zh')?'关闭文件提示':'Dismiss file notice'} onClick={()=>setFileNotice('')}/></span>:null}
      <div title={mode==='model'?(transformStatus.hint??bcopy.mouse):dcopy.mouse}>{mode==='model'?(transformStatus.hint??bcopy.mouse):dcopy.mouse}</div></footer>
    <CadDrawingSourceCopyDialog isOpen={sourceCopy.isOpen} busy={sourceCopy.busy} progress={sourceCopy.progress} error={sourceCopy.error} prepared={sourceCopy.prepared} locale={locale} onClose={sourceCopy.close} onPrepare={sourceCopy.prepare} onApply={sourceCopy.apply} currentDrawingHasContent={Boolean(model.parameters?.components.length||genericDocument.entities.length)}/>
    <CadSourceModelDialog locale={locale} isOpen={sourceOpen&&!sourceReadOnly} projectId={projectId} files={files} preferredFileKey={selectedFileKey} model={childModel} copy={copy} onClose={() => setSourceOpen(false)} onCreated={() => { if(!sceneCallbackCurrent())return;setMode("model"); setTreeTab("modelTree"); }} />
    {renameDialog?<CadObjectRenameDialog key={renameDialog.key} session={renameDialog.session} focusLease={renameDialog.focusLease} disabled={locked||isGeneric} copy={editor} onClose={closeRename}/>:null}
    {arrayIntent&&arrayIntent.owner===sceneViewScope&&canEdit&&!sourceReadOnly?<CadModelArrayDialog key={arrayIntent.entry}
      locale={locale} selected={arrayIntent.ids.length} current={componentCount} limit={arrayCapacity} supportsAssembly={model.capabilities?.assemblyModels===true}
      inAssembly={inAssembly} error={model.error} onApply={input=>applyModelArray(arrayIntent,input)} onClose={()=>closeModelArray(arrayIntent)}/>:null}
    <Dialog isOpen={Boolean(deleteIntent)&&!sourceReadOnly} onClose={()=>closeDelete(deleteIntent)} title={editor.deleteTitle} className="cad-native-dialog">
      <DialogBody>{editor.deleteHint}</DialogBody>
      <DialogFooter actions={<>
        <Button text={editor.cancel} onClick={()=>closeDelete(deleteIntent)}/>
        <Button intent="danger" text={editor.delete} onClick={()=>confirmDelete(deleteIntent)}/>
      </>}/>
    </Dialog>
  </section>;
}
import {CadRecipeStepEditor} from './CadRecipeStepEditor';
import {CadStepWorkbench} from './CadStepWorkbench';
