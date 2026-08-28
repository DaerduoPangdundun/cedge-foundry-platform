import type { LocalizedText, OntologyObjectTypeId } from "./ontology.js";

export interface AnalysisObjectSetReference {
  savedObjectSetId?: string;
  sourceObjectSetId: string;
  objectTypeId?: OntologyObjectTypeId;
  total: number;
  membershipVersion: string;
  savedAt?: string;
  updatedAt?: string;
  securityPolicyId?: string;
}

export interface AnalysisObjectMetric {
  objectTypeId: OntologyObjectTypeId;
  label?: LocalizedText;
  description?: LocalizedText;
  category?: string;
  propertyCount: number;
  linkCount: number;
  implementedLinkCount: number;
  sourceCount: number;
  sampleCount: number;
  dataSourceIds: string[];
  queryPatternIds: string[];
  scenarioIds: string[];
  linkTypeIds: string[];
  objectSet?: AnalysisObjectSetReference;
}

export interface AnalysisRelationshipMetric {
  linkTypeId: string;
  label?: LocalizedText;
  description?: LocalizedText;
  fromObjectTypeId: OntologyObjectTypeId;
  toObjectTypeId: OntologyObjectTypeId;
  cardinality?: string;
  implemented: boolean;
  sampleCount: number;
  dataSourceIds: string[];
  queryPatternIds: string[];
  scenarioIds: string[];
}

export interface AnalysisScenarioMetric {
  scenarioId: string;
  title: string;
  status?: string;
  riskLevel?: string;
  writeCapable?: boolean;
  primaryObjectTypeId?: OntologyObjectTypeId;
  objectTypeIds: OntologyObjectTypeId[];
  linkTypeIds: string[];
  actionTypeIds: string[];
}

export interface AnalysisWorkspaceSummary {
  objectTypes: number;
  links: number;
  dataSources: number;
  queryPatterns: number;
  scenarios: number;
  savedObjectSets: number;
  totalSamples: number;
}

export interface AnalysisWorkspaceResponse {
  ok: true;
  kind: "analysis_workspace";
  generatedAt: string;
  ontologyVersion: string;
  summary: AnalysisWorkspaceSummary;
  objectMetrics: AnalysisObjectMetric[];
  relationshipMetrics: AnalysisRelationshipMetric[];
  scenarioMetrics: AnalysisScenarioMetric[];
  objects: AnalysisObjectMetric[];
  relationships: AnalysisRelationshipMetric[];
  scenarios: AnalysisScenarioMetric[];
  warnings: string[];
}
