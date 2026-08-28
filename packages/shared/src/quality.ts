import type {
  AgentAuditResult,
  AgentRiskLevel,
  ToolResultRef
} from "./index.js";
import type { SearchResultKind } from "./evidence.js";

export interface CapaRequestDraftInput {
  formUrl?: string;
  actionTitle?: string;
  controllingAuthority?: string;
  qualityContext?: string;
  type?: string;
  requester?: string;
  name?: string;
  subjectType?: string;
  company?: string;
  openedAt?: string;
  number?: string;
  problemSource?: string;
  description?: string;
  attachments?: string[];
  associations?: string[];
}

export type CapaTriageCategory =
  | "audit_finding"
  | "complaint"
  | "adverse_event"
  | "nonconformance"
  | "manufacturing_process"
  | "batch_lot_traceability"
  | "supplier_quality"
  | "design_or_cad"
  | "labeling_or_documentation"
  | "software_or_cyber"
  | "sterility_or_packaging"
  | "regulatory_recall"
  | "other_quality";

export interface CapaTriageSignal {
  id: string;
  label: string;
  severity: AgentRiskLevel;
  matchedTerms: string[];
  rationale: string;
}

export interface CapaTriageResponse {
  ok: boolean;
  kind: "capa_triage";
  title: string;
  riskLevel: AgentRiskLevel;
  categories: CapaTriageCategory[];
  signals: CapaTriageSignal[];
  normalized: {
    controllingAuthority?: string;
    qualityContext?: string;
    type?: string;
    requester?: string;
    name: string;
    subjectType?: string;
    company?: string;
    openedAt?: string;
    problemSource?: string;
    description?: string;
  };
  evidencePlan: {
    searchQueries: string[];
    requiredAttachments: string[];
    suggestedAssociations: string[];
    traceabilityFields: string[];
    ownerReviewGroups: string[];
  };
  missingForRealUse: string[];
  nextActions: string[];
}

export interface CapaRequestDraftField {
  id: string;
  label: string;
  value: string;
  required: boolean;
  status: "ready" | "missing" | "generated";
}

export interface CapaRequestDraftResponse {
  ok: boolean;
  kind: "capa_request_draft";
  formUrl: string;
  actionTitle: string;
  title: string;
  riskLevel: AgentRiskLevel;
  fields: CapaRequestDraftField[];
  missingRequiredFields: string[];
  attachmentChecklist: string[];
  associationChecklist: string[];
  validationNotes: string[];
  nextActions: string[];
}

export type CapaPrecreateCheckStatus = "ready" | "warning" | "blocked";

export interface CapaPrecreateCheck {
  id: string;
  label: string;
  status: CapaPrecreateCheckStatus;
  detail: string;
  evidence?: unknown;
}

export interface CapaContextCandidate {
  id?: string;
  name?: string;
  description?: string;
  source: "live_match" | "configured_mapping" | "live_fallback" | "exported_fallback";
  score: number;
  rationale: string;
  recommended?: boolean;
}

export interface CapaResolvedContext {
  requestedName: string;
  id?: string;
  name?: string;
  description?: string;
  source: "live_match" | "configured_mapping";
  mappingNote?: string;
}

export interface CapaCreationRoute {
  mode: "native_capa" | "custom_jsp" | "document_package";
  status: CapaPrecreateCheckStatus;
  detail: string;
  endpoint?: string;
  nativeDomains: string[];
  formUrl: string;
  documentContextId?: string;
  documentContextName?: string;
  realWritesEnabled: boolean;
}

export interface CapaPrecreateValidationResponse {
  ok: boolean;
  kind: "capa_precreate_validation";
  title: string;
  riskLevel: AgentRiskLevel;
  draft: CapaRequestDraftResponse;
  checks: CapaPrecreateCheck[];
  blockedReasons: string[];
  warnings: string[];
  formProbe: {
    ok: boolean;
    url: string;
    statusCode?: number;
    contentType?: string;
    length?: number;
    matched?: boolean;
    error?: string;
  };
  resolvedContext?: CapaResolvedContext;
  creationRoute?: CapaCreationRoute;
  contextMatches: Array<{
    id?: string;
    name?: string;
    description?: string;
  }>;
  contextCandidates: CapaContextCandidate[];
  qualityGroups: Array<{
    id?: string;
    name?: string;
    identity?: string;
    domainName?: string;
    description?: string;
  }>;
  evidenceCandidates: Array<{
    kind: SearchResultKind;
    title: string;
    context: string;
    score: number;
  }>;
  nextActions: string[];
}

export interface CapaEvidencePackageSource {
  source?: string;
  sourceId?: string;
  eventId?: string;
  recallNumber?: string;
  classification?: string;
  status?: string;
  company?: string;
  queryUrl?: string;
  sourceUrl?: string;
  disclaimer?: string;
}

export interface CapaEvidencePackageRecord {
  packageId: string;
  createdAt: string;
  mode: "capa_evidence_package";
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
  requestedBy?: string;
  runId: string;
  scenarioId: string;
  target: string;
  status: "ready" | "warning" | "blocked";
  riskLevel: AgentRiskLevel;
  source: CapaEvidencePackageSource;
  summary: {
    title: string;
    categories?: CapaTriageCategory[];
    blockedCount: number;
    warningCount: number;
    localEvidenceCount: number;
    attachmentCount: number;
    associationCount: number;
    resultRefCount: number;
  };
  triage?: CapaTriageResponse;
  draft?: CapaRequestDraftResponse;
  precreate?: CapaPrecreateValidationResponse;
  localEvidence: Array<{
    kind: SearchResultKind;
    title: string;
    context: string;
    score: number;
  }>;
  toolResultRefs: ToolResultRef[];
  blockedReasons: string[];
  warnings: string[];
  reviewChecklist: string[];
  guardrails: string[];
  nextActions: string[];
}

export interface CapaEvidencePackageResponse {
  package: CapaEvidencePackageRecord;
  audit: AgentAuditResult;
}

export type QmsSimulationObjectType =
  | "CAPA"
  | "Nonconformance"
  | "Complaint"
  | "AuditFinding"
  | "SupplierIssue";

export type QmsSimulationStatus =
  | "draft"
  | "triage"
  | "investigation"
  | "action_plan"
  | "implementation"
  | "effectiveness_check"
  | "closed"
  | "rejected";

export type QmsSimulationTransitionAction =
  | "submit_triage"
  | "start_investigation"
  | "approve_plan"
  | "start_implementation"
  | "start_effectiveness_check"
  | "close"
  | "reject"
  | "reopen";

export interface QmsSimulationHistoryEntry {
  at: string;
  actor: string;
  action: QmsSimulationTransitionAction | "create";
  from?: QmsSimulationStatus;
  to: QmsSimulationStatus;
  note?: string;
}

export interface QmsSimulationBoundary {
  mode: "local_simulation";
  sourceSystem?: string;
  nativeSystemAvailable: false;
  sourceSystemWriteExecuted: false;
  documentPackageFallback: boolean;
  boundary: string;
}

export interface QmsSimulationRecord {
  id: string;
  number: string;
  kind: "qms_simulation_record";
  projectId?: string;
  resourceId?: string;
  resourceType?: string;
  organizationId?: string;
  spaceId?: string;
  requestedBy?: string;
  createdAt: string;
  updatedAt: string;
  objectType: QmsSimulationObjectType;
  status: QmsSimulationStatus;
  title: string;
  description?: string;
  riskLevel: AgentRiskLevel;
  categories: string[];
  sourcePackageId?: string;
  sourceRunId?: string;
  source?: CapaEvidencePackageSource;
  owner?: string;
  dueDate?: string;
  affectedObjects: string[];
  evidenceRefs: string[];
  containmentActions: string[];
  correctiveActions: string[];
  preventiveActions: string[];
  effectivenessChecks: string[];
  simulationBoundary: QmsSimulationBoundary;
  guardrails: string[];
  history: QmsSimulationHistoryEntry[];
}

export interface QmsSimulationCreateRequest {
  packageId?: string;
  objectType?: QmsSimulationObjectType;
  title?: string;
  description?: string;
  riskLevel?: AgentRiskLevel;
  categories?: string[];
  source?: CapaEvidencePackageSource;
  owner?: string;
  dueDate?: string;
  affectedObjects?: string[];
  evidenceRefs?: string[];
  containmentActions?: string[];
  correctiveActions?: string[];
  preventiveActions?: string[];
  effectivenessChecks?: string[];
  actor?: string;
  note?: string;
}

export interface QmsSimulationTransitionRequest {
  action: QmsSimulationTransitionAction;
  actor?: string;
  note?: string;
}

export interface QmsSimulationRecordResponse {
  record: QmsSimulationRecord;
  audit?: AgentAuditResult;
}
