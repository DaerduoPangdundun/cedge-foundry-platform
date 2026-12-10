import type { I18nApi } from "../../../i18n";
import type { Dispatch, SetStateAction } from "react";
import type {
  DataConnectionSyncRunExecutionScope,
  DataConnectionRegistryResponse,
  SectionId,
  Selection
} from "../../../shared/types";
import type { PipelineBuilderAppViewProps } from "../view/PipelineBuilderAppView";
import type {
  JoinTransform,
  UnionTransform,
  PipelineCheckpointStrategy,
  PipelineColorGroupDefinition,
  PipelineCustomTransformDraftRequest,
  PipelineNodeViewColor,
  PipelineNodeViewState,
  PipelineMappingBlueprintDraft,
  PipelineSamplingStrategy,
  PipelineSyncReadMode
} from "../core/pipelineTypes";
import type { PipelineTransformEditorInitialKind } from "./usePipelineTransformController";
import type { PipelineVersionControlController } from "./usePipelineVersionControlController";
import type { PipelineWorkspaceViewState } from "../workspace/pipelineWorkspaceViewModel";
import type { ScopedPipelineUrl } from "../clients/pipelineApiClient";
import type { PipelinePreviewBehavior } from "../preview/pipelinePreviewPreference";
import type {
  PipelineBuildScheduleMutationRequest,
  PipelineBuildScheduleRecord,
  PipelineBuildSettings,
  PipelineCustomFunctionDefinition,
  PipelineDatasetOutputSettings,
  PipelineGeotemporalSeriesSyncOutputDefinition,
  PipelineOntologyLinkOutputDefinition,
  PipelineOutputRuntimeCapabilities,
  PipelineTimeSeriesSyncOutputDefinition,
  PipelineParameterDefinition
} from "#shared/pipeline";

export type PipelineBuilderRuntimeViewModelArgs = {
  acknowledgeResourceMetadataUpdate: PipelineBuilderAppViewProps["projectBarProps"]["onResourceMetadataSaved"];
  activeProjectId: string;
  activeResourceId: string;
  actionMenuOpen: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["actionMenuOpen"];
  appendTargetName: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["appendTargetName"];
  activeNode: PipelineBuilderAppViewProps["outputsPanelProps"]["activeNode"];
  activeNodeId: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["activeNodeId"];
  activeNodePreviewUnavailable: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["activeNodePreviewUnavailable"];
  activeOutputNode: PipelineBuilderAppViewProps["outputsPanelProps"]["activeOutputNode"];
  activeOverlayStyles: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["activeOverlayStyles"];
  activeSyncId: string | null;
  analyzeLocalOutputInContour: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["analyzeLocalOutputInContour"];
  applyPipelineDataSelection: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["dataPickerProps"]>["onApply"];
  applyEventReplaySourceLifecycle: PipelineBuilderAppViewProps["outputsPanelProps"]["onApplyEventReplayLifecycle"];
  appliedJoinConfigId: string | null;
  applyJoinConfig: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["joinEditorProps"]>["onApply"];
  applyModelBatchInferenceEditor: (nodeId: string) => void;
  buildNotice: PipelineBuilderAppViewProps["overlaysProps"]["notificationProps"]["buildNotice"];
  buildSettings: PipelineBuildSettings;
  beginJoinDraftFromNode: (node: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["contextMenuProps"]>["node"] | null) => boolean;
  canRedo: boolean;
  canUndo: boolean;
  cancelJoinConfig: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["joinEditorProps"]>["onCancel"];
  cancelNodeRename: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["renameDialogProps"]>["onCancel"];
  canvasRef: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["canvasRef"];
  canvasSearchOpen: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["canvasSearchOpen"];
  centerNode: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["centerNode"];
  clearJoinState: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["clearJoinState"];
  closeModelPicker: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["closeModelPicker"];
  closePipelineDataPicker: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["dataPickerProps"]>["onClose"];
  closeNodeContextMenu: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["contextMenuProps"]>["onClose"];
  closePipelineUploadDialog: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["onClose"];
  commitLocalTransform: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["transformEditorProps"]>["onCommit"];
  consumeSuppressedNodeClick: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["consumeSuppressedNodeClick"];
  contextMenuNode: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["contextMenuProps"]>["node"] | null;
  canCopyGraphNode: (node: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["contextMenuProps"]>["node"] | null) => boolean;
  canDuplicateGraphNode: (node: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["contextMenuProps"]>["node"] | null) => boolean;
  canPasteGraphNode: () => boolean;
  copyGraphNode: (node: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["contextMenuProps"]>["node"]) => void;
  copyNodeRid: (node: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["contextMenuProps"]>["node"]) => void;
  customTransformDraftRequest: PipelineCustomTransformDraftRequest;
  createDatasetOutputFromMenu: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["createDatasetOutputFromMenu"];
  createMediaSetOutputFromMenu: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["createMediaSetOutputFromMenu"];
  createVirtualTableOutputFromMenu: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["createVirtualTableOutputFromMenu"];
  createObjectTypeOutputFromMenu: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["createObjectTypeOutputFromMenu"];
  createLinkTypeOutputFromMenu: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["createLinkTypeOutputFromMenu"];
  createTimeSeriesSyncOutputFromMenu: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["createTimeSeriesSyncOutputFromMenu"];
  createGeotemporalSeriesSyncOutputFromMenu: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["createGeotemporalSeriesSyncOutputFromMenu"];
  createPipelineFromWelcome: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["onCreatePipeline"];
  dataConnection: DataConnectionRegistryResponse;
  dataConnectionLoading: boolean;
  dataConnectionInputs: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["dataPickerProps"]>["bindings"];
  datasetOutputSettings?: Record<string, PipelineDatasetOutputSettings>;
  dataPickerOpen: boolean;
  deployPanelLoading: PipelineBuilderAppViewProps["outputsPanelProps"]["deployLoading"];
  deployPanelSession: PipelineBuilderAppViewProps["outputsPanelProps"]["deployPanelSession"];
  deployPipeline: PipelineBuilderAppViewProps["outputsPanelProps"]["onDeploy"];
  deployStarting: PipelineBuilderAppViewProps["projectBarProps"]["deployStarting"];
  exportPipeline: PipelineBuilderAppViewProps["projectBarProps"]["onExportPipeline"];
  deploymentArtifacts: PipelineBuilderAppViewProps["outputsPanelProps"]["deploymentArtifacts"];
  deploymentError: PipelineBuilderAppViewProps["outputsPanelProps"]["deploymentError"];
  deploymentRun: PipelineBuilderAppViewProps["outputsPanelProps"]["deploymentRun"];
  deploymentRunningStage: PipelineBuilderAppViewProps["outputsPanelProps"]["deploymentRunningStage"];
  deploymentScope: PipelineBuilderAppViewProps["outputsPanelProps"]["deploymentScope"];
  displayNodes: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["displayNodes"];
  duplicateGraphNode: (node: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["contextMenuProps"]>["node"]) => void;
  extendTransformBoardSelection: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["extendTransformBoardSelection"];
  draggingNodeId: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["draggingNodeId"];
  finishCanvasPan: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["finishCanvasPan"];
  finishNodeDrag: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["finishNodeDrag"];
  fitGraphToView: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["fitGraphToView"];
  graphEdges: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["graphEdges"];
  graphNodes: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["displayNodes"];
  handleCanvasPointerDown: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["handleCanvasPointerDown"];
  handleCanvasPointerMove: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["handleCanvasPointerMove"];
  handleCanvasWheel: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["handleCanvasWheel"];
  handleNodeClick: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["handleNodeClick"];
  handleNodePointerDown: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["handleNodePointerDown"];
  handleNodePointerMove: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["handleNodePointerMove"];
  handleNodeRenameSubmit: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["renameDialogProps"]>["onSubmit"];
  handlePipelineUploadDragEnter: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["onDragEnter"];
  handlePipelineUploadDragLeave: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["onDragLeave"];
  handlePipelineUploadDragOver: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["onDragOver"];
  handlePipelineUploadDrop: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["onDrop"];
  handlePipelineUploadInputChange: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["onFileInputChange"];
  handlePipelineUploadSubmit: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["onSubmit"];
  handleToolAction: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["handleToolAction"];
  i18n: I18nApi;
  joinConfig: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["joinConfig"];
  joinConfigLeftNode: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["joinEditorProps"]>["leftNode"] | null;
  joinConfigRightNode: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["joinEditorProps"]>["rightNode"] | null;
  joinDraft: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["joinDraft"];
  joinEditorPreview: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["joinEditorProps"]>["preview"];
  joinLeftNode: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["joinLeftNode"];
  joinRightNode: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["joinRightNode"];
  joinTransforms: JoinTransform[];
  unionTransforms: UnionTransform[];
  localDeploymentStatus: PipelineBuilderAppViewProps["projectBarProps"]["localDeploymentStatus"];
  localOutputs: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["localOutputs"];
  ontologyLinkOutputs: PipelineOntologyLinkOutputDefinition[];
  timeSeriesSyncOutputs: PipelineTimeSeriesSyncOutputDefinition[];
  geotemporalSeriesSyncOutputs: PipelineGeotemporalSeriesSyncOutputDefinition[];
  localTransforms: PipelineBuilderAppViewProps["outputsPanelProps"]["localTransforms"];
  parameters: PipelineParameterDefinition[];
  customFunctions: PipelineCustomFunctionDefinition[];
  mappingBlueprints: PipelineMappingBlueprintDraft[];
  existingSourceIds: string[];
  importPipelineMappingBlueprint: (draft: PipelineMappingBlueprintDraft) => void;
  materializePipelineMappingBlueprint: (draftId: string) => Promise<void>;
  localQuery: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["localQuery"];
  modelPickerOpen: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["modelPickerOpen"];
  nodeBounds: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["nodeBounds"];
  nodeContextMenu: { x: number; y: number } | null;
  nodeDisplayLabels: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["nodeDisplayLabels"];
  nodeRefs: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["nodeRefs"];
  nodeRename: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["renameDialogProps"]>["state"] | null;
  nodeViewStates: Record<string, PipelineNodeViewState>;
  nodeFolders: NonNullable<PipelineWorkspaceViewState["nodeFolders"]>;
  colorGroups: NonNullable<PipelineWorkspaceViewState["colorGroups"]>;
  collapsedColorGroups: NonNullable<PipelineWorkspaceViewState["collapsedColorGroups"]>;
  notice: PipelineBuilderAppViewProps["overlaysProps"]["notificationProps"]["notice"];
  onNavigate: (section: SectionId) => void;
  onOpenWorkflowLineage?: (objectTypeId: string) => void;
  onSelect: (selection: Selection) => void;
  openContextMenuNode: (node: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["contextMenuProps"]>["node"]) => void;
  openDeployPanel: PipelineBuilderAppViewProps["projectBarProps"]["onDeploy"];
  openExistingJoinConfig: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["openExistingJoinConfig"];
  openLocalOutputObjectType: PipelineBuilderAppViewProps["outputsPanelProps"]["onOpenObjectType"];
  openNodeContextMenuFromButton: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["openNodeContextMenuFromButton"];
  openNodeContextMenuFromNode: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["openNodeContextMenuFromNode"];
  openNodeRename: (node: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["contextMenuProps"]>["node"]) => void;
  openPipelineUploadDialog: (options?: { resetPendingFiles?: boolean }) => void;
  openSelectedTransformsAsCustomFunction: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["onCreateCustomTransformFromSelection"];
  openTransformEditorForNode: (
    node: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["contextMenuProps"]>["node"] | null,
    options?: { initialKind?: PipelineTransformEditorInitialKind }
  ) => boolean;
  outputFolderLabel: PipelineBuilderAppViewProps["outputsPanelProps"]["outputFolderLabel"];
  outputFolderSelected: PipelineBuilderAppViewProps["outputsPanelProps"]["outputFolderSelected"];
  outputNodes: PipelineBuilderAppViewProps["outputsPanelProps"]["outputNodes"];
  outputTypeMenuOpen: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["outputTypeMenuOpen"];
  outputCapabilities?: PipelineOutputRuntimeCapabilities;
  outputsCollapsed: PipelineBuilderAppViewProps["layoutState"]["outputsCollapsed"];
  outputsPanelMode: PipelineBuilderAppViewProps["layoutState"]["outputsPanelMode"];
  panning: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["panning"];
  pendingPipelineUploadFiles: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["pendingFiles"];
  pipelineCoachVisible: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["pipelineCoachVisible"];
  pipelinePathPrefix: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["destination"];
  pipelinePreview: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["pipelinePreview"];
  pipelinePreviewBehavior: PipelinePreviewBehavior;
  pipelinePreviewConfirmationRequired: boolean;
  pipelinePreviewError: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["pipelinePreviewError"];
  pipelinePreviewLoading: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["pipelinePreviewLoading"];
  pipelineStarted: PipelineBuilderAppViewProps["layoutState"]["pipelineStarted"];
  pipelineUploadDragActive: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["dragActive"];
  pipelineUploadInputRef: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["inputRef"];
  pipelineUploadOpen: boolean;
  pipelineUploadReading: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["reading"];
  pipelineUploading: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["uploading"];
  pasteGraphNode: () => void;
  previewCollapsed: PipelineBuilderAppViewProps["layoutState"]["previewCollapsed"];
  previewTab: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["previewTab"];
  projectPathSegments: PipelineBuilderAppViewProps["projectBarProps"]["projectPathSegments"];
  removePipelineUploadFile: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["uploadDialogProps"]>["onRemoveFile"];
  requestEventReplaySourceApproval: PipelineBuilderAppViewProps["outputsPanelProps"]["onRequestEventReplayApproval"];
  reviewEventReplaySourceGovernance: PipelineBuilderAppViewProps["outputsPanelProps"]["onReviewEventReplayGovernance"];
  removeLocalPipelineNode: (nodeId: string) => boolean;
  restoreHiddenNode: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["onRestoreHiddenNode"];
  resetDeployPanelTab: () => void;
  redoWorkspace: () => boolean;
  retryPipelinePreview: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["onRetryPipelinePreview"];
  confirmPipelinePreview: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["onConfirmPipelinePreview"];
  runSelectedSyncs: (activeSyncId: string | null, executionScope?: DataConnectionSyncRunExecutionScope) => void | Promise<void>;
  running: PipelineBuilderAppViewProps["outputsPanelProps"]["running"];
  scheduleLoading: boolean;
  scheduleMutating: boolean;
  schedules: PipelineBuildScheduleRecord[];
  mutateSchedule: (request: PipelineBuildScheduleMutationRequest) => Promise<boolean>;
  openSchedulesPanel: (targetOutputId?: string) => void;
  schedulePanelRequestKey: number;
  scheduleTargetOutputId: string | null;
  runnableSyncIds: string[];
  runtimeLabel: PipelineBuilderAppViewProps["projectBarProps"]["runtimeLabel"];
  saveButtonState: PipelineBuilderAppViewProps["projectBarProps"]["saveButtonState"];
  savePipelineWorkspace: PipelineBuilderAppViewProps["projectBarProps"]["onSave"];
  saveBuildSettings: PipelineBuilderAppViewProps["projectBarProps"]["onSaveBuildSettings"];
  scopedPipelineUrl: ScopedPipelineUrl;
  selectedRunnableCount: PipelineBuilderAppViewProps["outputsPanelProps"]["selectedRunnableCount"];
  selectedSyncIds: string[];
  selectedTransformNodeIds: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["selectedTransformNodeIds"];
  samplingStrategies: Record<string, PipelineSamplingStrategy>;
  setActiveNodeId: (nodeId: string | null) => void;
  setActionMenuOpen: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["setActionMenuOpen"];
  setBuildNotice: (notice: PipelineBuilderAppViewProps["overlaysProps"]["notificationProps"]["buildNotice"]) => void;
  setBuildSettings: (settings: PipelineBuildSettings) => void;
  setCanvasSearchOpen: (updater: (current: boolean) => boolean) => void;
  setCustomTransformDraftRequest: Dispatch<SetStateAction<PipelineCustomTransformDraftRequest>>;
  setLocalQuery: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["onLocalQueryChange"];
  setNodeRenameValue: NonNullable<PipelineBuilderAppViewProps["overlaysProps"]["renameDialogProps"]>["onChange"];
  setNotice: (notice: string | null) => void;
  setOutputsCollapsed: PipelineBuilderAppViewProps["outputsPanelProps"]["onCollapsedChange"];
  setOutputsPanelMode: (mode: PipelineBuilderAppViewProps["layoutState"]["outputsPanelMode"]) => void;
  setSelectedSyncIds: (syncIds: string[]) => void;
  setNodeColor: (nodeId: string, color: PipelineNodeViewColor | null) => void;
  setNodesHidden: (nodeIds: string[], hidden: boolean) => void;
  setNodeFolders: Dispatch<SetStateAction<NonNullable<PipelineWorkspaceViewState["nodeFolders"]>>>;
  updateColorGroups: (groups: PipelineColorGroupDefinition[]) => void;
  updateColorGroup: (
    previousColor: PipelineNodeViewColor | null,
    nextGroup: PipelineColorGroupDefinition | null
  ) => void;
  selectColorGroupNodes: (nodeIds: string[]) => void;
  updateCollapsedColorGroups: (colors: PipelineNodeViewColor[]) => void;
  setTransformCheckpoint: (nodeId: string, strategy: PipelineCheckpointStrategy | null) => void;
  setSamplingStrategy: (nodeId: string, strategy: PipelineSamplingStrategy) => void;
  setSyncReadMode: (nodeId: string, mode: PipelineSyncReadMode) => void;
  toggleNodeHidden: (nodeId: string) => void;
  setPipelineCoachVisible: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["onPipelineCoachVisibleChange"];
  setPreviewCollapsed: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["onPreviewCollapsedChange"];
  setPipelinePreviewBehavior: (behavior: PipelinePreviewBehavior) => void;
  setPreviewTab: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["onPreviewTabChange"];
  setTab: PipelineBuilderAppViewProps["projectBarProps"]["onTabChange"];
  setTransformEditorInitialKind: (kind: PipelineTransformEditorInitialKind | null) => void;
  setTransformEditorNodeId: (nodeId: string | null) => void;
  setTransformPathName: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["transformEditorProps"]>["onNameChange"];
  startJoinDraft: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["startJoinDraft"];
  startPipelineFromWelcome: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["onStartPipelineFromWelcome"];
  startSelectedModelFromPicker: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["startSelectedModelFromPicker"];
  swapJoinInputs: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["joinEditorProps"]>["onSwap"];
  syncCount: number;
  syncReadModes: Record<string, PipelineSyncReadMode>;
  tab: PipelineBuilderAppViewProps["layoutState"]["tab"];
  transformEditorBatchInferenceStep: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["batchInferenceEditorProps"]>["step"] | null;
  transformEditorInitialKind: PipelineTransformEditorInitialKind | null;
  transformEditorNode: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["transformEditorProps"]>["node"] | null;
  transformEditorPreview: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["transformEditorProps"]>["preview"];
  transformEditorSourceNode: { localPreview?: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["batchInferenceEditorProps"]>["sourcePreview"] } | null;
  transformPathName: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["transformEditorProps"]>["name"];
  updateJoinConfig: NonNullable<PipelineBuilderAppViewProps["graphContentProps"]["joinEditorProps"]>["onUpdate"];
  updateLocalOutputName: PipelineBuilderAppViewProps["outputsPanelProps"]["onOutputNameChange"];
  updateLocalOutputMediaSet: PipelineBuilderAppViewProps["outputsPanelProps"]["onMediaSetOutputChange"];
  updateLocalOutputVirtualTable: PipelineBuilderAppViewProps["outputsPanelProps"]["onVirtualTableOutputChange"];
  updateLocalOutputOntology: PipelineBuilderAppViewProps["outputsPanelProps"]["onOntologyOutputChange"];
  updateOntologyLinkOutputs: PipelineBuilderAppViewProps["outputsPanelProps"]["onOntologyLinkOutputsChange"];
  updateTimeSeriesSyncOutputs: PipelineBuilderAppViewProps["outputsPanelProps"]["onTimeSeriesSyncOutputsChange"];
  updateGeotemporalSeriesSyncOutputs: PipelineBuilderAppViewProps["outputsPanelProps"]["onGeotemporalSeriesSyncOutputsChange"];
  updateDatasetOutputSettings?: PipelineBuilderAppViewProps["outputsPanelProps"]["onDatasetOutputSettingsChange"];
  updatePipelineParameters: PipelineBuilderAppViewProps["outputsPanelProps"]["onParametersChange"];
  updatePipelineCustomFunctions: PipelineBuilderAppViewProps["outputsPanelProps"]["onCustomFunctionsChange"];
  undoWorkspace: () => boolean;
  viewport: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["viewport"];
  versionControl: PipelineVersionControlController;
  workspaceHasNotice: boolean;
  worldRef: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["worldRef"];
  zoomBy: PipelineBuilderAppViewProps["graphContentProps"]["canvasProps"]["zoomBy"];
};
