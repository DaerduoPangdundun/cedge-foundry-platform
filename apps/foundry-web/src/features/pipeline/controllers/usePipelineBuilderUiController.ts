import {
  useCallback,
  useEffect,
  useRef,
  useState
} from "react";
import { defaultViewport } from "../core/pipelineConstants";
import {
  pipelineWorkspaceLocalProjection
} from "./usePipelineWorkspaceLocalCache";
import type {
  JoinConfig,
  JoinDraft,
  PipelineCustomTransformDraftRequest,
  PipelineNodeContextMenuState,
  PipelineNodeRenameState,
  PipelineTab
} from "../core/pipelineTypes";
import type { PipelineOutputsPanelMode } from "../core/pipelineTypes";
import type { PipelineTransformEditorInitialKind } from "./usePipelineTransformController";

export function usePipelineBuilderUiController({
  defaultTransformPathName,
  forceStoredWorkspaceStarted = false,
  layoutStorageKey,
  query
}: {
  defaultTransformPathName: string;
  forceStoredWorkspaceStarted?: boolean;
  layoutStorageKey: string;
  query: string;
}) {
  const [tab, setTab] = useState<PipelineTab>("graph");
  const [storedWorkspaceView] = useState(() => pipelineWorkspaceLocalProjection(layoutStorageKey, defaultViewport, {
    forcePipelineStarted: forceStoredWorkspaceStarted
  }).view);
  const [localQuery, setLocalQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [nodeContextMenu, setNodeContextMenu] = useState<PipelineNodeContextMenuState>(null);
  const [nodeRename, setNodeRename] = useState<PipelineNodeRenameState>(null);
  const [actionMenuOpen, setActionMenuOpen] = useState(false);
  const [canvasSearchOpen, setCanvasSearchOpen] = useState(false);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [outputTypeMenuOpen, setOutputTypeMenuOpen] = useState(false);
  const [joinDraft, setJoinDraft] = useState<JoinDraft | null>(null);
  const [joinConfig, setJoinConfig] = useState<JoinConfig | null>(null);
  const [appliedJoinConfigId, setAppliedJoinConfigId] = useState<string | null>(null);
  const [transformEditorInitialKind, setTransformEditorInitialKind] = useState<PipelineTransformEditorInitialKind | null>(null);
  const [transformEditorNodeId, setTransformEditorNodeId] = useState<string | null>(null);
  const [transformPathName, setTransformPathName] = useState(defaultTransformPathName);
  const [layoutRequest, setLayoutRequest] = useState(0);
  const [pendingRevealNodeId, setPendingRevealNodeId] = useState<string | null>(null);
  const [selectedTransformNodeIds, setSelectedTransformNodeIds] = useState<string[]>([]);
  const [customTransformDraftRequest, setCustomTransformDraftRequest] = useState<PipelineCustomTransformDraftRequest>(null);
  const resetDeploymentTransientStateRef = useRef<(() => void) | null>(null);
  const resetPipelineUploadDialogRef = useRef<(() => void) | null>(null);
  const effectiveQuery = [query, localQuery].filter(Boolean).join(" ");
  const requestPipelineLayout = useCallback(() => setLayoutRequest((current) => current + 1), []);

  return {
    actionMenuOpen,
    appliedJoinConfigId,
    canvasSearchOpen,
    customTransformDraftRequest,
    effectiveQuery,
    joinConfig,
    joinDraft,
    layoutRequest,
    localQuery,
    modelPickerOpen,
    nodeContextMenu,
    nodeRename,
    notice,
    outputTypeMenuOpen,
    pendingRevealNodeId,
    selectedTransformNodeIds,
    requestPipelineLayout,
    resetDeploymentTransientStateRef,
    resetPipelineUploadDialogRef,
    storedWorkspaceView,
    tab,
    transformEditorInitialKind,
    transformEditorNodeId,
    transformPathName,
    setActionMenuOpen,
    setAppliedJoinConfigId,
    setCanvasSearchOpen,
    setCustomTransformDraftRequest,
    setJoinConfig,
    setJoinDraft,
    setLayoutRequest,
    setLocalQuery,
    setModelPickerOpen,
    setNodeContextMenu,
    setNodeRename,
    setNotice,
    setOutputTypeMenuOpen,
    setPendingRevealNodeId,
    setSelectedTransformNodeIds,
    setTab,
    setTransformEditorInitialKind,
    setTransformEditorNodeId,
    setTransformPathName
  };
}

export function usePipelineOutputPanelLayoutRequest({
  localOutputCount,
  onLayoutRequested,
  outputsCollapsed,
  outputsPanelMode
}: {
  localOutputCount: number;
  onLayoutRequested: () => void;
  outputsCollapsed: boolean;
  outputsPanelMode: PipelineOutputsPanelMode;
}) {
  useEffect(() => {
    if (outputsCollapsed || outputsPanelMode !== "outputConfig") return undefined;
    const frame = requestAnimationFrame(onLayoutRequested);
    return () => cancelAnimationFrame(frame);
  }, [localOutputCount, onLayoutRequested, outputsCollapsed, outputsPanelMode]);
}

export type PipelineBuilderUiController = ReturnType<typeof usePipelineBuilderUiController>;
