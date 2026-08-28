import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  PLATFORM_PIPELINE_BUILD_SCHEDULER_ENABLED_ENV_FLAG,
  PLATFORM_PIPELINE_BUILD_SCHEDULER_INTERVAL_MS_ENV_FLAG,
  PLATFORM_PIPELINE_BUILD_SCHEDULER_LIMIT_ENV_FLAG,
  platformPipelineBuildSchedulerConfig
} from "./runtime_env.js";

const keys = [
  PLATFORM_PIPELINE_BUILD_SCHEDULER_ENABLED_ENV_FLAG,
  PLATFORM_PIPELINE_BUILD_SCHEDULER_INTERVAL_MS_ENV_FLAG,
  PLATFORM_PIPELINE_BUILD_SCHEDULER_LIMIT_ENV_FLAG
];

afterEach(() => keys.forEach((key) => delete process.env[key]));

describe("runtime Pipeline build scheduler config", () => {
  it("executes persisted build schedules by default", () => {
    assert.deepEqual(platformPipelineBuildSchedulerConfig(), {
      enabled: true,
      intervalMs: 60_000,
      limit: 20
    });
  });

  it("supports explicit maintenance disable and tuning", () => {
    process.env[PLATFORM_PIPELINE_BUILD_SCHEDULER_ENABLED_ENV_FLAG] = "false";
    process.env[PLATFORM_PIPELINE_BUILD_SCHEDULER_INTERVAL_MS_ENV_FLAG] = "15000";
    process.env[PLATFORM_PIPELINE_BUILD_SCHEDULER_LIMIT_ENV_FLAG] = "7";
    assert.deepEqual(platformPipelineBuildSchedulerConfig(), {
      enabled: false,
      intervalMs: 15_000,
      limit: 7
    });
  });
});
