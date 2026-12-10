import type {CadDuplicatePlan} from '../modeling/cadDuplicatePlan';
import type {CadDraftDuplicateCommitResult} from './cadDraftDuplicateContracts';
import type { CadModelComponent } from "../modeling/cadModelingApi";
import type { CadSketchPoint, cadSketchClosure } from "../modeling/cadSketchGeometry";
import type { CadDraftShape } from "../modeling/cadDraftShape";
import type { CadDraftTransformMode } from "./cadDraftTransform";
import type {CadDraftPivotMode} from './cadDraftPivot';
import type {CadDraftHistoryContext} from './cadDraftSelectionHistory';
export type { CadDraftShape } from "../modeling/cadDraftShape";

export type CadDraftTool = "select" | "box-select" | "line" | "polyline" | "rectangle" | "circle" | "move" | "vertex" | "measure";
export type CadDraftSelectionMode='vertex'|'edge';
export type CadDraftSnapAction='cursor-selection'|'cursor-active'|'cursor-origin'|'selection-cursor';
export type CadDraftError = "proportional_radius" | "coordinate_pending" | "subdivision_cuts" | "no_collinear" | "circle_geometry" | "wall_openings" | "bounds" | "vertices" | "mirror_axis" | "bevel_distance" | "bevel_overlap" | "bevel_corner" | "bevel_segments" | "bevel_mode" | "no_edges" | "edge_delete" | "non_contiguous" | "full_ring" | "inward" | "edge" | "intersections" | "area" | "coordinate" | "unsupported" | "readonly" | "native" | null;
export type CadDraftRequest = { sequence: number; kind: "point"; value: string }
  | {sequence:number;kind:'point-preview';value:string}
  | {sequence:number;kind:'drawing-axis';value:'x'|'y'}
  | {sequence:number;kind:'modal-value';value:string}
  | {sequence:number;kind:'focus-object';value:string}
  | {sequence:number;kind:'frame-selected'}
  | { sequence: number; kind: "transform"; mode: CadDraftTransformMode }
  | {sequence:number;kind:'snap';action:CadDraftSnapAction}
  | {sequence:number;kind:'pivot-mode';mode:CadDraftPivotMode}
  | {sequence:number;kind:'selection-mode';mode:CadDraftSelectionMode}
  | { sequence: number; kind: "select-connected-walls" | "inset" | "knife" | "slide" | "finish" | "close" | "cancel" | "fit" | "delete" | "extrude" | "bevel" | "mirror" | "close-walls" | "undo-point" | "redo-point" | "measure-clear" | "select-all" | "select-none" | "select-invert" | "select-grow" | "select-shrink" | "duplicate" | "duplicate-abort" };
export type CadDraftStatus = {
  circleMode?:import('./cadDraftCircleConstruction').CadDraftCircleMode;
  canDuplicate?:boolean;
  duplicating?:{count:number};
  pointer: CadSketchPoint | null;
  origin: CadSketchPoint | null;
  draftPoints: readonly CadSketchPoint[];
  drawingAxis?:'x'|'y'|null;
  draftClosure?:ReturnType<typeof cadSketchClosure>;
  canRedoPoint?: boolean;
  coordinatePending?: boolean;
  snapKind: "normal" | "parallel" | "vertex" | "midpoint" | "intersection" | "center" | "quadrant" | "edge" | "grid" | "ortho" | "perpendicular" | "tangent" | null;
  measureCount?:number;
  measureValue?:{distanceM:number;angleDegrees:number|null};
  measureEndpoints?: readonly [CadSketchPoint,CadSketchPoint];
  pending: boolean;
  busy?: boolean;
  canFinish: boolean;
  canClose: boolean;
  canCloseWalls?:boolean;
  error: CadDraftError;
  unsupportedCount: number;
  canRotateScale?:boolean;
  canFrameSelected?:boolean;
  canSelectConnectedWalls?:boolean;
  pivotMode?:CadDraftPivotMode;
  resolvedPivot?:CadSketchPoint;
  cursor?:CadSketchPoint;
  canPlaceCursor?:boolean;
  canSnapCursorToSelection?:boolean;
  canSnapCursorToActive?:boolean;
  canSnapSelectionToCursor?:boolean;
  canTransform?: boolean;
  canExtrude?:boolean;
  canMirror?:boolean;
  mirroring?:{axis:'x'|'y'|null;pivot:[number,number]};
  canInset?:boolean;
  insetting?:{value:string;distance:number};
  canKnife?:boolean;
  knife?:{points:number;regions:number};
  canSlide?:boolean;
  sliding?:import('./cadDraftVertexSlide').CadDraftSlideOptions & {amount:number};
  canBevel?:boolean;
  beveling?:{value:string;distance?:number;segments:number};
  extruding?:{axis:'x'|'y'|null;value:string};
  transformBlockedReason?:CadDraftError;
  vertexEditing?: boolean;
  vertexSelectionCount?:number;
  selectionMode?:CadDraftSelectionMode;
  edgeSelectionCount?:number;
  transform?: { mode: CadDraftTransformMode; axis: "x" | "y" | null; value: string; pivot?:'geometry-centres-mean' };
};
export type CadDraftCanvasProps = {
  regionUnionPreview?:import('./cadDraftRegionUnion').CadDraftRegionUnion;
  automaticDimensionStart?:number;
  arrayPreview?:readonly import('../modeling/cadModelingContracts').CadModelComponent[];
  linkedTargets?:{notes:ReadonlyMap<import('./cadDraftAnnotations').CadDraftAnnotation,string>;dimensions:ReadonlyMap<import('./cadDraftDxfDimensions').CadDraftAlignedDimension,string>;measurements?:ReadonlyMap<import('./cadDraftDxfDimensions').CadDraftAlignedDimension,import('./cadDraftObjectAnnotations').CadDraftMeasurementTarget>};
  onMeasuredDimensionSelect?:(target:import('./cadDraftObjectAnnotations').CadDraftMeasurementTarget)=>void;
  knifePick?:import('./useCadDraftKnife').CadDraftKnifeCanvas;
  onKnifeBegin?:()=>void;
  bisectPick?:import('./useCadDraftBisect').CadDraftBisectCanvas;
  circleMode?:import('./cadDraftCircleConstruction').CadDraftCircleMode;
  clearFloorPreview?:import('./cadDraftClearFloor').CadDraftClearFloor;
  clearFloorSelection?:import('./CadDraftClearFloorOverlay').CadDraftClearFloorSelection;
  boundaryPick?:import('./useCadDraftBoundaryPicker').CadDraftBoundaryPick;
  propertyPreview?:import('./useCadDraftPropertyPreview').CadDraftPropertyPreview;
  wallThickness?:number;
  annotations?:readonly import('./cadDraftAnnotations').CadDraftAnnotation[];
  dimensions?:readonly import('./cadDraftDxfDimensions').CadDraftAlignedDimension[];
  /** Full scene for duplicate identity, ID allocation and component budget.
   * `components` may contain only the visible/pickable objects. */
  duplicateContext?:{projectId:string;names:Readonly<Record<string,string>>;sourceBound:boolean;sceneComponents?:readonly CadModelComponent[]};
  onDuplicateCommit?:(plan:CadDuplicatePlan,delta:CadSketchPoint,publishGuard:()=>boolean)=>Promise<CadDraftDuplicateCommitResult>;
  activeId?:string;
  pivotMode?:CadDraftPivotMode;
  cursor?:CadSketchPoint;
  onCursorChange?:(point:CadSketchPoint)=>void;
  onPivotModeChange?:(mode:CadDraftPivotMode)=>void;
  historyContext?:CadDraftHistoryContext;
  components: readonly CadModelComponent[];
  selectedIds: readonly string[];
  tool: CadDraftTool;
  gridStep: number;
  snapEnabled: boolean;
  snapKinds?:readonly import('./cadDraftSnapKinds').CadDraftSnapKind[];
  orthogonal: boolean;
  canEdit: boolean;
  busy?: boolean;
  canTransform?: boolean;
  request?: CadDraftRequest;
  onSelect: (ids: string[], activeId: string) => void;
  onDrawingNumericStart?:(initial:string)=>boolean;
  onCreate: (shape: CadDraftShape) => void | Promise<unknown>;
  onUpdate: (component: CadModelComponent) => void | Promise<unknown>;
  onTransformCommit?: (updates: CadModelComponent[], operationLabel?:string) => void | Promise<unknown>;
  onDelete?: (ids: string[]) => void;
  onStatus?: (status: CadDraftStatus) => void;
  locale?: string;
};
