import {cadIsViewportTransformTool} from './cadViewportTransformTools';
import {useCadDraftActivation} from '../modeling/useCadDraftActivation';
import type {CadViewportNavigationKind} from './cadViewportCamera';
import {useCad3dCursorState} from './useCad3dCursorState';
import type {CadTransformOrientation} from '../modeling/cadTransformOrientation';
import {useCadOwnedSearchState} from './useCadOwnedSearchState';
import {useCadViewportFocusTarget} from './useCadViewportFocusTarget';
import {useCallback,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type KeyboardEvent,type SetStateAction} from "react";
import type {CadModelView,CadViewportProjection,CadViewportTool} from "./CadModelViewport";
import type {CadTransformKind,CadTransformRequest} from "../modeling/cadObjectTransform";
import type {CadObjectGroupPivotMode} from '../modeling/cadObjectGroupTransform';
import {useCadLocalViewState,type CadLocalViewOptions} from './useCadLocalViewState';
import {useCadViewportCommandState} from './useCadViewportCommandState';
import {useCadViewportNavigationPreferences} from './useCadViewportNavigationPreferences';
import {cadNormalizeViewportOrientation,cadViewportOrientationBasis,type CadViewportOrientation} from './cadViewportOrientation';

export const CAD_STANDARD_DIRECTIONS:Record<CadModelView,[number,number,number]>={isometric:[1,-1.35,.95],top:[0,0,1],front:[0,-1,0],right:[1,0,0],back:[0,1,0],left:[-1,0,0],bottom:[0,0,-1]};
export function cadViewFromDirection(direction:readonly[number,number,number]):CadModelView|undefined {
  const length=Math.hypot(...direction);if(!Number.isFinite(length)||length<1e-9)return undefined;
  return (Object.keys(CAD_STANDARD_DIRECTIONS) as CadModelView[]).find(view=>{
    const expected=CAD_STANDARD_DIRECTIONS[view],norm=Math.hypot(...expected);
    return direction.reduce((sum,value,index)=>sum+value*expected[index],0)/(length*norm)>.99999;
  });
}
type Appearance="light"|"dark";
export interface CadViewportVisibilityActions {
 hideSelected:()=>boolean;
 hideUnselected:()=>boolean;
 showAll:()=>boolean;
 canHideSelected:boolean;
 canHideUnselected:boolean;
 canShowAll:boolean;
 hiddenCount?:number;
}
export interface CadViewportControlsOptions extends CadLocalViewOptions {visibilityActions?:CadViewportVisibilityActions;selectionEnabled?:boolean;transformControls?:boolean;transformToolsEnabled?:boolean;focusOwnerKey?:string}
let cadAppearance:Appearance="light";
const appearanceListeners=new Set<()=>void>();
const subscribeAppearance=(listener:()=>void)=>{appearanceListeners.add(listener);return()=>{appearanceListeners.delete(listener);};};
const setAppearance=(next:SetStateAction<Appearance>)=>{
  const value=typeof next==="function"?next(cadAppearance):next;
  if(value===cadAppearance)return;cadAppearance=value;appearanceListeners.forEach(listener=>listener());
};

/** Viewer-only state. No modeling, file or authorization operations are performed here. */
export function useCadViewportControls(selectedId:string,_onSelect:(id:string)=>void,hasModel:boolean,options:CadViewportControlsOptions={}){
  const {navigationPreferences,setNavigationPreferences}=useCadViewportNavigationPreferences();
  const [view,setView]=useState<CadModelView>("isometric"),[projection,setProjection]=useState<CadViewportProjection>("perspective");
  const appearance=useSyncExternalStore(subscribeAppearance,()=>cadAppearance,()=>"light" as Appearance);
  const [rawTool,setRawTool]=useState<CadViewportTool>("select"),[showGrid,setShowGrid]=useState(true),[showAxes,setShowAxes]=useState(true),[wireframe,setWireframe]=useState(false);
  const [showMeshEdges,setShowMeshEdges]=useState(true);
  const [fitRequest]=useState(0),[viewRequest,setViewRequest]=useState(0);
  const local=useCadLocalViewState(selectedId,hasModel,options,setProjection);
  const cursorActive=options.active!==false&&options.transformControls===true;
  const cursor=useCad3dCursorState(options.ownerKey??local.viewportOwner,cursorActive);
  const transformToolsActive=cursorActive&&options.transformToolsEnabled!==false;
  const transformToolOwner=useMemo(()=>({}),[options.ownerKey??local.viewportOwner,transformToolsActive]);
  const {token:toolToken,isCurrent:isToolCurrent}=useCadDraftActivation(transformToolOwner);
  const unavailableTool=rawTool==='cursor'&&!cursorActive||cadIsViewportTransformTool(rawTool)&&!transformToolsActive;
  const tool:CadViewportTool=unavailableTool?'select':rawTool;
  useLayoutEffect(()=>{
    if(!cursorActive||!transformToolsActive)setRawTool(previous=>
      previous==='cursor'&&!cursorActive||cadIsViewportTransformTool(previous)&&!transformToolsActive?'select':previous);
  },[cursorActive,transformToolsActive]);
  const setTool=useCallback((update:SetStateAction<CadViewportTool>)=>{
    setRawTool(previous=>{
      const next=typeof update==='function'?update(previous):update;
      if(next==='cursor'&&!cursor.isCursorCurrent())return previous;
      if(cadIsViewportTransformTool(next)&&(!transformToolsActive||!isToolCurrent(toolToken)))return previous;
      return next;
    });
  },[cursor.isCursorCurrent,transformToolsActive,isToolCurrent,toolToken]);
  const focus=useCadViewportFocusTarget(options.focusOwnerKey??local.viewportOwner,options.active!==false);
  const [viewDesignation,setViewDesignation]=useState<Exclude<CadModelView,'isometric'>|null>();
  useLayoutEffect(()=>setViewDesignation(undefined),[local.viewportOwner,options.active]);
  const onProjectionChange=useCallback((next:CadViewportProjection,viewportOwner:string|undefined,designation?:Exclude<CadModelView,'isometric'>|null)=>{
    if(options.active===false||viewportOwner!==local.viewportOwner||!focus.isFocusOwnerCurrent()
      ||next!=='perspective'&&next!=='orthographic'
      ||designation!==undefined&&designation!==null&&!['top','front','right','back','left','bottom'].includes(designation))return;
    setProjection(next);
    if(designation!==undefined)setViewDesignation(designation);
  },[options.active,local.viewportOwner,focus.isFocusOwnerCurrent]);
  const {searchOpen,setSearchOpen}=useCadOwnedSearchState(focus.isFocusOwnerCurrent);
  const navigation=useCadViewportCommandState(local.viewportOwner,options.active!==false,cursorActive),command=navigation.command;
  const isolatedId=local.localView?.ids.length===1?local.localView.ids[0]:undefined;
  const requestEnabled=hasModel&&options.active!==false&&options.transformControls!==false&&options.transformToolsEnabled!==false;
  const requestOwner=useMemo(()=>({}),[transformToolOwner,options.transformControls,options.transformToolsEnabled,focus.isFocusOwnerCurrent,hasModel]);
  const {token:requestToken,isCurrent:isRequestCurrent}=useCadDraftActivation(requestOwner);
  const [transformRequestState,setTransformRequestState]=useState<{owner:object;token:object;value:CadTransformRequest}>();
  const transformRequest=requestEnabled&&transformRequestState?.owner===requestOwner&&transformRequestState.token===requestToken
    ?transformRequestState.value:undefined;
  const isTransformMenuOwnerCurrent=useCallback(()=>cursorActive&&focus.isFocusOwnerCurrent(),[cursorActive,focus.isFocusOwnerCurrent]);
  const {searchOpen:snapOpen,setSearchOpen:setSnapOpen}=useCadOwnedSearchState(isTransformMenuOwnerCurrent);
  const isPivotOwnerCurrent=useCallback(
    () => options.active !== false && options.transformControls !== false && focus.isFocusOwnerCurrent(),
    [options.active, options.transformControls, focus.isFocusOwnerCurrent],
  );
  const {searchOpen:pivotOpen,setSearchOpen:setPivotOpen}=useCadOwnedSearchState(isPivotOwnerCurrent);
  const isShadingOwnerCurrent=useCallback(
    () => options.active !== false && focus.isFocusOwnerCurrent(),
    [options.active, focus.isFocusOwnerCurrent],
  );
  const {searchOpen:shadingOpen,setSearchOpen:setShadingOpen}=useCadOwnedSearchState(isShadingOwnerCurrent);
  const {searchOpen:orientationOpen,setSearchOpen:setOrientationOpen}=useCadOwnedSearchState(focus.isFocusOwnerCurrent);
  const [rawTransformOrientation,setRawTransformOrientation]=useState<CadTransformOrientation>('global');
  const transformOrientation=rawTransformOrientation==='cursor'&&!cursorActive?'global':rawTransformOrientation;
  useLayoutEffect(()=>{
    if(!cursorActive)setRawTransformOrientation(previous=>previous==='cursor'?'global':previous);
  },[cursorActive]);
  const setTransformOrientation=useCallback((update:SetStateAction<CadTransformOrientation>)=>{
    setRawTransformOrientation(previous=>{
      const next=typeof update==='function'?update(previous):update;
      return next==='cursor'&&!cursor.isCursorCurrent()?previous:next;
    });
  },[cursor.isCursorCurrent]);
  const [transformPivot,setTransformPivot]=useState<CadObjectGroupPivotMode>('median');
  const beginTransform=useCallback((kind:CadTransformKind, rotationMode?:CadTransformRequest['rotationMode'])=>{
    if(rotationMode!==undefined&&(rotationMode!=='trackball'||kind!=='rotate'))return;
    if(!requestEnabled||!isRequestCurrent(requestToken)||!focus.isFocusOwnerCurrent())return;
    setTransformRequestState(previous=>{
      if(!requestEnabled||!isRequestCurrent(requestToken)||!focus.isFocusOwnerCurrent())return previous;
      return {owner:requestOwner,token:requestToken,value:{sequence:(previous?.value.sequence??0)+1,kind,...(rotationMode?{rotationMode}:{})}};
    });
  },[requestEnabled,isRequestCurrent,requestToken,requestOwner,focus.isFocusOwnerCurrent]);
  const cameraScope = useMemo(() => ({}), [local.viewportOwner, options.active, focus.isFocusOwnerCurrent]);
  const committedCameraScope = useRef<object>();
  useLayoutEffect(() => {
    committedCameraScope.current = cameraScope;
    return () => {if (committedCameraScope.current === cameraScope) committedCameraScope.current = undefined;};
  }, [cameraScope]);
  const ownsCameraScope = useCallback(() => options.active !== false
    && committedCameraScope.current === cameraScope && focus.isFocusOwnerCurrent(),
  [cameraScope, options.active, focus.isFocusOwnerCurrent]);
  const [orientationState, setOrientationState] = useState<{owner: object; value: CadViewportOrientation}>();
  const [directionState, setDirectionState] = useState<{owner: object; value: readonly [number, number, number]}>();
  const onCameraOrientation = useCallback((value: readonly [number, number, number, number], viewportOwner: string | undefined): void => {
    if (viewportOwner !== local.viewportOwner || !ownsCameraScope()) return;
    const normalized = cadNormalizeViewportOrientation(value);
    if (!normalized) return;
    const snapshot = Object.freeze(normalized);
    setOrientationState(previous => {
      if (!ownsCameraScope()) return previous;
      return previous?.owner === cameraScope && previous.value.every((component, index) => component === snapshot[index])
        ? previous : {owner: cameraScope, value: snapshot};
    });
  }, [local.viewportOwner, ownsCameraScope, cameraScope]);
  const setCameraDirection = useCallback((update: SetStateAction<[number, number, number]>): void => {
    if (!ownsCameraScope()) return;
    setDirectionState(previous => {
      if (!ownsCameraScope()) return previous;
      const before: [number, number, number] = previous?.owner === cameraScope
        ? [...previous.value] : [...CAD_STANDARD_DIRECTIONS.isometric];
      const value = typeof update === 'function' ? update(before) : update;
      if (!Array.isArray(value) || value.length !== 3 || ![value[0], value[1], value[2]].every(Number.isFinite)
        || !Number.isFinite(Math.hypot(...value)) || Math.hypot(...value) === 0) return previous;
      return {owner: cameraScope, value: [value[0], value[1], value[2]]};
    });
  }, [cameraScope, ownsCameraScope]);
  const cameraOrientation = options.active !== false && orientationState?.owner === cameraScope ? orientationState.value : undefined;
  const basis = cameraOrientation ? cadViewportOrientationBasis(cameraOrientation) : null;
  const cameraDirection: [number, number, number] = basis ? [...basis.backward]
    : options.active !== false && directionState?.owner === cameraScope ? [...directionState.value] : [...CAD_STANDARD_DIRECTIONS.isometric];
  const activeView=cadViewFromDirection(cameraDirection);
  const [showToolbar,setShowToolbar]=useState(true),[showProperties,setShowProperties]=useState(()=>typeof window==="undefined"||window.innerWidth>=1100);
  const selectionEnabled=options.selectionEnabled===true&&options.active!==false;
  const canSelect=hasModel&&selectionEnabled;
  const toggleWireframe=()=>{setWireframe(value=>!value);setShadingOpen(false);};
  const available=useMemo(()=>options.availableIds?new Set(options.availableIds):undefined,[options.availableIds]);
  const localIds=useMemo(()=>local.localView?new Set(local.localView.ids):undefined,[local.localView?.ids]);
  const hasSelection=(options.selectedIds??(selectedId?[selectedId]:[])).some(id=>
    (!available||available.has(id))&&(!localIds||localIds.has(id)));
  const send=(kind:CadViewportNavigationKind,useCursorInit=false)=>{
    if(['select-all','deselect-all','invert-selection'].includes(kind)&&!canSelect)return;
    // Camera navigation is valid against the empty workbench grid; geometry framing is not.
    if((kind==="fit"||kind==='box-select')&&!hasModel||kind==="frame-selected"&&(!hasModel||!hasSelection))return;
    navigation.send(kind,useCursorInit);
  };
  const centerViewToCursor=()=>{
    if(!cursor.isCursorCurrent())return false;
    const point:[number,number,number]=[...cursor.cursorPosition];
    if(!cursor.isCursorCurrent())return false;
    const sent=navigation.centerCursor(point);
    return cursor.isCursorCurrent()&&sent;
  };
  const centerCursorAndFrameAll=()=>{
    if(!cursor.isCursorCurrent())return false;
    cursor.setCursorPosition([0,0,0]);
    if(!cursor.isCursorCurrent())return false;
    const sent=navigation.cursorFit();
    return cursor.isCursorCurrent()&&sent;
  };
  const changeView=(next:CadModelView)=>{
    setView(next);
    setViewRequest(previous=>previous+1);
    if(navigationPreferences.autoPerspective)setProjection(next==="isometric"?"perspective":"orthographic");
  };
  const toggleProjection=()=>setProjection(previous=>previous==="perspective"?"orthographic":"perspective");
  const toggleIsolation=local.toggleIsolation;
  function onStageKeyDown(event:KeyboardEvent<HTMLElement>){
    if(event.defaultPrevented)return;
    const target=event.target as HTMLElement;
    if(target!==event.currentTarget&&target.tagName!=="CANVAS"&&target.dataset.cadDrawingNavigation!=="blender")return;
    if(event.nativeEvent.isComposing)return;
    // Canvas capture owns these first; this fallback serves stage/grid focus.
    if(selectionEnabled&&!event.metaKey&&!event.shiftKey&&
      (event.code==='KeyA'&&!event.ctrlKey||event.code==='KeyI'&&event.ctrlKey&&!event.altKey)){
      if(!event.repeat)send(event.code==='KeyI'?'invert-selection':event.altKey?'deselect-all':'select-all');
      event.preventDefault();return;
    }
    // Canvas Input consumes its own H first. The stage fallback serves keyboard
    // focus on the viewer background without installing a second global handler.
    if(event.code==='KeyH'&&options.visibilityActions&&hasModel&&!event.ctrlKey&&!event.metaKey&&!(event.altKey&&event.shiftKey)){
      if(!event.repeat){if(event.altKey)options.visibilityActions.showAll();else if(event.shiftKey)options.visibilityActions.hideUnselected();else options.visibilityActions.hideSelected();}
      event.preventDefault();return;
    }
    if(event.code==='KeyC'&&event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&cursorActive){
      if(!event.repeat)centerCursorAndFrameAll();event.preventDefault();return;
    }
    if(event.code==='KeyS'&&event.shiftKey&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&options.active!==false&&options.transformControls===true){
      if(!event.repeat)setSnapOpen(true);event.preventDefault();return;
    }
    if (event.code === 'Period' && !event.altKey && !event.ctrlKey
      && !event.metaKey && !event.shiftKey && cursorActive) {
      if (!event.repeat) setPivotOpen(true);
      event.preventDefault();
      return;
    }
    if(event.code==='Comma'&&!event.altKey&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&options.active!==false&&options.transformControls===true){
      if(!event.repeat)setOrientationOpen(true);event.preventDefault();return;
    }
    if(event.altKey||event.metaKey)return;
    // Repeated navigation is continuous; these operations are one-shot toggles.
    if(event.repeat&&!event.ctrlKey&&["Numpad5","Numpad9","KeyZ","NumpadDivide","Slash","KeyT","KeyN"].includes(event.code)){event.preventDefault();return;}
    const views:Record<string,CadModelView>={Numpad1:event.ctrlKey?"back":"front",Numpad3:event.ctrlKey?"left":"right",Numpad7:event.ctrlKey?"bottom":"top"};
    const step:Record<string,CadViewportNavigationKind>=event.ctrlKey?{Numpad2:"pan-down",Numpad4:"pan-left",Numpad6:"pan-right",Numpad8:"pan-up"}:{Numpad2:"orbit-down",Numpad4:"orbit-left",Numpad6:"orbit-right",Numpad8:"orbit-up"};
    if(views[event.code])changeView(views[event.code]);
    else if(step[event.code])send(step[event.code]);
    else if(event.ctrlKey)return;
    else if(event.code==="Numpad5")toggleProjection();
    else if(event.code==="Numpad9")send("opposite");
    else if(event.code==="NumpadAdd")send("zoom-in",true);
    else if(event.code==="NumpadSubtract")send("zoom-out",true);
    else if(event.code==="Home")send("fit");
    else if(event.code==="NumpadDecimal")send("frame-selected");
    else if(event.code==="KeyZ"){if(event.shiftKey)toggleWireframe();else setShadingOpen(value=>!value);}
    else if(event.code==="NumpadDivide"||event.code==="Slash")toggleIsolation();
    else if(event.code==="KeyT")setShowToolbar(value=>!value);
    else if(event.code==="KeyN")setShowProperties(value=>!value);
    else if(event.code==="F3")setSearchOpen(true);
    else if(event.key==="Escape"){setPivotOpen(false);setShadingOpen(false);setSearchOpen(false);setOrientationOpen(false);setSnapOpen(false);}
    else return;
    event.preventDefault();
  }
  return {navigationPreferences,setNavigationPreferences,...cursor,cursorEnabled:cursorActive,transformToolsEnabled:transformToolsActive,centerViewToCursor,centerCursorAndFrameAll,snapOpen,setSnapOpen,...focus,hasModel,selectionEnabled,canSelect,toggleWireframe,visibilityActions:options.visibilityActions,canFrame:hasModel&&hasSelection,showToolbar,setShowToolbar,showProperties,setShowProperties,searchOpen,setSearchOpen,shadingOpen,setShadingOpen,view,activeView,viewDesignation,cameraOrientation,onCameraOrientation,cameraDirection,setCameraDirection,changeView,appearance,setAppearance,projection,setProjection,onProjectionChange,toggleProjection,tool,setTool,showGrid,setShowGrid,showAxes,setShowAxes,wireframe,setWireframe,showMeshEdges,setShowMeshEdges,
    fitRequest,viewRequest,command,send,isolatedId,...local,onStageKeyDown,transformRequest,beginTransform,transformPivot,setTransformPivot,pivotOpen,setPivotOpen,transformOrientation,setTransformOrientation,orientationOpen,setOrientationOpen};
}
export type CadViewportControls=ReturnType<typeof useCadViewportControls>;
