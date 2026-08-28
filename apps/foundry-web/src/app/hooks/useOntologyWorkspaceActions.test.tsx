// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createI18n } from "../../i18n";
import type { OntologyWorkingState } from "#shared/ontology";
import type {
  FoundryConfigDraftRecord,
  FoundryConfigWorkspaceResponse,
  FoundryData
} from "../../shared/types";
import { useOntologyWorkspaceActions } from "./useOntologyWorkspaceActions";

const apiMocks = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn()
}));

vi.mock("../../shared/api", () => apiMocks);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];

afterEach(() => {
  vi.clearAllMocks();
  for (const root of mountedRoots.splice(0)) {
    act(() => root.unmount());
  }
});

describe("useOntologyWorkspaceActions", () => {
  it("blocks review and publish mutations independently from ontology editing", async () => {
    const draft = foundryDraft({ status: "in_review" });
    const setWorkspaceNotice = vi.fn();
    const hook = renderHook(() => useOntologyWorkspaceActions(optionsFor({
      capabilities: {
        projectWritable: true,
        manageDefinitionAccess: false,
        edit: true,
        review: false,
        publish: false,
        manageObjectSecurity: false
      },
      setWorkspaceNotice
    })));

    await act(async () => {
      await hook.current.handleFoundryDraftAction(draft, "publish");
      await hook.current.handleFoundryDraftAction(draft, "reject");
    });

    expect(apiMocks.apiPost).not.toHaveBeenCalled();
    expect(setWorkspaceNotice).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining("ontology.publish")
    }));
    expect(setWorkspaceNotice).toHaveBeenCalledWith(expect.objectContaining({
      message: expect.stringContaining("ontology.review")
    }));
  });

  it("sends optimistic transition preconditions for a governed draft action", async () => {
    const draft = foundryDraft({
      draftId: "draft-action-one",
      kind: "action_type",
      status: "in_review",
      revision: 9
    });
    const published = { ...draft, status: "published" as const, revision: 10 };
    apiMocks.apiPost.mockResolvedValue({ draft: published });
    const refreshOntologyRegistry = vi.fn().mockResolvedValue(null);
    const hook = renderHook(() => useOntologyWorkspaceActions(optionsFor({
      reviewDrafts: [draft],
      refreshFoundryConfig: vi.fn().mockResolvedValue(workspace([published])),
      refreshOntologyRegistry
    })));

    await act(async () => {
      await hook.current.handleFoundryDraftAction(draft, "publish");
    });

    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      "/api/foundry-config/drafts/draft-action-one/publish?projectId=project-one",
      {
        notes: ["publish requested from Foundry web"],
        expectedStatus: "in_review",
        expectedUpdatedAt: draft.updatedAt,
        expectedRevision: 9
      }
    );
    expect(refreshOntologyRegistry).toHaveBeenCalledOnce();
  });

  it("refreshes the workspace after a partially failed review submission", async () => {
    const first = foundryDraft({ draftId: "draft-one", revision: 3 });
    const second = foundryDraft({ draftId: "draft-two", revision: 4 });
    apiMocks.apiPost.mockImplementation((path: string) => path.includes("draft-two")
      ? Promise.reject(new Error("draft status changed before review"))
      : Promise.resolve({ draft: { ...first, status: "in_review", revision: 4 } }));
    apiMocks.apiGet.mockResolvedValue({ workingStates: [] });
    const refreshFoundryConfig = vi.fn().mockResolvedValue(workspace([
      { ...first, status: "in_review", revision: 4 },
      second
    ]));
    const hook = renderHook(() => useOntologyWorkspaceActions(optionsFor({
      initialReviewOpen: true,
      reviewDrafts: [first, second],
      refreshFoundryConfig
    })));

    await act(async () => {
      await hook.current.handleSavePendingOntologyChanges([first.draftId, second.draftId]);
    });

    expect(apiMocks.apiPost).toHaveBeenCalledTimes(2);
    expect(refreshFoundryConfig).toHaveBeenCalledOnce();
    expect(apiMocks.apiGet).toHaveBeenCalledWith(
      "/api/ontology/working-states?projectId=project-one"
    );
    expect(hook.current.reviewChangesOpen).toBe(true);
    expect(hook.current.reviewChangesError).toContain("draft status changed before review");
  });

  it("does not scope main-branch working-state approvals to a synthetic branch", async () => {
    const workingState = {
      workingStateId: "draft-main",
      title: "Main draft",
      revision: 3,
      protectionPolicies: [{
        policyId: "policy-one",
        protected: true,
        permissionModel: "project",
        requiredApprovals: 1,
        requireDistinctApprover: true,
        resource: { kind: "object_type", id: "Area", label: "Area" }
      }],
      resourceReviews: []
    } as unknown as OntologyWorkingState;
    apiMocks.apiGet.mockResolvedValue({ workingStates: [workingState] });
    apiMocks.apiPost.mockResolvedValue({
      workingState: {
        ...workingState,
        revision: 4,
        resourceReviews: [{
          resource: workingState.protectionPolicies[0]!.resource,
          decision: "approved",
          reviewer: "platform-admin",
          decidedAt: "2026-08-02T10:00:00.000Z"
        }]
      }
    });
    const hook = renderHook(() => useOntologyWorkspaceActions(optionsFor({
      canUseAdministrativeSelfApproval: true,
      initialReviewOpen: true,
      ontologyBranchId: "main"
    })));

    await act(async () => {
      await hook.current.handleAdministrativeApproveOntologyWorkingState(workingState);
    });

    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      "/api/ontology/working-states/draft-main/resource-reviews?projectId=project-one",
      expect.objectContaining({
        administrativeOverrideReason: expect.any(String),
        decision: "approved",
        expectedRevision: 3
      })
    );
    expect(apiMocks.apiGet).toHaveBeenCalledWith(
      "/api/ontology/working-states?projectId=project-one"
    );
  });

  it("keeps promoted object status out of property metadata", async () => {
    apiMocks.apiGet.mockResolvedValue({ workingStates: [] });
    apiMocks.apiPost.mockRejectedValue(new Error("offline"));
    const hook = renderHook(() => useOntologyWorkspaceActions(optionsFor()));

    await act(async () => {
      await hook.current.handleNewDraftObject({
        backingMode: "generated",
        name: "Promoted vessel",
        id: "PromotedVessel",
        description: "Object-level promoted status",
        developmentStatus: "promoted",
        properties: [
          { id: "id", type: "string", required: true },
          { id: "name", type: "string", required: false, developmentStatus: "example" }
        ],
        primaryKey: "id",
        titleProperty: "name",
        actionIds: []
      });
    });

    expect(apiMocks.apiPost).toHaveBeenCalledWith(
      "/api/foundry-config/drafts/object-types",
      expect.objectContaining({
        objectType: expect.objectContaining({
          developmentStatus: "promoted",
          properties: [
            expect.objectContaining({ id: "id", developmentStatus: "experimental" }),
            expect.objectContaining({ id: "name", developmentStatus: "example" })
          ]
        })
      })
    );
  });
});

function optionsFor(
  overrides: Partial<Parameters<typeof useOntologyWorkspaceActions>[0]> = {}
): Parameters<typeof useOntologyWorkspaceActions>[0] {
  return {
    capabilities: {
      projectWritable: true,
      manageDefinitionAccess: true,
      edit: true,
      review: true,
      publish: true,
      manageObjectSecurity: true
    },
    canUseAdministrativeSelfApproval: false,
    data: emptyFoundryData(),
    dirty: false,
    effectiveData: emptyFoundryData(),
    i18n: createI18n("en-US"),
    localDraftObjects: [],
    projectContextId: "project-one",
    refreshFoundryConfig: vi.fn().mockResolvedValue(workspace([])),
    refreshOntologyRegistry: vi.fn().mockResolvedValue(null),
    rememberDraftObject: vi.fn(),
    reviewDrafts: [],
    savedAt: null,
    setDirty: vi.fn(),
    setLocalDraftObjects: vi.fn(),
    setSavedAt: vi.fn(),
    setWorkspaceNotice: vi.fn(),
    onNavigateToSection: vi.fn(),
    onOntologyViewChange: vi.fn(),
    onQueryChange: vi.fn(),
    onSelect: vi.fn(),
    ...overrides
  };
}

function foundryDraft(
  overrides: Partial<FoundryConfigDraftRecord> = {}
): FoundryConfigDraftRecord {
  return {
    draftId: "draft-one",
    kind: "ontology",
    title: "Draft one",
    status: "validated",
    revision: 3,
    createdAt: "2026-07-31T01:00:00.000Z",
    updatedAt: "2026-07-31T02:00:00.000Z",
    createdBy: "author-one",
    projectId: "project-one",
    payload: {},
    notes: [],
    ...overrides
  };
}

function workspace(drafts: FoundryConfigDraftRecord[]): FoundryConfigWorkspaceResponse {
  return {
    ok: true,
    kind: "foundry_config_workspace",
    generatedAt: "2026-07-31T02:00:00.000Z",
    root: "test",
    summary: {
      draft: drafts.filter((draft) => draft.status === "draft").length,
      validated: drafts.filter((draft) => draft.status === "validated").length,
      in_review: drafts.filter((draft) => draft.status === "in_review").length,
      published: drafts.filter((draft) => draft.status === "published").length,
      rejected: drafts.filter((draft) => draft.status === "rejected").length,
      total: drafts.length
    },
    capabilities: [],
    nextActions: [],
    drafts
  };
}

function emptyFoundryData(): FoundryData {
  return {
    runtime: null,
    health: null,
    design: null,
    ontology: null,
    ontologyCatalog: null,
    actions: null,
    toolboxes: null,
    foundryConfig: null,
    dataConnection: null,
    logic: null,
    aipControl: null,
    applicationRegistry: null,
    assetGraph: null
  };
}

function renderHook<T>(useHook: () => T): { readonly current: T } {
  let current: T | undefined;
  const container = document.createElement("div");
  const root = createRoot(container);
  mountedRoots.push(root);

  function Harness() {
    current = useHook();
    return null;
  }

  act(() => root.render(<Harness />));
  return {
    get current() {
      if (current === undefined) throw new Error("hook did not render");
      return current;
    }
  };
}
