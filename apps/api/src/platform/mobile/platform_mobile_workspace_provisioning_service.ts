import { createHash } from "node:crypto";
import type {
  MarketplaceInstallRequest,
  MarketplaceInstallation,
  PlatformMobileWorkspaceProvisioning,
  PlatformMobileWorkspaceProvisioningResponse
} from "#shared";
import type { ActionTypeDefinition } from "#shared/actions";
import type { MarketplaceInstallationPreflightIssue } from "#shared/marketplace";
import type { PlatformMobilePersistence } from "../../core/persistence/platform_mobile_persistence.js";
import type {
  PlatformFoundryConfigService,
  PlatformMarketplaceService
} from "../../core/runtime/platform_runtime_services.js";
import type { PlatformActionTestRunService } from "../../actions/test-run/action_test_run_service.js";
import { buildActionTestRunPlan } from "../../actions/test-run/action_test_run_plan.js";
import { actionTypeDefinitionFromFoundryConfigDraft } from "../../actions/registry/foundry_config_action_overlays.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectRecord,
  PlatformProjectService
} from "../projects/platform_project_contract.js";
import { projectServiceAccessElevation } from "../projects/platform_project_access_elevation.js";
import { projectOntologyAccessResponse } from "../projects/platform_project_ontology_access.js";
import type { PlatformOntologyAuthorization } from "../../core/runtime/platform_runtime_services.js";

const PROJECT_PAGE_LIMIT = 100;
const PROJECT_PAGE_BUDGET = 5;

export interface PlatformMobileWorkspaceProvisioningPolicy {
  enabled: boolean;
  appId: string;
  productId: string;
  version: string;
  projectName: string;
  projectPortfolio: string;
  projectDescription?: string;
  projectTags?: string[];
  /** Default true. False enables audited single-operator validation and publication. */
  requireInstallationReview?: boolean;
}

export interface PlatformMobileWorkspaceProvisioningActor {
  userId: string;
  username: string;
  displayName: string;
  groups?: string[];
  permissions?: string[];
}

export interface PlatformMobileWorkspaceProvisioningContext {
  appId: string;
  actor: PlatformMobileWorkspaceProvisioningActor;
  organizationId: string;
  spaceId: string;
}

export interface PlatformMobileWorkspaceProvisioningService {
  status(context: PlatformMobileWorkspaceProvisioningContext): Promise<PlatformMobileWorkspaceProvisioningResponse>;
  provision(context: PlatformMobileWorkspaceProvisioningContext): Promise<PlatformMobileWorkspaceProvisioningResponse>;
}

export interface PlatformMobileWorkspaceProvisioningServiceOptions {
  persistence: PlatformMobilePersistence;
  projects: PlatformProjectService;
  marketplace: PlatformMarketplaceService;
  foundryConfig?: PlatformFoundryConfigService;
  actionTestRuns?: PlatformActionTestRunService;
  policy?: PlatformMobileWorkspaceProvisioningPolicy;
  now?: () => Date;
}

export function createPlatformMobileWorkspaceProvisioningService(
  options: PlatformMobileWorkspaceProvisioningServiceOptions
): PlatformMobileWorkspaceProvisioningService {
  const now = options.now ?? (() => new Date());
  const localLocks = new Map<string, Promise<unknown>>();

  return {
    status: async (context) => {
      const policy = entitledPolicy(options.policy, context.appId);
      const record = await readProvisioning(options.persistence, context, policy);
      return provisioningResponse(record ?? initialProvisioning(context, policy, now));
    },
    provision: async (context) => {
      const policy = entitledPolicy(options.policy, context.appId);
      const provisioningId = provisioningIdentity(context, policy);
      const lockKey = `mobile-workspace-provisioning:${provisioningId}`;
      const provisioning = await withLocalProvisioningLock(localLocks, lockKey, () =>
        options.persistence.withWorkspaceProvisioningLock(
          lockKey,
          () => provisionUnderLock(options, context, policy, now)
        )
      );
      return provisioningResponse(provisioning);
    }
  };
}

async function provisionUnderLock(
  options: PlatformMobileWorkspaceProvisioningServiceOptions,
  context: PlatformMobileWorkspaceProvisioningContext,
  policy: PlatformMobileWorkspaceProvisioningPolicy,
  now: () => Date
): Promise<PlatformMobileWorkspaceProvisioning> {
  const existing = await readProvisioning(options.persistence, context, policy);
  if (!policy.enabled) {
    return persistProvisioning(options.persistence, blockedProvisioning(
      existing ?? initialProvisioning(context, policy, now),
      "provisioning_disabled",
      "Mobile workspace provisioning is disabled.",
      now
    ));
  }

  const marketplace = options.marketplace.forTenant(tenant(context));
  let productVersion: string;
  try {
    const product = await marketplace.product(policy.productId, tenant(context));
    productVersion = product.version;
  } catch (error) {
    return persistProvisioning(options.persistence, blockedProvisioning(
      nextAttempt(existing ?? initialProvisioning(context, policy, now), now),
      "product_unavailable",
      "The entitled Marketplace product is not published yet.",
      now,
      [{ code: "product_unavailable", message: publicErrorMessage(error) }]
    ));
  }
  if (productVersion !== policy.version) {
    return persistProvisioning(options.persistence, blockedProvisioning(
      nextAttempt(existing ?? initialProvisioning(context, policy, now), now),
      "product_version_unavailable",
      `Marketplace product version ${policy.version} is not available.`,
      now
    ));
  }

  let current = nextAttempt(
    existing
      ? {
          ...existing,
          productId: policy.productId,
          version: policy.version
        }
      : initialProvisioning(context, policy, now),
    now
  );
  let project = await resolveProvisionedProject(options.projects, context, current.provisioningId);
  if (!project) {
    const created = await options.projects.createProject({
      name: provisionedProjectName(policy.projectName, context.actor.displayName),
      description: policy.projectDescription,
      portfolio: policy.projectPortfolio,
      actor: context.actor.userId,
      actorGroups: context.actor.groups,
      actorPermissions: context.actor.permissions,
      organizationId: context.organizationId,
      spaceId: context.spaceId,
      tags: uniqueStrings([
        "mobile-provisioned",
        `marketplace:${policy.productId}`,
        ...(policy.projectTags ?? [])
      ]),
      metadata: {
        mobileWorkspaceProvisioningId: current.provisioningId,
        mobileAppId: policy.appId,
        templateProductId: policy.productId,
        templateVersion: policy.version,
        provisionedForUserId: context.actor.userId
      }
    });
    if (!created.project) throw new Error("project service did not return the created workspace");
    project = created.project;
  }
  if (!project) throw new Error("workspace provisioning project is unavailable");
  current = await persistProvisioning(options.persistence, {
    ...current,
    status: "pending",
    projectId: project.projectId,
    projectName: project.name,
    blockCode: undefined,
    message: "Workspace project is ready; validating its Marketplace installation.",
    issues: undefined,
    updatedAt: now().toISOString()
  });

  const access = projectServiceAccessElevation(
    "mobile-workspace-provisioning",
    "install entitled mobile workspace product",
    { projectId: project.projectId }
  );
  const scopedAccess: PlatformProjectAccessOptions = {
    ...access,
    organizationId: context.organizationId,
    spaceId: context.spaceId
  };
  const ontologyAuthorization = policy.requireInstallationReview === false
    ? mobileOntologyAuthorization(project, context)
    : undefined;
  const installed = await findProductInstallation(
    marketplace,
    project.projectId,
    policy.productId,
    policy.version
  );
  if (installed) {
    if (installed.status !== "failed") {
      return completeInstallation(
        options,
        context,
        policy,
        current,
        installed,
        scopedAccess,
        ontologyAuthorization,
        now
      );
    }
    if (marketplace.retryInstallation) {
      try {
        const retried = await marketplace.retryInstallation(
          installed.installationId,
          context.actor.userId,
          { ...tenant(context), projectId: project.projectId },
          scopedAccess,
          ontologyAuthorization
        );
        return completeInstallation(
          options,
          context,
          policy,
          current,
          retried.installation,
          scopedAccess,
          ontologyAuthorization,
          now
        );
      } catch (error) {
        return persistProvisioning(options.persistence, failedProvisioning(current, error, now));
      }
    }
    return persistProvisioning(options.persistence, provisioningFromInstallation(current, installed, now));
  }

  const installRequest: MarketplaceInstallRequest = {
    idempotencyKey: installationCommandIdentity(current.provisioningId, policy.version),
    productId: policy.productId,
    version: policy.version,
    projectId: project.projectId,
    projectName: project.name,
    installedBy: context.actor.userId,
    activationMode: policy.requireInstallationReview === false ? "single_operator" : "immediate"
  };
  const preflight = await marketplace.preflightInstall(
    installRequest,
    { ...tenant(context), projectId: project.projectId },
    scopedAccess
  );
  if (!preflight.ok || preflight.status === "blocked") {
    return persistProvisioning(options.persistence, blockedProvisioning(
      current,
      "installation_preflight_blocked",
      "The Marketplace product cannot be installed in this workspace yet.",
      now,
      publicPreflightIssues(preflight.issues)
    ));
  }

  try {
    const result = await marketplace.install(
      installRequest,
      { ...tenant(context), projectId: project.projectId },
      scopedAccess,
      ontologyAuthorization
    );
    return completeInstallation(
      options,
      context,
      policy,
      current,
      result.installation,
      scopedAccess,
      ontologyAuthorization,
      now
    );
  } catch (error) {
    return persistProvisioning(options.persistence, failedProvisioning(current, error, now));
  }
}

function entitledPolicy(
  policy: PlatformMobileWorkspaceProvisioningPolicy | undefined,
  appId: string
): PlatformMobileWorkspaceProvisioningPolicy {
  const normalizedAppId = appId.trim();
  if (!policy || !normalizedAppId || policy.appId !== normalizedAppId) {
    const error = new Error("This native application is not entitled to automatic workspace provisioning.") as Error & { status: number };
    error.status = 403;
    throw error;
  }
  return policy;
}

async function resolveProvisionedProject(
  projects: PlatformProjectService,
  context: PlatformMobileWorkspaceProvisioningContext,
  provisioningId: string
): Promise<PlatformProjectRecord | null> {
  const access: PlatformProjectAccessOptions = {
    actor: context.actor.userId,
    actorGroups: context.actor.groups,
    actorPermissions: context.actor.permissions,
    ...tenant(context)
  };
  let cursor: string | null = null;
  for (let page = 0; page < PROJECT_PAGE_BUDGET; page += 1) {
    const response = await projects.listProjects({
      ...access,
      status: "active",
      limit: PROJECT_PAGE_LIMIT,
      ...(cursor ? { cursor } : {})
    });
    const match = response.items.find((project) =>
      project.metadata?.mobileWorkspaceProvisioningId === provisioningId
      && project.metadata?.provisionedForUserId === context.actor.userId
    );
    if (match) return match;
    cursor = response.page.nextCursor;
    if (!cursor) break;
  }
  return null;
}

async function findProductInstallation(
  marketplace: PlatformMarketplaceService,
  projectId: string,
  productId: string,
  version: string
): Promise<MarketplaceInstallation | null> {
  const filters = { projectId };
  const items = marketplace.installationsPage
    ? (await marketplace.installationsPage(filters, { limit: 10, productId })).items
    : await marketplace.installations(filters);
  return items.find((item) =>
    item.projectId === projectId
    && item.productId === productId
    && item.version === version
  ) ?? null;
}

async function completeInstallation(
  options: PlatformMobileWorkspaceProvisioningServiceOptions,
  context: PlatformMobileWorkspaceProvisioningContext,
  policy: PlatformMobileWorkspaceProvisioningPolicy,
  provisioning: PlatformMobileWorkspaceProvisioning,
  installation: MarketplaceInstallation,
  access: PlatformProjectAccessOptions,
  ontologyAuthorization: PlatformOntologyAuthorization | undefined,
  now: () => Date
): Promise<PlatformMobileWorkspaceProvisioning> {
  if (installation.status === "installed" || installation.status === "failed") {
    return persistProvisioning(
      options.persistence,
      provisioningFromInstallation(provisioning, installation, now)
    );
  }
  if (policy.requireInstallationReview !== false) {
    return persistProvisioning(
      options.persistence,
      provisioningFromInstallation(provisioning, installation, now)
    );
  }
  if (!ontologyAuthorization) {
    return persistProvisioning(options.persistence, blockedProvisioning(
      provisioning,
      "installation_activation_blocked",
      "Marketplace Ontology publication authorization is unavailable.",
      now
    ));
  }
  try {
    const activated = await activateSingleOperatorInstallation(
      options,
      context,
      installation,
      access,
      ontologyAuthorization
    );
    return persistProvisioning(
      options.persistence,
      provisioningFromInstallation(provisioning, activated, now)
    );
  } catch (error) {
    return persistProvisioning(options.persistence, blockedProvisioning(
      {
        ...provisioning,
        projectId: installation.projectId,
        projectName: installation.projectName,
        installationId: installation.installationId,
        installationStatus: installation.status
      },
      "installation_activation_blocked",
      "Marketplace outputs did not pass automatic validation and publication.",
      now,
      [{ code: "installation_activation_blocked", message: publicErrorMessage(error) }]
    ));
  }
}

async function activateSingleOperatorInstallation(
  options: PlatformMobileWorkspaceProvisioningServiceOptions,
  context: PlatformMobileWorkspaceProvisioningContext,
  installation: MarketplaceInstallation,
  access: PlatformProjectAccessOptions,
  ontologyAuthorization: PlatformOntologyAuthorization
): Promise<MarketplaceInstallation> {
  const reconcileInstallation = options.marketplace.reconcileInstallation;
  if (!options.foundryConfig || !options.actionTestRuns || !reconcileInstallation) {
    const error = new Error(
      "Single-operator activation requires Foundry Config, Action Test Run, and Marketplace reconciliation services."
    ) as Error & { status: number };
    error.status = 503;
    throw error;
  }
  const scope = {
    ...tenant(context),
    projectId: installation.projectId,
    ...access
  };
  const foundryConfig = options.foundryConfig.forTenant(tenant(context));
  for (const draftId of installation.generatedDraftIds) {
    let draft = await foundryConfig.getDraft(draftId, scope);
    if (draft.status === "published") continue;
    if (draft.kind === "action_type") {
      await ensureActionTestRunEvidence(
        options.actionTestRuns,
        draft,
        context,
        installation.projectId
      );
    }
    if (draft.status === "draft") {
      draft = (await foundryConfig.validateDraft(draftId, scope)).draft;
    }
    if (draft.status === "validated") {
      draft = (await foundryConfig.requestReview(draftId, {
        actor: context.actor.userId,
        reviewer: context.actor.userId,
        changeTicket: `mobile-install:${installation.installationId}`,
        expectedStatus: draft.status,
        expectedUpdatedAt: draft.updatedAt,
        expectedRevision: draft.revision,
        notes: [
          `Single-operator mobile provisioning reviewed installation ${installation.installationId}.`
        ]
      }, scope)).draft;
    }
    if (draft.status === "in_review" && draft.ontologyWorkingState?.affectedResources.length) {
      const approved = new Set((draft.review?.resourceReviews ?? [])
        .filter((review) => review.decision === "approved")
        .map((review) => `${review.resource.kind}:${review.resource.id}`));
      let expectedRevision = draft.revision;
      for (const resource of draft.ontologyWorkingState.affectedResources) {
        if (approved.has(`${resource.kind}:${resource.id}`)) continue;
        const reviewed = await foundryConfig.reviewOntologyWorkingStateResource(draftId, {
          actor: context.actor.userId,
          resource,
          decision: "approved",
          comment: `Validated by Action Test Run during installation ${installation.installationId}.`,
          administrativeOverrideReason:
            "Explicit single-operator mobile provisioning policy; the default policy remains independent review.",
          expectedRevision
        }, scope);
        expectedRevision = reviewed.workingState.revision;
      }
      draft = await foundryConfig.getDraft(draftId, scope);
    }
    if (draft.status !== "in_review") {
      throw provisioningPolicyError(
        `Generated draft '${draftId}' cannot be published from status '${draft.status}'.`
      );
    }
    await foundryConfig.publishDraft(draftId, {
      actor: context.actor.userId,
      approvedBy: context.actor.userId,
      changeTicket: `mobile-install:${installation.installationId}`,
      expectedStatus: draft.status,
      expectedUpdatedAt: draft.updatedAt,
      expectedRevision: draft.revision,
      notes: [
        `Single-operator mobile provisioning policy published installation ${installation.installationId}.`
      ]
    }, scope);
  }
  const tenantMarketplace = options.marketplace.forTenant(tenant(context));
  if (!tenantMarketplace.reconcileInstallation) {
    throw provisioningPolicyError("Tenant Marketplace reconciliation service is unavailable.");
  }
  const reconciled = await tenantMarketplace.reconcileInstallation(
    installation.installationId,
    context.actor.userId,
    { ...tenant(context), projectId: installation.projectId },
    access,
    ontologyAuthorization
  );
  return reconciled.installation;
}

function mobileOntologyAuthorization(
  project: PlatformProjectRecord,
  context: PlatformMobileWorkspaceProvisioningContext
): PlatformOntologyAuthorization {
  const access = projectOntologyAccessResponse(project, {
    principalId: context.actor.userId,
    displayName: context.actor.displayName,
    principalType: "user",
    status: "active",
    groups: context.actor.groups,
    permissions: context.actor.permissions
  });
  const capabilities = new Set(access.effectiveCapabilities);
  const authorization: PlatformOntologyAuthorization = {
    principalId: context.actor.userId,
    source: "verified_session",
    capabilities: {
      edit: capabilities.has("ontology.edit"),
      review: capabilities.has("ontology.review"),
      publish: capabilities.has("ontology.publish")
    }
  };
  if (!authorization.capabilities.edit
    || !authorization.capabilities.review
    || !authorization.capabilities.publish) {
    throw provisioningPolicyError(
      "The authenticated project owner lacks Ontology edit, review, or publish capability required by this product."
    );
  }
  return authorization;
}

async function ensureActionTestRunEvidence(
  service: PlatformActionTestRunService,
  draft: Awaited<ReturnType<PlatformFoundryConfigService["getDraft"]>>,
  context: PlatformMobileWorkspaceProvisioningContext,
  projectId: string
): Promise<void> {
  const actionType = actionTypeDefinitionFromFoundryConfigDraft(draft, { allowSavedDraft: true });
  if (!actionType) throw provisioningPolicyError("Generated Action draft has no valid saved definition.");
  const parameters = automaticActionTestParameters(actionType);
  const principal = {
    id: context.actor.userId,
    displayName: context.actor.displayName,
    groups: context.actor.groups,
    permissions: context.actor.permissions,
    organizationIds: [context.organizationId],
    source: "verified_session" as const
  };
  const initialRequest = { definitionVersion: actionType.version, parameters };
  const initialPlan = buildActionTestRunPlan({
    actionType,
    principal,
    request: initialRequest,
    normalizedParameters: parameters,
    organizationId: context.organizationId
  });
  const request = {
    ...initialRequest,
    acknowledgedExternalCallDigest: initialPlan.externalCallDigest
  };
  const plan = buildActionTestRunPlan({
    actionType,
    principal,
    request,
    normalizedParameters: parameters,
    organizationId: context.organizationId
  });
  if (plan.status !== "ready") {
    throw provisioningPolicyError(
      `Action '${actionType.id}' Test Run is blocked: ${plan.blockers.join("; ")}`
    );
  }
  const prior = await service.listEvidence({
    actionTypeId: actionType.id,
    organizationId: context.organizationId,
    spaceId: context.spaceId,
    projectId,
    limit: 100
  });
  if (prior.some((record) =>
    record.status === "completed"
    && record.actionTypeVersion === actionType.version
    && record.definitionDigest === plan.definitionDigest
    && record.resultComputed
    && Boolean(record.resultDigest)
    && !record.ontologyEditsApplied
    && !record.postEffectsExecuted
  )) return;
  const result = await service.execute({
    actionType,
    principal,
    plan,
    request: {
      question: `Automatic installation Test Run for ${actionType.title}`,
      actionTypeId: actionType.id,
      operation: "unknown",
      projectId,
      organizationId: context.organizationId,
      spaceId: context.spaceId,
      requestedBy: context.actor.userId,
      parameters,
      persist: false
    }
  });
  if (result.status !== "completed" || !result.resultComputed) {
    throw provisioningPolicyError(
      `Action '${actionType.id}' Test Run did not complete: ${result.blockers.join("; ")}`
    );
  }
}

function automaticActionTestParameters(actionType: ActionTypeDefinition): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const parameter of actionType.parameters) {
    if (parameter.defaultValue?.kind === "static" && parameter.defaultValue.value !== undefined) {
      result[parameter.id] = parameter.defaultValue.value;
      continue;
    }
    if (!parameter.required) continue;
    if (parameter.enumValues?.length) {
      result[parameter.id] = parameter.enumValues[0];
    } else if (parameter.type === "string") {
      result[parameter.id] = `mobile-provisioning-${parameter.id}`;
    } else if (parameter.type === "number") {
      result[parameter.id] = parameter.constraints?.min ?? 1;
    } else if (parameter.type === "boolean") {
      result[parameter.id] = true;
    } else if (parameter.type === "array") {
      result[parameter.id] = [];
    } else {
      throw provisioningPolicyError(
        `Action '${actionType.id}' requires unsupported automatic Test Run parameter '${parameter.id}' (${parameter.type}).`
      );
    }
  }
  return result;
}

function provisioningPolicyError(message: string): Error & { status: number } {
  const error = new Error(message) as Error & { status: number };
  error.status = 409;
  return error;
}

function provisioningFromInstallation(
  provisioning: PlatformMobileWorkspaceProvisioning,
  installation: MarketplaceInstallation,
  now: () => Date
): PlatformMobileWorkspaceProvisioning {
  const ready = installation.status === "installed";
  const failed = installation.status === "failed";
  return {
    ...provisioning,
    status: ready ? "ready" : failed ? "failed" : "installing",
    projectId: installation.projectId,
    projectName: installation.projectName,
    installationId: installation.installationId,
    installationStatus: installation.status,
    blockCode: failed ? "installation_failed" : undefined,
    message: ready
      ? "Your entitled mobile workspace is ready."
      : failed
        ? "Marketplace installation failed; retrying provisioning is safe."
        : "Marketplace installation is still being reconciled.",
    issues: installation.failureReason
      ? [{ code: "installation_failed", message: installation.failureReason.slice(0, 500) }]
      : undefined,
    updatedAt: now().toISOString()
  };
}

function initialProvisioning(
  context: PlatformMobileWorkspaceProvisioningContext,
  policy: PlatformMobileWorkspaceProvisioningPolicy,
  now: () => Date
): PlatformMobileWorkspaceProvisioning {
  const at = now().toISOString();
  return {
    provisioningId: provisioningIdentity(context, policy),
    status: "not_started",
    appId: policy.appId,
    productId: policy.productId,
    version: policy.version,
    userId: context.actor.userId,
    organizationId: context.organizationId,
    spaceId: context.spaceId,
    attempt: 0,
    createdAt: at,
    updatedAt: at
  };
}

function nextAttempt(
  provisioning: PlatformMobileWorkspaceProvisioning,
  now: () => Date
): PlatformMobileWorkspaceProvisioning {
  return {
    ...provisioning,
    status: "pending",
    attempt: provisioning.attempt + 1,
    blockCode: undefined,
    message: "Provisioning the entitled mobile workspace.",
    issues: undefined,
    updatedAt: now().toISOString()
  };
}

function blockedProvisioning(
  provisioning: PlatformMobileWorkspaceProvisioning,
  blockCode: NonNullable<PlatformMobileWorkspaceProvisioning["blockCode"]>,
  message: string,
  now: () => Date,
  issues?: PlatformMobileWorkspaceProvisioning["issues"]
): PlatformMobileWorkspaceProvisioning {
  return {
    ...provisioning,
    status: "blocked",
    blockCode,
    message,
    ...(issues?.length ? { issues } : { issues: undefined }),
    updatedAt: now().toISOString()
  };
}

function failedProvisioning(
  provisioning: PlatformMobileWorkspaceProvisioning,
  error: unknown,
  now: () => Date
): PlatformMobileWorkspaceProvisioning {
  return {
    ...provisioning,
    status: "failed",
    blockCode: "installation_failed",
    message: "Marketplace installation did not complete; retrying provisioning is safe.",
    issues: [{ code: "installation_failed", message: publicErrorMessage(error) }],
    updatedAt: now().toISOString()
  };
}

async function readProvisioning(
  persistence: PlatformMobilePersistence,
  context: PlatformMobileWorkspaceProvisioningContext,
  policy: PlatformMobileWorkspaceProvisioningPolicy
): Promise<PlatformMobileWorkspaceProvisioning | null> {
  return (await persistence.getWorkspaceProvisioning<PlatformMobileWorkspaceProvisioning>(
    provisioningIdentity(context, policy),
    tenant(context)
  ))?.payload ?? null;
}

async function persistProvisioning(
  persistence: PlatformMobilePersistence,
  provisioning: PlatformMobileWorkspaceProvisioning
): Promise<PlatformMobileWorkspaceProvisioning> {
  await persistence.commitWorkspaceProvisioning(provisioning.provisioningId, {
    payload: provisioning,
    createdAt: provisioning.createdAt,
    updatedAt: provisioning.updatedAt
  }, {
    eventType: "mobile.workspace_provisioning.updated",
    payload: {
      provisioningId: provisioning.provisioningId,
      userId: provisioning.userId,
      appId: provisioning.appId,
      productId: provisioning.productId,
      status: provisioning.status,
      attempt: provisioning.attempt,
      ...(provisioning.projectId ? { projectId: provisioning.projectId } : {}),
      ...(provisioning.installationId ? { installationId: provisioning.installationId } : {}),
      ...(provisioning.blockCode ? { blockCode: provisioning.blockCode } : {})
    }
  }, {
    organizationId: provisioning.organizationId,
    spaceId: provisioning.spaceId
  });
  return provisioning;
}

function provisioningIdentity(
  context: PlatformMobileWorkspaceProvisioningContext,
  policy: PlatformMobileWorkspaceProvisioningPolicy
): string {
  const digest = createHash("sha256").update([
    context.organizationId,
    context.spaceId,
    context.actor.userId,
    policy.appId,
    policy.productId
  ].join("\u0000"), "utf8").digest("hex").slice(0, 32);
  return `mobile-workspace-${digest}`;
}

function installationCommandIdentity(provisioningId: string, version: string): string {
  const digest = createHash("sha256")
    .update(`${provisioningId}\u0000${version}`, "utf8")
    .digest("hex")
    .slice(0, 20);
  return `${provisioningId}-${digest}`;
}

function provisioningResponse(
  provisioning: PlatformMobileWorkspaceProvisioning
): PlatformMobileWorkspaceProvisioningResponse {
  return { ok: true, kind: "platform_mobile_workspace_provisioning", provisioning };
}

function tenant(context: PlatformMobileWorkspaceProvisioningContext) {
  return { organizationId: context.organizationId, spaceId: context.spaceId };
}

function provisionedProjectName(baseName: string, displayName: string): string {
  const owner = displayName.trim();
  return owner ? `${baseName} - ${owner}`.slice(0, 240) : baseName;
}

function publicPreflightIssues(issues: MarketplaceInstallationPreflightIssue[]) {
  return issues.slice(0, 20).map((issue) => ({ code: issue.code, message: issue.message.slice(0, 500) }));
}

function publicErrorMessage(error: unknown): string {
  const status = error && typeof error === "object" && "status" in error
    ? Number((error as { status?: unknown }).status)
    : 500;
  if (status >= 500) return "Marketplace is temporarily unavailable.";
  return error instanceof Error && error.message.trim()
    ? error.message.slice(0, 500)
    : "Marketplace product is unavailable.";
}

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean)));
}

async function withLocalProvisioningLock<T>(
  locks: Map<string, Promise<unknown>>,
  key: string,
  task: () => Promise<T>
): Promise<T> {
  while (locks.has(key)) await locks.get(key);
  const pending = task();
  locks.set(key, pending);
  try {
    return await pending;
  } finally {
    if (locks.get(key) === pending) locks.delete(key);
  }
}
