import { describe, expect, it } from "vitest";
import { createI18n } from "../../../i18n";
import type { FoundryConfigDraftRecord } from "../../../shared/types";
import {
  countFoundryReviewEdits,
  pendingReviewDrafts,
  scopedPendingReviewDrafts,
  selectedPendingReviewDrafts
} from "../../../shared/ontology-review-model";
import {
  deletionImpactRows,
  deletionPolicyFromImpact,
  deletionPolicyRows,
  displayPayload,
  generalFields,
  isDeleteDraft,
  ontologyWorkingStateConflictMessage,
  recordArray,
  reviewChangeStatus,
  reviewValidationWarningProjection,
  stringArray,
  stringValue
} from "./ReviewChangesModel";

const i18n = createI18n("en-US");

describe("ReviewChangesModel", () => {
  it("projects working-state conflict codes into localized actionable guidance", () => {
    expect(ontologyWorkingStateConflictMessage({
      code: "base_version_stale",
      severity: "error",
      resource: { kind: "ontology", id: "ontology" },
      baseVersion: "v1",
      currentVersion: "v2",
      fieldPaths: [],
      detail: "internal server detail",
      blocksPublication: true
    }, createI18n("zh-CN"))).toBe(
      "该草稿创建后，本体版本已更新，但受影响资源没有变化。请先变基到当前版本，然后重新评审。"
    );

    expect(ontologyWorkingStateConflictMessage({
      code: "resource_modified",
      severity: "error",
      resource: { kind: "link_type", id: "port-call-vessel", label: "Port call vessel" },
      baseVersion: "v1",
      currentVersion: "v2",
      fieldPaths: ["fromSide.pluralDisplayName", "toSide.apiName"],
      detail: "internal server detail",
      blocksPublication: true
    }, i18n)).toBe(
      "Resource “Port call vessel” changed after this draft. Resolve the conflicting fields before publishing. Affected fields: fromSide.pluralDisplayName, toSide.apiName."
    );
  });

  it("filters pending ontology drafts and counts review edits", () => {
    const drafts = [
      draft({ draftId: "object", kind: "ontology_object_type", status: "draft", payload: { id: "Part", name: "Part" } }),
      draft({ draftId: "ontology", kind: "ontology", status: "validated", payload: { deletedObjectTypeIds: ["Line"], links: [{ id: "line-part" }] } }),
      draft({ draftId: "published", kind: "ontology", status: "published", payload: { objectTypes: [{ id: "Ignored" }] } }),
      draft({ draftId: "action", kind: "action_type", status: "draft", payload: { id: "ignored-action" } })
    ];

    expect(pendingReviewDrafts(drafts).map((item) => item.draftId)).toEqual(["object", "ontology", "action"]);
    expect(countFoundryReviewEdits(drafts)).toBe(4);
  });

  it("defaults review scope to the focused draft or current project", () => {
    const drafts = [
      draft({ draftId: "current-a", projectId: "project-current" }),
      draft({ draftId: "current-b", projectBinding: { projectId: "project-current" } }),
      draft({ draftId: "historical", projectId: "project-history" }),
      draft({ draftId: "unscoped" })
    ];

    expect(scopedPendingReviewDrafts(drafts, { projectId: "project-current" }).map((item) => item.draftId))
      .toEqual(["current-a", "current-b"]);
    expect(scopedPendingReviewDrafts(drafts, {
      projectId: "project-current",
      focusDraftIds: ["current-b"]
    }).map((item) => item.draftId)).toEqual(["current-b"]);
  });

  it("submits only explicitly selected pending ontology drafts", () => {
    const drafts = [
      draft({ draftId: "visible" }),
      draft({ draftId: "historical" }),
      draft({ draftId: "published", status: "published" })
    ];

    expect(selectedPendingReviewDrafts(drafts, ["visible", "published"]).map((item) => item.draftId))
      .toEqual(["visible"]);
  });

  it("recognizes delete drafts across ontology payload variants", () => {
    const objectDelete = draft({
      kind: "ontology_object_type",
      payload: { id: "Part", operation: "delete", name: "Part" }
    });
    const ontologyDelete = draft({
      kind: "ontology",
      payload: { objectTypes: [{ id: "Line", label: "Line", deleted: true }] }
    });
    const deletedIdOnly = draft({
      kind: "ontology",
      payload: { deletedObjectTypeIds: ["Machine"] }
    });

    expect(isDeleteDraft(objectDelete)).toBe(true);
    expect(isDeleteDraft(ontologyDelete)).toBe(true);
    expect(displayPayload(ontologyDelete)).toEqual({ id: "Line", label: "Line", deleted: true });
    expect(displayPayload(deletedIdOnly)).toEqual({ id: "Machine", operation: "delete" });
  });

  it("distinguishes created, edited, and deleted review operations", () => {
    expect(reviewChangeStatus(draft({ payload: { id: "new-object" } }), false)).toBe("created");
    expect(reviewChangeStatus(draft({ payload: { id: "existing-object" } }), true)).toBe("edited");
    expect(reviewChangeStatus(draft({ payload: { id: "removed-object", operation: "delete" } }), true)).toBe("deleted");
  });

  it("recognizes auxiliary ontology resource delete drafts", () => {
    const sharedPropertyDelete = draft({
      kind: "ontology",
      payload: {
        sharedProperties: [{
          id: "shared-property:status",
          label: "Status",
          operation: "delete",
          deleted: true
        }]
      }
    });
    const valueTypeDelete = draft({
      kind: "ontology",
      payload: {
        deletedValueTypeIds: ["value-type:asset-status"]
      }
    });

    expect(isDeleteDraft(sharedPropertyDelete)).toBe(true);
    expect(displayPayload(sharedPropertyDelete)).toEqual({
      id: "shared-property:status",
      label: "Status",
      operation: "delete",
      deleted: true
    });
    expect(isDeleteDraft(valueTypeDelete)).toBe(true);
    expect(displayPayload(valueTypeDelete)).toEqual({ id: "value-type:asset-status", operation: "delete" });
  });

  it("builds general fields from delete display payloads", () => {
    const fields = generalFields(
      draft({
        kind: "ontology",
        payload: {
          objectTypes: [{
            id: "Part",
            label: { default: "Part", translations: { "zh-CN": "零件" } },
            deleted: true,
            dataSources: ["source.parts"],
            primaryKey: "partNumber",
            displayField: "name"
          }]
        }
      }),
      (value) => i18n.t(value ? "bool.yes" : "bool.no"),
      i18n.t("reviewChanges.operation.delete")
    );

    expect(fields.map((field) => [field.labelKey, field.value])).toEqual([
      ["reviewChanges.field.operation", "Delete"],
      ["reviewChanges.field.displayName", "Part"],
      ["reviewChanges.field.apiName", "Part"],
      ["reviewChanges.field.primaryKey", "partNumber"],
      ["reviewChanges.field.titleProperty", "name"],
      ["reviewChanges.field.backingDatasources", "source.parts"],
      ["reviewChanges.field.editsEnabled", "Yes"]
    ]);
  });

  it("builds action type review fields from function and submission payloads", () => {
    const fields = generalFields(
      draft({
        kind: "action_type",
        title: "Create incident report",
        payload: {
          id: "create_incident_report",
          name: "Create incident report",
          actionKind: "function",
          executionMode: "proposal_only",
          revertButtonAfterSubmission: true,
          formContentOrder: ["reportText"],
          submissionCriteria: {
            scope: "organization",
            submitterMode: "everyone_in_scope",
            approvalRequired: true,
            submittingActions: "visible_to_submitters"
          },
          executor: {
            function: {
              functionId: "logic.published.incident-report",
              title: "Incident report function"
            }
          }
        }
      }),
      (value) => i18n.t(value ? "bool.yes" : "bool.no")
    );

    expect(fields.map((field) => [field.labelKey, field.value])).toEqual([
      ["reviewChanges.field.displayName", "Create incident report"],
      ["reviewChanges.field.apiName", "create_incident_report"],
      ["reviewChanges.field.actionKind", "function"],
      ["reviewChanges.field.executionMode", "proposal_only"],
      ["reviewChanges.field.boundFunction", "Incident report function"],
      ["reviewChanges.field.revertButtonAfterSubmission", "Yes"],
      ["reviewChanges.field.formContentOrder", "reportText"],
      ["reviewChanges.field.submissionCriteria", "Organization - Everyone in scope - Visible to submitters - Yes"]
    ]);
  });

  it("shows only the real Link Type fields changed from the working-state baseline", () => {
    const fields = generalFields(
      draft({
        kind: "ontology",
        title: "Decision option case",
        payload: {
          links: [{
            id: "option-decision",
            label: "Decision option case",
            description: "option-decision",
            from: "DecisionOption",
            to: "DecisionCase",
            joinMethod: "foreign_key",
            cardinality: "many_to_one",
            sourceProperty: "decisionCaseId",
            targetProperty: "decisionCaseId",
            unresolvedTargetPolicy: "reject",
            fromSide: {
              objectTypeId: "DecisionOption",
              displayName: "DecisionOption",
              pluralDisplayName: "Decision options",
              apiName: "decisionOption",
              visibility: "normal"
            },
            toSide: {
              objectTypeId: "DecisionCase",
              displayName: "DecisionCase",
              apiName: "decisionCase",
              visibility: "normal"
            },
            dataSources: []
          }]
        }
      }),
      undefined,
      undefined,
      {
        id: "option-decision",
        label: "Decision option case",
        description: "option-decision",
        from: "DecisionOption",
        to: "DecisionCase",
        joinMethod: "foreign_key",
        cardinality: "many_to_one",
        sourceProperty: "decisionCaseId",
        targetProperty: "decisionCaseId",
        unresolvedTargetPolicy: "reject",
        fromSide: {
          objectTypeId: "DecisionOption",
          displayName: "DecisionOption",
          apiName: "decisionOption",
          visibility: "normal"
        },
        toSide: {
          objectTypeId: "DecisionCase",
          displayName: "DecisionCase",
          apiName: "decisionCase",
          visibility: "normal"
        },
        dataSources: []
      }
    );

    expect(fields).toEqual([{
      labelKey: "reviewChanges.field.sourcePluralDisplayName",
      value: "Decision options"
    }]);
  });

  it("uses the latest combined ontology validation snapshot and shows unmatched warnings once", () => {
    const staleWarning = "Link portcall-vessel from side requires a plural display name for many cardinality.";
    const remainingWarnings = [
      "Link maritime-reporting-point-straitrep-sector from side requires a plural display name for many cardinality.",
      "Link maritime-reporting-point-vtis-station from side requires a plural display name for many cardinality.",
      "Link straitrep-sector-vtis-station from side requires a plural display name for many cardinality.",
      "Link portcall-readiness-label-source from side requires a plural display name for many cardinality."
    ];
    const drafts = [
      draft({
        draftId: "portcall-vessel-draft",
        kind: "ontology",
        payload: { links: [{ id: "portcall-vessel" }] },
        validation: validationAt("2026-07-30T19:02:00.000Z", [...remainingWarnings, staleWarning])
      }),
      draft({
        draftId: "arrival-port-draft",
        kind: "ontology",
        payload: { links: [{ id: "portcall-arrival-port" }] },
        validation: validationAt("2026-07-30T19:03:00.000Z", remainingWarnings)
      })
    ];

    const projection = reviewValidationWarningProjection(drafts, new Map([
      ["portcall-vessel-draft", ["portcall-vessel"]],
      ["arrival-port-draft", ["portcall-arrival-port"]]
    ]));

    expect(projection.warningCount).toBe(4);
    expect(projection.globalWarnings).toEqual(remainingWarnings);
    expect(projection.byDraftId.get("portcall-vessel-draft")).toEqual([]);
    expect(projection.byDraftId.get("arrival-port-draft")).toEqual([]);
  });

  it("keeps current resource warnings on their draft and preserves non-ontology warnings", () => {
    const linkWarning = "Link option-decision from side requires a plural display name for many cardinality.";
    const globalWarning = "Current ontology requires an owner.";
    const actionWarning = "Action parameter has no description.";
    const projection = reviewValidationWarningProjection([
      draft({
        draftId: "link-draft",
        kind: "ontology",
        payload: { links: [{ id: "option-decision" }] },
        validation: validationAt("2026-07-30T19:03:00.000Z", [linkWarning, globalWarning])
      }),
      draft({
        draftId: "action-draft",
        kind: "action_type",
        payload: { id: "propose-watch" },
        validation: validationAt("2026-07-30T19:04:00.000Z", [actionWarning])
      })
    ]);

    expect(projection.globalWarnings).toEqual([globalWarning]);
    expect(projection.byDraftId.get("link-draft")).toEqual([linkWarning]);
    expect(projection.byDraftId.get("action-draft")).toEqual([actionWarning]);
    expect(projection.warningCount).toBe(3);
  });

  it("builds deletion impact rows with stable summaries", () => {
    const rows = deletionImpactRows(deleteDraftWithImpact({
      objectCount: 2,
      links: [{ label: "Part to line" }],
      queryPatterns: [{ id: "part-readiness" }],
      actions: [{ name: "Retire part" }],
      applications: [{ title: "Parts app" }],
      businessCapabilities: [{ id: "planning" }]
    }), i18n);

    expect(rows.map((row) => row.icon)).toEqual(["database", "exchange", "diagram-tree", "endorsed", "applications", "projects"]);
    expect(rows.map((row) => row.detail)).toContain("Part to line");
    expect(rows.map((row) => row.detail)).toContain("part-readiness");
    expect(rows.map((row) => row.detail)).toContain("Retire part");
  });

  it("falls back deletion policy blockers and transitions from impact", () => {
    const impact = {
      objectCount: 3,
      dataSources: ["source.parts"],
      links: [{ id: "part-line" }],
      queryPatterns: [{ id: "part-readiness" }],
      actions: [{ id: "delete-part" }],
      applications: [{ id: "parts-app" }],
      businessCapabilities: [{ id: "planning" }]
    };

    expect(deletionPolicyFromImpact(impact)).toEqual({
      canPublish: false,
      blockingDependencies: [{ id: "delete-part" }, { id: "parts-app" }, { id: "planning" }],
      transitionTasks: [
        { id: "object_records", label: "Object records" },
        { id: "data_sources", label: "Backing datasources" },
        { id: "links", label: "Related links" },
        { id: "query_patterns", label: "Query patterns" }
      ]
    });

    const rows = deletionPolicyRows(deleteDraftWithImpact(impact), i18n);
    expect(rows).toEqual([
      expect.objectContaining({ icon: "error", intent: "danger", detail: "delete-part, parts-app, planning" }),
      expect.objectContaining({ icon: "warning-sign", intent: "warning", detail: "3 object record(s), 1 backing datasource(s), 1 related link type(s), +1 more" })
    ]);
  });

  it("rebuilds stored deletion policy labels with the current locale", () => {
    const rows = deletionPolicyRows(deleteDraftWithImpact({
      objectTypeId: "Part",
      objectTypeLabel: "部品",
      objectCount: 1,
      deletionPolicy: {
        canPublish: true,
        transitionTasks: [
          { kind: "object_records", id: "Part", label: "1 object record(s)", reason: "Part has 1 object record(s)." }
        ]
      }
    }), createI18n("ja-JP"));

    expect(rows).toEqual([
      expect.objectContaining({ icon: "warning-sign", intent: "warning", detail: "対象レコード：1 件" })
    ]);
  });

  it("normalizes record, string, and localized values", () => {
    expect(recordArray([{ id: "a" }, null, "bad", ["bad"], { id: "b" }])).toEqual([{ id: "a" }, { id: "b" }]);
    expect(stringArray([" a ", "", 2, "b"])).toEqual(["a", "b"]);
    expect(stringValue({ default: "", translations: { "zh-CN": "零件" } })).toBe("零件");
  });
});

function deleteDraftWithImpact(deletionImpact: Record<string, unknown>): FoundryConfigDraftRecord {
  return draft({
    kind: "ontology",
    payload: {
      deletedObjectTypeIds: ["Part"],
      deletionImpact
    }
  });
}

function draft(overrides: Partial<FoundryConfigDraftRecord> = {}): FoundryConfigDraftRecord {
  return {
    draftId: "draft",
    kind: "ontology_object_type",
    title: "Part",
    status: "draft",
    createdAt: "2026-05-24T00:00:00.000Z",
    updatedAt: "2026-05-24T00:00:00.000Z",
    createdBy: "test",
    payload: {},
    notes: [],
    ...overrides
  };
}

function validationAt(checkedAt: string, warnings: string[]): NonNullable<FoundryConfigDraftRecord["validation"]> {
  return {
    ok: true,
    checkedAt,
    errors: [],
    warnings
  };
}
