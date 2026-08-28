import type { SimulationCapabilitiesResponse, SimulationScenario } from "#shared/simulation";
import type { VertexGraphScenarioBinding, VertexGraphScenarioObjective } from "#shared/vertex";
import { Button, Callout, FormGroup, HTMLSelect, InputGroup, Tag } from "@blueprintjs/core";
import type { VertexScenarioCandidateRanking } from "../domain/vertexScenarioModel";
import { useI18n } from "../../../i18n/context";

export function VertexScenarioDecisionPanel({
  binding,
  scenario,
  capabilities,
  rankings,
  canWrite,
  loading,
  onAddObjective,
  onUpdateObjective,
  onRemoveObjective,
  onRank
}: {
  binding: VertexGraphScenarioBinding;
  scenario: SimulationScenario | undefined;
  capabilities: SimulationCapabilitiesResponse | null;
  rankings: VertexScenarioCandidateRanking[];
  canWrite: boolean;
  loading: boolean;
  onAddObjective: (metricKey: string) => void;
  onUpdateObjective: (objectiveId: string, patch: Partial<VertexGraphScenarioObjective>) => void;
  onRemoveObjective: (objectiveId: string) => void;
  onRank: () => void;
}) {
  const i18n = useI18n();
  const profile = capabilities?.profiles?.find((candidate) => candidate.profileId === scenario?.profile
    || candidate.aliases.includes(scenario?.profile ?? ""));
  return (
    <div className="vertex-decision-panel">
      <header><strong>{i18n.t("vertex.decisionObjectives")}</strong><Tag minimal>{binding.objectives.length}</Tag></header>
      <form
        className="vertex-objective-add"
        onSubmit={(event) => {
          event.preventDefault();
          const metricKey = new FormData(event.currentTarget).get("metricKey");
          if (typeof metricKey !== "string" || !metricKey.trim()) return;
          onAddObjective(metricKey.trim());
          event.currentTarget.reset();
        }}
      >
        <InputGroup disabled={!canWrite} name="metricKey" placeholder={i18n.t("vertex.metricKey")} />
        <Button icon="add" disabled={!canWrite} type="submit">{i18n.t("vertex.add")}</Button>
      </form>
      {binding.objectives.map((objective) => (
        <article className="vertex-objective" key={objective.id}>
          <header><strong>{objective.metricKey}</strong><Button small minimal icon="trash" disabled={!canWrite} onClick={() => onRemoveObjective(objective.id)} /></header>
          <FormGroup label={i18n.t("vertex.direction")}>
            <HTMLSelect fill disabled={!canWrite} value={objective.direction} onChange={(event) => onUpdateObjective(objective.id, { direction: event.currentTarget.value as VertexGraphScenarioObjective["direction"] })}>
              <option value="maximize">{i18n.t("vertex.maximize")}</option><option value="minimize">{i18n.t("vertex.minimize")}</option><option value="target">{i18n.t("vertex.reachTarget")}</option>
            </HTMLSelect>
          </FormGroup>
          {objective.direction === "target" ? (
            <FormGroup label={i18n.t("vertex.targetValue")}><InputGroup type="number" disabled={!canWrite} value={String(objective.targetValue ?? 0)} onChange={(event) => onUpdateObjective(objective.id, { targetValue: Number(event.currentTarget.value) })} /></FormGroup>
          ) : null}
          <FormGroup label={i18n.t("vertex.weight")}><InputGroup type="number" min={0.01} max={100} disabled={!canWrite} value={String(objective.weight)} onChange={(event) => onUpdateObjective(objective.id, { weight: Math.max(0.01, Number(event.currentTarget.value) || 1) })} /></FormGroup>
        </article>
      ))}
      <Callout icon={profile?.solver ? "endorsed" : "info-sign"} intent={profile?.solver ? "success" : "primary"}>
        {profile?.solver
          ? i18n.t("vertex.solverRegistered", { solver: `${profile.solver.id}@${profile.solver.version}` })
          : i18n.t("vertex.noSolver")}
      </Callout>
      <Button fill icon="sort" loading={loading} disabled={!binding.baselineRunId || !binding.objectives.length || !binding.candidates.length} onClick={onRank}>{i18n.t("vertex.rankCandidates")}</Button>
      <div className="vertex-candidate-ranking">
        {rankings.map((ranking, index) => (
          <article key={ranking.candidate.id}>
            <Tag intent={index === 0 && ranking.status === "ranked" ? "success" : "none"}>{index + 1}</Tag>
            <div><strong>{ranking.candidate.label}</strong><small>{ranking.candidate.runId}</small></div>
            <strong>{ranking.score === undefined ? i18n.t("vertex.awaitingEvidence") : `${(ranking.score * 100).toFixed(1)}%`}</strong>
          </article>
        ))}
      </div>
    </div>
  );
}
