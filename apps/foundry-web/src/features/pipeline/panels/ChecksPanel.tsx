import { useState } from "react";
import { Icon, Tag } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import type { DataConnectionRegistryResponse } from "../../../shared/types";
import { statusIntent } from "../../../shared/utils";
import type {
  PipelineBuildSettings,
  PipelineDataConnectionInputBinding,
  PipelineGraphEdge,
  PipelineLocalOutputRecord,
  PipelineLocalTransformRecord,
  PipelineParameterDefinition
} from "#shared/pipeline";
import { pipelineParameterIssues } from "#shared/pipeline_parameters";
import type { PipelineNode } from "../core/pipelineTypes";

export function pipelineCheckDetailItems(detail: string): string[] {
  const items = detail.split(";").map((item) => item.trim()).filter(Boolean);
  return items.length ? items : [detail];
}

export function ChecksPanel({
  buildSettings,
  dataConnection,
  dataConnectionInputs = [],
  graphEdges = [],
  graphNodes = [],
  i18n,
  localOutputs = [],
  localTransforms = [],
  parameters = [],
  outputFolderSelected = true
}: {
  buildSettings?: PipelineBuildSettings;
  dataConnection: DataConnectionRegistryResponse;
  dataConnectionInputs?: PipelineDataConnectionInputBinding[];
  graphEdges?: PipelineGraphEdge[];
  graphNodes?: PipelineNode[];
  i18n: I18nApi;
  localOutputs?: PipelineLocalOutputRecord[];
  localTransforms?: PipelineLocalTransformRecord[];
  parameters?: PipelineParameterDefinition[];
  outputFolderSelected?: boolean;
}) {
  const [activeCheckIndex, setActiveCheckIndex] = useState(0);
  const sourceIds = new Set((dataConnection.sources ?? []).map((source) => source.id));
  const syncIds = new Set((dataConnection.syncs ?? []).map((sync) => sync.id));
  const unresolvedInputs = dataConnectionInputs.filter((input) =>
    !sourceIds.has(input.sourceId) || input.syncIds.some((syncId) => !syncIds.has(syncId)));
  const nodeIds = new Set(graphNodes.map((node) => node.id));
  const invalidEdges = graphEdges.filter((edge) =>
    !nodeIds.has(edge.from) || !nodeIds.has(edge.to));
  const outputs = graphNodes.filter((node) => node.kind === "output");
  const blockedOutputs = outputs.filter((node) => node.status === "blocked");
  const incompleteOutputs = outputs.filter((node) => node.status !== "ready");
  const outputReadinessStatus = !outputs.length || blockedOutputs.length || !outputFolderSelected
    ? "blocked"
    : incompleteOutputs.length
      ? "partial"
      : "ready";
  const parameterIssues = pipelineParameterIssues({
    localOutputs,
    localTransforms,
    parameters
  });
  const checks = [
    { label: i18n.t("pipeline.check.registryValidation"), status: dataConnection.configuration.validation.ok ? "ready" : "blocked", detail: i18n.t("pipeline.check.warningsCount", { count: i18n.number(dataConnection.configuration.validation.warnings.length) }) },
    {
      label: i18n.t("pipeline.check.inputBindings"),
      status: dataConnectionInputs.length && !unresolvedInputs.length ? "ready" : "blocked",
      detail: i18n.t("pipeline.check.inputBindingsDetail", {
        inputs: i18n.number(dataConnectionInputs.length),
        unresolved: i18n.number(unresolvedInputs.length)
      })
    },
    {
      label: i18n.t("pipeline.check.graphIntegrity"),
      status: graphNodes.length && !invalidEdges.length ? "ready" : "blocked",
      detail: i18n.t("pipeline.check.graphIntegrityDetail", {
        edges: i18n.number(graphEdges.length),
        invalid: i18n.number(invalidEdges.length),
        nodes: i18n.number(graphNodes.length)
      })
    },
    {
      label: i18n.t("pipeline.check.outputReadiness"),
      status: outputReadinessStatus,
      detail: i18n.t("pipeline.check.outputReadinessDetail", {
        blocked: i18n.number(blockedOutputs.length),
        outputs: i18n.number(outputs.length)
      })
    },
    {
      label: i18n.t("pipeline.check.parameters"),
      status: parameterIssues.length ? "blocked" : "ready",
      detail: parameterIssues.length
        ? parameterIssues.map((issue) => issue.message).join("; ")
        : i18n.t("pipeline.check.parametersReady", { count: i18n.number(parameters.length) })
    },
    {
      label: i18n.t("pipeline.check.buildProfile"),
      status: buildSettings ? "ready" : "partial",
      detail: buildSettings
        ? i18n.t("pipeline.check.buildProfileDetail", {
            profile: i18n.t(`pipeline.buildSettings.profile.${buildSettings.computeProfile}`),
            strategy: i18n.t(`pipeline.buildSettings.${buildSettings.profileManagement}`)
          })
        : i18n.t("pipeline.check.buildProfileMissing")
    }
  ];
  const activeCheck = checks[activeCheckIndex] ?? checks[0];
  const activeDetailItems = pipelineCheckDetailItems(activeCheck.detail);
  return (
    <div className="pipeline-checks">
      <header>
        <h2>{i18n.t("pipeline.check.title")}</h2>
        <p>{i18n.t("pipeline.check.description")}</p>
      </header>
      <div className="pipeline-checks__body">
        <div className="pipeline-checks__list">
          {checks.map((check, index) => (
            <button
              aria-selected={activeCheckIndex === index}
              className={activeCheckIndex === index ? "active" : ""}
              key={check.label}
              type="button"
              onClick={() => setActiveCheckIndex(index)}
            >
              <Icon icon={check.status === "ready" ? "tick-circle" : "warning-sign"} />
              <span>
                <strong>{check.label}</strong>
                <small>{pipelineCheckDetailItems(check.detail)[0]}</small>
              </span>
              <Tag minimal intent={statusIntent(check.status)}>{i18n.status(check.status)}</Tag>
            </button>
          ))}
        </div>
        <section className="pipeline-checks-detail" aria-label={activeCheck.label}>
          <header>
            <Icon icon={activeCheck.status === "ready" ? "tick-circle" : "warning-sign"} />
            <span>
              <strong>{activeCheck.label}</strong>
              <small>{i18n.status(activeCheck.status)}</small>
            </span>
          </header>
          <ul>
            {activeDetailItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
