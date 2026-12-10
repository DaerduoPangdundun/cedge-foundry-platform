import type {AnalysisWorkspaceResponse} from "#shared/analysis";
import type {PlatformObjectAggregationRequest, PlatformObjectAggregationResponse, PlatformObjectSetAccessRequest,
  PlatformObjectQueryRequest, PlatformObjectQueryResponse, PlatformObjectLinkAggregationResponse} from "#shared/objects";
import type {PlatformProjectAccessOptions} from "../projects/platform_project_contract.js";
import type {ontologyPublicType, ontologyPublicLink, ontologyPublicRecord} from "../../ontology/sources/ontology_read_metadata.js";

export interface PlatformAnalysisWorkspaceOptions extends PlatformObjectSetAccessRequest {
  locale?: string;
  objectSetLimit?: number;
  /** Historical flag. Read-side materialization is rejected; use an explicit authorized write API. */
  persistObjectSets?: boolean;
}
export interface AnalysisReadScope {access: PlatformObjectSetAccessRequest; projectAccess: PlatformProjectAccessOptions; signal?: AbortSignal}
type ObjectSelection = {objectTypeId: string; savedObjectSetId?: string};
export type AnalysisReadRequest =
  | {action: "catalog"}
  | ({action: "inspect"} & ObjectSelection)
  | ({action: "objectAggregate"} & ObjectSelection & Pick<PlatformObjectAggregationRequest, "metric" | "groupBy" | "segmentBy" | "filterExpression" | "limit">)
  | {action: "relationshipAggregate"; objectTypeId: string; linkTypeId: string; objectIds: string[]; direction?: "incoming" | "outgoing"}
  | ({action: "evidence"} & ObjectSelection & Pick<PlatformObjectQueryRequest, "filterExpression" | "limit">);
export interface AnalysisSavedMembership {objectSetId: string; objectTypeId: string; membershipVersion: string; definitionSha256: string}
export type AnalysisObjectDefinition = ReturnType<typeof ontologyPublicType> & {sourceCount: number};
export interface AnalysisReadCatalogue {objects: AnalysisObjectDefinition[]; relationships: ReturnType<typeof ontologyPublicLink>[]; sourceCount: number}
export interface AnalysisReadInspection {object: AnalysisObjectDefinition; membership?: AnalysisSavedMembership}
export type AnalysisReadAggregation = Pick<PlatformObjectAggregationResponse, "objectTypeId" | "metric" | "totalObjects" | "buckets" | "value"> & {membership?: AnalysisSavedMembership};
export type AnalysisReadRelationships = Pick<PlatformObjectLinkAggregationResponse, "objectTypeId" | "linkedObjectTypeId" | "linkTypeId" | "direction" | "groups">;
export interface AnalysisReadEvidence {objectTypeId: string; records: ReturnType<typeof ontologyPublicRecord>[]; total: number; totalMode?: PlatformObjectQueryResponse["totalMode"];
  selection: {limit: number; returned: number; truncated: boolean}; membership?: AnalysisSavedMembership}
export interface AnalysisReadResponse {kind: "analysis_read"; action: AnalysisReadRequest["action"]; sourceRevision: string;
  value: AnalysisReadCatalogue | AnalysisReadInspection | AnalysisReadAggregation | AnalysisReadRelationships | AnalysisReadEvidence}
export interface PlatformAnalysisService {
  workspace(options?: PlatformAnalysisWorkspaceOptions): Promise<AnalysisWorkspaceResponse>;
  read?(request: AnalysisReadRequest, scope: AnalysisReadScope): Promise<AnalysisReadResponse>;
}
