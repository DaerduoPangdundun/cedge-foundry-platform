import type { PlatformRedisService } from "../../core/redis/platform_redis.js";
import type {
  PlatformAgentJobProgressHandler,
  PlatformAgentJobProgressPublication,
  PlatformAgentJobProgressPublisher,
  PlatformAgentJobProgressSubscriber,
  PlatformAgentJobProgressSubscription,
  PlatformAgentJobProgressSubscriptionFilters
} from "./platform_agent_contract.js";
import { requireAgentTenantScope as platformTenantScope } from "./platform_agent_tenant_scope.js";

export interface RedisPlatformAgentJobProgressBus
  extends PlatformAgentJobProgressPublisher, PlatformAgentJobProgressSubscriber {
  subscribeScope(
    filters: PlatformAgentJobProgressSubscriptionFilters,
    handler: PlatformAgentJobProgressHandler
  ): PlatformAgentJobProgressSubscription;
}

export interface RedisPlatformAgentJobProgressBusOptions {
  channel?: string;
}

const DEFAULT_AGENT_PROGRESS_CHANNEL = "agent-job-progress";

export function createRedisPlatformAgentJobProgressBus(
  redis: PlatformRedisService,
  options: RedisPlatformAgentJobProgressBusOptions = {}
): RedisPlatformAgentJobProgressBus {
  const channel = options.channel ?? DEFAULT_AGENT_PROGRESS_CHANNEL;
  return {
    async publish(publication: PlatformAgentJobProgressPublication): Promise<void> {
      await redis.publishJson(channel, publication);
    },

    subscribe(
      jobId: string,
      handler: PlatformAgentJobProgressHandler,
      filters: PlatformAgentJobProgressSubscriptionFilters = {}
    ): PlatformAgentJobProgressSubscription {
      return redisSubscription(redis, channel, {
        ...filters,
        ...platformTenantScope(filters),
        jobId
      }, handler);
    },

    subscribeScope(
      filters: PlatformAgentJobProgressSubscriptionFilters,
      handler: PlatformAgentJobProgressHandler
    ): PlatformAgentJobProgressSubscription {
      return redisSubscription(redis, channel, {
        ...filters,
        ...platformTenantScope(filters)
      }, handler);
    }
  };
}

function redisSubscription(
  redis: PlatformRedisService,
  channel: string,
  filters: PlatformAgentJobProgressSubscriptionFilters,
  handler: PlatformAgentJobProgressHandler
): PlatformAgentJobProgressSubscription {
  let closed = false;
  const subscription = redis.subscribeJson<PlatformAgentJobProgressPublication>(channel, async (publication) => {
    if (!closed && progressPublicationMatchesScope(publication, filters)) {
      await handler(publication);
    }
  });
  return {
    async unsubscribe() {
      closed = true;
      await (await subscription).unsubscribe();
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
