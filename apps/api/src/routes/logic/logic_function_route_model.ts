import type {
  LogicFunctionRuntimeConfiguration,
  LogicFunctionRuntimeConfigurationUpdateRequest
} from "#shared/logic";
import { LogicServiceError } from "../../platform/logic/models/platform_logic_errors.js";
import { isMainBranch } from "../../platform/logic/functions/platform_logic_function_branching.js";

export interface RouteLogicBranchContext {
  branchName?: string;
  versionTarget?: string;
}

export function routeLogicBranchContext(url: URL): RouteLogicBranchContext {
  const rawBranchName = url.searchParams.get("branchName")?.trim();
  const rawVersionTarget = url.searchParams.get("versionTarget")?.trim();
  if (rawBranchName && (rawBranchName.length > 128 || rawBranchName.includes(".."))) {
    throw new LogicServiceError("invalid Function branchName query parameter", 400);
  }
  return {
    ...(rawBranchName && !isMainBranch(rawBranchName) ? { branchName: rawBranchName } : {}),
    ...(rawVersionTarget ? { versionTarget: rawVersionTarget } : {})
  };
}

export function routeLogicRuntimeConfiguration(
  body: LogicFunctionRuntimeConfigurationUpdateRequest
): LogicFunctionRuntimeConfiguration {
  if (body.inheritFromPreviousStable === true) {
    throw new LogicServiceError(
      "Function configuration inheritance is resolved during publication from a persisted prior version",
      409
    );
  }
  const configuration: LogicFunctionRuntimeConfiguration = {
    ...optionalIntegerConfig(body.timeoutMs, "timeoutMs"),
    ...optionalIntegerConfig(body.memoryMb, "memoryMb"),
    ...optionalIntegerConfig(body.concurrency, "concurrency"),
    ...optionalIntegerConfig(body.retryCount, "retryCount"),
    ...optionalSnapshotMode(body.snapshotMode),
    source: "version_override"
  };
  if (
    configuration.timeoutMs === undefined
    && configuration.memoryMb === undefined
    && configuration.concurrency === undefined
    && configuration.retryCount === undefined
    && configuration.snapshotMode === undefined
  ) {
    throw new LogicServiceError(
      "logic function runtime configuration requires at least one override",
      400
    );
  }
  return configuration;
}

function optionalIntegerConfig(
  value: unknown,
  field: keyof LogicFunctionRuntimeConfiguration
): Partial<LogicFunctionRuntimeConfiguration> {
  if (value === undefined || value === null || value === "") return {};
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    throw new LogicServiceError(
      `logic function runtime configuration ${String(field)} must be an integer`,
      400
    );
  }
  return { [field]: parsed } as Partial<LogicFunctionRuntimeConfiguration>;
}

function optionalSnapshotMode(
  value: unknown
): Pick<LogicFunctionRuntimeConfiguration, "snapshotMode"> | Record<string, never> {
  if (value === undefined || value === null || value === "") return {};
  if (value !== "default" && value !== "disabled" && value !== "enabled") {
    throw new LogicServiceError(
      "logic function snapshotMode must be default, disabled, or enabled",
      400
    );
  }
  return { snapshotMode: value };
}
