import type { ActionTypeDefinition, ActionTypeValidationResponse } from "#shared/actions";
import type {
  SimulationCapabilitiesResponse,
  SimulationMetric,
  SimulationProposalEvidenceResponse,
  SimulationRun,
  SimulationScenario,
  SimulationShadowComparisonResponse,
  SimulationTickPreviewResponse
} from "#shared/simulation";
import type {
  VertexGraphScenarioObjective,
  VertexGraphScenarioParameter,
  VertexGraphScenarioRunParameter,
  VertexGraphState
} from "#shared/vertex";
import { vertexGraphScenarioRunParameterValue } from "#shared/vertex";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import {
  advanceVertexScenarioTick,
  compareVertexScenarioRuns,
  createVertexScenarioRun,
  listVertexActionTypes,
  listVertexScenarioMetrics,
  listVertexScenarioRuns,
  listVertexScenarios,
  loadVertexScenarioProposalEvidence,
  loadVertexSimulationCapabilities,
  previewVertexScenarioTick,
  validateVertexScenarioAction
} from "../client/vertexClient";
import {
  buildVertexScenarioActionIntents,
  rankVertexScenarioCandidates,
  vertexActionDefaultParameters,
  vertexScenarioActionIssues,
  type VertexScenarioCandidateRanking
} from "../domain/vertexScenarioModel";
import { useI18n } from "../../../i18n/context";

export interface VertexScenarioRuntime {
  scenarios: SimulationScenario[];
  runs: SimulationRun[];
  metrics: SimulationMetric[];
  actionTypes: ActionTypeDefinition[];
  actionValidations: ActionTypeValidationResponse[];
  capabilities: SimulationCapabilitiesResponse | null;
  proposalEvidence: SimulationProposalEvidenceResponse | null;
  comparison: SimulationShadowComparisonResponse | null;
  rankings: VertexScenarioCandidateRanking[];
  tickPreview: SimulationTickPreviewResponse | null;
  loading: boolean;
  selectScenario(scenarioId: string): void;
  setParameter(name: string, value: VertexGraphScenarioRunParameter): void;
  addActionStep(actionTypeId: string): void;
  removeActionStep(stepId: string): void;
  setActionTarget(stepId: string, layerId: string): void;
  setActionParameter(stepId: string, name: string, value: VertexGraphScenarioParameter): void;
  addObjective(metricKey: string): void;
  updateObjective(objectiveId: string, patch: Partial<VertexGraphScenarioObjective>): void;
  removeObjective(objectiveId: string): void;
  selectRun(runId: string): void;
  setBaselineRun(runId: string): void;
  run(): Promise<void>;
  previewTick(): Promise<void>;
  advanceTick(): Promise<void>;
  compare(): Promise<void>;
  rankCandidates(): Promise<void>;
  refreshRuns(): Promise<void>;
}

function defaultParameters(scenario: SimulationScenario | undefined): Record<string, VertexGraphScenarioRunParameter> {
  if (!scenario) return {};
  return Object.fromEntries(Object.entries(scenario.parameters).flatMap(([key, value]) => {
    const parsed = vertexGraphScenarioRunParameterValue(value);
    return parsed === undefined ? [] : [[key, parsed] as const];
  }));
}

function identifier(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function useVertexScenarioRuntime(input: {
  projectId: string;
  activeResource: PlatformProjectResourceRecord | null;
  graph: VertexGraphState | null;
  canWrite: boolean;
  updateGraph: (updater: (graph: VertexGraphState) => VertexGraphState) => void;
  setNotice: (notice: string) => void;
}): VertexScenarioRuntime {
  const i18n = useI18n();
  const { activeResource, canWrite, graph, projectId, setNotice, updateGraph } = input;
  const [scenarios, setScenarios] = useState<SimulationScenario[]>([]);
  const [runs, setRuns] = useState<SimulationRun[]>([]);
  const [metrics, setMetrics] = useState<SimulationMetric[]>([]);
  const [actionTypes, setActionTypes] = useState<ActionTypeDefinition[]>([]);
  const [actionValidations, setActionValidations] = useState<ActionTypeValidationResponse[]>([]);
  const [capabilities, setCapabilities] = useState<SimulationCapabilitiesResponse | null>(null);
  const [proposalEvidence, setProposalEvidence] = useState<SimulationProposalEvidenceResponse | null>(null);
  const [comparison, setComparison] = useState<SimulationShadowComparisonResponse | null>(null);
  const [candidateComparisons, setCandidateComparisons] = useState<Map<string, SimulationShadowComparisonResponse>>(new Map());
  const [tickPreview, setTickPreview] = useState<SimulationTickPreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const scenarioId = graph?.scenario?.scenarioId ?? "";
  const runId = graph?.scenario?.runId ?? "";
  const activeScenario = scenarios.find((scenario) => scenario.scenarioId === scenarioId);
  const rankings = useMemo(() => graph?.scenario
    ? rankVertexScenarioCandidates(graph.scenario, candidateComparisons)
    : [], [candidateComparisons, graph?.scenario]);

  useEffect(() => {
    if (!projectId) {
      setScenarios([]);
      setCapabilities(null);
      return;
    }
    void Promise.all([listVertexScenarios(projectId), loadVertexSimulationCapabilities()])
      .then(([scenarioResponse, capabilityResponse]) => {
        setScenarios(scenarioResponse.scenarios);
        setCapabilities(capabilityResponse);
      })
      .catch(() => {
        setScenarios([]);
        setCapabilities(null);
      });
  }, [projectId]);

  useEffect(() => {
    if (!projectId || !activeResource) {
      setActionTypes([]);
      return;
    }
    void listVertexActionTypes(projectId, activeResource.resourceId)
      .then((response) => setActionTypes(response.actionTypes))
      .catch(() => setActionTypes([]));
  }, [activeResource, projectId]);

  const refreshRuns = useCallback(async () => {
    if (!projectId || !scenarioId) {
      setRuns([]);
      return;
    }
    const response = await listVertexScenarioRuns(projectId, scenarioId);
    setRuns(response.runs);
  }, [projectId, scenarioId]);

  useEffect(() => { void refreshRuns().catch(() => setRuns([])); }, [refreshRuns]);

  useEffect(() => {
    setProposalEvidence(null);
    if (!projectId || !runId) {
      setMetrics([]);
      return;
    }
    void Promise.all([
      listVertexScenarioMetrics(projectId, runId),
      loadVertexScenarioProposalEvidence(projectId, runId).catch(() => null)
    ]).then(([metricResponse, evidence]) => {
      setMetrics(metricResponse.items);
      setProposalEvidence(evidence);
    }).catch(() => setMetrics([]));
  }, [projectId, runId]);

  const selectScenario = useCallback((nextScenarioId: string) => {
    const scenario = scenarios.find((candidate) => candidate.scenarioId === nextScenarioId);
    updateGraph((current) => ({
      ...current,
      scenario: nextScenarioId ? {
        scenarioId: nextScenarioId,
        comparisonRunIds: [],
        parameters: defaultParameters(scenario),
        metricKeys: [],
        actionSteps: [],
        objectives: [],
        candidates: []
      } : undefined
    }));
    setComparison(null);
    setCandidateComparisons(new Map());
    setActionValidations([]);
    setTickPreview(null);
  }, [scenarios, updateGraph]);

  const selectRun = useCallback((nextRunId: string) => {
    updateGraph((current) => current.scenario
      ? { ...current, scenario: { ...current.scenario, runId: nextRunId } }
      : current);
    setComparison(null);
    setTickPreview(null);
  }, [updateGraph]);

  const setBaselineRun = useCallback((baselineRunId: string) => {
    updateGraph((current) => current.scenario ? {
      ...current,
      scenario: { ...current.scenario, ...(baselineRunId ? { baselineRunId } : { baselineRunId: undefined }) }
    } : current);
    setComparison(null);
    setCandidateComparisons(new Map());
  }, [updateGraph]);

  const setParameter = useCallback((name: string, value: VertexGraphScenarioRunParameter) => {
    updateGraph((current) => current.scenario ? {
      ...current,
      scenario: { ...current.scenario, parameters: { ...current.scenario.parameters, [name]: value } }
    } : current);
  }, [updateGraph]);

  const addActionStep = useCallback((actionTypeId: string) => {
    const action = actionTypes.find((candidate) => candidate.id === actionTypeId);
    if (!action) return;
    updateGraph((current) => {
      if (!current.scenario || !current.layers.length) return current;
      const previous = current.scenario.actionSteps.at(-1);
      return {
        ...current,
        scenario: {
          ...current.scenario,
          actionSteps: [...current.scenario.actionSteps, {
            id: identifier("action"),
            actionTypeId,
            label: action.title,
            targetLayerId: current.layers[0]!.id,
            parameters: vertexActionDefaultParameters(action),
            dependsOnStepIds: previous ? [previous.id] : []
          }]
        }
      };
    });
    setActionValidations([]);
  }, [actionTypes, updateGraph]);

  const removeActionStep = useCallback((stepId: string) => {
    updateGraph((current) => current.scenario ? {
      ...current,
      scenario: {
        ...current.scenario,
        actionSteps: current.scenario.actionSteps
          .filter((step) => step.id !== stepId)
          .map((step) => ({ ...step, dependsOnStepIds: step.dependsOnStepIds.filter((id) => id !== stepId) }))
      }
    } : current);
    setActionValidations([]);
  }, [updateGraph]);

  const setActionTarget = useCallback((stepId: string, layerId: string) => {
    updateGraph((current) => current.scenario && current.layers.some((layer) => layer.id === layerId) ? {
      ...current,
      scenario: {
        ...current.scenario,
        actionSteps: current.scenario.actionSteps.map((step) => step.id === stepId ? { ...step, targetLayerId: layerId } : step)
      }
    } : current);
    setActionValidations([]);
  }, [updateGraph]);

  const setActionParameter = useCallback((stepId: string, name: string, value: VertexGraphScenarioParameter) => {
    updateGraph((current) => current.scenario ? {
      ...current,
      scenario: {
        ...current.scenario,
        actionSteps: current.scenario.actionSteps.map((step) => step.id === stepId
          ? { ...step, parameters: { ...step.parameters, [name]: value } }
          : step)
      }
    } : current);
    setActionValidations([]);
  }, [updateGraph]);

  const addObjective = useCallback((metricKey: string) => {
    const normalized = metricKey.trim();
    if (!normalized) return;
    updateGraph((current) => current.scenario ? {
      ...current,
      scenario: {
        ...current.scenario,
        metricKeys: Array.from(new Set([...current.scenario.metricKeys, normalized])),
        objectives: [...current.scenario.objectives, {
          id: identifier("objective"), metricKey: normalized, direction: "maximize", weight: 1
        }]
      }
    } : current);
    setCandidateComparisons(new Map());
  }, [updateGraph]);

  const updateObjective = useCallback((objectiveId: string, patch: Partial<VertexGraphScenarioObjective>) => {
    updateGraph((current) => current.scenario ? {
      ...current,
      scenario: {
        ...current.scenario,
        objectives: current.scenario.objectives.map((objective) => objective.id === objectiveId
          ? { ...objective, ...patch }
          : objective)
      }
    } : current);
    setCandidateComparisons(new Map());
  }, [updateGraph]);

  const removeObjective = useCallback((objectiveId: string) => {
    updateGraph((current) => current.scenario ? {
      ...current,
      scenario: { ...current.scenario, objectives: current.scenario.objectives.filter((item) => item.id !== objectiveId) }
    } : current);
    setCandidateComparisons(new Map());
  }, [updateGraph]);

  const validateActions = useCallback(async () => {
    if (!activeResource || !graph?.scenario) return [];
    const issues = vertexScenarioActionIssues({
      binding: graph.scenario,
      actions: actionTypes,
      layers: graph.layers,
      allowedActionTypeIds: activeScenario?.allowedActionTypeIds
    });
    if (issues.length) throw new Error(issues.map((issue) => issue.message).join(" "));
    const layerById = new Map(graph.layers.map((layer) => [layer.id, layer]));
    const validations = await Promise.all(graph.scenario.actionSteps.map((step) => {
      const target = layerById.get(step.targetLayerId)!;
      return validateVertexScenarioAction({
        projectId,
        resourceId: activeResource.resourceId,
        actionTypeId: step.actionTypeId,
        savedObjectSetId: target.savedObjectSetId,
        parameters: step.parameters
      });
    }));
    setActionValidations(validations);
    const blockers = validations.flatMap((validation) => validation.blockedReasons);
    if (blockers.length) throw new Error(i18n.t("vertex.actionPreflightBlocked", { issues: blockers.join(" ") }));
    return validations;
  }, [actionTypes, activeResource, activeScenario?.allowedActionTypeIds, graph, i18n, projectId]);

  const run = useCallback(async () => {
    if (!activeResource || !scenarioId || !graph?.scenario || !canWrite) return;
    setLoading(true);
    try {
      await validateActions();
      const response = await createVertexScenarioRun({
        projectId,
        resourceId: activeResource.resourceId,
        scenarioId,
        savedObjectSetId: graph.layers[0]?.savedObjectSetId,
        parameters: graph.scenario.parameters
      });
      setRuns((current) => [response.run, ...current.filter((item) => item.runId !== response.run.runId)]);
      updateGraph((current) => current.scenario ? {
        ...current,
        scenario: {
          ...current.scenario,
          runId: response.run.runId,
          candidates: [...current.scenario.candidates, {
            id: identifier("candidate"),
            label: `Case ${current.scenario.candidates.length + 1}`,
            runId: response.run.runId,
            createdAt: response.run.createdAt,
            parameters: { ...current.scenario.parameters },
            actionStepIds: current.scenario.actionSteps.map((step) => step.id)
          }].slice(-20)
        }
      } : current);
      setComparison(null);
      setTickPreview(null);
      setNotice(i18n.t("vertex.runCreated", { run: response.run.runId, count: graph.scenario.actionSteps.length }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("vertex.runCreateFailed"));
    } finally {
      setLoading(false);
    }
  }, [activeResource, canWrite, graph, i18n, projectId, scenarioId, setNotice, updateGraph, validateActions]);

  const scenarioIntents = useCallback(() => graph?.scenario
    ? buildVertexScenarioActionIntents(graph.scenario, graph.layers)
    : [], [graph]);

  const previewTick = useCallback(async () => {
    if (!projectId || !runId) return;
    setLoading(true);
    try {
      await validateActions();
      const preview = await previewVertexScenarioTick(projectId, runId, { intents: scenarioIntents() });
      setTickPreview(preview);
      setNotice(i18n.t("vertex.tickPreviewed", { tick: preview.tick.tickIndex, count: preview.intents.length }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("vertex.tickPreviewFailed"));
    } finally {
      setLoading(false);
    }
  }, [i18n, projectId, runId, scenarioIntents, setNotice, validateActions]);

  const advanceTick = useCallback(async () => {
    if (!projectId || !runId || !canWrite) return;
    setLoading(true);
    try {
      await validateActions();
      const response = await advanceVertexScenarioTick(projectId, runId, { intents: scenarioIntents() });
      setRuns((current) => current.map((run) => run.runId === runId ? response.run : run));
      setTickPreview(null);
      const [metricResponse, evidence] = await Promise.all([
        listVertexScenarioMetrics(projectId, runId),
        loadVertexScenarioProposalEvidence(projectId, runId).catch(() => null)
      ]);
      setMetrics(metricResponse.items);
      setProposalEvidence(evidence);
      setNotice(i18n.t("vertex.tickCommitted", { tick: response.tick.tickIndex, count: response.intents.length }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("vertex.tickCommitFailed"));
    } finally {
      setLoading(false);
    }
  }, [canWrite, i18n, projectId, runId, scenarioIntents, setNotice, validateActions]);

  const compare = useCallback(async () => {
    const baselineRunId = graph?.scenario?.baselineRunId;
    if (!projectId || !runId || !baselineRunId || baselineRunId === runId) return;
    setLoading(true);
    try {
      const result = await compareVertexScenarioRuns({ projectId, runId, baselineRunId, metricKeys: graph?.scenario?.metricKeys });
      setComparison(result);
      setCandidateComparisons((current) => new Map(current).set(runId, result));
      updateGraph((current) => current.scenario ? {
        ...current,
        scenario: { ...current.scenario, comparisonRunIds: Array.from(new Set([...current.scenario.comparisonRunIds, runId, baselineRunId])) }
      } : current);
      setNotice(i18n.t("vertex.metricDeltasCompared", { count: result.metrics.length }));
    } catch (error) {
      setComparison(null);
      setNotice(error instanceof Error ? error.message : i18n.t("vertex.runCompareFailed"));
    } finally {
      setLoading(false);
    }
  }, [graph?.scenario, i18n, projectId, runId, setNotice, updateGraph]);

  const rankCandidates = useCallback(async () => {
    const binding = graph?.scenario;
    const baselineRunId = binding?.baselineRunId;
    if (!binding || !baselineRunId || !binding.objectives.length) return;
    setLoading(true);
    try {
      const candidates = binding.candidates.filter((candidate) => candidate.runId !== baselineRunId);
      const results = await Promise.all(candidates.map(async (candidate) => [
        candidate.runId,
        await compareVertexScenarioRuns({
          projectId,
          runId: candidate.runId,
          baselineRunId,
          metricKeys: binding.objectives.map((objective) => objective.metricKey)
        })
      ] as const));
      setCandidateComparisons(new Map(results));
      setNotice(i18n.t("vertex.candidatesRanked", { count: results.length }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : i18n.t("vertex.rankFailed"));
    } finally {
      setLoading(false);
    }
  }, [graph?.scenario, i18n, projectId, setNotice]);

  return {
    scenarios, runs, metrics, actionTypes, actionValidations, capabilities, proposalEvidence,
    comparison, rankings, tickPreview, loading, selectScenario, setParameter, addActionStep,
    removeActionStep, setActionTarget, setActionParameter, addObjective, updateObjective, removeObjective,
    selectRun, setBaselineRun, run, previewTick, advanceTick, compare, rankCandidates, refreshRuns
  };
}
