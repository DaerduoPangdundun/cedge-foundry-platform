import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  PLATFORM_AGENT_JOB_SCHEDULER_ENABLED_ENV_FLAG,
  PLATFORM_AGENT_JOB_SCHEDULER_CONCURRENCY_ENV_FLAG,
  PLATFORM_AGENT_JOB_SCHEDULER_INTERVAL_MS_ENV_FLAG,
  PLATFORM_AGENT_JOB_SCHEDULER_LEASE_MS_ENV_FLAG,
  PLATFORM_AGENT_JOB_SCHEDULER_MAX_JOBS_ENV_FLAG,
  PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_ENABLED_ENV_FLAG,
  PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_INTERVAL_MS_ENV_FLAG,
  PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_LIMIT_ENV_FLAG,
  PLATFORM_AGENT_PROGRESS_REDIS_PUBSUB_ENABLED_ENV_FLAG,
  PLATFORM_OPERATIONAL_APP_REFRESH_INTERVAL_MS_ENV_FLAG,
  PLATFORM_OPERATIONAL_APP_SCENE_MAX_OBJECTS_ENV_FLAG,
  PLATFORM_OPERATIONAL_APP_SCENE_MAX_PAGES_ENV_FLAG,
  PLATFORM_OPERATIONAL_APP_SCENE_PAGE_SIZE_ENV_FLAG,
  PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_ENABLED_ENV_FLAG,
  PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS_ENV_FLAG,
  PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_ENABLED_ENV_FLAG,
  PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_INTERVAL_MS_ENV_FLAG,
  PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_LIMIT_ENV_FLAG,
  PLATFORM_LOGIC_MONITOR_SCHEDULER_ENABLED_ENV_FLAG,
  PLATFORM_LOGIC_MONITOR_SCHEDULER_INTERVAL_MS_ENV_FLAG,
  PLATFORM_LOGIC_MONITOR_SCHEDULER_LIMIT_ENV_FLAG,
  PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_ENABLED_ENV_FLAG,
  PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_INTERVAL_MS_ENV_FLAG,
  PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_LIMIT_ENV_FLAG,
  PLATFORM_PROJECTION_SCHEDULER_ENABLED_ENV_FLAG,
  PLATFORM_PROJECTION_SCHEDULER_INTERVAL_MS_ENV_FLAG,
  PLATFORM_PROJECTION_SCHEDULER_MAX_BATCHES_ENV_FLAG,
  PLATFORM_SUPPORT_ORGANIZATION_ID_ENV_FLAG,
  PLATFORM_SUPPORT_SPACE_ID_ENV_FLAG,
  REAL_WRITE_ENV_FLAG,
  REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG,
  platformAgentJobSchedulerConfig,
  platformAgentSessionCleanupSchedulerConfig,
  platformAgentProgressPubSubConfig,
  platformOperationalApplicationRefreshConfig,
  platformOperationalApplicationSceneReadConfig,
  platformMaterializationWorkerSchedulerConfig,
  platformDataConnectionSyncSchedulerConfig,
  platformLogicMonitorSchedulerConfig,
  platformActionAttachmentCleanupSchedulerConfig,
  platformProjectionSchedulerConfig,
  platformSupportTenantScope,
  savedObjectSetTargetPolicy
} from "./runtime_env.js";

const originalEnv: Record<string, string | undefined> = {};

function captureEnv(name: string): void {
  if (!(name in originalEnv)) originalEnv[name] = process.env[name];
}

function setEnv(name: string, value: string | undefined): void {
  captureEnv(name);
  if (value === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = value;
  }
}

function restoreEnv(): void {
  for (const [name, value] of Object.entries(originalEnv)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}

describe("runtime saved object set target policy", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("requires saved object set targets by default", () => {
    setEnv(REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG, undefined);
    setEnv(REAL_WRITE_ENV_FLAG, undefined);

    assert.deepEqual(savedObjectSetTargetPolicy(), {
      requireSavedObjectSet: true,
      source: "required_default",
      realWritesEnabled: false,
      envFlag: REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG
    });
  });

  it("only disables target requirements through explicit env", () => {
    setEnv(REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG, "false");
    setEnv(REAL_WRITE_ENV_FLAG, undefined);

    assert.deepEqual(savedObjectSetTargetPolicy(), {
      requireSavedObjectSet: false,
      source: "explicit_env",
      realWritesEnabled: false,
      configuredValue: false,
      envFlag: REQUIRE_SAVED_OBJECT_SET_TARGETS_ENV_FLAG
    });
  });
});

describe("public support tenant binding", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("stays unbound until both tenant identifiers are explicitly configured", () => {
    setEnv(PLATFORM_SUPPORT_ORGANIZATION_ID_ENV_FLAG, undefined);
    setEnv(PLATFORM_SUPPORT_SPACE_ID_ENV_FLAG, undefined);
    assert.equal(platformSupportTenantScope(), undefined);

    setEnv(PLATFORM_SUPPORT_ORGANIZATION_ID_ENV_FLAG, "org-support");
    assert.equal(platformSupportTenantScope(), undefined);

    setEnv(PLATFORM_SUPPORT_SPACE_ID_ENV_FLAG, "space-support");
    assert.deepEqual(platformSupportTenantScope(), {
      organizationId: "org-support",
      spaceId: "space-support"
    });
  });
});

describe("runtime projection scheduler config", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("keeps the projection scheduler disabled by default", () => {
    setEnv(PLATFORM_PROJECTION_SCHEDULER_ENABLED_ENV_FLAG, undefined);
    setEnv(PLATFORM_PROJECTION_SCHEDULER_INTERVAL_MS_ENV_FLAG, undefined);
    setEnv(PLATFORM_PROJECTION_SCHEDULER_MAX_BATCHES_ENV_FLAG, undefined);

    assert.deepEqual(platformProjectionSchedulerConfig(), {
      enabled: false,
      intervalMs: 5000,
      maxBatchesPerWorker: 10
    });
  });

  it("reads explicit scheduler interval and batch limits", () => {
    setEnv(PLATFORM_PROJECTION_SCHEDULER_ENABLED_ENV_FLAG, "true");
    setEnv(PLATFORM_PROJECTION_SCHEDULER_INTERVAL_MS_ENV_FLAG, "15000");
    setEnv(PLATFORM_PROJECTION_SCHEDULER_MAX_BATCHES_ENV_FLAG, "4");

    assert.deepEqual(platformProjectionSchedulerConfig(), {
      enabled: true,
      intervalMs: 15000,
      maxBatchesPerWorker: 4
    });
  });

  it("falls back when scheduler numeric env values are invalid", () => {
    setEnv(PLATFORM_PROJECTION_SCHEDULER_ENABLED_ENV_FLAG, "true");
    setEnv(PLATFORM_PROJECTION_SCHEDULER_INTERVAL_MS_ENV_FLAG, "not-a-number");
    setEnv(PLATFORM_PROJECTION_SCHEDULER_MAX_BATCHES_ENV_FLAG, "-2");

    assert.deepEqual(platformProjectionSchedulerConfig(), {
      enabled: true,
      intervalMs: 5000,
      maxBatchesPerWorker: 10
    });
  });
});

describe("runtime materialization scheduler config", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("runs durable materialization jobs by default", () => {
    setEnv(PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_ENABLED_ENV_FLAG, undefined);
    setEnv(PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS_ENV_FLAG, undefined);
    assert.deepEqual(platformMaterializationWorkerSchedulerConfig(), {
      enabled: true,
      intervalMs: 5000
    });
  });

  it("allows an explicit deployment to disable the worker", () => {
    setEnv(PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_ENABLED_ENV_FLAG, "false");
    setEnv(PLATFORM_MATERIALIZATION_WORKER_SCHEDULER_INTERVAL_MS_ENV_FLAG, "15000");
    assert.deepEqual(platformMaterializationWorkerSchedulerConfig(), {
      enabled: false,
      intervalMs: 15000
    });
  });
});

describe("runtime Data Connection sync scheduler config", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("drains explicit persisted schedules by default", () => {
    setEnv(PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_ENABLED_ENV_FLAG, undefined);
    setEnv(PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_INTERVAL_MS_ENV_FLAG, undefined);
    setEnv(PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_LIMIT_ENV_FLAG, undefined);
    assert.deepEqual(platformDataConnectionSyncSchedulerConfig(), {
      enabled: true,
      intervalMs: 60_000,
      limit: 10
    });
  });

  it("allows an explicit deployment to disable or tune the scheduler", () => {
    setEnv(PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_ENABLED_ENV_FLAG, "false");
    setEnv(PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_INTERVAL_MS_ENV_FLAG, "15000");
    setEnv(PLATFORM_DATA_CONNECTION_SYNC_SCHEDULER_LIMIT_ENV_FLAG, "25");
    assert.deepEqual(platformDataConnectionSyncSchedulerConfig(), {
      enabled: false,
      intervalMs: 15_000,
      limit: 25
    });
  });
});

describe("runtime Logic Function monitor scheduler config", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("automatically evaluates persisted monitors by default", () => {
    setEnv(PLATFORM_LOGIC_MONITOR_SCHEDULER_ENABLED_ENV_FLAG, undefined);
    setEnv(PLATFORM_LOGIC_MONITOR_SCHEDULER_INTERVAL_MS_ENV_FLAG, undefined);
    setEnv(PLATFORM_LOGIC_MONITOR_SCHEDULER_LIMIT_ENV_FLAG, undefined);
    assert.deepEqual(platformLogicMonitorSchedulerConfig(), {
      enabled: true,
      intervalMs: 60_000,
      limit: 100
    });
  });

  it("allows an explicit deployment to disable or tune evaluation", () => {
    setEnv(PLATFORM_LOGIC_MONITOR_SCHEDULER_ENABLED_ENV_FLAG, "false");
    setEnv(PLATFORM_LOGIC_MONITOR_SCHEDULER_INTERVAL_MS_ENV_FLAG, "15000");
    setEnv(PLATFORM_LOGIC_MONITOR_SCHEDULER_LIMIT_ENV_FLAG, "25");
    assert.deepEqual(platformLogicMonitorSchedulerConfig(), {
      enabled: false,
      intervalMs: 15_000,
      limit: 25
    });
  });
});

describe("runtime Action attachment cleanup scheduler config", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("runs attachment reconciliation by default and supports explicit tuning", () => {
    setEnv(PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_ENABLED_ENV_FLAG, undefined);
    setEnv(PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_INTERVAL_MS_ENV_FLAG, undefined);
    setEnv(PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_LIMIT_ENV_FLAG, undefined);
    assert.deepEqual(platformActionAttachmentCleanupSchedulerConfig(), {
      enabled: true,
      intervalMs: 300_000,
      limit: 100
    });

    setEnv(PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_ENABLED_ENV_FLAG, "false");
    setEnv(PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_INTERVAL_MS_ENV_FLAG, "120000");
    setEnv(PLATFORM_ACTION_ATTACHMENT_CLEANUP_SCHEDULER_LIMIT_ENV_FLAG, "25");
    assert.deepEqual(platformActionAttachmentCleanupSchedulerConfig(), {
      enabled: false,
      intervalMs: 120_000,
      limit: 25
    });
  });
});

describe("operational application refresh config", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("uses a bounded platform default instead of an application-specific interval", () => {
    setEnv(PLATFORM_OPERATIONAL_APP_REFRESH_INTERVAL_MS_ENV_FLAG, undefined);
    assert.deepEqual(platformOperationalApplicationRefreshConfig(), {
      intervalMs: 30000,
      pauseWhenHidden: true
    });
  });

  it("bounds configured polling intervals", () => {
    setEnv(PLATFORM_OPERATIONAL_APP_REFRESH_INTERVAL_MS_ENV_FLAG, "1000");
    assert.equal(platformOperationalApplicationRefreshConfig().intervalMs, 5000);
    setEnv(PLATFORM_OPERATIONAL_APP_REFRESH_INTERVAL_MS_ENV_FLAG, "999999");
    assert.equal(platformOperationalApplicationRefreshConfig().intervalMs, 300000);
  });
});

describe("operational application scene read config", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("publishes a bounded platform default instead of an application-specific object limit", () => {
    setEnv(PLATFORM_OPERATIONAL_APP_SCENE_PAGE_SIZE_ENV_FLAG, undefined);
    setEnv(PLATFORM_OPERATIONAL_APP_SCENE_MAX_OBJECTS_ENV_FLAG, undefined);
    setEnv(PLATFORM_OPERATIONAL_APP_SCENE_MAX_PAGES_ENV_FLAG, undefined);
    assert.deepEqual(platformOperationalApplicationSceneReadConfig(), {
      mode: "bounded_cursor_pages",
      pageSize: 100,
      maxObjects: 500,
      maxPages: 5
    });
  });

  it("bounds environment policy and never makes maxObjects smaller than one page", () => {
    setEnv(PLATFORM_OPERATIONAL_APP_SCENE_PAGE_SIZE_ENV_FLAG, "500");
    setEnv(PLATFORM_OPERATIONAL_APP_SCENE_MAX_OBJECTS_ENV_FLAG, "20");
    setEnv(PLATFORM_OPERATIONAL_APP_SCENE_MAX_PAGES_ENV_FLAG, "999");
    assert.deepEqual(platformOperationalApplicationSceneReadConfig(), {
      mode: "bounded_cursor_pages",
      pageSize: 100,
      maxObjects: 100,
      maxPages: 100
    });
  });
});

describe("runtime agent job scheduler config", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("keeps the agent job scheduler disabled by default", () => {
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_ENABLED_ENV_FLAG, undefined);
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_INTERVAL_MS_ENV_FLAG, undefined);
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_MAX_JOBS_ENV_FLAG, undefined);
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_LEASE_MS_ENV_FLAG, undefined);
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_CONCURRENCY_ENV_FLAG, undefined);

    assert.deepEqual(platformAgentJobSchedulerConfig(), {
      enabled: false,
      intervalMs: 5000,
      maxJobsPerTick: 5,
      leaseMs: 30000,
      maxConcurrency: 1
    });
  });

  it("reads explicit agent job scheduler limits", () => {
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_ENABLED_ENV_FLAG, "true");
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_INTERVAL_MS_ENV_FLAG, "15000");
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_MAX_JOBS_ENV_FLAG, "4");
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_LEASE_MS_ENV_FLAG, "45000");
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_CONCURRENCY_ENV_FLAG, "3");

    assert.deepEqual(platformAgentJobSchedulerConfig(), {
      enabled: true,
      intervalMs: 15000,
      maxJobsPerTick: 4,
      leaseMs: 45000,
      maxConcurrency: 3
    });
  });

  it("falls back when agent job scheduler numeric env values are invalid", () => {
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_ENABLED_ENV_FLAG, "true");
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_INTERVAL_MS_ENV_FLAG, "not-a-number");
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_MAX_JOBS_ENV_FLAG, "-2");
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_LEASE_MS_ENV_FLAG, "0");
    setEnv(PLATFORM_AGENT_JOB_SCHEDULER_CONCURRENCY_ENV_FLAG, "0");

    assert.deepEqual(platformAgentJobSchedulerConfig(), {
      enabled: true,
      intervalMs: 5000,
      maxJobsPerTick: 5,
      leaseMs: 30000,
      maxConcurrency: 1
    });
  });
});

describe("runtime agent session cleanup scheduler config", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("keeps the agent session cleanup scheduler disabled by default", () => {
    setEnv(PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_ENABLED_ENV_FLAG, undefined);
    setEnv(PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_INTERVAL_MS_ENV_FLAG, undefined);
    setEnv(PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_LIMIT_ENV_FLAG, undefined);

    assert.deepEqual(platformAgentSessionCleanupSchedulerConfig(), {
      enabled: false,
      intervalMs: 60000,
      limit: 100
    });
  });

  it("reads explicit agent session cleanup scheduler limits", () => {
    setEnv(PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_ENABLED_ENV_FLAG, "true");
    setEnv(PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_INTERVAL_MS_ENV_FLAG, "120000");
    setEnv(PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_LIMIT_ENV_FLAG, "25");

    assert.deepEqual(platformAgentSessionCleanupSchedulerConfig(), {
      enabled: true,
      intervalMs: 120000,
      limit: 25
    });
  });

  it("falls back when agent session cleanup scheduler numeric env values are invalid", () => {
    setEnv(PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_ENABLED_ENV_FLAG, "true");
    setEnv(PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_INTERVAL_MS_ENV_FLAG, "not-a-number");
    setEnv(PLATFORM_AGENT_SESSION_CLEANUP_SCHEDULER_LIMIT_ENV_FLAG, "-2");

    assert.deepEqual(platformAgentSessionCleanupSchedulerConfig(), {
      enabled: true,
      intervalMs: 60000,
      limit: 100
    });
  });
});

describe("runtime agent progress pub/sub config", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("keeps Redis progress pub/sub disabled by default", () => {
    setEnv(PLATFORM_AGENT_PROGRESS_REDIS_PUBSUB_ENABLED_ENV_FLAG, undefined);
    setEnv("PLATFORM_REDIS_URL", undefined);
    setEnv("FOUNDRY_REDIS_URL", undefined);

    assert.deepEqual(platformAgentProgressPubSubConfig(), {
      enabled: false,
      redisRequired: false,
      envFlag: PLATFORM_AGENT_PROGRESS_REDIS_PUBSUB_ENABLED_ENV_FLAG
    });
  });

  it("requires a Redis URL before enabling progress pub/sub", () => {
    setEnv(PLATFORM_AGENT_PROGRESS_REDIS_PUBSUB_ENABLED_ENV_FLAG, "true");
    setEnv("PLATFORM_REDIS_URL", undefined);
    setEnv("FOUNDRY_REDIS_URL", undefined);

    assert.deepEqual(platformAgentProgressPubSubConfig(), {
      enabled: false,
      redisRequired: true,
      envFlag: PLATFORM_AGENT_PROGRESS_REDIS_PUBSUB_ENABLED_ENV_FLAG
    });
  });

  it("enables Redis progress pub/sub only when explicitly requested with Redis configured", () => {
    setEnv(PLATFORM_AGENT_PROGRESS_REDIS_PUBSUB_ENABLED_ENV_FLAG, "true");
    setEnv("PLATFORM_REDIS_URL", "redis://127.0.0.1:6379/0");
    setEnv("FOUNDRY_REDIS_URL", undefined);

    assert.deepEqual(platformAgentProgressPubSubConfig(), {
      enabled: true,
      redisRequired: true,
      envFlag: PLATFORM_AGENT_PROGRESS_REDIS_PUBSUB_ENABLED_ENV_FLAG
    });
  });
});
