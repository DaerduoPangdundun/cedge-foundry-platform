import { Button, Callout, HTMLSelect, Icon, Spinner, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type { PlatformAgentPublishedFunctionSummary } from "#shared/agents";
import type {
  LogicEvalSuiteDefinition,
  LogicEvalEvaluatorCatalogResponse,
  LogicEvalEvaluatorDefinition,
  LogicEvalSuiteResponse,
  LogicEvalSuiteRunResponse,
  LogicEvalSuiteRunRequest,
  LogicEvalSuiteUpdateRequest,
  LogicFunctionDefinition,
  LogicRegistryResponse
} from "#shared/logic";
import type {
  OntologyCatalogResponse,
  OntologyLinkDefinition,
  OntologyObjectTypeDefinition,
  OntologyRegistryResponse
} from "#shared/ontology";
import { useI18n } from "../../../i18n/context";
import { apiGet, apiPost, apiPut } from "../../../shared/api";
import { loadAllProjectResources } from "../../../shared/projectResourcePagination";
import type { PlatformProjectResourceRecord } from "../../../shared/types";
import { AgentEvaluationSuiteView } from "./AgentEvaluationSuiteView";
import { AgentEvaluationCreateDialog } from "./AgentEvaluationCreateDialog";
import { AgentEvaluationSuiteEditor } from "./AgentEvaluationSuiteEditor";
import "./AgentEvaluationPanel.css";

function registryUrl(projectId: string): string {
  const params = new URLSearchParams({ projectId });
  return `/api/logic/functions?${params}`;
}

function evalRunUrl(projectId: string): string {
  const params = new URLSearchParams({ projectId });
  return `/api/logic/eval-runs?${params}`;
}

function evalSuiteUrl(projectId: string): string {
  return `/api/logic/eval-suites?${new URLSearchParams({ projectId })}`;
}

function evalSuiteUpdateUrl(projectId: string, suiteId: string): string {
  return `/api/logic/eval-suites/${encodeURIComponent(suiteId)}?${new URLSearchParams({ projectId })}`;
}

function evaluatorCatalogUrl(projectId: string, functionId: string): string {
  return `/api/logic/evaluators?${new URLSearchParams({ projectId, functionId })}`;
}

function ontologyCatalogUrl(projectId: string): string {
  return `/api/ontology/catalog?${new URLSearchParams({ projectId, scope: "project" })}`;
}

export function AgentEvaluationPanel({
  projectId,
  publishedFunction,
  onOpenFunction
}: {
  projectId: string | null;
  publishedFunction?: PlatformAgentPublishedFunctionSummary;
  onOpenFunction: (publishedFunction: PlatformAgentPublishedFunctionSummary) => void;
}) {
  const i18n = useI18n();
  const [registry, setRegistry] = useState<LogicRegistryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [evaluatorDefinitions, setEvaluatorDefinitions] = useState<LogicEvalEvaluatorDefinition[]>([]);
  const [ontologyObjectTypes, setOntologyObjectTypes] = useState<OntologyObjectTypeDefinition[]>([]);
  const [ontologyLinks, setOntologyLinks] = useState<OntologyLinkDefinition[]>([]);
  const [resultDatasets, setResultDatasets] = useState<PlatformProjectResourceRecord[]>([]);
  const [activeSuiteId, setActiveSuiteId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LogicEvalSuiteRunResponse | null>(null);
  const functionId = publishedFunction?.functionId ?? "";

  useEffect(() => {
    let cancelled = false;
    if (!editOpen || !projectId || !functionId) return undefined;
    void apiGet<LogicEvalEvaluatorCatalogResponse>(evaluatorCatalogUrl(projectId, functionId))
      .then((response) => {
        if (!cancelled) setEvaluatorDefinitions(response.evaluators ?? []);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : i18n.t("agentStudio.evaluation.evaluatorLoadFailed"));
      });
    return () => { cancelled = true; };
  }, [editOpen, functionId, i18n, projectId]);

  useEffect(() => {
    let cancelled = false;
    if (!editOpen || !projectId) return undefined;
    void apiGet<OntologyCatalogResponse | OntologyRegistryResponse>(ontologyCatalogUrl(projectId))
      .then((response) => {
        if (cancelled) return;
        setOntologyObjectTypes("canonicalObjectTypes" in response
          ? response.canonicalObjectTypes
          : response.objectTypes);
        setOntologyLinks(response.links);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error
          ? cause.message
          : i18n.t("agentStudio.evaluation.ontologyLoadFailed"));
      });
    return () => { cancelled = true; };
  }, [editOpen, i18n, projectId]);

  useEffect(() => {
    const controller = new AbortController();
    if (!editOpen || !projectId) {
      setResultDatasets([]);
      return () => controller.abort();
    }
    void loadAllProjectResources({
      context: "Logic Evaluation result Datasets",
      projectId,
      filters: { resourceType: "dataset", status: "active" },
      pageSize: 100,
      signal: controller.signal
    }).then((resources) => {
      if (!controller.signal.aborted) setResultDatasets(resources.filter((resource) => (
        resource.resourceType === "dataset" && resource.status === "active"
      )));
    }).catch((cause) => {
      if (!controller.signal.aborted) setError(cause instanceof Error
        ? cause.message
        : i18n.t("agentStudio.evaluation.resultDatasetLoadFailed"));
    });
    return () => controller.abort();
  }, [editOpen, i18n, projectId]);

  useEffect(() => {
    let cancelled = false;
    setRegistry(null);
    setResult(null);
    setError(null);
    if (!projectId || !functionId) return undefined;
    setLoading(true);
    void apiGet<LogicRegistryResponse>(registryUrl(projectId))
      .then((response) => {
        if (!cancelled) setRegistry(response);
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : i18n.t("agentStudio.evaluation.loadFailed"));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [functionId, i18n, projectId]);

  const functionSuites = useMemo(() => registry?.evalSuites.filter((candidate) => candidate.functionId === functionId) ?? [],
    [functionId, registry]);
  const suite = useMemo<LogicEvalSuiteDefinition | null>(() => (
    functionSuites.find((candidate) => candidate.id === activeSuiteId)
      ?? functionSuites[0]
      ?? null
  ), [activeSuiteId, functionSuites]);
  const functionDefinition = useMemo<LogicFunctionDefinition | null>(() => (
    registry?.functions.find((candidate) => candidate.id === functionId) ?? null
  ), [functionId, registry]);

  async function createEvaluationSuite(title: string) {
    if (!projectId || !publishedFunction) return;
    setCreating(true);
    setError(null);
    try {
      const response = await apiPost<LogicEvalSuiteResponse>(evalSuiteUrl(projectId), {
        title,
        functionId: publishedFunction.functionId,
        projectId
      });
      setRegistry((current) => current ? {
        ...current,
        evalSuites: [...current.evalSuites.filter((candidate) => candidate.id !== response.suite.id), response.suite]
      } : current);
      setActiveSuiteId(response.suite.id);
      setResult(null);
      setCreateOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : i18n.t("agentStudio.evaluation.createFailed"));
    } finally {
      setCreating(false);
    }
  }

  async function updateEvaluationSuite(request: LogicEvalSuiteUpdateRequest) {
    if (!projectId || !suite) return;
    setSaving(true);
    setError(null);
    try {
      const response = await apiPut<LogicEvalSuiteResponse>(evalSuiteUpdateUrl(projectId, suite.id), request);
      setRegistry((current) => current ? {
        ...current,
        evalSuites: current.evalSuites.map((candidate) => candidate.id === response.suite.id ? response.suite : candidate)
      } : current);
      setResult(null);
      setEditOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : i18n.t("agentStudio.evaluation.updateFailed"));
    } finally {
      setSaving(false);
    }
  }

  async function runEvaluation(
    configuration: Pick<LogicEvalSuiteRunRequest, "caseIds" | "iterations" | "experiment">
  ) {
    if (!projectId || !publishedFunction || !suite) return;
    setRunning(true);
    setError(null);
    try {
      const response = await apiPost<LogicEvalSuiteRunResponse>(evalRunUrl(projectId), {
        suiteId: suite.id,
        functionId: publishedFunction.functionId,
        ...configuration,
        dryRun: true
      });
      setResult(response);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : i18n.t("agentStudio.evaluation.runFailed"));
    } finally {
      setRunning(false);
    }
  }

  if (!publishedFunction) {
    return (
      <section className="agent-evaluation-panel" aria-label={i18n.t("agentStudio.evaluation.title")}>
        <header><Icon icon="lab-test" /><h2>{i18n.t("agentStudio.evaluation.title")}</h2></header>
        <Callout icon="info-sign" title={i18n.t("agentStudio.evaluation.publishRequired")}>
          {i18n.t("agentStudio.evaluation.publishRequiredHelp")}
        </Callout>
      </section>
    );
  }

  return (
    <section className="agent-evaluation-panel" aria-label={i18n.t("agentStudio.evaluation.title")}>
      <header>
        <span><Icon icon="lab-test" /><h2>{i18n.t("agentStudio.evaluation.title")}</h2></span>
        <span>
          <Button icon="add" small disabled={loading || creating} onClick={() => setCreateOpen(true)}>
            {i18n.t("agentStudio.evaluation.createSuite")}
          </Button>
          <Button icon="share" minimal small onClick={() => onOpenFunction(publishedFunction)}>
            {i18n.t("agentStudio.evaluation.openFunction")}
          </Button>
        </span>
      </header>
      <p>{i18n.t("agentStudio.evaluation.description")}</p>
      <div className="agent-evaluation-panel__function">
        <strong>{publishedFunction.functionName}</strong>
        <code>{publishedFunction.apiName}</code>
        <Tag minimal>{publishedFunction.version}</Tag>
      </div>
      {functionSuites.length > 1 ? (
        <label className="agent-evaluation-panel__suite-selector">
          <span>{i18n.t("agentStudio.evaluation.activeSuite")}</span>
          <HTMLSelect fill value={suite?.id ?? ""} onChange={(event) => {
            setActiveSuiteId(event.currentTarget.value);
            setResult(null);
          }} options={functionSuites.map((candidate) => ({
            value: candidate.id,
            label: typeof candidate.title === "string" ? candidate.title : candidate.title.default || candidate.id
          }))} />
        </label>
      ) : null}
      {loading ? <div className="agent-evaluation-panel__loading"><Spinner size={20} />{i18n.t("agentStudio.evaluation.loading")}</div> : null}
      {error ? <Callout intent="danger">{error}</Callout> : null}
      {!loading && !error && !suite ? (
        <Callout icon="warning-sign" title={i18n.t("agentStudio.evaluation.suiteUnavailable")}>
          {i18n.t("agentStudio.evaluation.suiteUnavailableHelp")}
        </Callout>
      ) : null}
      {suite ? <AgentEvaluationSuiteView
        suite={suite}
        functionDefinition={functionDefinition}
        result={result}
        running={running}
        onEdit={suite.resourceId && suite.projectId && suite.updatedAt ? () => setEditOpen(true) : undefined}
        onRun={(configuration) => void runEvaluation(configuration)}
      /> : null}
      <AgentEvaluationCreateDialog
        isOpen={createOpen}
        projectId={projectId ?? ""}
        defaultTitle={`${publishedFunction.functionName} evaluation`}
        creating={creating}
        onClose={() => setCreateOpen(false)}
        onCreate={(title) => void createEvaluationSuite(title)}
      />
      {suite ? <AgentEvaluationSuiteEditor
        suite={suite}
        functionDefinition={functionDefinition}
        ontologyObjectTypes={ontologyObjectTypes}
        ontologyLinks={ontologyLinks}
        resultDatasets={resultDatasets}
        evaluatorDefinitions={evaluatorDefinitions}
        evaluatorFunctions={(registry?.functions ?? []).filter((candidate) => (
          candidate.id !== functionDefinition?.id
          && candidate.projectBinding?.projectId === functionDefinition?.projectBinding?.projectId
          && (candidate.execution.scope ?? "user_scoped") === (functionDefinition?.execution.scope ?? "user_scoped")
          && candidate.execution.allowedModes.includes("read_only")
          && candidate.actionBindings.length === 0
          && candidate.outputs.some((output) => (
            output.type === "boolean"
            || ["number", "double", "float", "integer", "long", "short"].includes(output.type)
          ))
        ))}
        isOpen={editOpen}
        saving={saving}
        onClose={() => setEditOpen(false)}
        onSave={(request) => void updateEvaluationSuite(request)}
      /> : null}
    </section>
  );
}
