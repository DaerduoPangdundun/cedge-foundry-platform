export type OntologyWorkingStatePreviewStatus =
  | "ready"
  | "incomplete"
  | "unavailable"
  | "not_applicable";

export interface OntologyWorkingStatePreviewObjectTypeStatus {
  objectTypeId: string;
  indexed: boolean;
}

export interface OntologyWorkingStatePreviewStatusResponse {
  ok: true;
  kind: "ontology_working_state_preview_status";
  generatedAt: string;
  workingStateId: string;
  branchId?: string;
  status: OntologyWorkingStatePreviewStatus;
  source: "global_branching" | "none";
  objectTypes: OntologyWorkingStatePreviewObjectTypeStatus[];
  catalogRevision?: string;
  reason?: "main_branch" | "no_object_types" | "provider_unavailable" | "branch_not_found" | "branch_inactive";
}
