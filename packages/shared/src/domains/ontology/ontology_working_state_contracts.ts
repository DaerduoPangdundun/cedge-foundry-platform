import type { OntologyWorkingStateResourceRef } from "../../ontology.js";
import type { OntologyResourceBinding } from "./ontology_project_binding.js";

export type OntologyBranchObjectIndexStatus = "ready" | "indexing" | "not_indexed" | "failed";

export interface OntologyBranchObjectIndexEntry extends OntologyResourceBinding {
  objectTypeId: string;
  status: OntologyBranchObjectIndexStatus;
}

export type OntologyWorkingStatePreviewStatus =
  | "ready"
  | "incomplete"
  | "unavailable"
  | "not_applicable";

export interface OntologyWorkingStatePreviewObjectTypeStatus {
  objectTypeId: string;
  indexed: boolean;
  resource?: OntologyWorkingStateResourceRef;
  indexStatus?: OntologyBranchObjectIndexStatus | "unavailable";
}

export interface OntologyWorkingStatePreviewStatusResponse {
  ok: true;
  kind: "ontology_working_state_preview_status";
  generatedAt: string;
  workingStateId: string;
  workingStateRevision?: number;
  projectId?: string;
  branchId?: string;
  status: OntologyWorkingStatePreviewStatus;
  source: "global_branching" | "none";
  objectTypes: OntologyWorkingStatePreviewObjectTypeStatus[];
  catalogRevision?: string;
  reason?: "main_branch" | "no_object_types" | "provider_unavailable" | "branch_not_found" | "branch_inactive";
}
