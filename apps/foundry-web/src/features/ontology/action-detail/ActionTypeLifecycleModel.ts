import type { OntologyOperationalStatus } from "#shared/ontology";
import { actionDryRunSupported } from "../../../shared/action-type-model";
import type { ActionType } from "../../../shared/types";

export type ActionTypeLifecycleStage = "propose" | "validate" | "review" | "dry_run" | "publish";

export interface ActionTypeLifecycleNode {
  stage: ActionTypeLifecycleStage;
  status: OntologyOperationalStatus;
}

/**
 * Derive configuration lifecycle state only from evidence carried by the
 * registry or Foundry Config draft. Missing evidence remains unknown instead
 * of being rendered as a completed gate.
 */
export function actionTypeLifecycle(actionType: ActionType): ActionTypeLifecycleNode[] {
  const draftStatus = actionType.draftStatus;
  const hasDraft = Boolean(actionType.draftId || actionType.localDraft || draftStatus);
  return [
    { stage: "propose", status: "ready" },
    { stage: "validate", status: validationStatus(actionType, hasDraft) },
    { stage: "review", status: reviewStatus(draftStatus, hasDraft) },
    { stage: "dry_run", status: dryRunStatus(actionType) },
    { stage: "publish", status: publicationStatus(draftStatus, hasDraft) }
  ];
}

export function actionTypeReleaseStatus(actionType: ActionType): string {
  if (actionType.draftStatus) return actionType.draftStatus;
  return actionType.draftId || actionType.localDraft ? "draft" : "published";
}

function validationStatus(actionType: ActionType, hasDraft: boolean): OntologyOperationalStatus {
  if (actionType.validation) return actionType.validation.ok ? "ready" : "failed";
  if (actionType.draftStatus === "validated" || actionType.draftStatus === "in_review" || actionType.draftStatus === "published") {
    return "ready";
  }
  if (actionType.draftStatus === "rejected") return "failed";
  return hasDraft ? "not_started" : "unknown";
}

function reviewStatus(
  draftStatus: ActionType["draftStatus"],
  hasDraft: boolean
): OntologyOperationalStatus {
  if (draftStatus === "published") return "ready";
  if (draftStatus === "in_review") return "running";
  if (draftStatus === "rejected") return "failed";
  return hasDraft ? "not_started" : "unknown";
}

function dryRunStatus(actionType: ActionType): OntologyOperationalStatus {
  const supported = actionDryRunSupported(actionType);
  return supported === true ? "ready" : supported === false ? "blocked" : "unknown";
}

function publicationStatus(
  draftStatus: ActionType["draftStatus"],
  hasDraft: boolean
): OntologyOperationalStatus {
  if (!hasDraft || draftStatus === "published") return "ready";
  if (draftStatus === "rejected") return "failed";
  return "partial";
}
