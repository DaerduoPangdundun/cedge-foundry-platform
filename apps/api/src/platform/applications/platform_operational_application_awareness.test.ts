import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import type {
  PlatformApplicationDetail,
  PlatformApplicationResponse,
  PlatformOperationalApplicationSituationScopePreviewResponse
} from "#shared/applications";
import {
  PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME,
  type PlatformAgentRunRequest,
  type PlatformAgentRunResponse
} from "#shared/agents";
import type { ActionTypeDefinition, ActionTypeRegistryResponse } from "#shared/actions";
import type {
  PlatformActionService,
  PlatformApplicationRegistryService,
  PlatformFoundryConfigService,
  PlatformObjectService
} from "../../core/runtime/platform_runtime_services.js";
import type {
  PlatformAgentOperationContext,
  PlatformAgentProjectResourceFilters,
  PlatformAgentStudioService
} from "../agents/platform_agent_contract.js";
import {
  OperationalApplicationAwarenessError,
  parseOperationalApplicationAwarenessRunRequest,
  runOperationalApplicationAwareness
} from "./platform_operational_application_awareness.js";
import { operationalSituationScopeExecutionEvidence } from "./platform_operational_application_situation_scope.js";

describe("operational application awareness request parser", () => {
  const scopeEnvelope = {
    scope: {
      schemaVersion: "platform.situation-scope/v2",
      anchors: [{
        objectTypeId: "Vessel",
        objectId: "vessel-one",
        provenance: {
          kind: "saved_object_set_member",
          objectSetId: "vessels",
          membershipVersion: "membership-v1"
        }
      }],
      expansion: {
        mode: "application_declared_relationships",
        maxDepth: 2,
        maxObjects: 25
      }
    },
    expectedApplicationVersion: 3,
    expectedOntologyVersion: "ontology-v1",
    expectedScopeHash: "a".repeat(64),
    expectedEvidenceDigest: "d".repeat(64)
  };

  it("accepts a strict situation-scope envelope", () => {
    const parsed = parseOperationalApplicationAwarenessRunRequest({
      situationScope: scopeEnvelope,
      input: "Assess this resolved scope."
    });
    assert.equal(parsed.situationScope?.expectedApplicationVersion, 3);
  });

  it("rejects focus/scope ambiguity and scope conversations", () => {
    assert.throws(
      () => parseOperationalApplicationAwarenessRunRequest({
        focus: { objectTypeId: "Vessel", objectId: "vessel-one" },
        situationScope: scopeEnvelope
      }),
      /Exactly one/
    );
    assert.throws(
      () => parseOperationalApplicationAwarenessRunRequest({
        situationScope: scopeEnvelope,
        conversationId: "existing-conversation"
      }),
      /do not accept conversationId/
    );
  });

  it("rejects client-provided scope evidence and malformed locks", () => {
    assert.throws(
      () => parseOperationalApplicationAwarenessRunRequest({
        situationScope: { ...scopeEnvelope, objects: [] }
      }),
      /unsupported field 'objects'/
    );
    assert.throws(
      () => parseOperationalApplicationAwarenessRunRequest({
        situationScope: { ...scopeEnvelope, expectedScopeHash: "not-a-hash" }
      }),
      /SHA-256/
    );
    assert.throws(
      () => parseOperationalApplicationAwarenessRunRequest({
        situationScope: { ...scopeEnvelope, expectedEvidenceDigest: "not-a-hash" }
      }),
      /expectedEvidenceDigest must be a SHA-256/
    );
  });
});

describe("operational application Gotham awareness", () => {
  it("runs only an exact resolved scope with all configured tools disabled and bounded auditable evidence", async () => {
    const application = awarenessApplication();
    const scopeHash = "b".repeat(64);
    const properties = Object.fromEntries([
      ["long", "x".repeat(2_100)],
      ["nested", { unsafe: true }],
      ...Array.from({ length: 24 }, (_, index) => [`p${String(index).padStart(2, "0")}`, index])
    ]);
    const scope = {
      schemaVersion: "platform.situation-scope/v2" as const,
      anchors: [{
        objectTypeId: "Vessel",
        objectId: "vessel-one",
        provenance: {
          kind: "saved_object_set_member" as const,
          objectSetId: "vessels",
          membershipVersion: "membership-v1"
        }
      }],
      expansion: {
        mode: "application_declared_relationships" as const,
        maxDepth: 2 as const,
        maxObjects: 20
      }
    };
    const preview: PlatformOperationalApplicationSituationScopePreviewResponse = {
      ok: true,
      kind: "platform_operational_application_situation_scope_preview",
      generatedAt: "2026-07-30T00:00:00.000Z",
      applicationId: application.applicationId,
      applicationVersion: 3,
      ontologyVersion: "ontology-v1",
      scope,
      resolvedScope: {
        acceptedAnchors: [{
          ...scope.anchors[0]!,
          objectSetId: "vessels",
          membershipVersion: "membership-v1"
        }],
        rejectedAnchors: [],
        objects: [{
          objectTypeId: "Vessel",
          objectId: "vessel-one",
          anchor: true,
          minimumDepth: 0,
          paths: [{
            anchorObjectTypeId: "Vessel",
            anchorObjectId: "vessel-one",
            depth: 0,
            steps: []
          }],
          objectSetIds: ["vessels"],
          operationalRoles: ["focus"],
          record: {
            objectTypeId: "Vessel",
            objectId: "vessel-one",
            displayName: "Vessel one",
            properties,
            updatedAt: "2026-07-30T00:00:00.000Z"
          }
        }],
        edges: [],
        membershipVersions: [{
          objectSetId: "vessels",
          bindingId: "binding-vessels",
          membershipVersion: "membership-v1",
          status: "available"
        }],
        coverage: {
          state: "ready",
          requestedAnchors: 1,
          acceptedAnchors: 1,
          rejectedAnchors: 0,
          objects: 1,
          edges: 0,
          ignoredRelationships: 0,
          unsupportedIncomingLinkTypes: 0,
          truncated: false,
          objectBudget: { limit: 20, distinctObjects: 1, exhausted: false },
          traversal: {
            complete: true,
            calls: 0,
            perCallLimit: 100,
            saturatedCalls: 0,
            missingRecords: 0,
            membershipUnproven: 0
          }
        },
        diagnostics: [],
        scopeHash,
        executionEvidenceDigest: "0".repeat(64)
      },
      applicableActionTypeIds: []
    };
    preview.resolvedScope.executionEvidenceDigest = operationalSituationScopeExecutionEvidence(
      preview,
      application.projectId
    ).evidenceDigest;
    let capturedRequest: PlatformAgentRunRequest | undefined;
    let capturedHooks: { runtime?: { auditEvidence?: unknown } } | undefined;
    const agents = {
      get: async () => ({
        status: "published",
        version: 3,
        toolNames: ["tool.alpha"],
        toolBindings: [{ toolName: "tool.beta" }],
        publishSettings: { conversation: { suggestedPrompts: ["scope prompt"] } }
      }) as never,
      run: async (_id: string, request: PlatformAgentRunRequest, _context: unknown, hooks: typeof capturedHooks) => {
        capturedRequest = request;
        capturedHooks = hooks;
        return agentRunResponse(request);
      }
    } as unknown as PlatformAgentStudioService;
    const response = await runOperationalApplicationAwareness({
      applicationId: application.applicationId,
      applications: applicationRegistry(application),
      agents,
      filters: { projectId: "project-one" },
      request: {
        situationScope: {
          scope,
          expectedApplicationVersion: 3,
          expectedOntologyVersion: "ontology-v1",
          expectedScopeHash: scopeHash,
          expectedEvidenceDigest: preview.resolvedScope.executionEvidenceDigest
        },
        actor: "operator-one",
        organizationId: "org-one",
        spaceId: "space-one"
      },
      situationScopePreview: async () => preview
    });

    assert.equal(response.situationScope?.resolvedScope.scopeHash, scopeHash);
    assert.deepEqual(response.applicableActionTypeIds, []);
    assert.equal(capturedRequest?.ignorePublishedKnowledgeSources, true);
    assert.equal(capturedRequest?.ignorePublishedVariables, true);
    assert.equal(capturedRequest?.runtimeRetrievalMode, "replace");
    assert.deepEqual(capturedRequest?.runtimeRetrievalContexts, []);
    assert.deepEqual(capturedRequest?.disabledRuntimeToolNames, ["tool.alpha", "tool.beta"]);
    const context = JSON.parse(capturedRequest?.runtimeSessionContext ?? "{}") as any;
    assert.equal(Object.keys(context.resolvedScope.objects[0].record.properties).length, 20);
    assert.equal(context.resolvedScope.projection.propertiesOmitted, 6);
    assert.equal(context.resolvedScope.projection.propertyValuesTruncated, 1);
    assert.equal(context.resolvedScope.projection.truncated, true);
    assert.match(context.evidenceDigest, /^[a-f0-9]{64}$/);
    const audit = (capturedHooks?.runtime?.auditEvidence as any)?.situationScope;
    assert.equal(audit.evidenceDigest, context.evidenceDigest);
    assert.equal(audit.actor, "operator-one");
    assert.equal(audit.membershipCount, 1);
    assert.deepEqual(audit.tools, { mode: "all_disabled", configured: 2, disabled: 2 });

    await assert.rejects(
      runOperationalApplicationAwareness({
        applicationId: application.applicationId,
        applications: applicationRegistry(application),
        agents: {
          get: async () => ({
            status: "published",
            version: 2,
            toolNames: [],
            publishSettings: { conversation: { suggestedPrompts: ["scope prompt"] } }
          }) as never
        } as unknown as PlatformAgentStudioService,
        filters: { projectId: "project-one" },
        request: {
          situationScope: {
            scope,
            expectedApplicationVersion: 3,
            expectedOntologyVersion: "ontology-v1",
            expectedScopeHash: scopeHash,
            expectedEvidenceDigest: preview.resolvedScope.executionEvidenceDigest
          },
          actor: "operator-one"
        },
        situationScopePreview: async () => preview
      }),
      (error) => (
        error instanceof OperationalApplicationAwarenessError
        && error.statusCode === 409
        && /Agent configuration/.test(error.message)
      )
    );
  });

  it("fails closed when the locked scope and published Agent versions drift", async () => {
    const application = awarenessApplication();
    await assert.rejects(
      runOperationalApplicationAwareness({
        applicationId: application.applicationId,
        applications: applicationRegistry(application),
        agents: {} as PlatformAgentStudioService,
        filters: { projectId: "project-one" },
        request: {
          situationScope: {
            scope: {
              schemaVersion: "platform.situation-scope/v2",
              anchors: [{
                objectTypeId: "Vessel",
                objectId: "vessel-one",
                provenance: {
                  kind: "saved_object_set_member",
                  objectSetId: "vessels",
                  membershipVersion: "membership-v1"
                }
              }],
              expansion: { mode: "application_declared_relationships", maxDepth: 2, maxObjects: 20 }
            },
            expectedApplicationVersion: 4,
            expectedOntologyVersion: "ontology-v1",
            expectedScopeHash: "c".repeat(64),
            expectedEvidenceDigest: "d".repeat(64)
          },
          actor: "operator-one"
        },
        situationScopePreview: async () => ({
          applicationVersion: 4,
          ontologyVersion: "ontology-v1",
          resolvedScope: {
            scopeHash: "c".repeat(64),
            executionEvidenceDigest: "e".repeat(64),
            coverage: { state: "ready", rejectedAnchors: 0 }
          }
        }) as never
      }),
      (error) => error instanceof OperationalApplicationAwarenessError && error.statusCode === 409
    );
  });

  it("returns 409 on execution evidence drift before reading or running the Agent", async () => {
    const application = awarenessApplication();
    const objectTypeId = `type-${randomUUID()}`;
    const scope = {
      schemaVersion: "platform.situation-scope/v2" as const,
      anchors: [{
        objectTypeId,
        objectId: `object-${randomUUID()}`,
        provenance: {
          kind: "saved_object_set_member" as const,
          objectSetId: `set-${randomUUID()}`,
          membershipVersion: `membership-${randomUUID()}`
        }
      }],
      expansion: { mode: "application_declared_relationships" as const, maxDepth: 2 as const, maxObjects: 20 }
    };
    let agentReads = 0;
    let agentRuns = 0;
    const agents = {
      get: async () => { agentReads += 1; return undefined; },
      run: async () => { agentRuns += 1; throw new Error("must not run"); }
    } as unknown as PlatformAgentStudioService;
    await assert.rejects(
      runOperationalApplicationAwareness({
        applicationId: application.applicationId,
        applications: applicationRegistry(application),
        agents,
        filters: { projectId: application.projectId },
        request: {
          situationScope: {
            scope,
            expectedApplicationVersion: application.version,
            expectedOntologyVersion: "ontology-v1",
            expectedScopeHash: "a".repeat(64),
            expectedEvidenceDigest: "b".repeat(64)
          },
          actor: "operator-one"
        },
        situationScopePreview: async () => ({
          applicationVersion: application.version,
          ontologyVersion: "ontology-v1",
          resolvedScope: {
            scopeHash: "a".repeat(64),
            executionEvidenceDigest: "c".repeat(64),
            coverage: { state: "ready", rejectedAnchors: 0 }
          }
        }) as never
      }),
      (error) => error instanceof OperationalApplicationAwarenessError && error.statusCode === 409
    );
    assert.equal(agentReads, 0);
    assert.equal(agentRuns, 0);
  });

  it("injects governed situation, Map focus, and actual compatible actions into a published platform-aware agent run", async () => {
    const application = awarenessApplication();
    const applications = applicationRegistry(application);
    let capturedRequest: PlatformAgentRunRequest | undefined;
    let capturedSignal: AbortSignal | undefined;
    let capturedGetFilters: PlatformAgentProjectResourceFilters | undefined;
    let capturedContext: PlatformAgentOperationContext | undefined;
    const agents = {
      get: async (_agentId: string, filters?: PlatformAgentProjectResourceFilters) => {
        capturedGetFilters = filters;
        return ({
          status: "published",
          publishSettings: {
            conversation: {
              suggestedPrompts: ["configured-awareness-prompt"]
            }
          }
        }) as never;
      },
      run: async (
        _agentId: string,
        request: PlatformAgentRunRequest,
        context: PlatformAgentOperationContext,
        hooks?: { runtime?: { signal?: AbortSignal }}
      ) => {
        capturedRequest = request;
        capturedContext = context;
        capturedSignal = hooks?.runtime?.signal;
        return agentRunResponse(request);
      }
    } as unknown as PlatformAgentStudioService;
    const response = await runOperationalApplicationAwareness({
      applicationId: application.applicationId,
      applications,
      agents,
      filters: {
        projectId: "project-one",
        resourceId: "runtime-agent:gotham-one",
        resourceType: "runtime-agent",
        organizationId: "org-one",
        spaceId: "space-one",
        actor: "operator-one",
        actorGroups: ["maritime-operators"]
      },
      request: {
        focus: {
          objectTypeId: "Vessel",
          objectId: "vessel-one"
        },
        mapContext: {
          resourceId: "map-one",
          resourceType: "runtime-map",
          activeLayerObjectTypeIds: ["Vessel"]
        },
        actor: "operator-one",
        organizationId: "org-one",
        spaceId: "space-one"
      },
      runtimeHooks: { signal: AbortSignal.timeout(1_000) },
      actions: actionService(),
      objects: objectService(),
      objectSetAccess: {
        projectId: "project-one",
        mode: "read",
        principal: {
          id: "operator-one",
          groups: ["maritime-operators"],
          permissions: ["object.read"]
        }
      }
    });

    assert.equal(response.kind, "platform_operational_application_awareness_run");
    assert.equal(response.agentId, "gotham-one");
    assert.deepEqual(response.applicableActionTypeIds, ["vessel-review"]);
    assert.deepEqual(capturedGetFilters, {
      projectId: "project-one",
      resourceId: "runtime-agent:gotham-one",
      resourceType: "runtime-agent",
      organizationId: "org-one",
      spaceId: "space-one",
      actor: "operator-one",
      actorGroups: ["maritime-operators"]
    });
    assert.equal(capturedRequest?.resourceId, "runtime-agent:gotham-one");
    assert.equal(capturedRequest?.input, "configured-awareness-prompt");
    assert.ok(capturedSignal);
    assert.equal(capturedRequest?.projectBinding.resourceType, "runtime-agent");
    assert.equal(capturedContext?.objectAccess?.projectId, "project-one");
    assert.equal(capturedContext?.principal?.id, "operator-one");
    assert.equal(capturedContext?.projectAccess?.actor, "operator-one");
    assert.deepEqual(capturedContext?.projectAccess?.actorGroups, ["maritime-operators"]);
    const runtimeContext = JSON.parse(capturedRequest?.runtimeSessionContext ?? "{}") as Record<string, unknown>;
    assert.equal(runtimeContext.schemaVersion, "platform.gotham-awareness-context/v1");
    assert.match(JSON.stringify(runtimeContext), /notGeneralQuestionAnswering/);
    assert.match(JSON.stringify(runtimeContext), /vessel-one/);
    assert.match(JSON.stringify(runtimeContext), /Underway/);
    assert.match(JSON.stringify(runtimeContext), /vessel-review/);
    assert.match(JSON.stringify(runtimeContext), /applicableActionsAreTheOnlyGovernedActionAllowlist/);
    assert.doesNotMatch(capturedRequest?.runtimeSessionContext ?? "", /You are running inside Gotham/);
  });

  it("fails closed when the published agent does not expose platform awareness", async () => {
    const application = awarenessApplication({
      references: {
        ontologyObjectTypes: ["Vessel"],
        savedObjectSets: [],
        actionTypes: [],
        tools: []
      }
    });
    await assert.rejects(
      runOperationalApplicationAwareness({
        applicationId: application.applicationId,
        applications: applicationRegistry(application),
        agents: {} as PlatformAgentStudioService,
        filters: {
          projectId: "project-one",
          resourceId: "runtime-agent:gotham-one",
          resourceType: "runtime-agent"
        },
        request: {
          focus: {
            objectTypeId: "Vessel",
            objectId: "vessel-one"
          }
        },
        objects: objectService()
      }),
      (error) => (
        error instanceof OperationalApplicationAwarenessError
        && error.statusCode === 409
        && /platform-awareness tool/.test(error.message)
      )
    );
  });

  it("uses published Foundry Config Action overlays just like the Action Type route", async () => {
    const application = awarenessApplication({
      references: {
        ontologyObjectTypes: ["Vessel"],
        savedObjectSets: [],
        actionTypes: [],
        tools: [PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME]
      }
    });
    const response = await runOperationalApplicationAwareness({
      applicationId: application.applicationId,
      applications: applicationRegistry(application),
      agents: {
        get: async () => ({
          status: "published",
          publishSettings: {
            conversation: {
              suggestedPrompts: ["configured-overlay-prompt"]
            }
          }
        }) as never,
        run: async (_agentId: string, request: PlatformAgentRunRequest) =>
          agentRunResponse(request)
      } as unknown as PlatformAgentStudioService,
      filters: {
        projectId: "project-one",
        resourceId: "runtime-agent:gotham-one",
        resourceType: "runtime-agent"
      },
      request: {
        focus: {
          objectTypeId: "Vessel",
          objectId: "vessel-one"
        }
      },
      actions: emptyActionService(),
      foundryConfig: overlayActionFoundryConfig(),
      objects: objectService()
    });

    assert.deepEqual(response.applicableActionTypeIds, ["overlay-vessel-review"]);
  });

  it("fails closed when neither the operator nor Agent Studio supplies an awareness prompt", async () => {
    const application = awarenessApplication();
    await assert.rejects(
      runOperationalApplicationAwareness({
        applicationId: application.applicationId,
        applications: applicationRegistry(application),
        agents: {
          get: async () => ({ status: "published", publishSettings: {} }) as never
        } as unknown as PlatformAgentStudioService,
        filters: {
          projectId: "project-one",
          resourceId: "runtime-agent:gotham-one",
          resourceType: "runtime-agent"
        },
        request: {
          focus: {
            objectTypeId: "Vessel",
            objectId: "vessel-one"
          }
        },
        objects: objectService()
      }),
      (error) => (
        error instanceof OperationalApplicationAwarenessError
        && error.statusCode === 409
        && /suggested prompt configured in Agent Studio/.test(error.message)
      )
    );
  });
});

function awarenessApplication(
  overrides: Partial<PlatformApplicationDetail> = {}
): PlatformApplicationDetail {
  return {
    applicationId: "agent:gotham-one",
    producer: "agent",
    producerAppId: "gotham-one",
    selectionType: "platformApplication",
    title: "Maritime situation agent",
    description: "Governed situation awareness",
    projectId: "project-one",
    resourceId: "runtime-agent:gotham-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "runtime-agent:gotham-one",
      resourceType: "runtime-agent"
    },
    status: "published",
    publishedAt: "2026-07-30T00:00:00.000Z",
    publishedBy: "publisher",
    version: 3,
    references: {
      ontologyObjectTypes: ["Vessel"],
      savedObjectSets: [],
      actionTypes: [],
      tools: [PLATFORM_AGENT_SEARCH_CONTEXT_TOOL_NAME]
    },
    assetReferences: [],
    counts: {
      objectTypes: 1,
      savedObjectSets: 0,
      actionTypes: 0,
      tools: 1,
      variables: 0,
      widgets: 0
    },
    source: {
      kind: "agent_published_app",
      route: "/api/agents/apps/gotham-one",
      capabilityId: "core.agents"
    },
    dependencies: [],
    versionHistory: [{
      version: 3,
      producerVersion: 3,
      publishedAt: "2026-07-30T00:00:00.000Z",
      publishedBy: "publisher"
    }],
    producerDetailRoute: "/api/agents/apps/gotham-one",
    ...overrides
  };
}

function applicationRegistry(
  application: PlatformApplicationDetail
): PlatformApplicationRegistryService {
  const response: PlatformApplicationResponse = {
    ok: true,
    kind: "platform_application",
    generatedAt: "2026-07-30T00:00:00.000Z",
    app: application,
    provenance: {
      source: "platform.application-registry",
      producer: "agent",
      diagnostics: []
    }
  };
  return {
    get: async () => response,
    getAt: async () => response,
    list: async () => ({
      ok: true,
      kind: "platform_applications",
      generatedAt: response.generatedAt,
      total: 1,
      apps: [application],
      summary: {
        apps: 1,
        workshop: 0,
        agents: 1,
        workbench: 0,
        objectTypes: 1,
        savedObjectSets: 0,
        actionTypes: 0,
        tools: 1
      },
      provenance: {
        source: "platform.application-registry",
        producers: ["agent"],
        diagnostics: []
      }
    })
  };
}

function actionService(): PlatformActionService {
  const action = {
    id: "vessel-review",
    title: "Review vessel",
    description: "Create a governed vessel review proposal.",
    executionMode: "proposal_only",
    riskLevel: "medium",
    approvalRequired: true,
    ontology: {
      primaryObjectType: "Vessel"
    }
  } as ActionTypeDefinition;
  return {
    registryForScope: () => ({
      actionTypes: [action]
    } as ActionTypeRegistryResponse)
  } as PlatformActionService;
}

function emptyActionService(): PlatformActionService {
  return {
    registryForScope: () => ({
      ok: true,
      kind: "action_type_registry",
      generatedAt: "2026-07-30T00:00:00.000Z",
      version: "test",
      summary: {
        actionTypes: 0,
        executorV0Supported: 0,
        blocked: 0,
        approvalRequired: 0,
        roleProtected: 0,
        markingProtected: 0
      },
      actionTypes: [],
      configuration: {
        configured: false,
        root: "",
        mode: "configuration_required",
        files: [],
        validation: { ok: true, errors: [], warnings: [] }
      },
      governance: {
        configurable: false,
        versionedDefinitions: false,
        approvalRequiredForChanges: false,
        roleBasedAuthorization: false,
        markingBasedAuthorization: false,
        notes: []
      },
      gaps: [],
      nextActions: []
    })
  } as unknown as PlatformActionService;
}

function overlayActionFoundryConfig(): PlatformFoundryConfigService {
  return {
    listPublishedDrafts: async (options: { kind?: string }) => options.kind === "action_type"
      ? [{
          draftId: "overlay-vessel-review",
          kind: "action_type",
          title: "Overlay vessel review",
          status: "published",
          createdAt: "2026-07-30T00:00:00.000Z",
          updatedAt: "2026-07-30T00:00:00.000Z",
          createdBy: "publisher",
          publishedAt: "2026-07-30T00:00:00.000Z",
          publishedVersion: "v1",
          projectId: "project-one",
          payload: {
            id: "overlay-vessel-review",
            version: "1.0.0",
            title: "Overlay vessel review",
            description: "Review the focused vessel through a governed proposal.",
            operation: "review",
            objectTypes: ["Vessel"],
            ontology: {
              primaryObjectType: "Vessel",
              affectedObjectTypes: ["Vessel"],
              effectObjectTypes: []
            },
            riskLevel: "medium",
            executionMode: "proposal_only",
            approvalRequired: true,
            parameters: [],
            validationRules: [],
            effects: [],
            requiredToolboxes: []
          }
        }]
      : []
  } as unknown as PlatformFoundryConfigService;
}

function objectService(): PlatformObjectService {
  return {
    get: async (objectTypeId: string, objectId: string) => ({
      objectTypeId,
      objectId,
      displayName: "Vessel one",
      properties: {
        status: "Underway",
        riskScore: 0.42
      },
      updatedAt: "2026-07-30T00:00:00.000Z"
    })
  } as unknown as PlatformObjectService;
}

function agentRunResponse(request: PlatformAgentRunRequest): PlatformAgentRunResponse {
  return {
    ok: true,
    kind: "agent_run",
    generatedAt: "2026-07-30T00:00:01.000Z",
    runId: "run-one",
    agentId: "gotham-one",
    projectId: request.projectId,
    resourceId: request.resourceId,
    resourceType: request.resourceType,
    projectBinding: request.projectBinding,
    status: "completed",
    input: request.input ?? "",
    answer: "Observed situation is stable.",
    toolCalls: [],
    trace: [],
    validation: {
      ok: true,
      generatedAt: "2026-07-30T00:00:01.000Z",
      summary: {
        variables: 0,
        objectSetVariables: 0,
        savedObjectSets: 0,
        errors: 0,
        warnings: 0
      },
      issues: []
    },
    llm: {
      used: true,
      dryRun: false,
      model: "test-model"
    },
    audit: {
      actor: request.actor ?? "unknown",
      persisted: true,
      variables: 0,
      objectSets: 0,
      toolCalls: 0,
      resultRefs: []
    }
  };
}
