import type {
  PlatformAgentJobProgressFanoutMetrics,
  PlatformAgentJobProgressHandler,
  PlatformAgentJobProgressPublication,
  PlatformAgentJobProgressPublisher,
  PlatformAgentJobProgressSubscriber,
  PlatformAgentJobProgressSubscriptionFilters,
  PlatformAgentJobProgressSubscription
} from "../platform_agent_contract.js";
import { requireAgentTenantScope as platformTenantScope } from "../access/platform_agent_tenant_scope.js";

export interface InProcessPlatformAgentJobProgressHub
  extends PlatformAgentJobProgressPublisher, PlatformAgentJobProgressSubscriber {
  subscribeScope(
    filters: PlatformAgentJobProgressSubscriptionFilters,
    handler: PlatformAgentJobProgressHandler
  ): PlatformAgentJobProgressSubscription;
  subscriberCount(filters?: PlatformAgentJobProgressSubscriptionFilters): number;
  metrics(): PlatformAgentJobProgressFanoutMetrics;
}

export function createInProcessPlatformAgentJobProgressHub(): InProcessPlatformAgentJobProgressHub {
  const subscribers = new Map<string, Set<PlatformAgentJobProgressHandler>>();
  const scopeSubscribers = new Set<{
    filters: PlatformAgentJobProgressSubscriptionFilters;
    handler: PlatformAgentJobProgressHandler;
  }>();
  const metrics: Omit<
    PlatformAgentJobProgressFanoutMetrics,
    "jobSubscribers" | "scopeSubscribers" | "totalSubscribers"
  > = {
    publishCalls: 0,
    handlerDeliveries: 0,
    handlerFailures: 0
  };

  return {
    publish(publication: PlatformAgentJobProgressPublication): void {
      const handlers = [
        ...(subscribers.get(progressSubscriptionKey(publication.job.jobId, publication.job)) ?? []),
        ...[...scopeSubscribers]
          .filter((subscriber) => progressPublicationMatchesScope(publication, subscriber.filters))
          .map((subscriber) => subscriber.handler)
      ];
      metrics.publishCalls += 1;
      metrics.handlerDeliveries += handlers.length;
      metrics.lastPublishedAt = new Date().toISOString();
      metrics.lastPublishedJobId = publication.job.jobId;
      for (const handler of handlers) {
        try {
          Promise.resolve(handler(publication)).catch(() => {
            recordHandlerFailure(metrics);
          });
        } catch {
          recordHandlerFailure(metrics);
        }
      }
    },
    subscribe(
      jobId: string,
      handler: PlatformAgentJobProgressHandler,
      filters: PlatformAgentJobProgressSubscriptionFilters = {}
    ): PlatformAgentJobProgressSubscription {
      const key = progressSubscriptionKey(jobId, filters);
      let handlers = subscribers.get(key);
      if (!handlers) {
        handlers = new Set();
        subscribers.set(key, handlers);
      }
      handlers.add(handler);
      return {
        unsubscribe() {
          const current = subscribers.get(key);
          if (!current) return;
          current.delete(handler);
          if (!current.size) subscribers.delete(key);
        }
      };
    },

    subscribeScope(
      filters: PlatformAgentJobProgressSubscriptionFilters,
      handler: PlatformAgentJobProgressHandler
    ): PlatformAgentJobProgressSubscription {
      const subscriber = {
        filters: { ...filters },
        handler
      };
      scopeSubscribers.add(subscriber);
      return {
        unsubscribe() {
          scopeSubscribers.delete(subscriber);
        }
      };
    },

    subscriberCount(filters?: PlatformAgentJobProgressSubscriptionFilters): number {
      if (filters?.jobId) {
        return (subscribers.get(progressSubscriptionKey(filters.jobId, filters))?.size ?? 0) +
          [...scopeSubscribers].filter((subscriber) =>
            scopeFiltersOverlap({ ...filters }, subscriber.filters)
          ).length;
      }
      if (filters && Object.keys(filters).length) {
        return [...scopeSubscribers].filter((subscriber) =>
          scopeFiltersOverlap(filters, subscriber.filters)
        ).length;
      }
      let count = 0;
      for (const handlers of subscribers.values()) count += handlers.size;
      return count + scopeSubscribers.size;
    },

    metrics(): PlatformAgentJobProgressFanoutMetrics {
      const jobSubscribers = [...subscribers.values()].reduce((count, handlers) => count + handlers.size, 0);
      const scopeSubscriberCount = scopeSubscribers.size;
      return {
        ...metrics,
        jobSubscribers,
        scopeSubscribers: scopeSubscriberCount,
        totalSubscribers: jobSubscribers + scopeSubscriberCount
      };
    }
  };
}

function progressPublicationMatchesScope(
  publication: PlatformAgentJobProgressPublication,
  filters: PlatformAgentJobProgressSubscriptionFilters
): boolean {
  const publicationTenant = platformTenantScope(publication.job);
  const filterTenant = platformTenantScope(filters);
  return publicationTenant.organizationId === filterTenant.organizationId &&
    publicationTenant.spaceId === filterTenant.spaceId &&
    (!filters.jobId || publication.job.jobId === filters.jobId) &&
    (!filters.agentId || publication.job.agentId === filters.agentId) &&
    (!filters.projectId || publication.job.projectId === filters.projectId) &&
    (!filters.resourceId || publication.job.resourceId === filters.resourceId) &&
    (!filters.resourceType || publication.job.resourceType === filters.resourceType);
}

function scopeFiltersOverlap(
  left: PlatformAgentJobProgressSubscriptionFilters,
  right: PlatformAgentJobProgressSubscriptionFilters
): boolean {
  const leftTenant = platformTenantScope(left);
  const rightTenant = platformTenantScope(right);
  if (leftTenant.organizationId !== rightTenant.organizationId || leftTenant.spaceId !== rightTenant.spaceId) {
    return false;
  }
  for (const key of ["jobId", "agentId", "projectId", "resourceId", "resourceType"] as const) {
    if (left[key] && right[key] && left[key] !== right[key]) {
      return false;
    }
  }
  return true;
}

function progressSubscriptionKey(
  jobId: string,
  filters: PlatformAgentJobProgressSubscriptionFilters
): string {
  const tenant = platformTenantScope(filters);
  return `${tenant.organizationId}\0${tenant.spaceId}\0${jobId}`;
}

function recordHandlerFailure(
  metrics: Pick<PlatformAgentJobProgressFanoutMetrics, "handlerFailures" | "lastHandlerFailureAt">
): void {
  metrics.handlerFailures += 1;
  metrics.lastHandlerFailureAt = new Date().toISOString();
  // Progress fanout is best-effort; job persistence is still authoritative.
}
