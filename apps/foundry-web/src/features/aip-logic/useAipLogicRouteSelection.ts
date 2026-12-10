import { useEffect, useRef, useState } from "react";
import { apiGet } from "../../shared/api";
import { aipLogicRouteTargetCanFail, type AipLogicRouteTarget } from "../../shared/aip-logic-route";
import type { LogicDraftRecord, LogicDraftsResponse, LogicFunctionDefinition } from "../../shared/types";

export function useAipLogicRouteSelection({
  target, projectId, projectDrafts, functions, logicLoaded, loadingDrafts, projectLogicLoadedFor, onDraft, onFunction, onUnavailable
}: {
  target: AipLogicRouteTarget | null;
  projectId: string | null;
  projectDrafts: LogicDraftRecord[];
  functions: LogicFunctionDefinition[];
  logicLoaded: boolean;
  loadingDrafts: boolean;
  projectLogicLoadedFor: string | null;
  onDraft: (draft: LogicDraftRecord) => void;
  onFunction: (definition: LogicFunctionDefinition) => void;
  onUnavailable: () => void;
}) {
  const callbacks = useRef({ onDraft, onFunction, onUnavailable });
  const handled = useRef(false);
  const [draftStatus, setDraftStatus] = useState<"loading" | "ready" | "unavailable">("loading");
  useEffect(() => { callbacks.current = { onDraft, onFunction, onUnavailable }; }, [onDraft, onFunction, onUnavailable]);

  useEffect(() => {
    if (!target?.workingDraft || projectId !== target.projectId) return;
    const controller = new AbortController();
    void readWorkingDraft(target, target.workingDraft, controller.signal).then(draft => {
      if (controller.signal.aborted) return;
      callbacks.current.onDraft(draft);
      setDraftStatus("ready");
    }).catch(() => {
      if (!controller.signal.aborted) setDraftStatus("unavailable");
    });
    return () => controller.abort();
  }, [projectId, target]);

  useEffect(() => {
    if (!target || target.workingDraft || handled.current || projectId !== target.projectId) return;
    const draft = projectDrafts.find(item => item.resourceId === target.resourceId || item.draftId === target.resourceId
      || item.definition.projectBinding?.resourceId === target.resourceId);
    if (draft) {
      handled.current = true;
      callbacks.current.onDraft(draft);
      return;
    }
    const definition = functions.find(item => item.id === target.resourceId || item.projectBinding?.resourceId === target.resourceId);
    if (definition) {
      handled.current = true;
      callbacks.current.onFunction(definition);
      return;
    }
    if (aipLogicRouteTargetCanFail({ currentProjectId: projectId, logicLoaded, loadingProjectLogic: loadingDrafts, projectLogicLoadedFor })) {
      handled.current = true;
      callbacks.current.onUnavailable();
    }
  }, [target, projectId, projectDrafts, functions, logicLoaded, loadingDrafts, projectLogicLoadedFor]);

  if (!target?.workingDraft) return "ready";
  return projectId && projectId !== target.projectId ? "unavailable" : draftStatus;
}

async function readWorkingDraft(
  target: AipLogicRouteTarget,
  workingDraft: NonNullable<AipLogicRouteTarget["workingDraft"]>,
  signal: AbortSignal
): Promise<LogicDraftRecord> {
  const scope = new URLSearchParams({ projectId: target.projectId, resourceId: target.resourceId, resourceType: "runtime-logic",
    functionId: workingDraft.functionId, limit: "1" });
  if (workingDraft.branchName) scope.set("branchName", workingDraft.branchName);
  const { drafts: [draft] } = await apiGet<LogicDraftsResponse>(`/api/logic/drafts?${scope}`, { signal });
  if (!draft || draft.archivedAt || draft.projectId !== target.projectId || draft.resourceId !== target.resourceId
    || draft.publishedFunctionId !== workingDraft.functionId || draft.branch?.branchName !== workingDraft.branchName) {
    throw new Error("AIP Logic draft scope does not match its published function");
  }
  return draft;
}
