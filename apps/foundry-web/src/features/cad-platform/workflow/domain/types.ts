import type { cadBackgroundTaskRequest, cadDocumentBackgroundRequest } from "./jobs";

export type CadDrawing = {
  id: string;
  name: string;
  sourceScope: "project_file" | "project";
  fileId?: string;
  sourceResourceId?: string;
  objectRef?: string;
  sourceSha256?: string;
};

export type PriceCalculationResult = {currency: string; priceMode: string; total: string;
  lines: Array<{id: string; name: string; quantity: string; unit: string; unitPrice: string; amount: string; sourceNote?: string}>};

export type CadMeasurementVisibility = {
  schemaVersion:'cad-source-visibility-quantity.v1';summaryId:string;sourceDrawingSha256:string;
  valueBasis:'source_visible';status:'source_visible'|'source_hidden'|'mixed'|'not_evaluated';
  allSource:{sourceValue:string;normalizedValue:string|null};
  sourceVisible:{sourceValue:string;normalizedValue:string|null}|null;sourceHidden:{sourceValue:string;normalizedValue:string|null}|null;
  rawLedgerRowCount:number;visibleContributingLedgerRowCount:number;hiddenContributingLedgerRowCount:number;mixedLedgerRowCount:number;
  rawSourcePrimitiveContributions:string;visibleSourcePrimitiveContributions:string;hiddenSourcePrimitiveContributions:string;
  arrayMultiplicity:string|null;countMeaning:'source_primitive_contributions_before_array_multiplicity';arrayMultiplicityAlreadyAppliedToValues:true;
  hiddenCauses:Array<'root_insert'|'ancestor_insert'|'source_member'>;layerVisibilityApplied:false;physicalPresenceEstablished:false;allSourceLedgerPreserved:true;
  partitionArithmetic:'binary64_independent_sums_without_subtraction';evidenceJson:string;
};

export type CadCandidate = {
  id: string;
  label: string;
  specification: string;
  quantity: string | null;
  sourceQuantity: string;
  unit: string;
  layer: string;
  container: string;
  scope: string;
  sourceTable: string;
  handles: string[];
  segmentIds?: string[];
  sourceSummaryId?: string;
  primitiveQuery?: Record<string, unknown>;
  measurementVisibility?:CadMeasurementVisibility;
  reviewMarkId?:string;
  sourceFingerprint?:string;
  quantityEligible?:boolean;
  quantityBasis?:string;
  category?:string;
  tags?:string[];
  nativeQuantity?:string|null;
  nativeUnit?:string;
  schematic?: {displayedTag:string;manufacturer:string;catalogNumber:string;technical:string[];referenceCount:number;references:Record<string,unknown>[];componentFacts?:Record<string,unknown>[];unresolvedFields:string[];sourceKind?:"device_label"|"symbol_properties"|"text_annotation"};
  electrical?: {
    deviceTag:string; sourceItemReference:string; description:string; manufacturer:string; catalogNumber:string|null; sourceCatalogNumberText?:string;
    sourceQuantityValue:string|null; sourceQuantityText:string;
    catalogNumberBasis:string; catalogNumberValidation:string; unresolvedFields:string[];
    fieldEvidence:Record<string,unknown>; sourceEntityId:string; sourceHandle:string;
    sourceSha256:string; sourceSnapshotId:string;
  };
};

export type CandidateReview = { checked: boolean; note: string };

export type SessionPriceDraft = {unitPrice: string; currency: string; priceMode: string};

export type SessionCalculatedPrice = {
  sourceKey: string; review: CandidateReview; draft: SessionPriceDraft;
  calculation: {result: PriceCalculationResult; calculationId: string};
};

export type SessionPriceCache = Record<string, Record<string, SessionCalculatedPrice>>;

export type CadTask = "candidates" | "measurements" | "evidence";

export type CadTaskScope = "all" | "length" | "area" | "symbols" | "components" | "electrical_schematic" | "electrical_parts_list" | "measure_length" | "measure_area" | "measure_count" | "segments" | "annotations" | "dimensions" | "text" | "layerRecords" | "polygons" | "document_page";

export type CadTaskDraft = {task: CadTask; scope: CadTaskScope; layer: string; textFilter: string; reviewNote: string; outputName: string};

export type CadTaskTemplate={id:string;name:string;favorite:boolean;updatedAt:string;draft:CadTaskDraft};

export type CadPriceReceipt={runId:string;candidateId:string;sourceKey:string;review:CandidateReview;draft:SessionPriceDraft;resultId:string;resultSha256:string;savedAt:string};

export type MpolygonBoundarySummary = {loops: number; outerRings: number; holes: number; annotations: number; curvedVertices: number; sourceSrid: string; quantityEligible: false};

export type CadCostResult = {
  sha256?:string;
  result: Record<string, unknown>;
  resultId: string;
};

export type CadHistorySummary = {taskId: string; title: string; createdAt: string; updatedAt: string; lastOpenedAt?: string;
  origin: "application" | "legacy_tool_result"; primaryResultId: string; drawing: CadDrawing; descriptor: Record<string, unknown>; repeatable?:boolean};

export type CadHistoryPage = {tasks: CadHistorySummary[]; page: {cursor: string | null; legacyCursor: string | null;mode?:"unified";query?:string;limit?:number;offset?:number;total?:number;hasNext?:boolean}};

export type CadOpenedHistory = {task: CadHistorySummary & {inspectionResultId?: string; resultRefs: Array<{resultId: string; sha256: string}>};
  results: Array<CadCostResult & {request: Record<string, unknown>}>};

export type CadAnalysisRun = {id: string; name: string; createdAt: string; drawing: CadDrawing; draft: CadTaskDraft; inspection: CadCostResult;
  response: CadCostResult; rows: CadCandidate[]; sourceRows: Record<string, unknown>[]; blocked: Record<string, unknown>[];
  reviews: Record<string, CandidateReview>; selectedCandidateId?: string; primaryResultId: string; analysisResultIds: string[];
  annotationResultIds: string[]; geometryResultIds: string[]; colorGroups: CadColorGroup[]; sourceFragments?: boolean; historyOrigin?: "application" | "legacy_tool_result";
  reviewDrawing?: Record<string, unknown>; repeatable?:boolean};

export type CadBackgroundJob={jobId:string;fileId:string;sourceSha256:string;draft:CadTaskDraft;status:"queued"|"running"|"completed"|"failed"|"canceled";
  applicationKind?:"cad-takeoff"|"cad-document-page";currentStepId?:string;attempts:number;createdAt:string;updatedAt:string;resultRefs:Array<{stepId:string;resultId:string;sha256:string}>};

export type CadTaskPlanChoice={id:string;title:string;description:string;draft:CadTaskDraft;request:ReturnType<typeof cadBackgroundTaskRequest>|ReturnType<typeof cadDocumentBackgroundRequest>};

export type CadTaskPlan={resultId:string;resultSha256:string;summary:string;uncoveredInstructions:string[];selectedIds:string[];choices:CadTaskPlanChoice[];contextFingerprint:string;modelId:string;intent?:import('./planningIntent').CadTaskPlanIntent;intentReview?:import('./planningIntent').CadTaskPlanIntentReview};

export type CadColorGroup = {id: string; label: string; color: string; recordIds: string[]};

export type CsvLocalization = {headers: Record<string, string>; values: Record<string, string>};
