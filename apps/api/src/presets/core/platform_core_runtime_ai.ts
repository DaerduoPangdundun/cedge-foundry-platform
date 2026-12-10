import { randomUUID } from "node:crypto";
import type {
  AiDesignResponse,
  AiScenarioRunRecord,
  AiScenarioRunRequest,
  AiScenarioRunResponse
} from "#shared/ai";
import type { PlatformAiService } from "../../core/runtime/platform_runtime_services.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { approvalGateConfigured, realWritesEnabled } from "../../core/runtime/runtime_env.js";
import {
  getPlatformScenarioRun,
  listPlatformScenarioRuns,
  persistPlatformScenarioRun
} from "../../platform/scenarios/platform_scenario_runs.js";
import {
  PlatformCoreServiceError,
  type PlatformCoreRuntimeServiceOptions,
  nowIso
} from "./platform_core_runtime_model.js";
import {
  PLATFORM_CORE_ECHO_TOOL,
  PLATFORM_CORE_SCENARIO,
  PLATFORM_CORE_TOOLBOX,
  PLATFORM_RUNTIME_TOOLBOXES,
  PLATFORM_RUNTIME_TOOLS
} from "./platform_core_runtime_seed.js";

function createAiDesign(options: PlatformCoreRuntimeServiceOptions): AiDesignResponse {
  return {
    ok: true,
    generatedAt: nowIso(),
    designVersion: `${options.runtimeId}-ai-design-v1`,
    summary: {
      objects: 0,
      objectLinks: 0,
      sourceConnectors: 0,
      domainExtensions: 0,
      documents: 0,
      documentsWithPrimaryContent: 0,
      parts: 0,
      bomUses: 0,
      containers: 0,
      toolboxes: PLATFORM_RUNTIME_TOOLBOXES.length,
      tools: PLATFORM_RUNTIME_TOOLS.length + (options.toolProviders?.length ?? 0),
      auditSessions: 0,
      proposals: 0,
      executions: 0,
      toolResults: 0,
      scenarioRuns: 0,
      capaPackages: 0,
      memoryEntries: 0,
      memoryProposals: 0,
      memorySkills: 0,
      actionTypes: 0,
      executorV0ActionTypes: 0,
      blockedActionTypes: 0,
      actionValidations: 0,
      ontologyBoundScenarios: 1,
      approvalGateConfigured: approvalGateConfigured(),
      realWritesEnabled: realWritesEnabled()
    },
    layers: [
      {
        id: "runtime",
        title: "Runtime kernel",
        status: "ready",
        summary: "The source-neutral platform runtime is active.",
        metrics: {
          toolboxes: PLATFORM_RUNTIME_TOOLBOXES.length,
          tools: PLATFORM_RUNTIME_TOOLS.length + (options.toolProviders?.length ?? 0),
          optionalSourceCapabilities: 0
        },
        evidence: ["Platform runtime metadata and capability registry are generated in-process."]
      },
      {
        id: "source-connector",
        title: "Source connector",
        status: "blocked",
        summary: "No external source connector is attached by design.",
        metrics: {
          connectors: 0
        },
        evidence: ["This preset is a platform validation runtime, not a source-system adapter."]
      }
    ],
    scenarios: [PLATFORM_CORE_SCENARIO],
    nextBuildPriorities: [
      "Use this preset as a regression target for runtime/capability/frontend changes.",
      "Add a second real source-system preset after this source-neutral runtime stays green."
    ],
    guardrails: [
      "Do not add source-specific plugin imports to this preset.",
      "Do not expose optional domain, proposal, or content services unless implemented generically."
    ]
  };
}

function createScenarioRun(
  request: AiScenarioRunRequest & {
    projectId?: string;
    resourceId?: string;
    resourceType?: string;
    organizationId?: string;
    spaceId?: string;
    requestedBy?: string;
  },
  options: PlatformCoreRuntimeServiceOptions
): AiScenarioRunRecord {
  const createdAt = nowIso();
  const target = request.target || options.runtimeId;
  return {
    runId: randomUUID(),
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    ...(request.organizationId ? { organizationId: request.organizationId } : {}),
    ...(request.spaceId ? { spaceId: request.spaceId } : {}),
    ...(request.requestedBy ? { requestedBy: request.requestedBy } : {}),
    createdAt,
    completedAt: createdAt,
    mode: "scenario_run",
    scenarioId: PLATFORM_CORE_SCENARIO.id,
    scenarioTitle: PLATFORM_CORE_SCENARIO.title,
    target,
    executionTarget: request.executionTarget ?? {
      kind: "free_text",
      target
    },
    status: "completed",
    riskLevel: "low",
    writeCapable: false,
    ontology: {
      ...PLATFORM_CORE_SCENARIO.ontology,
      toolNames: [PLATFORM_CORE_ECHO_TOOL.name],
      completedToolNames: [PLATFORM_CORE_ECHO_TOOL.name],
      resultRefs: []
    },
    selectedToolboxes: [PLATFORM_CORE_TOOLBOX.id],
    steps: [
      {
        id: "platform-echo",
        label: "Run platform.echo",
        tool: PLATFORM_CORE_ECHO_TOOL.name,
        toolboxId: PLATFORM_CORE_TOOLBOX.id,
        input: request.payload ?? {},
        status: "completed",
        ontology: {
          objectTypeIds: ["PlatformAsset", "RuntimeCapability"],
          linkTypeIds: ["asset-uses-capability"],
          actionTypeIds: []
        },
        resultSummary: "Source-neutral runtime responded successfully.",
        resultPreview: {
          runtime: options.runtimeId,
          sourceConnector: options.sourceConnector,
          payload: request.payload ?? {}
        }
      }
    ],
    report: {
      summary: "Platform runtime smoke completed without a source connector.",
      findings: [
        "Core runtime services are installed.",
        "No source-specific connector, domain route, or source-owned content service is required."
      ],
      nextActions: [
        `Use ${options.presetEnvHint} to verify platform shell changes independently from source plugins.`
      ],
      resultRefs: []
    }
  };
}

export function createPlatformCoreAiService(
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: PlatformCoreRuntimeServiceOptions
): PlatformAiService {
  return {
    design: async (_filters) => {
      return createAiDesign(options);
    },
    scenarios: async (_filters) => {
      const design = createAiDesign(options);
      return {
        ok: design.ok,
        generatedAt: design.generatedAt,
        designVersion: design.designVersion,
        scenarios: design.scenarios
      };
    },
    scenario: async (scenarioId, _filters) => {
      if (scenarioId !== PLATFORM_CORE_SCENARIO.id) return null;
      const design = createAiDesign(options);
      return {
        ok: true,
        generatedAt: design.generatedAt,
        designVersion: design.designVersion,
        scenario: PLATFORM_CORE_SCENARIO
      };
    },
    listRuns: async (limit, filters) => listPlatformScenarioRuns(appRoot, limit, storage, persistence, filters),
    getRun: async (runId, filters) => {
      const run = await getPlatformScenarioRun(appRoot, runId, storage, persistence, filters);
      if (!run) throw new PlatformCoreServiceError("scenario run not found", 404);
      return run;
    },
    runScenario: async (request) => {
      if (request.scenarioId !== PLATFORM_CORE_SCENARIO.id) {
        throw new PlatformCoreServiceError(`unknown ${options.runtimeId} scenario`, 404);
      }
      const run = createScenarioRun(request, options);
      const audit = await persistPlatformScenarioRun(
        appRoot,
        run,
        request.persist ?? true,
        storage,
        persistence
      );
      const response: AiScenarioRunResponse = {
        run,
        audit
      };
      return response;
    }
  };
}
