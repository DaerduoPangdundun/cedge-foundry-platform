import type { LogicFunctionRunRecord } from "#shared/logic";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { LogicFunctionTelemetryExporter } from "../monitoring/platform_logic_otlp_exporter.js";
import { persistLogicRun } from "./platform_logic_runs.js";

export async function persistCompletedLogicRun(options: {
  run: LogicFunctionRunRecord;
  tenant: PlatformTenantScope;
  appRoot: string;
  storage: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  telemetryExporter?: LogicFunctionTelemetryExporter;
}): Promise<void> {
  if (options.telemetryExporter) {
    try {
      await options.telemetryExporter.exportRun(options.run, options.tenant);
    } catch {
      options.run.telemetry?.logs.push({
        timestamp: new Date().toISOString(),
        severity: "warning",
        body: "Function telemetry export failed",
        attributes: {
          "foundry.function.id": options.run.functionId,
          "foundry.function.run_id": options.run.runId,
          "foundry.telemetry.export_status": "failed"
        }
      });
    }
  }
  await persistLogicRun(options.appRoot, options.run, options.storage, options.persistence, options.tenant);
}
