import { DeveloperApplicationError } from "../developer_application_error.js";
import type { DeveloperApplicationBindingRecord, DeveloperApplicationRecord, DeveloperApplicationUsageRecord, DeveloperApplicationUsageSummary } from "#shared/developer-applications";
import type { DeveloperApplicationService } from "../contracts/developer_application_contract.js";
import { assertMutable, requiredSafeId, boundedLimit, sha256Hex } from "../validation/developer_application_values.js";
import type { DeveloperApplicationRuntime } from "../runtime/developer_application_runtime.js";

type Ports = Pick<
  DeveloperApplicationRuntime,
  | "namespace"
  | "store"
  | "projectResources"
  | "now"
  | "tenant"
  | "requireApplication"
  | "withApplicationLock"
  | "auditEvent"
>;

type Operations = Pick<
  DeveloperApplicationService,
  | "usage"
  | "listBindings"
  | "createBinding"
  | "removeBinding"
>;

export function requiredBindingKind(
  value: unknown,
): DeveloperApplicationBindingRecord["kind"] {
  if (value === "code_repository" || value === "hosted_application")
    return value;
  throw new DeveloperApplicationError(
    "invalid developer application binding kind",
    400,
    "INVALID_APPLICATION_BINDING_KIND",
  );
}

export function usageSummary(
  application: DeveloperApplicationRecord,
  records: DeveloperApplicationUsageRecord[],
  generatedAt: string,
): DeveloperApplicationUsageSummary {
  const summarize = (
    ids: string[],
    idForRecord: (
      record: DeveloperApplicationUsageRecord,
    ) => string | undefined,
  ) =>
    Array.from(new Set(ids))
      .sort()
      .map((id) => {
        const matching = records.filter((record) => idForRecord(record) === id);
        const authorized = matching.filter(
          (record) => record.decision === "authorized",
        ).length;
        const denied = matching.length - authorized;
        return { id, authorized, denied, total: matching.length };
      });
  const authorized = records.filter(
    (record) => record.decision === "authorized",
  ).length;
  return {
    applicationId: application.applicationId,
    projectId: application.projectId,
    generatedAt,
    authorized,
    denied: records.length - authorized,
    total: records.length,
    byOperation: summarize(
      records.map((record) => record.operation),
      (record) => record.operation,
    ),
    byReason: summarize(
      records.flatMap((record) =>
        record.reasonCode ? [record.reasonCode] : [],
      ),
      (record) => record.reasonCode,
    ),
    records,
  };
}

export function createDeveloperApplicationBindingOperations(ports: Ports): Operations {
  const { namespace, store, projectResources, now, tenant, requireApplication, withApplicationLock, auditEvent } = ports;

  return {
    usage: async (applicationId, limit, context) => {
      const application = await requireApplication(applicationId, context);
      const records = await store.listUsage(
        namespace,
        applicationId,
        boundedLimit(limit),
        tenant(context),
      );
      return usageSummary(
        application,
        records.filter((record) => Boolean(record.authorizationClientId)),
        now(),
      );
    },

    listBindings: async (applicationId, limit, context) => {
      await requireApplication(applicationId, context);
      return store.listBindings(
        namespace,
        applicationId,
        boundedLimit(limit),
        tenant(context),
      );
    },

    createBinding: (applicationId, request, context) =>
      withApplicationLock(applicationId, context, async () => {
        const application = await requireApplication(
          applicationId,
          context,
          "edit",
        );
        assertMutable(application);
        if (!projectResources) {
          throw new DeveloperApplicationError(
            "project resource persistence is required for application bindings",
            503,
            "APPLICATION_BINDING_STORE_UNAVAILABLE",
          );
        }
        const kind = requiredBindingKind(request.kind);
        const targetResourceId = requiredSafeId(
          request.targetResourceId,
          "target resource id",
        );
        const target = await projectResources.getResource(
          namespace,
          application.projectId,
          targetResourceId,
          tenant(context),
        );
        if (!target || target.projectId !== application.projectId) {
          throw new DeveloperApplicationError(
            "application binding target was not found in the project",
            404,
            "APPLICATION_BINDING_TARGET_NOT_FOUND",
          );
        }
        const expectedType =
          kind === "code_repository" ? "code-repository" : "runtime-workshop";
        if (target.resourceType !== expectedType) {
          throw new DeveloperApplicationError(
            "application binding target has an incompatible resource type",
            409,
            "APPLICATION_BINDING_TARGET_TYPE_MISMATCH",
            {
              actualResourceType: target.resourceType,
              expectedResourceType: expectedType,
            },
          );
        }
        if (target.status === "archived" || target.status === "deleted") {
          throw new DeveloperApplicationError(
            "application binding target is not active",
            409,
            "APPLICATION_BINDING_TARGET_INACTIVE",
          );
        }
        const bindingId = `binding-${kind}-${sha256Hex(Buffer.from(target.resourceId)).slice(0, 16)}`;
        const existing = await store.getBinding(
          namespace,
          applicationId,
          bindingId,
          tenant(context),
        );
        if (existing?.status === "active") return existing;
        const at = now();
        const binding: DeveloperApplicationBindingRecord = {
          bindingId,
          applicationId,
          projectId: application.projectId,
          kind,
          targetResourceId: target.resourceId,
          targetResourceType: target.resourceType,
          targetResourceName: target.name,
          status: "active",
          createdAt: existing?.createdAt ?? at,
          createdBy: existing?.createdBy ?? context.actor,
          updatedAt: at,
          updatedBy: context.actor,
        };
        await store.commitBindingMutation(
          namespace,
          binding,
          auditEvent(
            "developer-application.binding.created",
            applicationId,
            context,
            {
              bindingId,
              bindingKind: kind,
              targetResourceId: target.resourceId,
              targetResourceType: target.resourceType,
            },
          ),
          tenant(context),
        );
        return binding;
      }),

    removeBinding: (applicationId, bindingId, context) =>
      withApplicationLock(applicationId, context, async () => {
        await requireApplication(applicationId, context, "edit");
        const normalizedBindingId = requiredSafeId(bindingId, "binding id");
        const existing = await store.getBinding(
          namespace,
          applicationId,
          normalizedBindingId,
          tenant(context),
        );
        if (!existing)
          throw new DeveloperApplicationError(
            "application binding not found",
            404,
            "APPLICATION_BINDING_NOT_FOUND",
          );
        const removed = await store.commitBindingRemoval(
          namespace,
          applicationId,
          normalizedBindingId,
          context.actor,
          now(),
          auditEvent(
            "developer-application.binding.removed",
            applicationId,
            context,
            {
              bindingId: normalizedBindingId,
              bindingKind: existing.kind,
              targetResourceId: existing.targetResourceId,
            },
          ),
          tenant(context),
        );
        if (!removed)
          throw new DeveloperApplicationError(
            "application binding not found",
            404,
            "APPLICATION_BINDING_NOT_FOUND",
          );
        return removed;
      })
  };
}
