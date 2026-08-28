export type PipelineOutputTypeCapabilityId =
  | "dataset"
  | "mediaSet"
  | "objectType"
  | "linkType"
  | "timeSeriesSync"
  | "geotemporalSeriesSync"
  | "virtualTable";

export interface PipelineOutputTypeCapability {
  id: PipelineOutputTypeCapabilityId;
  enabled: boolean;
  labelKey: string;
}

/**
 * Product capability truth for the node-level output menu. Disabled entries are
 * intentionally visible so the UI does not imply that a no-op control works.
 */
export const PIPELINE_OUTPUT_TYPE_CAPABILITIES: readonly PipelineOutputTypeCapability[] = [
  { id: "dataset", enabled: true, labelKey: "pipeline.outputType.newDataset" },
  { id: "mediaSet", enabled: true, labelKey: "pipeline.outputType.newMediaSet" },
  { id: "objectType", enabled: true, labelKey: "pipeline.outputType.newObjectType" },
  { id: "linkType", enabled: true, labelKey: "pipeline.outputType.newLinkType" },
  { id: "timeSeriesSync", enabled: true, labelKey: "pipeline.outputType.newTimeSeriesSync" },
  { id: "geotemporalSeriesSync", enabled: true, labelKey: "pipeline.outputType.newGeotemporalSeriesSync" },
  { id: "virtualTable", enabled: true, labelKey: "pipeline.outputType.newVirtualTable" }
];

export function effectivePipelineOutputTypeCapabilities(
  runtimeCapabilities?: PipelineOutputRuntimeCapabilities,
  sourceKind?: "tabular" | "unstructured",
  options: { virtualTableSourceAvailable?: boolean } = {}
): readonly PipelineOutputTypeCapability[] {
  return PIPELINE_OUTPUT_TYPE_CAPABILITIES.map((capability) => {
    const sourceCompatible = !sourceKind
      || (capability.id === "mediaSet" ? sourceKind === "unstructured" : sourceKind === "tabular");
    const runtimeEnabled = capability.id === "geotemporalSeriesSync"
      ? runtimeCapabilities?.geotemporalSeriesSync.enabled === true
      : capability.id === "virtualTable"
        ? options.virtualTableSourceAvailable === true
        : true;
    return { ...capability, enabled: capability.enabled && sourceCompatible && runtimeEnabled };
  });
}
import type { PipelineOutputRuntimeCapabilities } from "#shared/pipeline";
