import { describe, expect, it } from "vitest";
import {
  buildSimulationMinimalClosedLoopDraftFromSystemDraft,
  buildSimulationMinimalClosedLoopPreviewReportFromSystemDraft,
  prepareSimulationMinimalClosedLoopDraft,
  simulationSystemDraftFixture,
  simulationSystemDraftFixtureKeys,
  simulationSystemDraftFixtures,
  simulationSystemDraftIssues
} from ".";

describe("simulationSystemDraftFixtures", () => {
  it("exposes stable fixture keys for closed-loop smoke inputs", () => {
    expect(simulationSystemDraftFixtureKeys()).toEqual([
      "pipeline_table_extraction",
      "city_block",
      "inventory_ops",
      "throughput_line"
    ]);
  });

  it("keeps every fixture valid for the system draft adapter", () => {
    const fixtures = simulationSystemDraftFixtures();

    expect(fixtures).toHaveLength(4);
    for (const fixture of fixtures) {
      expect(simulationSystemDraftIssues(fixture.draft)).toEqual([]);
      expect(fixture.draft.scenario?.profile).toBe(fixture.profile);
      expect(fixture.draft.source.draftId).toContain(fixture.key.replaceAll("_", "-"));
    }
  });

  it("turns every fixture into a minimal closed-loop draft that can be prepared", () => {
    for (const fixture of simulationSystemDraftFixtures()) {
      const draft = buildSimulationMinimalClosedLoopDraftFromSystemDraft(fixture.draft);
      const prepared = prepareSimulationMinimalClosedLoopDraft(draft);

      expect(draft.scenario.name).toBe(fixture.draft.scenario?.name);
      expect(draft.scenario.profile).toBe(fixture.profile);
      expect(prepared.viewModel.status).toBe("needs_readiness");
      expect(prepared.state.decision.action).toBe("load_readiness");
    }
  });

  it("builds preview reports that describe fixture surface needs", () => {
    const tableReport = buildSimulationMinimalClosedLoopPreviewReportFromSystemDraft(
      simulationSystemDraftFixture("pipeline_table_extraction").draft
    );
    const cityReport = buildSimulationMinimalClosedLoopPreviewReportFromSystemDraft(
      simulationSystemDraftFixture("city_block").draft
    );

    expect(tableReport.preview.mutatingStepCount).toBe(6);
    expect(tableReport.hasAsyncEvidenceReads).toBe(true);
    expect(tableReport.hasDerivedEvidenceReads).toBe(true);
    expect(tableReport.surfaces.filter((surface) => surface.required).map((surface) => surface.surface)).toEqual([
      "runtime",
      "store",
      "proposal_evidence",
      "workers"
    ]);

    expect(cityReport.hasDerivedEvidenceReads).toBe(true);
    expect(cityReport.surfaces.filter((surface) => surface.required).map((surface) => surface.surface)).toEqual([
      "runtime",
      "store",
      "rollups",
      "spatial"
    ]);
  });

  it("throws for unknown fixture keys at runtime boundaries", () => {
    expect(() => simulationSystemDraftFixture(
      "unknown" as ReturnType<typeof simulationSystemDraftFixtureKeys>[number]
    )).toThrow("Unknown simulation system draft fixture: unknown");
  });
});
