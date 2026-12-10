import type {CadViewportPlaneInput} from './cadViewportPlaneInput';
import type {Cad3dCursorPosition,Cad3dCursorRotation} from '../modeling/cad3dCursor';
import type {CadTransformOrientation} from '../modeling/cadTransformOrientation';
import type {CadViewportDuplicatePreviewRequest} from './cadViewportDuplicatePreview';
import type {CadViewportNavigationPreferences} from './cadViewportNavigationPreferences';
import type {CadViewportOrientation} from './cadViewportOrientation';
import type {MutableRefObject} from 'react';
import type {CadSceneCamera,CadViewportSceneSettings} from './cadViewportSceneSettings';
import type {CadViewportCameraMotion} from './cadViewportCameraMotion';
import type {CadViewportGizmoDrag} from './cadViewportGizmoDrag';
import type { CadObjectTransform, CadTransformRequest } from "../modeling/cadObjectTransform";
import type { CadModelView, CadViewportCommand, CadViewportProjection, CadViewportTool } from "./cadViewportCamera";
import type { CadViewportModel } from "./cadViewportDisplayModel";
import type { CadViewportEditing, CadViewportTransformState } from "./cadViewportTransformInteraction";
import type {CadObjectGroupMember,CadObjectGroupPivotMode} from '../modeling/cadObjectGroupTransform';
import type {CadObjectGroupTransformItem} from '../modeling/cadObjectGroupTransformContracts';
import type {CadViewportHistoryPresentation,CadViewportLocalViewRequest,CadViewportLocalViewEvent,CadViewportAcceptedLocalMembers} from './cadViewportLocalView';
import type {CadPathTraceScene} from '../lighting/cadPathTraceTypes';
import type {CadComponentFace,CadFaceSelection,CadModelFaceMaterials} from '../modeling/cadModelFaceMaterials';

/** Only accepted service geometry enters the viewer. Editing authority stays with the caller. */
export type CadViewportProjectionFrame={readonly matrix:readonly number[];readonly width:number;readonly height:number};
export interface CadModelViewportProps {
  /** Set to false when a caller requires a WebGL viewport. */
  vectorFallback?:boolean;
  planeInput?:CadViewportPlaneInput;
  navigationPreferences?: CadViewportNavigationPreferences;
  historyPresentation?:CadViewportHistoryPresentation;
  acceptedLocalMembers?:readonly CadViewportAcceptedLocalMembers[];
  duplicatePreview?:CadViewportDuplicatePreviewRequest;
  viewRequest?: number;
  appearance?: "light" | "dark";
  sceneSettings?: CadViewportSceneSettings;
  sceneEnvironmentPixels?: import('../lighting/cadEnvironmentImage').CadEnvironmentPixels;
  sceneLightSelection?: import('./CadViewportLightMarkers').CadViewportLightSelection;
  materials?: import('../modeling/cadModelMaterials').CadModelMaterials;
  faceMaterials?: CadModelFaceMaterials;
  faceSelection?: CadFaceSelection;
  onFacePick?: (face:CadComponentFace|undefined,extend:boolean)=>void;
  onFaceSelectionAction?: (action:import('./cadViewportInput').CadViewportSelectionAction)=>void;
  onExitFaceSelection?: ()=>void;
  materialLibrary?: import('../materials/cadMaterialLibrary').CadMaterialLibrary;
  customMaterials?: import('./useCadViewportMaterials').CadViewportMaterials;
  displacement?: import('./useCadViewportDisplacement').CadViewportDisplacement;
  adaptiveDisplacement?: import('./cadDisplacementMesh').CadDisplacementSource;
  onDisplacementView?: (view:import('./cadDisplacementGrid').CadDisplacementView)=>void;
  scenePreviewCamera?: CadSceneCamera;
  sceneCameraMotion?: CadViewportCameraMotion;
  sceneCameraSource?: MutableRefObject<(() => CadSceneCamera | undefined) | null>;
  pathTraceSource?: MutableRefObject<(() => CadPathTraceScene | undefined) | null>;
  navigationGizmoSource?: MutableRefObject<CadViewportGizmoDrag | null>;
  model: CadViewportModel | null;
  /** Stored active Base in the accepted object domain, independent of selectedIds and visibility. */
  selectedId: string;
  onSelect: (id: string) => void;
  view: CadModelView;
  fitRequest: number;
  showGrid: boolean;
  wireframe: boolean;
  /** Mesh feature-edge overlay only; wireframe always keeps these edges visible. */
  showMeshEdges?: boolean;
  label: string;
  /** Ephemeral renderer interaction feedback, scoped to its accepted viewport owner. */
  onTransformStateChange?: (state: CadViewportTransformState | null, viewportOwner: string | undefined, transformContext: string | undefined) => void;
  onCameraDirection?: (direction: [number, number, number]) => void;
  onProjectionFrame?:(frame:CadViewportProjectionFrame,viewportOwner:string|undefined)=>void;
  /** Immutable optical world orientation, including roll, scoped to the viewport owner. */
  onCameraOrientation?: (orientation: CadViewportOrientation, viewportOwner: string | undefined) => void;
  projection?: CadViewportProjection;
  /** Renderer-owned projection and semantic view state, scoped to this viewport. */
  onProjectionChange?:(projection:CadViewportProjection,viewportOwner:string|undefined,designation?:Exclude<CadModelView,'isometric'>|null)=>void;
  tool?: CadViewportTool;
  showAxes?: boolean;
  command?: CadViewportCommand;
  isolatedId?: string;
  viewportOwner?:string;
  localView?:CadViewportLocalViewRequest;
  onLocalViewChange?:(event:CadViewportLocalViewEvent)=>void;
  /** View-only accepted display IDs (meshes, lines and point sets). Native-hidden
   * or unrepresented entities are never admitted; accepted geometry is unchanged. */
  hiddenIds?: readonly string[];
  onVisibilityAction?: (action: "hide-selected" | "hide-unselected" | "show-all") => void;
  canTransform?: boolean;
  objectTransform?: CadObjectTransform;
  /** Accepted native object snapshots, including unselected transform references. */
  transformObjects?:readonly CadObjectGroupMember[];
  transformContext?:string;
  transformPivot?:CadObjectGroupPivotMode;
  /** Ephemeral accepted-viewport world metres; not a source/native coordinate or model entity. */
  cursorPosition?:Cad3dCursorPosition;
  /** Viewer-only XYZ degrees using the native ZYX Euler convention. */
  cursorRotation?:Cad3dCursorRotation;
  /** Explicit viewer-only placement capability; absent on Source/drawing observers. */
  onCursorPositionChange?:(position:Cad3dCursorPosition)=>void|boolean;
  transformOrientation?:CadTransformOrientation;
  onTransformObjectsCommit?:(items:readonly CadObjectGroupTransformItem[])=>void|boolean|Promise<boolean>;
  onTransformCommit?: CadViewportEditing["onCommit"];
  transformRequest?: CadTransformRequest;
  locale?: string;
  /** Global selected Base flags. Native operations project the visible context.
   * An explicit empty array never falls back to selectedId. */
  selectedIds?: readonly string[];
  onSelectionChange?: (ids: string[], activeId: string) => void;
}

export interface CadViewportRuntime {
  captureSceneCamera?: () => CadSceneCamera | undefined;
  capturePathTraceScene?: () => CadPathTraceScene | undefined;
  dragNavigationGizmo?: CadViewportGizmoDrag;
  retryModel?: () => void;
  cancelModel?: () => void;
  update: (props: CadModelViewportProps) => void;
  view: (view: CadModelView) => void;
  fit: () => void;
  projection: (mode: CadViewportProjection) => void;
  command: (command: CadViewportCommand) => void;
  transform: (request: CadTransformRequest) => void;
}

export interface CadViewportRuntimeHandle {
    rendererMode?: "webgl" | "vector";
  runtime: CadViewportRuntime;
  dispose: () => void;
}
