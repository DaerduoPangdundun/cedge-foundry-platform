import { Callout, Card, FormGroup, InputGroup, Intent } from "@blueprintjs/core";
import type { ComponentProps, Dispatch, SetStateAction } from "react";
import type {
  PlatformLongTurnMemoryIndexResponse,
  PlatformLongTurnMemoryIngestJobMetricsResponse
} from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import type { LongTurnMemoryScopeInput } from "./client";
import { MetricCard } from "./longTurnMemoryDemoComponents";
import { LongTurnMemoryAgentPublishedSection } from "./LongTurnMemoryAgentPublishedSection";
import { LongTurnMemoryAgentSetupSection } from "./LongTurnMemoryAgentSetupSection";
import { LongTurnMemoryLogicWorkspaceSurface } from "./LongTurnMemoryLogicWorkspaceSurface";
import { LongTurnMemoryRuntimeDataSection } from "./LongTurnMemoryRuntimeDataSection";
import { LongTurnMemoryWorkspaceSection } from "./LongTurnMemoryWorkspaceSection";

type WorkspaceSectionProps = ComponentProps<typeof LongTurnMemoryWorkspaceSection>;
type AgentSetupSectionProps = Omit<ComponentProps<typeof LongTurnMemoryAgentSetupSection>, "children">;
type AgentPublishedSectionProps = Omit<ComponentProps<typeof LongTurnMemoryAgentPublishedSection>, "children">;
type LogicWorkspaceSurfaceProps = ComponentProps<typeof LongTurnMemoryLogicWorkspaceSurface>;
type RuntimeDataSectionProps = ComponentProps<typeof LongTurnMemoryRuntimeDataSection>;

export function LongTurnMemoryRuntimeHomeSurface({
  agentPublishedSectionProps,
  agentSetupSectionProps,
  agentStudioMode,
  error,
  index,
  logicWorkspaceSurfaceProps,
  metrics,
  runtimeDataSectionProps,
  scope,
  setScope,
  workspaceSectionProps
}: {
  agentPublishedSectionProps: AgentPublishedSectionProps;
  agentSetupSectionProps: AgentSetupSectionProps;
  agentStudioMode: string;
  error: string | null;
  index: PlatformLongTurnMemoryIndexResponse | null;
  logicWorkspaceSurfaceProps: LogicWorkspaceSurfaceProps;
  metrics: PlatformLongTurnMemoryIngestJobMetricsResponse | null;
  runtimeDataSectionProps: RuntimeDataSectionProps;
  scope: LongTurnMemoryScopeInput;
  setScope: Dispatch<SetStateAction<LongTurnMemoryScopeInput>>;
  workspaceSectionProps: WorkspaceSectionProps;
}) {
  const i18n = useI18n();

  return (
    <div className={`control-panel-home-body${agentStudioMode !== "memory" ? " is-hidden" : ""}`}>
      {error ? <Callout intent={Intent.DANGER}>{error}</Callout> : null}

      <Card className="aip-control-runtime-toolbar">
        <FormGroup label={i18n.t("resourceManagement.project")} labelFor="long-turn-memory-project">
          <InputGroup id="long-turn-memory-project" value={scope.projectId} onChange={(event) => setScope({ ...scope, projectId: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("resourceManagement.resource")} labelFor="long-turn-memory-resource">
          <InputGroup id="long-turn-memory-resource" value={scope.resourceId ?? ""} onChange={(event) => setScope({ ...scope, resourceId: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("resourceManagement.type")} labelFor="long-turn-memory-resource-type">
          <InputGroup id="long-turn-memory-resource-type" value={scope.resourceType ?? ""} onChange={(event) => setScope({ ...scope, resourceType: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("aipControl.longTurnMemory.indexId")} labelFor="long-turn-memory-index">
          <InputGroup id="long-turn-memory-index" value={scope.indexId ?? ""} onChange={(event) => setScope({ ...scope, indexId: event.currentTarget.value })} />
        </FormGroup>
      </Card>

      <div className="aip-control-runtime-health-grid">
        <MetricCard label={i18n.t("aipControl.longTurnMemory.datasets")} value={index?.datasets.length ?? 0} icon="database" />
        <MetricCard label={i18n.t("aipControl.longTurnMemory.queued")} value={metrics?.queued ?? 0} icon="time" intent={(metrics?.queued ?? 0) > 0 ? Intent.PRIMARY : Intent.NONE} />
        <MetricCard label={i18n.t("aipControl.longTurnMemory.running")} value={metrics?.running ?? 0} icon="pulse" intent={(metrics?.running ?? 0) > 0 ? Intent.WARNING : Intent.NONE} />
        <MetricCard label={i18n.t("aipControl.longTurnMemory.failed")} value={metrics?.failed ?? 0} icon="error" intent={(metrics?.failed ?? 0) > 0 ? Intent.DANGER : Intent.NONE} />
        <MetricCard label={i18n.t("aipControl.longTurnMemory.chunks")} value={metrics?.chunks ?? 0} icon="layers" />
        <MetricCard label={i18n.t("aipControl.longTurnMemory.embedded")} value={metrics?.embedded ?? 0} icon="graph" intent={metrics?.embedded ? Intent.SUCCESS : Intent.NONE} />
      </div>

      <LongTurnMemoryWorkspaceSection {...workspaceSectionProps} />
      <LongTurnMemoryAgentSetupSection {...agentSetupSectionProps}>
        <LongTurnMemoryAgentPublishedSection {...agentPublishedSectionProps}>
          <LongTurnMemoryLogicWorkspaceSurface {...logicWorkspaceSurfaceProps} />
        </LongTurnMemoryAgentPublishedSection>
      </LongTurnMemoryAgentSetupSection>
      <LongTurnMemoryRuntimeDataSection {...runtimeDataSectionProps} />
    </div>
  );
}
