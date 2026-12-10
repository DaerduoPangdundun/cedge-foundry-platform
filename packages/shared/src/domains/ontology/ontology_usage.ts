import type { OntologyCleanupUsage, OntologyCleanupUsageCoverage } from "../../ontology.js";
import type { OntologyObjectTypeReference } from "./ontology_project_binding.js";

export type OntologyUsageOperation = "read" | "write";

export interface OntologyUsageRecordRequest {
  projectId: string;
  objectTypeId: string;
  operation: OntologyUsageOperation;
  applicationId?: string;
}

export interface OntologyUsageBreakdown {
  id: string;
  label?: string;
  reads: number;
  writes: number;
  interactions: number;
  lastUsedAt: string;
}

export interface OntologyUsageDailyPoint {
  date: string;
  reads: number;
  writes: number;
  interactions: number;
  activeUsers: number;
}

export interface OntologyObjectUsageResponse extends OntologyCleanupUsage {
  ok: true;
  kind: "ontology_object_usage";
  projectId: string;
  objectTypeId: string;
  objectTypeReference?: OntologyObjectTypeReference;
  windowStart: string;
  windowEnd: string;
  coverage: OntologyCleanupUsageCoverage;
  daily: OntologyUsageDailyPoint[];
  users: OntologyUsageBreakdown[];
  applications: OntologyUsageBreakdown[];
}

export type OntologyDiscoverSectionId =
  | "favorites"
  | "recent"
  | "groups"
  | "actions"
  | "functions"
  | "links";

export interface OntologyDiscoverPreferences {
  projectId: string;
  favoriteObjectTypeIds: string[];
  favoriteObjectTypes?: OntologyObjectTypeReference[];
  favoriteGroupIds: string[];
  recentObjectTypeIds: string[];
  recentObjectTypes?: OntologyObjectTypeReference[];
  sections: OntologyDiscoverSectionId[];
  updatedAt: string;
}

export interface OntologyDiscoverPreferencesResponse {
  ok: true;
  kind: "ontology_discover_preferences";
  preferences: OntologyDiscoverPreferences;
}

export interface OntologyDiscoverPreferencesUpdateRequest {
  projectId: string;
  favoriteObjectTypeIds: string[];
  favoriteObjectTypes?: OntologyObjectTypeReference[];
  favoriteGroupIds: string[];
  sections: OntologyDiscoverSectionId[];
}
