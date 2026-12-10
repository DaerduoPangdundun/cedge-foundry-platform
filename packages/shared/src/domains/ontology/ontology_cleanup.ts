import type { OntologyObjectTypeDefinition } from "../../ontology.js";
import type { OntologyObjectTypeReference } from "./ontology_project_binding.js";

export type OntologyCleanupPriority = "high" | "medium" | "low";

export type OntologyCleanupFlagId =
  | "unused"
  | "past_deprecation"
  | "trashed_datasource"
  | "stale_datasource"
  | "missing_description"
  | "name_regex"
  | "deindexed";

export type OntologyCleanupAction = "snoozed" | "deprecated" | "deleted";

export interface OntologyCleanupFlagSetting {
  id: OntologyCleanupFlagId;
  enabled: boolean;
  priority: OntologyCleanupPriority;
  days?: number;
  pattern?: string;
}

export interface OntologyCleanupSettings {
  mode: "optimized" | "custom";
  flags: OntologyCleanupFlagSetting[];
}

export interface OntologyCleanupUsage {
  windowDays: 30;
  reads: number;
  writes: number;
  interactions: number;
  activeUsers: number;
  lastUsedAt?: string;
  attributionComplete?: false;
}

export interface OntologyCleanupCandidate {
  objectTypeId: string;
  objectTypeBinding?: { resourceId?: string; resourceType?: string };
  objectTypeReference?: OntologyObjectTypeReference;
  flags: Array<{ id: OntologyCleanupFlagId; priority: OntologyCleanupPriority }>;
  priority: OntologyCleanupPriority;
  usage: OntologyCleanupUsage;
  snoozedUntil?: string;
  lastAction?: OntologyCleanupAction;
}

export interface OntologyCleanupUsageCoverage {
  windowDays: number;
  windowStart: string;
  windowEnd: string;
  /** Earliest valid event examined, not the start of continuous collection. */
  startedAt?: string;
  complete: boolean;
  truncated: boolean;
  eventCount: number;
  reason?: "history_pending" | "query_limit" | "read_incomplete" | "read_unavailable";
}

export interface OntologyCleanupResponse {
  ok: true;
  kind: "ontology_cleanup";
  generatedAt: string;
  projectId: string;
  branchId?: string;
  branchReference?: string;
  supportsScopedObjectTypes?: true;
  settings: OntologyCleanupSettings;
  usageCoverage: OntologyCleanupUsageCoverage;
  /** Object types from the same project and branch registry used to evaluate candidates. */
  objectTypes?: OntologyObjectTypeDefinition[];
  candidates: OntologyCleanupCandidate[];
}

export interface OntologyCleanupSettingsUpdateRequest {
  projectId: string;
  settings: OntologyCleanupSettings;
}

export type OntologyCleanupObjectTypes = { objectTypeIds: string[]; objectTypes?: never } | {
  objectTypes: OntologyObjectTypeReference[];
  objectTypeIds?: never;
};

export type OntologyCleanupSnoozeRequest = OntologyCleanupObjectTypes & {
  projectId: string;
  until: string;
};
