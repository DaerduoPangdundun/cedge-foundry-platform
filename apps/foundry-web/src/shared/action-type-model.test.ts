import { describe, expect, it } from "vitest";
import { createI18n } from "../i18n";
import {
  actionTypeFromFoundryDraft,
  draftActionTypesFromWorkspace,
  mergeActionTypesWithDrafts
} from "./foundry-draft-model";
import type { ActionType, FoundryConfigDraftRecord, FoundryConfigWorkspaceResponse } from "./types";
import type { PlatformApplicationSummary, PlatformApplicationsResponse } from "#shared/applications";
import {
  actionKindLabel,
  actionTypeDependentApplications,
  actionTypeSourceKind,
  actionTypeSourcePresentation
} from "./action-type-model";

describe("action type model", () => {
  it("projects Foundry Config action type drafts into visible action types", () => {
    const actionType = actionTypeFromFoundryDraft(draft({
      payload: {
        id: "support_triage",
        title: "Support triage",
        description: "Route support requests.",
        actionKind: "function",
        riskLevel: "medium",
        executionMode: "proposal_only",
        parameters: [
          {
            id: "requestText",
            label: "Request text",
            type: "string",
            required: true,
            typeClasses: [{ kind: "geo", name: "geojson" }]
          }
        ],
        ontology: {
          primaryObjectType: "SupportRequest",
          affectedObjectTypes: ["SupportRequest"],
          effectObjectTypes: ["SupportRequest"]
        },
        executor: {
          name: "logic_function",
          supported: true,
          notes: ["Bound to logic.published.support-triage"]
        }
      }
    }));

    expect(actionType).toEqual(expect.objectContaining({
      id: "support_triage",
      title: "Support triage",
      actionKind: "function",
      draftId: "draft-1",
      draftStatus: "draft",
      localDraft: true,
      objectTypes: ["SupportRequest"],
      parameters: [expect.objectContaining({
        id: "requestText",
        label: "Request text",
        type: "string",
        required: true,
        typeClasses: [{ kind: "geo", name: "geojson" }]
      })]
    }));
    expect(actionType?.executor).toEqual({
      name: "logic_function",
      supported: true,
      notes: ["Bound to logic.published.support-triage"]
    });
  });

  it("preserves official form and submission configuration from governed drafts", () => {
    const actionType = actionTypeFromFoundryDraft(draft({
      payload: {
        id: "change_ticket_priority",
        title: "Change ticket priority",
        riskLevel: "medium",
        parameters: [{
          id: "priority",
          label: "Priority",
          type: "enum",
          required: true,
          enumValues: ["P0", "P1", "P2"],
          inputMode: "multiple_choice",
          visibility: "visible",
          defaultValue: { kind: "static", value: "P2" }
        }],
        form: { layout: "form", contentOrder: ["priority"] },
        formContentOrder: ["priority"],
        submissionCriteria: {
          logic: "all",
          conditions: [{
            id: "ticket-open",
            left: { source: "parameter", parameterId: "ticket", propertyId: "status" },
            operator: "is",
            right: { source: "static", value: "Open" }
          }],
          failureMessage: "Ticket must be open."
        },
        revertButtonAfterSubmission: true
      }
    }));

    expect(actionType?.parameters?.[0]).toEqual(expect.objectContaining({
      enumValues: ["P0", "P1", "P2"],
      inputMode: "multiple_choice",
      visibility: "visible",
      defaultValue: { kind: "static", value: "P2" }
    }));
    expect(actionType?.form).toEqual({ layout: "form", contentOrder: ["priority"] });
    expect(actionType?.submissionCriteria).toEqual(expect.objectContaining({
      logic: "all",
      failureMessage: "Ticket must be open."
    }));
    expect(actionType?.revertButtonAfterSubmission).toBe(true);
  });

  it("keeps published action type drafts visible until the runtime registry owns them", () => {
    const workspace = workspaceWithDrafts([
      draft({
        status: "published",
        payload: {
          id: "published_action",
          title: "Published action",
          riskLevel: "low",
          parameters: []
        }
      }),
      draft({ kind: "workspace", payload: { id: "ignored" } })
    ]);

    expect(draftActionTypesFromWorkspace(workspace)).toEqual([
      expect.objectContaining({
        id: "published_action",
        draftStatus: "published",
        localDraft: false
      })
    ]);
  });

  it("keeps AIP Logic object ownership from executor function bindings", () => {
    const actionType = actionTypeFromFoundryDraft(draft({
      payload: {
        id: "support_triage",
        title: "Support triage",
        actionKind: "function",
        executionMode: "proposal_only",
        parameters: [],
        executor: {
          name: "logic_function",
          supported: true,
          notes: ["Bound to logic.published.support-triage"],
          function: {
            functionId: "logic.published.support-triage",
            objectTypeIds: ["SupportRequest"]
          }
        }
      }
    }));

    expect(actionType?.objectTypes).toEqual(["SupportRequest"]);
    expect(actionType?.ontology.primaryObjectType).toBe("SupportRequest");
    expect(actionType?.requiredContext).toEqual(["SupportRequest"]);
  });

  it("merges draft action types over runtime action types by id", () => {
    const runtime = actionType({ id: "support_triage", title: "Old support triage" });
    const draftAction = actionType({ id: "support_triage", title: "Support triage", draftId: "draft-1", localDraft: true });

    expect(mergeActionTypesWithDrafts([runtime], [draftAction])).toEqual([
      expect.objectContaining({
        id: "support_triage",
        title: "Support triage",
        draftId: "draft-1",
        localDraft: true
      })
    ]);
  });

  it("keeps same-id action types isolated between projects when merging drafts", () => {
    const runtimeProjectOne = actionType({
      id: "support_triage",
      title: "Project one runtime",
      projectBinding: projectBinding("project-one", "resource-one")
    });
    const runtimeProjectTwo = actionType({
      id: "support_triage",
      title: "Project two runtime",
      projectBinding: projectBinding("project-two", "resource-two")
    });
    const draftProjectTwo = actionType({
      id: "support_triage",
      title: "Project two draft",
      draftId: "draft-project-two",
      localDraft: true,
      projectBinding: projectBinding("project-two", "resource-two")
    });

    expect(mergeActionTypesWithDrafts([runtimeProjectOne, runtimeProjectTwo], [draftProjectTwo])).toEqual([
      expect.objectContaining({
        id: "support_triage",
        title: "Project one runtime",
        projectBinding: projectBinding("project-one", "resource-one")
      }),
      expect.objectContaining({
        id: "support_triage",
        title: "Project two draft",
        draftId: "draft-project-two",
        projectBinding: projectBinding("project-two", "resource-two")
      })
    ]);
  });

  it("treats a resource-owned draft as the same project Action identity after ownership migration", () => {
    const legacy = actionType({
      id: "request_readiness",
      title: "Legacy project Action",
      projectBinding: projectBinding("project-one")
    });
    const governed = actionType({
      id: "request_readiness",
      title: "Governed resource Action",
      draftId: "governed-resource-draft",
      localDraft: true,
      projectBinding: projectBinding("project-one", "sg-maritime-actions")
    });

    expect(mergeActionTypesWithDrafts([legacy], [governed])).toEqual([
      expect.objectContaining({
        id: "request_readiness",
        title: "Governed resource Action",
        draftId: "governed-resource-draft",
        projectBinding: projectBinding("project-one", "sg-maritime-actions")
      })
    ]);
  });

  it("classifies runtime action types separately from Foundry Config drafts", () => {
    expect(actionTypeSourceKind(actionType())).toBe("runtime_registry");
    expect(actionTypeSourceKind(actionType({ draftId: "draft-1", draftStatus: "draft", localDraft: true }))).toBe("foundry_config_draft");
    expect(actionTypeSourceKind(actionType({ draftId: "draft-1", draftStatus: "published", localDraft: false }))).toBe("foundry_config_published_overlay");
  });

  it("maps action type source to reusable UI presentation keys", () => {
    expect(actionTypeSourcePresentation(actionType())).toEqual({
      helpKey: "actionDetail.sourceHelp.runtimeRegistry",
      labelKey: "actionDetail.source.runtimeRegistry",
      status: "ready"
    });
    expect(actionTypeSourcePresentation(actionType({ draftId: "draft-1", draftStatus: "published", localDraft: false }))).toEqual({
      helpKey: "actionDetail.sourceHelp.foundryConfigPublishedOverlay",
      labelKey: "actionDetail.source.foundryConfigPublishedOverlay",
      status: "warning"
    });
  });

  it("formats action kind labels", () => {
    const i18n = createI18n("en-US");
    expect(actionKindLabel(actionType({ actionKind: "function" }), i18n)).toBe("Function action");
  });

  it("derives real same-project application dependents from action references", () => {
    const selected = actionType({
      id: "request_assessment",
      projectBinding: projectBinding("project-one", "actions-resource")
    });
    const registry = applicationRegistry([
      application({ applicationId: "workshop:published", projectId: "project-one", title: "Published app", actionTypes: ["request_assessment"] }),
      application({ applicationId: "workshop:draft", projectId: "project-one", title: "Draft app", status: "draft", actionTypes: ["request_assessment"] }),
      application({ applicationId: "workshop:other-project", projectId: "project-two", actionTypes: ["request_assessment"] }),
      application({ applicationId: "workshop:unrelated", projectId: "project-one", actionTypes: ["other_action"] }),
      application({ applicationId: "workshop:archived", projectId: "project-one", status: "archived", actionTypes: ["request_assessment"] })
    ]);

    expect(actionTypeDependentApplications(selected, registry).map((item) => item.applicationId)).toEqual([
      "workshop:published",
      "workshop:draft"
    ]);
  });
});

function draft(overrides: Partial<FoundryConfigDraftRecord> = {}): FoundryConfigDraftRecord {
  return {
    draftId: "draft-1",
    kind: "action_type",
    title: "Support triage",
    status: "draft",
    createdAt: "2026-05-27T00:00:00.000Z",
    updatedAt: "2026-05-27T00:00:01.000Z",
    createdBy: "test",
    payload: {},
    notes: [],
    ...overrides
  };
}

function workspaceWithDrafts(drafts: FoundryConfigDraftRecord[]): FoundryConfigWorkspaceResponse {
  return {
    ok: true,
    kind: "foundry_config_workspace",
    generatedAt: "2026-05-27T00:00:02.000Z",
    root: "test",
    summary: {
      total: drafts.length,
      draft: drafts.filter((item) => item.status === "draft").length,
      validated: drafts.filter((item) => item.status === "validated").length,
      in_review: drafts.filter((item) => item.status === "in_review").length,
      published: drafts.filter((item) => item.status === "published").length,
      rejected: drafts.filter((item) => item.status === "rejected").length
    },
    drafts,
    capabilities: [],
    nextActions: []
  };
}

function actionType(overrides: Partial<ActionType> = {}): ActionType {
  return {
    id: "support_triage",
    version: "1.0.0",
    title: "Support triage",
    description: "",
    operation: "unknown",
    objectTypes: [],
    ontology: {
      primaryObjectType: "",
      affectedObjectTypes: [],
      effectObjectTypes: []
    },
    riskLevel: "medium",
    executionMode: "proposal_only",
    approvalRequired: true,
    realWriteEnvironmentFlag: "PLATFORM_REAL_WRITE_ENABLED",
    parameters: [],
    validationRules: [],
    effects: [],
    requiredToolboxes: [],
    guardrails: [],
    ...overrides
  };
}

function projectBinding(projectId: string, resourceId?: string) {
  return {
    projectId,
    ...(resourceId ? { resourceId, resourceType: "ontology-object" } : {})
  };
}

function applicationRegistry(apps: PlatformApplicationSummary[]): PlatformApplicationsResponse {
  return {
    ok: true,
    kind: "platform_applications",
    generatedAt: "2026-07-22T00:00:00.000Z",
    total: apps.length,
    apps,
    summary: { apps: apps.length, workshop: apps.length, agents: 0, workbench: 0, objectTypes: 0, savedObjectSets: 0, actionTypes: 0, tools: 0 },
    provenance: { source: "platform.application-registry", producers: [], diagnostics: [] }
  };
}

function application(overrides: {
  applicationId: string;
  projectId: string;
  title?: string;
  status?: PlatformApplicationSummary["status"];
  actionTypes: string[];
}): PlatformApplicationSummary {
  return {
    applicationId: overrides.applicationId,
    producer: "workshop",
    producerAppId: overrides.applicationId.replace("workshop:", ""),
    selectionType: "platformApplication",
    title: overrides.title ?? overrides.applicationId,
    description: "",
    projectId: overrides.projectId,
    status: overrides.status ?? "published",
    publishedAt: overrides.applicationId.includes("draft") ? "2026-07-21T00:00:00.000Z" : "2026-07-22T00:00:00.000Z",
    publishedBy: "test",
    version: 1,
    references: { ontologyObjectTypes: [], savedObjectSets: [], actionTypes: overrides.actionTypes, tools: [] },
    assetReferences: [],
    counts: { objectTypes: 0, savedObjectSets: 0, actionTypes: overrides.actionTypes.length, tools: 0, variables: 0, widgets: 0 },
    source: { kind: "workshop_published_app", route: "/foundry", capabilityId: "core.workshop" }
  };
}
