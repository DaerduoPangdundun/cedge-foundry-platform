export const PLATFORM_PROJECT_SERVICE_ELEVATION_CAPABILITIES = [
  "project.read",
  "project.manage",
  "resource.read",
  "resource.write",
  "resource.delete",
  "resource.files.read",
  "resource.files.write",
  "resource.release.read",
  "resource.release.write",
  "data-connection.read",
  "data-connection.operate",
  "data-connection.manage",
  "workshop.read",
  "workshop.write",
  "marketplace.execute",
  "agent.execute",
  "agent.public-link.verify",
  "pipeline.execute",
  "resource-management.read"
] as const;

export type PlatformProjectServiceElevationCapability =
  (typeof PLATFORM_PROJECT_SERVICE_ELEVATION_CAPABILITIES)[number];

export interface PlatformProjectServiceElevationPurpose {
  reason: string;
  capabilities: readonly PlatformProjectServiceElevationCapability[];
  scope: "tenant" | "project" | "resource";
}

export interface PlatformProjectServiceElevationPolicy {
  serviceId: string;
  owner: string;
  purposes: readonly PlatformProjectServiceElevationPurpose[];
}

const MARKETPLACE_INSTALL_CAPABILITIES = [
  "marketplace.execute",
  "project.read",
  "resource.read",
  "resource.write",
  "resource.files.read",
  "resource.files.write",
  "resource.release.read",
  "resource.release.write",
  "data-connection.operate",
  "data-connection.manage",
  "workshop.read",
  "workshop.write",
  // Marketplace products with buildDatasets=true execute the product-owned
  // Pipeline as part of installation. This does not grant arbitrary resource
  // deletion or agent execution and remains bound to the target project.
  "pipeline.execute"
] as const satisfies readonly PlatformProjectServiceElevationCapability[];

const MARKETPLACE_UNINSTALL_CAPABILITIES = [
  ...MARKETPLACE_INSTALL_CAPABILITIES,
  "resource.delete"
] as const satisfies readonly PlatformProjectServiceElevationCapability[];

/**
 * Server-owned application-permission registry.
 *
 * Each service identity has one implementation owner. Every exact execution
 * purpose carries its own capability allow-list, so a discovery credential
 * cannot be reused for mutation or deletion.
 */
export const PLATFORM_PROJECT_SERVICE_ELEVATION_REGISTRY = [
  {
    serviceId: "textile-business-ledger",
    owner: "apps/api/src/routes/textile.ts",
    purposes: [{
      reason: "read role-filtered textile workspace",
      capabilities: ["resource.read", "resource.files.read"],
      scope: "resource"
    }, {
      reason: "commit authorized textile business command",
      capabilities: ["resource.read", "resource.files.read", "resource.files.write"],
      scope: "resource"
    }]
  },
  {
    serviceId: "data-connection-registry",
    owner: "apps/api/src/data_connection/connectors/registry_materialization_service.ts",
    purposes: [{
      reason: "validate configured project bindings",
      capabilities: ["project.read", "data-connection.read"],
      scope: "project"
    }]
  },
  {
    serviceId: "global-search-materialization",
    owner: "apps/api/src/presets/core/platform_core_runtime_search_materialization.ts",
    purposes: [{
      reason: "rebuild global search projection",
      capabilities: ["project.read", "resource.read", "data-connection.read"],
      scope: "tenant"
    }]
  },
  {
    serviceId: "logic-function-monitor-scheduler",
    owner: "apps/api/src/platform/logic/monitoring/platform_logic_monitor_scopes.ts",
    purposes: [{
      reason: "resolve scheduled Logic monitor Workshop scope",
      capabilities: ["workshop.read"],
      scope: "resource"
    }]
  },
  {
    serviceId: "logic-eval-results-dataset",
    owner: "apps/api/src/platform/logic/evaluation/platform_logic_eval_results_dataset.ts",
    purposes: [{
      reason: "append project-scoped Logic Evaluation results",
      capabilities: ["resource.read", "resource.write", "resource.files.write"],
      scope: "resource"
    }]
  },
  {
    serviceId: "marketplace-installation",
    owner: "apps/api/src/marketplace/service/marketplace_service_authority.ts",
    purposes: [{
      reason: "execute governed Marketplace installation",
      capabilities: MARKETPLACE_INSTALL_CAPABILITIES,
      scope: "project"
    }, {
      reason: "unlock governed Marketplace installation project",
      capabilities: ["marketplace.execute", "project.read", "project.manage"],
      scope: "project"
    }, {
      reason: "lock governed Marketplace installation project",
      capabilities: ["marketplace.execute", "project.read", "project.manage"],
      scope: "project"
    }]
  },
  {
    serviceId: "mobile-workspace-provisioning",
    owner: "apps/api/src/platform/mobile/platform_mobile_workspace_provisioning_service.ts",
    purposes: [{
      reason: "install entitled mobile workspace product",
      capabilities: MARKETPLACE_INSTALL_CAPABILITIES,
      scope: "project"
    }]
  },
  {
    serviceId: "marketplace-runtime-recovery",
    owner: "apps/api/src/marketplace/service/marketplace_service_authority.ts",
    purposes: [
      { reason: "resume Marketplace installation", capabilities: MARKETPLACE_INSTALL_CAPABILITIES, scope: "project" },
      { reason: "resume Marketplace installation batch", capabilities: MARKETPLACE_INSTALL_CAPABILITIES, scope: "project" },
      { reason: "run governed Marketplace auto upgrade", capabilities: MARKETPLACE_INSTALL_CAPABILITIES, scope: "project" }
    ]
  },
  {
    serviceId: "marketplace-installation-reconciliation-scheduler",
    owner: "apps/api/src/marketplace/installation/marketplace_installation_reconciliation_scheduler.ts",
    purposes: [{
      reason: "reconcile governed Marketplace installation",
      capabilities: MARKETPLACE_INSTALL_CAPABILITIES,
      scope: "project"
    }]
  },
  {
    serviceId: "marketplace-uninstall",
    owner: "apps/api/src/marketplace/uninstall/marketplace_uninstall_reconciliation.ts",
    purposes: [{
      reason: "reconcile governed Marketplace uninstall",
      capabilities: MARKETPLACE_UNINSTALL_CAPABILITIES,
      scope: "project"
    }]
  },
  {
    serviceId: "object-index-materialization",
    owner: "apps/api/src/platform/objects/sources/platform_project_dataset_objects.ts",
    purposes: [{
      reason: "rebuild the tenant Object Index projection",
      capabilities: ["resource.read", "resource.files.read"],
      scope: "tenant"
    }]
  },
  {
    serviceId: "pipeline-event-replay-governance-scheduler",
    owner: "apps/api/src/pipeline/scheduling/event_replay_governance_scheduler.ts",
    purposes: [
      {
        reason: "evaluate pipeline event replay governance",
        capabilities: ["resource.read", "resource.files.read", "pipeline.execute"],
        scope: "resource"
      },
      { reason: "scan pipeline event replay projects", capabilities: ["project.read"], scope: "tenant" },
      { reason: "scan pipeline event replay resources", capabilities: ["resource.read"], scope: "project" }
    ]
  },
  {
    serviceId: "platform-agent-job-scheduler",
    owner: "apps/api/src/platform/agents/jobs/platform_agent_job_scheduler.ts",
    purposes: [{
      reason: "resolve governed agent project resources for scheduled jobs",
      capabilities: ["resource.read", "agent.execute"],
      scope: "tenant"
    }]
  },
  {
    serviceId: "project-action-automation-scheduler",
    owner: "apps/api/src/actions/execution/project_action_automations.ts",
    purposes: [{
      reason: "verify lifecycle-owned Agents for project Action automations",
      capabilities: ["resource.read"],
      scope: "resource"
    }]
  },
  {
    serviceId: "platform-agent-lite-public-link",
    owner: "apps/api/src/routes/agent_lite_public.ts",
    purposes: [{
      reason: "verify governed Agent Lite public link",
      capabilities: ["resource.read", "agent.public-link.verify"],
      scope: "resource"
    }]
  },
  {
    serviceId: "platform:pipeline-build-scheduler",
    owner: "apps/api/src/pipeline/scheduling/build_schedule_scheduler.ts",
    purposes: [
      { reason: "discover scheduled pipeline builds", capabilities: ["project.read"], scope: "tenant" },
      { reason: "discover scheduled pipeline resources", capabilities: ["resource.read"], scope: "project" },
      {
        reason: "execute approved pipeline build schedule",
        capabilities: [
          "resource.read",
          "resource.write",
          "resource.files.read",
          "resource.files.write",
          "data-connection.read",
          "pipeline.execute"
        ],
        scope: "resource"
      }
    ]
  },
  {
    serviceId: "platform:pipeline-dataset-materializer",
    owner: "apps/api/src/pipeline/core/pipeline_dataset_access.ts",
    purposes: [
      { reason: "read scheduled pipeline catalog", capabilities: ["project.read", "resource.read", "data-connection.read"], scope: "project" },
      { reason: "read scheduled pipeline input", capabilities: ["resource.read", "resource.files.read"], scope: "resource" },
      { reason: "materialize scheduled pipeline output", capabilities: ["resource.read", "resource.write", "resource.files.read", "resource.files.write"], scope: "resource" }
    ]
  },
  {
    serviceId: "project-resource-file-materialization",
    owner: "apps/api/src/platform/projects/files/platform_project_resource_file_materialization.ts",
    purposes: [{
      reason: "compact project resource file history",
      capabilities: ["resource.read", "resource.write", "resource.files.read", "resource.files.write"],
      scope: "resource"
    }]
  },
  {
    serviceId: "resource-management-materialization",
    owner: "apps/api/src/platform/resource-management/resource_management_materialization.ts",
    purposes: [{
      reason: "rebuild resource management summary",
      capabilities: ["project.read", "resource.read", "resource-management.read"],
      scope: "tenant"
    }]
  }
] as const satisfies readonly PlatformProjectServiceElevationPolicy[];

for (const policy of PLATFORM_PROJECT_SERVICE_ELEVATION_REGISTRY) {
  for (const purpose of policy.purposes) {
    Object.freeze(purpose.capabilities);
    Object.freeze(purpose);
  }
  Object.freeze(policy.purposes);
  Object.freeze(policy);
}
Object.freeze(PLATFORM_PROJECT_SERVICE_ELEVATION_REGISTRY);

type RegisteredPolicy = (typeof PLATFORM_PROJECT_SERVICE_ELEVATION_REGISTRY)[number];

export type PlatformRegisteredProjectServiceId = RegisteredPolicy["serviceId"];

export type PlatformRegisteredProjectServiceReason<
  ServiceId extends PlatformRegisteredProjectServiceId
> = Extract<RegisteredPolicy, { serviceId: ServiceId }>["purposes"][number]["reason"];

export function registeredProjectServiceElevationPurpose(
  serviceId: string,
  reason: string
): PlatformProjectServiceElevationPurpose | undefined {
  const registry: readonly PlatformProjectServiceElevationPolicy[] = PLATFORM_PROJECT_SERVICE_ELEVATION_REGISTRY;
  return registry.find((policy) => policy.serviceId === serviceId)
    ?.purposes.find((purpose) => purpose.reason === reason);
}

export function registeredProjectServiceElevationAllows(
  serviceId: string,
  reason: string,
  capability: PlatformProjectServiceElevationCapability
): boolean {
  return registeredProjectServiceElevationPurpose(serviceId, reason)?.capabilities.includes(capability) === true;
}
