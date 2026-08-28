import type { PipelineOutputRuntimeCapabilities } from "#shared/pipeline";
import type { PlatformProjectResourceRecord } from "#shared/projects";

export const PIPELINE_GEOTEMPORAL_RUNTIME_ENV =
  "PLATFORM_PIPELINE_GEOTEMPORAL_SERIES_ENABLED";
export const PIPELINE_OUTPUT_ENROLLMENTS_METADATA_KEY =
  "pipelineOutputEnrollments";

export function pipelineOutputCapabilities(
  resource: Pick<PlatformProjectResourceRecord, "metadata">,
  environment: NodeJS.ProcessEnv = process.env
): PipelineOutputRuntimeCapabilities {
  const runtimeInstalled = environment[PIPELINE_GEOTEMPORAL_RUNTIME_ENV]?.trim().toLowerCase() === "true";
  if (!runtimeInstalled) {
    return {
      geotemporalSeriesSync: {
        enabled: false,
        reason: "runtime_not_installed"
      }
    };
  }

  const enrollments = record(resource.metadata?.[PIPELINE_OUTPUT_ENROLLMENTS_METADATA_KEY]);
  if (enrollments?.geotemporalSeriesSync !== true) {
    return {
      geotemporalSeriesSync: {
        enabled: false,
        reason: "project_not_enrolled"
      }
    };
  }

  return { geotemporalSeriesSync: { enabled: true } };
}

export function requireGeotemporalSeriesEnrollment(
  capabilities: PipelineOutputRuntimeCapabilities
): void {
  if (capabilities.geotemporalSeriesSync.enabled) return;
  const reason = capabilities.geotemporalSeriesSync.reason === "runtime_not_installed"
    ? "the geotemporal runtime is not installed"
    : "the current Pipeline resource is not enrolled";
  throw new Error(`Geotemporal series sync is unavailable because ${reason}`);
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}
