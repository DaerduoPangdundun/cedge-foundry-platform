import { Button, Callout, FormGroup, HTMLTable, NumericInput, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { ApiError, apiGet, apiPost, apiPut } from "../../../shared/api";
import type {
  LogicFunctionDefinition,
  LogicFunctionDeploymentConfiguration,
  LogicFunctionDeploymentEnvironmentVariable,
  LogicFunctionDeploymentRecord,
  LogicFunctionDeploymentResponse
} from "../../../shared/types";
import { useI18n } from "../../../i18n/context";

type DeploymentForm = {
  cpuCores: number;
  gpuCount: number;
  memoryMb: number;
  minReplicas: number;
  maxReplicas: number;
  environment: string;
};

export function FunctionDeploymentPanel({
  definition,
  projectId
}: {
  definition: LogicFunctionDefinition;
  projectId?: string;
}) {
  const i18n = useI18n();
  const [deployment, setDeployment] = useState<LogicFunctionDeploymentRecord | null>(null);
  const [form, setForm] = useState<DeploymentForm>(() => deploymentForm(null));
  const [loading, setLoading] = useState(true);
  const [mutating, setMutating] = useState<"save" | "start" | "stop" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const path = deploymentPath(definition);
  const query = deploymentProjectQuery(definition, projectId);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void apiGet<LogicFunctionDeploymentResponse>(`${path}${query}`, {
      signal: controller.signal
    }).then((response) => {
      setDeployment(response.deployment);
      setForm(deploymentForm(response.deployment));
    }).catch((loadError: unknown) => {
      if (controller.signal.aborted) return;
      if (loadError instanceof ApiError && loadError.status === 404) {
        setDeployment(null);
        setForm(deploymentForm(null));
        return;
      }
      setError(errorMessage(loadError));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [definition.id, definition.version, path, query]);

  async function save(start: boolean): Promise<void> {
    setMutating(start ? "start" : "save");
    setError(null);
    try {
      const response = await apiPut<LogicFunctionDeploymentResponse>(
        `${path}${query}`,
        {
          version: definition.version,
          start,
          configuration: deploymentConfiguration(form)
        }
      );
      setDeployment(response.deployment);
      setForm(deploymentForm(response.deployment));
    } catch (mutationError) {
      setError(errorMessage(mutationError));
    } finally {
      setMutating(null);
    }
  }

  async function stop(): Promise<void> {
    setMutating("stop");
    setError(null);
    try {
      const response = await apiPost<LogicFunctionDeploymentResponse>(
        `${path}/stop${query}`
      );
      setDeployment(response.deployment);
    } catch (mutationError) {
      setError(errorMessage(mutationError));
    } finally {
      setMutating(null);
    }
  }

  const status = deployment?.observedState ?? "stopped";
  return (
    <section className="object-resource-card ontology-function-deployment-card">
      <header>
        <div>
          <h4>{i18n.t("ontology.functionDeployment")}</h4>
          <p>{i18n.t("ontology.functionDeploymentDescription")}</p>
        </div>
        <Tag
          icon={status === "running" ? "endorsed" : status === "failed" ? "error" : "stop"}
          intent={status === "running" ? "success" : status === "failed" ? "danger" : "none"}
        >
          {status}
        </Tag>
      </header>

      {deployment ? (
        <HTMLTable compact className="ontology-function-deployment-evidence">
          <tbody>
            <tr><th>{i18n.t("ontology.functionDeploymentBuild")}</th><td>{deployment.buildId}</td></tr>
            <tr><th>{i18n.t("ontology.functionDeploymentRevision")}</th><td>{deployment.revision}</td></tr>
            <tr><th>{i18n.t("ontology.functionDeploymentReplicas")}</th><td>{deployment.replicas ?? 0}</td></tr>
            <tr><th>{i18n.t("ontology.functionDeploymentRuntime")}</th><td>{deployment.runtimeId ?? i18n.t("common.notAvailable")}</td></tr>
          </tbody>
        </HTMLTable>
      ) : null}

      <div className="ontology-function-deployment-grid">
        <FormGroup label={i18n.t("ontology.functionDeploymentCpu")}>
          <NumericInput
            disabled={loading || Boolean(mutating)}
            fill
            majorStepSize={1}
            max={8}
            min={0.1}
            minorStepSize={0.1}
            stepSize={0.1}
            value={form.cpuCores}
            onValueChange={(value) => setForm((current) => ({ ...current, cpuCores: value }))}
          />
        </FormGroup>
        <FormGroup label={i18n.t("ontology.functionDeploymentGpu")}>
          <NumericInput
            disabled={loading || Boolean(mutating)}
            fill
            max={8}
            min={0}
            value={form.gpuCount}
            onValueChange={(value) => setForm((current) => ({ ...current, gpuCount: value }))}
          />
        </FormGroup>
        <FormGroup label={i18n.t("ontology.functionMemoryMb")}>
          <NumericInput
            disabled={loading || Boolean(mutating)}
            fill
            max={65_536}
            min={512}
            stepSize={512}
            value={form.memoryMb}
            onValueChange={(value) => setForm((current) => ({ ...current, memoryMb: value }))}
          />
        </FormGroup>
        <FormGroup label={i18n.t("ontology.functionDeploymentMinReplicas")}>
          <NumericInput
            disabled={loading || Boolean(mutating)}
            fill
            max={100}
            min={1}
            value={form.minReplicas}
            onValueChange={(value) => setForm((current) => ({ ...current, minReplicas: value }))}
          />
        </FormGroup>
        <FormGroup label={i18n.t("ontology.functionDeploymentMaxReplicas")}>
          <NumericInput
            disabled={loading || Boolean(mutating)}
            fill
            max={100}
            min={1}
            value={form.maxReplicas}
            onValueChange={(value) => setForm((current) => ({ ...current, maxReplicas: value }))}
          />
        </FormGroup>
      </div>
      <FormGroup
        helperText={i18n.t("ontology.functionDeploymentEnvironmentDescription")}
        label={i18n.t("ontology.functionDeploymentEnvironment")}
      >
        <TextArea
          disabled={loading || Boolean(mutating)}
          fill
          rows={8}
          value={form.environment}
          onChange={(event) => setForm((current) => ({
            ...current,
            environment: event.currentTarget.value
          }))}
        />
      </FormGroup>

      {deployment?.failureMessage ? (
        <Callout intent="danger" title={deployment.failureCode}>
          {deployment.failureMessage}
        </Callout>
      ) : null}
      {error ? <Callout intent="danger">{error}</Callout> : null}
      <footer className="ontology-function-deployment-actions">
        <span>{i18n.t("ontology.functionDeploymentVersion")} {definition.version}</span>
        <Button
          disabled={loading || Boolean(mutating)}
          loading={mutating === "save"}
          text={i18n.t("common.save")}
          onClick={() => void save(false)}
        />
        <Button
          disabled={loading || Boolean(mutating)}
          intent="primary"
          loading={mutating === "start"}
          text={i18n.t("ontology.functionDeploymentStart")}
          onClick={() => void save(true)}
        />
        <Button
          disabled={loading || Boolean(mutating) || !deployment}
          intent="danger"
          loading={mutating === "stop"}
          outlined
          text={i18n.t("ontology.functionDeploymentStop")}
          onClick={() => void stop()}
        />
      </footer>
    </section>
  );
}

export function deploymentForm(
  deployment: LogicFunctionDeploymentRecord | null
): DeploymentForm {
  const configuration = deployment?.configuration;
  return {
    cpuCores: configuration?.cpuCores ?? 1,
    gpuCount: configuration?.gpuCount ?? 0,
    memoryMb: configuration?.memoryMb ?? 2_048,
    minReplicas: configuration?.minReplicas ?? 1,
    maxReplicas: configuration?.maxReplicas ?? 1,
    environment: JSON.stringify(configuration?.environment ?? [], null, 2)
  };
}

export function deploymentConfiguration(
  form: DeploymentForm
): LogicFunctionDeploymentConfiguration {
  let environment: unknown;
  try {
    environment = JSON.parse(form.environment);
  } catch {
    throw new Error("Environment must be a JSON array.");
  }
  if (!Array.isArray(environment)) {
    throw new Error("Environment must be a JSON array.");
  }
  return {
    cpuCores: form.cpuCores,
    gpuCount: form.gpuCount,
    memoryMb: form.memoryMb,
    minReplicas: form.minReplicas,
    maxReplicas: form.maxReplicas,
    environment: environment as LogicFunctionDeploymentEnvironmentVariable[]
  };
}

function deploymentPath(definition: LogicFunctionDefinition): string {
  return `/api/logic/functions/${encodeURIComponent(definition.id)}/deployment`;
}

export function deploymentProjectQuery(
  definition: LogicFunctionDefinition,
  fallbackProjectId?: string
): string {
  const params = new URLSearchParams();
  const projectId = definition.projectBinding?.projectId ?? fallbackProjectId;
  if (projectId) params.set("projectId", projectId);
  if (definition.projectBinding?.resourceId) {
    params.set("resourceId", definition.projectBinding.resourceId);
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
