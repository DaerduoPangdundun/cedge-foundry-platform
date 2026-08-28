import { Button, Icon, Tag } from "@blueprintjs/core";
import type { CSSProperties } from "react";
import type { I18nApi } from "../../../i18n";
import type { PipelineOutputRuntimeCapabilities } from "#shared/pipeline";
import {
  effectivePipelineOutputTypeCapabilities,
  type PipelineOutputTypeCapabilityId
} from "../outputs/pipelineOutputTypeCapabilities";

const OUTPUT_TYPE_ICONS: Record<PipelineOutputTypeCapabilityId, "panel-table" | "media" | "cube" | "link" | "timeline-events" | "globe"> = {
  dataset: "panel-table",
  mediaSet: "media",
  objectType: "cube",
  linkType: "link",
  timeSeriesSync: "timeline-events",
  geotemporalSeriesSync: "globe",
  virtualTable: "panel-table"
};

export function PipelineModelPickerOverlay({
  i18n,
  onClose,
  onStart
}: {
  i18n: I18nApi;
  onClose: () => void;
  onStart: () => void;
}) {
  return (
    <div className="pipeline-model-tool-picker pipeline-canvas-floating-ui" role="dialog" aria-label={i18n.t("pipeline.modelPicker.selectModel")}>
      <strong>{i18n.t("pipeline.modelPicker.selectModel")}</strong>
      <div className="pipeline-model-tool-picker-row">
        <button className="pipeline-model-tool-picker-select" type="button">
          <Icon icon="cube" />
          <span>{i18n.t("pipeline.modelInference.defaultModelName")}</span>
          <Icon icon="caret-down" />
        </button>
        <Button intent="primary" onClick={onStart} small>{i18n.t("pipeline.modelPicker.start")}</Button>
        <Button aria-label={i18n.t("pipeline.modelPicker.close")} icon="cross" onClick={onClose} minimal small />
      </div>
      <div className="pipeline-model-tool-picker-import">
        <span>{i18n.t("pipeline.modelPicker.missingModel")}</span>
        <button type="button">{i18n.t("pipeline.modelPicker.importModel")}</button>
      </div>
    </div>
  );
}

export function PipelineOutputTypeMenu({
  i18n,
  outputCapabilities,
  virtualTableSourceAvailable = false,
  sourceKind,
  style,
  onCreateDatasetOutput,
  onCreateMediaSetOutput,
  onCreateObjectTypeOutput,
  onCreateLinkTypeOutput,
  onCreateTimeSeriesSyncOutput,
  onCreateGeotemporalSeriesSyncOutput,
  onCreateVirtualTableOutput
}: {
  i18n: I18nApi;
  outputCapabilities?: PipelineOutputRuntimeCapabilities;
  virtualTableSourceAvailable?: boolean;
  sourceKind?: "tabular" | "unstructured";
  style: CSSProperties;
  onCreateDatasetOutput: () => void;
  onCreateMediaSetOutput: () => void;
  onCreateObjectTypeOutput: () => void;
  onCreateLinkTypeOutput: () => void;
  onCreateTimeSeriesSyncOutput: () => void;
  onCreateGeotemporalSeriesSyncOutput: () => void;
  onCreateVirtualTableOutput: () => void;
}) {
  return (
    <div
      className="pipeline-output-type-menu pipeline-canvas-floating-ui"
      role="menu"
      style={style}
    >
      {effectivePipelineOutputTypeCapabilities(outputCapabilities, sourceKind, { virtualTableSourceAvailable }).map((capability) => (
        <button
          aria-disabled={!capability.enabled}
          disabled={!capability.enabled}
          key={capability.id}
          onClick={capability.id === "dataset"
            ? onCreateDatasetOutput
            : capability.id === "mediaSet"
              ? onCreateMediaSetOutput
            : capability.id === "objectType"
              ? onCreateObjectTypeOutput
              : capability.id === "linkType"
                ? onCreateLinkTypeOutput
                : capability.id === "timeSeriesSync"
                  ? onCreateTimeSeriesSyncOutput
                : capability.id === "geotemporalSeriesSync"
                  ? onCreateGeotemporalSeriesSyncOutput
                : capability.id === "virtualTable"
                  ? onCreateVirtualTableOutput
              : undefined}
          role="menuitem"
          title={!capability.enabled ? i18n.t("pipeline.outputType.unavailable") : undefined}
          type="button"
        >
          <Icon icon={OUTPUT_TYPE_ICONS[capability.id]} />
          <span>{i18n.t(capability.labelKey as never)}</span>
          {!capability.enabled ? <Tag minimal>{i18n.t("pipeline.outputType.unavailable")}</Tag> : null}
        </button>
      ))}
    </div>
  );
}

export function PipelineZoomTools({
  i18n,
  zoom,
  onFit,
  onZoomIn,
  onZoomOut
}: {
  i18n: I18nApi;
  zoom: number;
  onFit: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
}) {
  return (
    <div className="pipeline-zoom-tools">
      <Button aria-label={i18n.t("pipeline.zoomIn")} icon="zoom-in" onClick={onZoomIn} small title={i18n.t("pipeline.zoomIn")} />
      <Button aria-label={i18n.t("pipeline.zoomOut")} icon="zoom-out" onClick={onZoomOut} small title={i18n.t("pipeline.zoomOut")} />
      <Button aria-label={i18n.t("pipeline.zoomToFit")} icon="zoom-to-fit" onClick={onFit} small title={i18n.t("pipeline.zoomToFit")} />
      <Tag minimal className="pipeline-zoom-readout">{Math.round(zoom * 100)}%</Tag>
    </div>
  );
}
