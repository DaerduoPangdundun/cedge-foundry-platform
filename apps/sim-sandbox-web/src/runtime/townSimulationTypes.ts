export type ResourceKind = "power" | "water" | "food" | "labor" | "budget";

export interface ResourceMeter {
  readonly kind: ResourceKind;
  readonly label: string;
  readonly unit: string;
  readonly current: number;
  readonly capacity: number;
  readonly trendPerHour: number;
  readonly warningAt: number;
}

export type DistrictKind = "residential" | "civic" | "industry" | "market" | "utility";

export interface TownDistrict {
  readonly id: string;
  readonly name: string;
  readonly kind: DistrictKind;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly population: number;
  readonly employment: number;
  readonly health: number;
  readonly stress: number;
}

export interface TownFacility {
  readonly id: string;
  readonly name: string;
  readonly kind: "power" | "water" | "warehouse" | "clinic" | "market";
  readonly x: number;
  readonly y: number;
  readonly load: number;
  readonly serviceCapacity?: number;
  readonly serviceDemandCount?: number;
  readonly serviceQueueState?: "clear" | "watch" | "critical";
  readonly serviceServedCount?: number;
  readonly serviceWaitingCount?: number;
}

export type TownResidentCohortKind = "child" | "elder" | "worker" | "merchant" | "planner" | "patient";

export interface TownResidentCohort {
  readonly id: string;
  readonly objectTypeId?: string;
  readonly name: string;
  readonly kind: TownResidentCohortKind;
  readonly districtId: string;
  readonly homeDistrictId: string;
  readonly workDistrictId?: string;
  readonly size: number;
  readonly health: number;
  readonly stress: number;
  readonly mobility: number;
  readonly serviceNeed: number;
}

export interface TownResidentSample {
  readonly behaviorConfidence?: number;
  readonly behaviorCoverage?: "covered" | "open";
  readonly behaviorIntent?: "commute" | "recover" | "review_identity" | "seek_care" | "stabilize_household" | "work";
  readonly behaviorPriority?: "low" | "medium" | "high";
  readonly id: string;
  readonly householdId?: string;
  readonly identityReadiness?: "linked" | "partial" | "unlinked";
  readonly objectTypeId?: string;
  readonly ontologyTypeId?: string;
  readonly name: string;
  readonly cohortId: string;
  readonly kind: TownResidentCohortKind;
  readonly homeDistrictId: string;
  readonly currentDistrictId: string;
  readonly workDistrictId?: string;
  readonly health: number;
  readonly stress: number;
  readonly mobility: number;
  readonly serviceFacilityId?: string;
  readonly serviceNeed: number;
  readonly serviceOutcome?: "none" | "served" | "waiting";
  readonly serviceWaitPressure?: number;
  readonly routinePhase: "home" | "commute" | "work" | "service";
  readonly traits?: TownResidentTraits;
  readonly unreviewedIdentityRisk?: number;
}

export interface TownResidentHousehold {
  readonly id: string;
  readonly objectTypeId?: string;
  readonly name: string;
  readonly homeDistrictId: string;
  readonly residentIds: readonly string[];
  readonly budgetPressure: number;
  readonly careNeed: number;
  readonly incomeStability: number;
  readonly resourceNeed: number;
  readonly stress: number;
}

export interface TownResidentTraits {
  readonly behaviorSeed: number;
  readonly carePriority: number;
  readonly mobilityPreference: number;
  readonly resourcePriority: ResourceKind;
  readonly serviceDemandWeight: number;
  readonly stressSensitivity: number;
  readonly tags: readonly string[];
}

export interface TownFlow {
  readonly id: string;
  readonly kind: ResourceKind;
  readonly label: string;
  readonly from: Point2D;
  readonly to: Point2D;
  readonly progress: number;
  readonly intensity: number;
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface TownEvent {
  readonly id: string;
  readonly severity: "info" | "watch" | "risk";
  readonly title: string;
  readonly detail?: string;
  readonly impactValue?: number;
  readonly districtId?: string;
  readonly tick: number;
}

export interface TownRecommendation {
  readonly id: string;
  readonly actionTypeId: string;
  readonly confidence: number;
  readonly evidenceEventId?: string;
  readonly evidenceSource?: "policy_event" | "proposal_evidence";
  readonly estimatedCost?: number;
  readonly expectedUnmetDemandAfter?: number;
  readonly expectedUnmetDemandReduction?: number;
  readonly parameters: Record<string, unknown>;
  readonly priorityScore?: number;
  readonly rationale: string;
  readonly strategy?: "conservative" | "aggressive" | "buffer";
  readonly targetObjectIds: readonly string[];
  readonly title: string;
}

export interface TownRecommendationPreview {
  readonly confidence: number;
  readonly cost: number;
  readonly label: string;
  readonly projectedRelief: number;
  readonly score: number;
  readonly source?: "backend_evidence" | "backend_preview" | "client_projection" | "dry_run" | "local";
  readonly stressDelta?: number;
  readonly tickTo?: number;
  readonly verdict: "strong" | "balanced" | "weak";
}

export interface TownResidentImpactTrace {
  readonly id: string;
  readonly name: string;
  readonly kind: TownResidentCohortKind;
  readonly ontologyTypeId?: string;
  readonly routinePhase: TownResidentSample["routinePhase"];
  readonly stressDelta: number;
  readonly serviceNeedDelta: number;
}

export interface TownResidentHouseholdImpactTrace {
  readonly id: string;
  readonly name: string;
  readonly budgetPressureDelta?: number;
  readonly careNeedDelta: number;
  readonly incomeStabilityDelta?: number;
  readonly resourceNeedDelta: number;
  readonly stressDelta: number;
}

export type TownResidentLifecycleEventType =
  | "baseline"
  | "dossier_reviewed"
  | "entered"
  | "exited"
  | "household_changed"
  | "identity_drift"
  | "moved"
  | "phase_changed";

export interface TownResidentLifecycleEvent {
  readonly detail: string;
  readonly id: string;
  readonly residentId: string;
  readonly residentLabel: string;
  readonly severity: "info" | "watch" | "risk";
  readonly tick: number;
  readonly type: TownResidentLifecycleEventType;
}

export interface TownBranchComparisonRow {
  readonly actionId: string;
  readonly label: string;
  readonly rank: number;
  readonly score: number;
  readonly strategy?: TownRecommendation["strategy"];
  readonly source: NonNullable<TownRecommendationPreview["source"]>;
  readonly stressDelta?: number;
  readonly verdict: TownRecommendationPreview["verdict"];
}

export interface TownActionImpact {
  readonly id: string;
  readonly actionTitle: string;
  readonly householdCareNeedDelta?: number;
  readonly householdBudgetPressureDelta?: number;
  readonly householdImpactTraces?: readonly TownResidentHouseholdImpactTrace[];
  readonly householdIncomeStabilityDelta?: number;
  readonly householdResourceNeedDelta?: number;
  readonly householdStressDelta?: number;
  readonly residentLifecycleEvents?: readonly TownResidentLifecycleEvent[];
  readonly residentCareEffectiveness?: TownResidentCareEffectivenessBackendSummary;
  readonly residentImpactTraces?: readonly TownResidentImpactTrace[];
  readonly residentServiceNeedDelta?: number;
  readonly residentStressDelta?: number;
  readonly resourceDelta: number;
  readonly stressDelta: number;
  readonly strainedHouseholdDelta?: number;
  readonly strainedResidentDelta?: number;
  readonly strainedDistrictDelta: number;
  readonly tickFrom: number;
  readonly tickTo: number;
  readonly verdict: "improved" | "mixed" | "worse" | "neutral";
}

export interface TownDecisionSignal {
  readonly label: string;
  readonly tone: "good" | "neutral" | "warn";
  readonly value: string;
}

export interface TownExecutionCommandTrace {
  readonly actionId?: string;
  readonly detail: string;
  readonly isExecutable: boolean;
  readonly label: string;
  readonly provenanceReviewed?: boolean;
  readonly source: "execution_plan" | "history_repair";
}

export interface TownDecisionTrace {
  readonly actor: "autopilot" | "manual" | "planner";
  readonly command?: TownExecutionCommandTrace;
  readonly reason: string;
  readonly signals: readonly TownDecisionSignal[];
}

export interface TownBranchHistoryEntry {
  readonly id: string;
  readonly actionEvidenceEventId?: string;
  readonly actionEvidenceSource?: TownRecommendation["evidenceSource"];
  readonly actionId?: string;
  readonly actionParameters?: Record<string, unknown>;
  readonly actionTitle: string;
  readonly actionTypeId?: string;
  readonly commitAuthority?: "backend_ledger" | "client_projection";
  readonly decisionTrace?: TownDecisionTrace;
  readonly previewScore?: number;
  readonly previewSource?: TownRecommendationPreview["source"];
  readonly previewStressDelta?: number;
  readonly householdCareNeedDelta?: number;
  readonly householdBudgetPressureDelta?: number;
  readonly householdImpactTraces?: readonly TownResidentHouseholdImpactTrace[];
  readonly householdIncomeStabilityDelta?: number;
  readonly householdResourceNeedDelta?: number;
  readonly householdStressDelta?: number;
  readonly residentLifecycleEvents?: readonly TownResidentLifecycleEvent[];
  readonly residentCareEffectiveness?: TownResidentCareEffectivenessBackendSummary;
  readonly residentImpactTraces?: readonly TownResidentImpactTrace[];
  readonly residentServiceNeedDelta?: number;
  readonly residentStressDelta?: number;
  readonly resourceDelta: number;
  readonly stressDelta: number;
  readonly strainedHouseholdDelta?: number;
  readonly strainedResidentDelta?: number;
  readonly strainedDistrictDelta: number;
  readonly strategy?: TownRecommendation["strategy"];
  readonly targetObjectIds: readonly string[];
  readonly tickFrom: number;
  readonly tickTo: number;
  readonly verdict: TownActionImpact["verdict"];
}

export type TownSimulationSourceMode = "api" | "draft" | "error";
export type TownSimulationSourceAuthority = "backend_ledger" | "client_projection";

export interface TownSimulationSource {
  readonly authority?: TownSimulationSourceAuthority;
  readonly committedTicks?: number;
  readonly mode: TownSimulationSourceMode;
  readonly label: string;
  readonly detail?: string;
  readonly lastCommittedTick?: number;
  readonly runId?: string;
  readonly loadedAt?: string;
}

export interface PolicyLever {
  readonly activeEffectCount?: number;
  readonly activeEffectEvidenceEventIds?: readonly string[];
  readonly activeEffectEvidenceSources?: readonly string[];
  readonly activeEffectIds?: readonly string[];
  readonly activeEffectPriorityScores?: readonly number[];
  readonly effectStatus?: "active" | "cancelled" | "expired";
  readonly id: string;
  readonly lastAppliedTick?: number;
  readonly label: string;
  readonly remainingTicks?: number;
  readonly source?: "api" | "draft";
  readonly value: number;
  readonly unit: string;
}

export interface TownSimulationSnapshot {
  readonly id: string;
  readonly label: string;
  readonly tick: number;
  readonly simulatedHour: number;
  readonly speed: number;
  readonly resources: readonly ResourceMeter[];
  readonly districts: readonly TownDistrict[];
  readonly facilities: readonly TownFacility[];
  readonly facilityBottleneck?: TownFacilityBottleneckBackendSummary;
  readonly residentCohorts: readonly TownResidentCohort[];
  readonly residentHouseholds?: readonly TownResidentHousehold[];
  readonly residentSamples: readonly TownResidentSample[];
  readonly flows: readonly TownFlow[];
  readonly events: readonly TownEvent[];
  readonly recommendations: readonly TownRecommendation[];
  readonly policyAffordability?: TownPolicyAffordability;
  readonly policyEffectEvidence?: TownPolicyEffectEvidenceBackendSummary;
  readonly policyLifecycle?: TownPolicyLifecycleBackendSummary;
  readonly policyLevers: readonly PolicyLever[];
  readonly residentBehaviorCoverage?: TownResidentBehaviorCoverageBackendSummary;
  readonly residentBehaviorIntent?: TownResidentBehaviorIntentBackendSummary;
  readonly residentCareEffectiveness?: TownResidentCareEffectivenessBackendSummary;
  readonly residentCareQueue?: TownResidentCareQueueBackendSummary;
  readonly residentDossierQueue?: TownResidentDossierQueueBackendSummary;
  readonly residentHouseholdPressure?: TownResidentHouseholdPressureBackendSummary;
  readonly residentIdentityContinuity?: TownResidentIdentityContinuityBackendSummary;
  readonly residentLifecycle?: TownResidentLifecycleBackendSummary;
  readonly residentOntologyReadiness?: TownResidentOntologyReadinessBackendSummary;
  readonly residentPolicyEffects?: TownResidentPolicyEffectsBackendSummary;
  readonly residentSelection?: TownResidentSelectionBackendSummary;
  readonly residentServiceOutcome?: TownResidentServiceOutcomeBackendSummary;
  readonly residentStateView?: TownResidentStateViewBackendSummary;
  readonly runHealth?: TownRunHealth;
  readonly source: TownSimulationSource;
}

export interface TownPolicyAffordability {
  readonly affordableCount: number;
  readonly budgetCurrent: number;
  readonly budgetWarningLevel: number;
  readonly recommendationCount: number;
  readonly state: "clear" | "watch" | "critical";
  readonly topCost: number;
  readonly totalCost: number;
  readonly unaffordableCount: number;
}

export interface TownRunHealth {
  readonly blockers: number;
  readonly score: number;
  readonly state: "ready" | "watch" | "blocked";
  readonly watches: number;
}

export interface TownPolicyEffectEvidenceBackendSummary {
  readonly activeEffectCount: number;
  readonly evidenceBackedEffectCount: number;
  readonly missingEvidenceEffectCount: number;
  readonly state: "clear" | "covered" | "missing";
}

export interface TownPolicyLifecycleBackendSummary {
  readonly activeEffectCount: number;
  readonly averagePriorityScore?: number;
  readonly maxRemainingTicks: number;
  readonly priorityScoredEffectCount: number;
  readonly state: "clear" | "active" | "expiring";
}

export interface TownFacilityBottleneckBackendSummary {
  readonly bottleneckCount: number;
  readonly shortageResources: readonly ResourceKind[];
  readonly state: "clear" | "watch" | "critical";
  readonly topFacilityId?: string;
  readonly topFacilityKind?: TownFacility["kind"];
  readonly topFacilityLabel?: string;
  readonly topLoadLoss: number;
  readonly topResourceKinds: readonly ResourceKind[];
  readonly topScore: number;
  readonly totalLoadLoss: number;
}

export interface TownResidentCareQueueBackendSummary {
  readonly criticalCount: number;
  readonly queueState: "clear" | "watch" | "critical";
  readonly residentCount: number;
  readonly watchCount: number;
}

export interface TownResidentCareEffectivenessBackendSummary {
  readonly affectedTargets: number;
  readonly improvedTargets: number;
  readonly runsWithOutcome: number;
  readonly serviceNeedDelta: number;
  readonly state: "empty" | "effective" | "mixed" | "worsening";
  readonly stressDelta: number;
  readonly worsenedTargets: number;
}

export interface TownResidentBehaviorIntentBackendSummary {
  readonly attentionState: "stable" | "watch" | "risk";
  readonly highPriorityCount: number;
  readonly reviewIdentityCount: number;
  readonly seekCareCount: number;
  readonly stabilizeHouseholdCount: number;
  readonly totalResidents: number;
  readonly workOrCommuteCount: number;
}

export interface TownResidentBehaviorCoverageBackendSummary {
  readonly coveredCount: number;
  readonly highCoveredCount: number;
  readonly highIntentCount: number;
  readonly missedHighCount: number;
  readonly state: "idle" | "covered" | "partial" | "missed";
  readonly totalIntentCount: number;
}

export interface TownResidentDossierQueueBackendSummary {
  readonly activeCount: number;
  readonly queueState: "clear" | "active" | "risk";
  readonly quietCount: number;
  readonly riskCount: number;
  readonly reviewedRiskCount: number;
  readonly totalResidents: number;
  readonly unreviewedRiskCount: number;
}

export interface TownResidentHouseholdPressureBackendSummary {
  readonly criticalCount: number;
  readonly householdCount: number;
  readonly queueState: "clear" | "watch" | "critical";
  readonly watchCount: number;
}

export interface TownResidentOntologyReadinessBackendSummary {
  readonly districtLinkedCount: number;
  readonly householdLinkedCount: number;
  readonly missingCount: number;
  readonly ontologyLinkedCount: number;
  readonly state: "ready" | "watch" | "blocking";
  readonly totalResidents: number;
  readonly traitReadyCount: number;
  readonly uniqueOntologyTypeCount: number;
}

export interface TownResidentIdentityContinuityBackendSummary {
  readonly enteredCount: number;
  readonly exitedCount: number;
  readonly householdChangedCount: number;
  readonly locationChangedCount: number;
  readonly ontologyChangedCount: number;
  readonly phaseChangedCount: number;
  readonly retainedCount: number;
  readonly state: "baseline" | "stable" | "watch" | "broken";
  readonly totalResidents: number;
  readonly traitSeedChangedCount: number;
}

export interface TownResidentLifecycleBackendSummary {
  readonly enteredCount: number;
  readonly eventCount: number;
  readonly exitedCount: number;
  readonly identityDriftCount: number;
  readonly movedCount: number;
  readonly phaseChangedCount: number;
  readonly state: "baseline" | "quiet" | "active" | "risk";
}

export interface TownResidentServiceOutcomeBackendSummary {
  readonly capacity: number;
  readonly demandCount: number;
  readonly evidenceEventCount: number;
  readonly evidenceState: "clear" | "covered" | "missing";
  readonly missingEvidenceCount: number;
  readonly servedCount: number;
  readonly state: "idle" | "served" | "queued" | "overloaded";
  readonly utilization: number;
  readonly waitingCount: number;
}

export interface TownResidentPolicyEffectsBackendSummary {
  readonly activeCount: number;
  readonly householdIncomeCount: number;
  readonly residentReliefCount: number;
  readonly serviceCount: number;
  readonly state: "idle" | "active" | "broad";
}

export interface TownResidentSelectionBackendSummary {
  readonly attentionState: "stable" | "watch" | "risk";
  readonly evidenceEventId?: string;
  readonly evidenceSource?: "policy_event";
  readonly focusedResidentId?: string;
  readonly focusedResidentLabel?: string;
  readonly manualActionId: "resident_dossier_review" | "resident_relief";
  readonly pressureScore: number;
  readonly reason: "care_pressure" | "default" | "identity_risk" | "watch";
}

export interface TownResidentStateViewBackendSummary {
  readonly attentionState: "stable" | "watch" | "risk";
  readonly linkedIdentityCount: number;
  readonly partialIdentityCount: number;
  readonly riskCount: number;
  readonly totalResidents: number;
  readonly unlinkedIdentityCount: number;
  readonly unreviewedRiskCount: number;
  readonly watchCount: number;
}
