import type { PlatformRedisService } from "../../../core/redis/platform_redis.js";
import type {
  PlatformAgentJobProgressHandler,
  PlatformAgentJobProgressPublication,
  PlatformAgentJobProgressPublisher,
  PlatformAgentJobProgressSubscriber,
  PlatformAgentJobProgressSubscription,
  PlatformAgentJobProgressSubscriptionFilters
} from "../platform_agent_contract.js";
import { requireAgentTenantScope } from "../access/platform_agent_tenant_scope.js";
import { createInProcessPlatformAgentJobProgressHub } from "./platform_agent_progress_hub.js";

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
  const hub = createInProcessPlatformAgentJobProgressHub();
  let transportStarted = false;

  async function startTransport(): Promise<void> {
    try {
      // The Redis service owns the transport until shutdown.
      await redis.subscribeJson<PlatformAgentJobProgressPublication>(channel, (publication) => {
        hub.publish(publication);
      });
    } catch (error) {
      transportStarted = false;
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`Agent job progress Redis subscription failed for ${channel}: ${message}`);
    }
  }

  function subscribeScope(
    filters: PlatformAgentJobProgressSubscriptionFilters,
    handler: PlatformAgentJobProgressHandler
  ): PlatformAgentJobProgressSubscription {
    const subscription = hub.subscribeScope({ ...filters, ...requireAgentTenantScope(filters) }, handler);
    if (!transportStarted) {
      transportStarted = true;
      void startTransport();
    }
    return subscription;
  }

  return {
    async publish(publication: PlatformAgentJobProgressPublication): Promise<void> {
      await redis.publishJson(channel, publication);
    },

    subscribe(
      jobId: string,
      handler: PlatformAgentJobProgressHandler,
      filters: PlatformAgentJobProgressSubscriptionFilters = {}
    ): PlatformAgentJobProgressSubscription {
      return subscribeScope({ ...filters, jobId }, handler);
    },

    subscribeScope
  };
}
