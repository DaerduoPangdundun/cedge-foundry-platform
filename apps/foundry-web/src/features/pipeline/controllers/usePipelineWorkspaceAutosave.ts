import { useEffect, useRef } from "react";
import type { PipelineWorkspaceSaveState } from "./usePipelineDeploymentController";

export const PIPELINE_WORKSPACE_AUTOSAVE_DELAY_MS = 750;

export interface UsePipelineWorkspaceAutosaveInput {
  editRevision: number;
  enabled: boolean;
  save: () => Promise<boolean>;
  saveState: PipelineWorkspaceSaveState;
  delayMs?: number;
}

/** Persist resource-backed pipeline edits after a short quiet period. */
export function usePipelineWorkspaceAutosave({
  delayMs = PIPELINE_WORKSPACE_AUTOSAVE_DELAY_MS,
  editRevision,
  enabled,
  save,
  saveState
}: UsePipelineWorkspaceAutosaveInput): void {
  const saveRef = useRef(save);
  const lastAttemptedRevisionRef = useRef<number | null>(null);
  saveRef.current = save;

  useEffect(() => {
    if (saveState === "saved") {
      lastAttemptedRevisionRef.current = null;
      return;
    }
    if (
      !enabled
      || saveState !== "dirty"
      || editRevision <= 0
      || lastAttemptedRevisionRef.current === editRevision
    ) return;

    const timer = window.setTimeout(() => {
      lastAttemptedRevisionRef.current = editRevision;
      void saveRef.current();
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [delayMs, editRevision, enabled, saveState]);

  useEffect(() => {
    if (!enabled || saveState !== "dirty" || editRevision <= 0) return;
    const warnBeforeDiscard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeDiscard);
    return () => window.removeEventListener("beforeunload", warnBeforeDiscard);
  }, [editRevision, enabled, saveState]);
}
