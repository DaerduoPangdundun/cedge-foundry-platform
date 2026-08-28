import {
  Button,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  Tag
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  PipelineBatchComputeProfile,
  PipelineBuildSettings
} from "#shared/pipeline";
import type { I18nApi } from "../../../i18n";
import { compactLabel } from "../graph/pipelineGraphUtils";
import {
  pipelineBuildSettingsWithCreatedJobGroup,
  pipelineBuildSettingsWithOutputJobGroup,
  pipelineBuildSettingsWithUpdatedJobGroup,
  pipelineJobGroupForOutput,
  pipelineJobGroups
} from "../outputs/pipelineJobGroupModel";
import { pipelineBatchComputeProfiles } from "../workspace/pipelineBuildSettingsModel";
import type { PipelineNode, Sync } from "../core/pipelineTypes";

export function pipelineOutputJobGroupSyncCount(node: PipelineNode): number {
  return ((node.payload as { syncs?: Sync[] }).syncs ?? []).length;
}

function nextJobGroupId(): string {
  return `job-group:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`;
}

export function PipelineOutputJobGroupPanel({
  activeOutputNode,
  buildSettings,
  i18n,
  outputNodes,
  runStrategyLabel,
  running,
  selectedRunnableCount,
  onApply,
  onBackToOutputs,
  onRunPlan
}: {
  activeOutputNode: PipelineNode;
  buildSettings: PipelineBuildSettings;
  i18n: I18nApi;
  outputNodes: PipelineNode[];
  runStrategyLabel: string;
  running: boolean;
  selectedRunnableCount: number;
  onApply: (settings: PipelineBuildSettings) => void;
  onBackToOutputs: () => void;
  onRunPlan: () => void;
}) {
  const [draft, setDraft] = useState(buildSettings);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const activeGroup = pipelineJobGroupForOutput(draft, activeOutputNode.id);
  const syncContractCount = pipelineOutputJobGroupSyncCount(activeOutputNode);
  const runCount = selectedRunnableCount || syncContractCount;
  const dirty = JSON.stringify(draft.jobGroups ?? []) !== JSON.stringify(buildSettings.jobGroups ?? []);
  const outputNameById = useMemo(
    () => new Map(outputNodes.map((node) => [node.id, node.label])),
    [outputNodes]
  );

  useEffect(() => {
    setDraft(buildSettings);
  }, [buildSettings]);

  function createGroup() {
    const name = newGroupName.trim();
    if (!name) return;
    setDraft((current) => pipelineBuildSettingsWithCreatedJobGroup(current, {
      id: nextJobGroupId(),
      name,
      outputId: activeOutputNode.id,
      computeProfile: current.computeProfile
    }));
    setCreatingGroup(false);
    setNewGroupName("");
  }

  return (
    <aside className="pipeline-outputs-panel output-config-panel">
      <header>
        <Button icon="arrow-left" minimal onClick={onBackToOutputs} small />
        <strong>{i18n.t("pipeline.outputJobGroup.title")}</strong>
        <Button
          intent="primary"
          minimal
          disabled={!dirty}
          onClick={() => onApply(draft)}
          small
        >
          {i18n.t("pipeline.outputJobGroup.apply")}
        </Button>
      </header>
      <div className="pipeline-output-config-body">
        <label className="pipeline-output-name">
          <Icon icon="build" />
          <input readOnly value={activeOutputNode.label} />
        </label>
        <small>{i18n.t("pipeline.outputJobGroup.currentOutput", { output: compactLabel(activeOutputNode.label, 42) })}</small>
        <p className="pipeline-output-mapped">
          <Icon icon="tick" />
          {i18n.t("pipeline.outputJobGroup.selectedSyncContracts", { count: i18n.number(runCount) })}
        </p>

        <FormGroup label={i18n.t("pipeline.outputJobGroup.assignment")}>
          <HTMLSelect
            fill
            value={activeGroup?.id ?? ""}
            onChange={(event) => {
              const jobGroupId = event.currentTarget.value || null;
              setDraft((current) =>
                pipelineBuildSettingsWithOutputJobGroup(current, activeOutputNode.id, jobGroupId)
              );
            }}
          >
            <option value="">{i18n.t("pipeline.outputJobGroup.independent")}</option>
            {pipelineJobGroups(draft).map((group) => (
              <option key={group.id} value={group.id}>{group.name}</option>
            ))}
          </HTMLSelect>
        </FormGroup>

        {creatingGroup ? (
          <div className="pipeline-output-config-accordions">
            <InputGroup
              autoFocus
              placeholder={i18n.t("pipeline.outputJobGroup.groupName")}
              value={newGroupName}
              onChange={(event) => setNewGroupName(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") createGroup();
                if (event.key === "Escape") setCreatingGroup(false);
              }}
            />
            <Button fill intent="primary" disabled={!newGroupName.trim()} onClick={createGroup} small>
              {i18n.t("pipeline.outputJobGroup.create")}
            </Button>
          </div>
        ) : (
          <Button fill icon="add" onClick={() => setCreatingGroup(true)} small>
            {i18n.t("pipeline.outputJobGroup.newGroup")}
          </Button>
        )}

        {activeGroup ? (
          <>
            <FormGroup label={i18n.t("pipeline.outputJobGroup.groupName")}>
              <InputGroup
                value={activeGroup.name}
                onChange={(event) => setDraft((current) =>
                  pipelineBuildSettingsWithUpdatedJobGroup(current, activeGroup.id, {
                    name: event.currentTarget.value,
                    computeProfile: activeGroup.computeProfile
                  })
                )}
              />
            </FormGroup>
            <FormGroup label={i18n.t("pipeline.outputJobGroup.computeProfile")}>
              <HTMLSelect
                fill
                value={activeGroup.computeProfile ?? draft.computeProfile}
                onChange={(event) => setDraft((current) =>
                  pipelineBuildSettingsWithUpdatedJobGroup(current, activeGroup.id, {
                    name: activeGroup.name,
                    computeProfile: event.currentTarget.value as PipelineBatchComputeProfile
                  })
                )}
              >
                {pipelineBatchComputeProfiles.map((profile) => (
                  <option key={profile} value={profile}>
                    {i18n.t(`pipeline.buildSettings.profile.${profile}`)}
                  </option>
                ))}
              </HTMLSelect>
            </FormGroup>
            <div className="pipeline-output-config-accordions">
              <button type="button">
                <Icon icon="folder-close" />
                {activeGroup.name}
                <Tag minimal>{activeGroup.outputIds.length}</Tag>
              </button>
              {activeGroup.outputIds.map((outputId) => (
                <button key={outputId} type="button">
                  <Icon icon="database" />
                  {compactLabel(outputNameById.get(outputId) ?? outputId, 36)}
                  <Icon icon="tick" />
                </button>
              ))}
            </div>
          </>
        ) : (
          <p>{i18n.t("pipeline.outputJobGroup.independentHelp")}</p>
        )}

        <div className="pipeline-output-config-accordions">
          <button type="button">
            <Icon icon="flows" />
            {i18n.t("pipeline.output.runStrategy")}: {runStrategyLabel}
            <Icon icon="caret-down" />
          </button>
          <button type="button">
            <Icon icon="panel-table" />
            {i18n.t("pipeline.outputJobGroup.syncContracts", { count: i18n.number(syncContractCount) })}
            <Icon icon="caret-down" />
          </button>
        </div>
      </div>
      <footer className="pipeline-output-config-footer">
        <Button fill icon="play" loading={running} onClick={onRunPlan} small>
          {i18n.t("pipeline.outputJobGroup.runJobGroup")}
        </Button>
      </footer>
    </aside>
  );
}
