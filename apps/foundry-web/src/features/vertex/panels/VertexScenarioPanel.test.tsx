import { createVertexGraphDocument } from "#shared/vertex";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { VertexScenarioPanel } from "./VertexScenarioPanel";
import { I18nProvider } from "../../../i18n/context";
import { createI18n } from "../../../i18n";

describe("VertexScenarioPanel", () => {
  it("renders real override, tick, metric, and baseline comparison controls", () => {
    const graph = createVertexGraphDocument("graph").graph;
    graph.scenario = {
      scenarioId: "port-delay",
      runId: "candidate",
      baselineRunId: "baseline",
      comparisonRunIds: ["candidate", "baseline"],
      parameters: { berthCapacity: 12, weatherDelay: true },
      metricKeys: ["throughput"],
      actionSteps: [],
      objectives: [{ id: "objective", metricKey: "throughput", direction: "maximize", weight: 1 }],
      candidates: []
    };
    const callback = vi.fn();
    const markup = renderToStaticMarkup(
      <I18nProvider value={createI18n("en-US")}><VertexScenarioPanel
        graph={graph}
        scenarios={[{
          scenarioId: "port-delay",
          name: "Port delay",
          profile: "default",
          status: "active",
          allowedActionTypeIds: [],
          parameters: { berthCapacity: 10, weatherDelay: false },
          isolation: { mode: "detached", externalWrites: "proposal_only", snapshotPolicy: "manual" },
          createdAt: "2026-08-13T00:00:00Z",
          updatedAt: "2026-08-13T00:00:00Z"
        }]}
        runs={[
          { runId: "candidate", scenarioId: "port-delay", status: "running", clockMode: "manual", currentTick: 2, snapshot: {}, parameters: {}, createdAt: "2026-08-13T00:00:00Z", updatedAt: "2026-08-13T00:00:00Z" },
          { runId: "baseline", scenarioId: "port-delay", status: "completed", clockMode: "manual", currentTick: 2, snapshot: {}, parameters: {}, createdAt: "2026-08-13T00:00:00Z", updatedAt: "2026-08-13T00:00:00Z" }
        ]}
        metrics={[{
          metricId: "m1", runId: "candidate", tickId: "t1", tickIndex: 2, simTime: "2026-08-13T00:00:00Z", scopeType: "run", metricKey: "throughput", metricValue: 42, dimensions: {}, createdAt: "2026-08-13T00:00:00Z"
        }]}
        comparison={{
          ok: true,
          kind: "simulation_shadow_comparison",
          generatedAt: "2026-08-13T00:00:00Z",
          runId: "candidate",
          baselineRunId: "baseline",
          comparisonMode: "scenario_delta",
          snapshotId: "snapshot",
          profileBinding: {} as never,
          metrics: [{ metricKey: "throughput", scopeType: "run", dimensions: {}, baselineValue: 40, candidateValue: 42, delta: 2 }]
        }}
        tickPreview={null}
        actionTypes={[]}
        actionValidations={[]}
        capabilities={null}
        proposalEvidence={null}
        rankings={[]}
        projectId="project-maritime"
        resourceId="vertex-port-system"
        canWrite
        loading={false}
        onSelectScenario={callback}
        onSetParameter={callback}
        onAddAction={callback}
        onRemoveAction={callback}
        onSetActionTarget={callback}
        onSetActionParameter={callback}
        onAddObjective={callback}
        onUpdateObjective={callback}
        onRemoveObjective={callback}
        onSelectRun={callback}
        onSetBaseline={callback}
        onRun={callback}
        onPreviewTick={callback}
        onAdvanceTick={callback}
        onCompare={callback}
        onRankCandidates={callback}
      /></I18nProvider>
    );
    expect(markup).toContain("Create case study run");
    expect(markup).toContain("Preview tick");
    expect(markup).toContain("Commit tick");
    expect(markup).toContain("Compare to baseline");
    expect(markup).toContain("throughput");
    expect(markup).toContain("+2");
    expect(markup).toContain("Decision objectives");
  });
});
