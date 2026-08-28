import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Map SituationScope architecture", () => {
  const client = readFileSync(
    new URL("../../operational-app/operationalSituationScopeClient.ts", import.meta.url),
    "utf8"
  );
  const hook = readFileSync(
    new URL("../runtime/hooks/useMapSituationScopePreview.ts", import.meta.url),
    "utf8"
  );
  const situationHook = readFileSync(
    new URL("../runtime/hooks/useMapOperationalSituation.ts", import.meta.url),
    "utf8"
  );
  const awarenessHook = readFileSync(
    new URL("../runtime/hooks/useMapSituationScopeAwareness.ts", import.meta.url),
    "utf8"
  );
  const panel = readFileSync(
    new URL("../components/panels/MapMultiSelectionSituationPanel.tsx", import.meta.url),
    "utf8"
  );
  const production = [client, hook, situationHook, awarenessHook, panel].join("\n");

  it("uses the governed read-only preview without truncation or write and agent surfaces", () => {
    expect(client).toContain("situation-scope-preview");
    expect(client).toContain("source.membershipVersion");
    expect(client).toContain("anchors.length > MAX_SITUATION_SCOPE_ANCHORS");
    expect(client).not.toMatch(/anchors\.slice|selections\.slice/u);
    expect(client).toContain("applicableActionTypeIds.length !== 0");
    expect(hook).toContain("new AbortController()");
    expect(hook).toContain("controller.signal.aborted");
    expect(panel).toContain('type MultiSelectionView = "situation" | "selection"');
    expect(panel).toContain('i18n.t("map.situationScopePreview")');
    expect(production).not.toMatch(/apiPost[^\n]*(agent|write|proposal)/iu);
    expect(production.toLowerCase()).not.toContain("mapbox");
  });

  it("runs scope awareness explicitly without conversation or client-resolved evidence", () => {
    expect(client).toContain("expectedScopeHash: preview.resolvedScope.scopeHash");
    expect(client).toContain("expectedEvidenceDigest: preview.resolvedScope.executionEvidenceDigest");
    expect(client).toContain("response.run.toolCalls.length === 0");
    expect(awarenessHook).toContain("new AbortController()");
    expect(awarenessHook).not.toContain("useEffect(() => void runAssessment");
    expect(client).not.toMatch(/conversation(Id|History)/u);
    expect(client).not.toMatch(/situationScope:\s*\{[^}]*\b(objects|edges|actions)\s*:/su);
  });

  it("contains no deployment or business-domain identifiers", () => {
    for (const forbidden of [
      "AquacultureFarm",
      "CultureUnit",
      "ShrimpBatch",
      "WaterQualityReading",
      "DEMO-",
      "project-singapore",
      "culture-unit-farm",
      "harvest-plan-customer-order"
    ]) expect(production).not.toContain(forbidden);
  });
});
