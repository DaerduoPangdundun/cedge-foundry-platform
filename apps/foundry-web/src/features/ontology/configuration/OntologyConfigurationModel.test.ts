import { describe, expect, it } from "vitest";
import type { FoundryConfigDraftRecord } from "../../../shared/types";
import { createI18n } from "../../../i18n";
import {
  configurationModeLabel,
  configurationWarningLabel,
  linkTypeIdForConfigurationWarning,
  pendingLinkDraftForConfigurationWarning
} from "./OntologyConfigurationModel";

describe("OntologyConfigurationModel", () => {
  it("localizes known configuration modes and fails open for unknown values", () => {
    const zhI18n = createI18n("zh-CN");

    expect(configurationModeLabel("configured_overlay", zhI18n))
      .toBe(zhI18n.t("ontology.configuration.mode.configuredOverlay"));
    expect(configurationModeLabel("future_mode", zhI18n)).toBe("future_mode");
    expect(configurationModeLabel(undefined, zhI18n)).toBe(zhI18n.status("unknown"));
  });

  it("localizes known configuration warnings without masking unknown diagnostics", () => {
    const warning = "Link portcall-vessel from side requires a plural display name for many cardinality.";
    const zhI18n = createI18n("zh-CN");

    expect(configurationWarningLabel(warning, zhI18n))
      .toBe(zhI18n.t("ontology.configuration.warning.pluralDisplayName", { link: "portcall-vessel" }));
    expect(configurationWarningLabel("Unexpected backend diagnostic", zhI18n))
      .toBe("Unexpected backend diagnostic");
    expect(configurationWarningLabel(warning, createI18n("en-US"))).toBe(warning);
  });

  it("extracts the exact Link Type id from side validation warnings", () => {
    expect(linkTypeIdForConfigurationWarning(
      "Link portcall-vessel from side requires a plural display name for many cardinality."
    )).toBe("portcall-vessel");
    expect(linkTypeIdForConfigurationWarning("Object PortCall requires a primary key.")).toBeNull();
  });

  it("finds the newest pending fix in the active project without crossing project scope", () => {
    const older = linkDraft("draft-older", "project-one", "2026-07-31T01:00:00.000Z");
    const newer = linkDraft("draft-newer", "project-one", "2026-07-31T02:00:00.000Z");
    const otherProject = linkDraft("draft-other", "project-two", "2026-07-31T03:00:00.000Z");
    const warning = "Link portcall-vessel from side requires a plural display name for many cardinality.";

    expect(pendingLinkDraftForConfigurationWarning(
      warning,
      [older, otherProject, newer],
      "project-one"
    )?.draftId).toBe("draft-newer");
  });

  it("does not advertise published or rejected drafts as pending fixes", () => {
    const warning = "Link portcall-vessel from side requires a plural display name for many cardinality.";
    expect(pendingLinkDraftForConfigurationWarning(warning, [
      linkDraft("published", "project-one", "2026-07-31T01:00:00.000Z", "published"),
      linkDraft("rejected", "project-one", "2026-07-31T02:00:00.000Z", "rejected")
    ], "project-one")).toBeNull();
  });
});

function linkDraft(
  draftId: string,
  projectId: string,
  updatedAt: string,
  status: FoundryConfigDraftRecord["status"] = "validated"
): FoundryConfigDraftRecord {
  return {
    draftId,
    kind: "ontology",
    title: "Port call vessel",
    status,
    createdAt: updatedAt,
    updatedAt,
    createdBy: "author-one",
    projectId,
    payload: {
      links: [{
        id: "portcall-vessel",
        projectBinding: {
          projectId,
          resourceId: "ontology-resource",
          resourceType: "ontology-object"
        }
      }]
    },
    notes: []
  };
}
