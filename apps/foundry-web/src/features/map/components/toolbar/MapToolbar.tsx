import { Button, Menu, MenuItem, NumericInput, Popover, Tag } from "@blueprintjs/core";
import { useState } from "react";
import { useI18n } from "../../../../i18n/context";
import type { MessageKey } from "../../../../i18n";
import type { MapDrawingShape, MapToolMode } from "../../model/tools/mapTools";
import type {
  MapAnnotationOperationError,
  MapAnnotationShape
} from "../../model/annotations/mapAnnotations";
import type { MapDistanceUnits } from "../../model/settings/mapUserSettings";
import type {
  MapCaptureResult,
  MapCaptureTarget
} from "../../model/capture/mapCapture";
import type { MapAnnotationEditMode } from "../../runtime/hooks/useMapAnnotationEditRuntime";
import type { ReactNode } from "react";

export type MapToolbarProps = {
  activeTool: MapToolMode;
  annotationShape: MapAnnotationShape;
  drawingShape: MapDrawingShape;
  canSearchAround: boolean;
  canSelectCurrentType: boolean;
  captureMode?: "all" | "clipboard" | "none";
  hasArtifacts: boolean;
  hasSelection: boolean;
  mapReady: boolean;
  measurementLabel: string | null;
  onCapture: (target: MapCaptureTarget) => Promise<MapCaptureResult>;
  onAnnotationShapeChange: (shape: MapAnnotationShape) => void;
  onClear: () => void;
  onDrawShapeChange: (shape: MapDrawingShape) => void;
  onSearchAround: () => void;
  onSelectAll: () => void;
  onSelectCurrentType: () => void;
  onInvertSelection: () => void;
  onSelectIntersecting: () => void;
  onSelectWithDrawingShape: (shape: MapDrawingShape) => void;
  onToolChange: (tool: MapToolMode) => void;
  shapeOperations: {
    active: boolean;
    actions?: ReactNode;
    editing: {
      beginReplace: () => void;
      buffer: (distance: number) => void;
      error: MapAnnotationOperationError | null;
      mode: MapAnnotationEditMode;
      setMode: (mode: MapAnnotationEditMode) => void;
      units: MapDistanceUnits;
    };
    onDelete: () => void;
    onSearchWithin: () => void;
    onSelectIntersecting: () => void;
    selectionError: string | null;
    selectionLoading: boolean;
  };
};

const operationMessageKeys: Record<MapAnnotationOperationError, MessageKey> = {
  "invalid-coordinate": "map.annotationOperation.invalid-coordinate",
  "invalid-distance": "map.annotationOperation.invalid-distance",
  "unsupported-shape": "map.annotationOperation.unsupported-shape",
  "empty-result": "map.annotationOperation.empty-result",
  "complex-result": "map.annotationOperation.complex-result"
};
const captureMessageKeys: Record<MapCaptureResult, MessageKey> = {
  copied: "map.export.copied",
  downloaded: "map.export.downloaded",
  "clipboard-unsupported": "map.export.clipboardUnsupported",
  "capture-failed": "map.export.captureFailed",
  "export-failed": "map.export.failed"
};

export function MapToolbar({
  activeTool,
  annotationShape,
  drawingShape,
  canSearchAround,
  canSelectCurrentType,
  captureMode = "all",
  hasArtifacts,
  hasSelection,
  mapReady,
  measurementLabel,
  onCapture,
  onAnnotationShapeChange,
  onClear,
  onDrawShapeChange,
  onSearchAround,
  onSelectAll,
  onSelectCurrentType,
  onInvertSelection,
  onSelectIntersecting,
  onSelectWithDrawingShape,
  onToolChange,
  shapeOperations
}: MapToolbarProps) {
  const i18n = useI18n();
  const [shapeBufferDistance, setShapeBufferDistance] = useState(1);
  const [captureResult, setCaptureResult] = useState<MapCaptureResult | null>(null);
  const shapeUnits = shapeOperations.editing.units === "metric"
    ? "km"
    : shapeOperations.editing.units === "imperial" ? "mi" : "nmi";
  return (
    <div className="map-application__toolbar" role="toolbar" aria-label={i18n.t("section.map.label")}>
      <Popover
        content={(
          <Menu>
            <MenuItem
              disabled={!mapReady}
              icon="select"
              label="Ctrl+A"
              onClick={onSelectAll}
              text={i18n.t("map.selectAll")}
            />
            <MenuItem
              disabled={!canSelectCurrentType}
              icon="multi-select"
              onClick={onSelectCurrentType}
              text={i18n.t("map.selectAllCurrentType")}
            />
            <MenuItem
              disabled={!mapReady}
              icon="swap-horizontal"
              label="Ctrl+I"
              onClick={onInvertSelection}
              text={i18n.t("map.invertSelection")}
            />
            <MenuItem
              disabled={!hasSelection}
              icon="intersection"
              onClick={onSelectIntersecting}
              text={i18n.t("map.selectIntersecting")}
            />
            <MenuItem
              disabled={hasSelection}
              icon="draw"
              text={i18n.t("map.drawToSelect")}
            >
              <MenuItem
                icon="map-marker"
                onClick={() => onSelectWithDrawingShape("point")}
                text={i18n.t("map.drawPoint")}
              />
              <MenuItem
                icon="minus"
                onClick={() => onSelectWithDrawingShape("line")}
                text={i18n.t("map.drawLine")}
              />
              <MenuItem
                icon="polygon-filter"
                onClick={() => onSelectWithDrawingShape("polygon")}
                text={i18n.t("map.drawPolygon")}
              />
              <MenuItem
                icon="square"
                onClick={() => onSelectWithDrawingShape("rectangle")}
                text={i18n.t("map.drawRectangle")}
              />
              <MenuItem
                icon="circle"
                onClick={() => onSelectWithDrawingShape("circle")}
                text={i18n.t("map.drawCircle")}
              />
            </MenuItem>
          </Menu>
        )}
        disabled={!mapReady}
        placement="bottom-start"
      >
        <Button
          active={activeTool === "select"}
          disabled={!mapReady}
          icon="selection"
          minimal
          onClick={() => onToolChange("select")}
          rightIcon="caret-down"
          small
          text={i18n.t("map.select")}
        />
      </Popover>
      {shapeOperations.active ? (
        <>
          {shapeOperations.editing.mode === "none" ? (
            <Popover
              content={(
                <Menu>
                  <MenuItem
                    icon="edit"
                    onClick={() => shapeOperations.editing.setMode("vertices")}
                    text={i18n.t("map.editVertices")}
                  />
                  <MenuItem
                    icon="move"
                    onClick={() => shapeOperations.editing.setMode("translate")}
                    text={i18n.t("map.moveShape")}
                  />
                  <MenuItem
                    icon="refresh"
                    onClick={shapeOperations.editing.beginReplace}
                    text={i18n.t("map.replaceGeometry")}
                  />
                  <div style={{ display: "grid", gap: 6, gridTemplateColumns: "1fr auto auto", padding: 8 }}>
                    <NumericInput
                      onValueChange={setShapeBufferDistance}
                      value={shapeBufferDistance}
                    />
                    <span>{shapeUnits}</span>
                    <Button
                      disabled={!Number.isFinite(shapeBufferDistance) || shapeBufferDistance === 0}
                      onClick={() => shapeOperations.editing.buffer(shapeBufferDistance)}
                      small
                      text={i18n.t("map.applyBuffer")}
                    />
                  </div>
                  {shapeOperations.editing.error ? (
                    <small style={{ display: "block", maxWidth: 260, padding: "0 8px 8px" }}>
                      {i18n.t(operationMessageKeys[shapeOperations.editing.error])}
                    </small>
                  ) : null}
                </Menu>
              )}
              placement="bottom-start"
            >
              <Button
                icon="edit"
                minimal
                rightIcon="caret-down"
                small
                text={i18n.t("map.modifyShape")}
              />
            </Popover>
          ) : (
            <Button
              active
              icon="tick"
              minimal
              onClick={() => shapeOperations.editing.setMode("none")}
              small
              text={i18n.t("common.done")}
            />
          )}
          <Button
            disabled={shapeOperations.selectionLoading}
            icon="intersection"
            loading={shapeOperations.selectionLoading}
            minimal
            onClick={shapeOperations.onSelectIntersecting}
            small
            text={i18n.t("map.selectIntersecting")}
          />
          {shapeOperations.selectionError ? (
            <Tag
              icon="warning-sign"
              intent="danger"
              minimal
              title={shapeOperations.selectionError}
            >
              {i18n.t("map.spatialSearchFailed")}
            </Tag>
          ) : null}
          <Button
            icon="search-around"
            minimal
            onClick={shapeOperations.onSearchWithin}
            small
            text={i18n.t("map.searchWithinShape")}
          />
          {shapeOperations.actions}
          <Button
            icon="trash"
            minimal
            onClick={shapeOperations.onDelete}
            small
            text={i18n.t("map.deleteShape")}
          />
        </>
      ) : null}
      <Button
        disabled={!canSearchAround}
        icon="graph"
        minimal
        onClick={onSearchAround}
        small
        text={i18n.t("map.searchAround")}
      />
      <Popover
        content={(
          <Menu>
            <MenuItem
              active={drawingShape === "point"}
              icon="map-marker"
              onClick={() => onDrawShapeChange("point")}
              text={i18n.t("map.drawPoint")}
            />
            <MenuItem
              active={drawingShape === "line"}
              icon="minus"
              onClick={() => onDrawShapeChange("line")}
              text={i18n.t("map.drawLine")}
            />
            <MenuItem
              active={drawingShape === "polygon"}
              icon="polygon-filter"
              onClick={() => onDrawShapeChange("polygon")}
              text={i18n.t("map.drawPolygon")}
            />
            <MenuItem
              active={drawingShape === "rectangle"}
              icon="square"
              onClick={() => onDrawShapeChange("rectangle")}
              text={i18n.t("map.drawRectangle")}
            />
            <MenuItem
              active={drawingShape === "circle"}
              icon="circle"
              onClick={() => onDrawShapeChange("circle")}
              text={i18n.t("map.drawCircle")}
            />
          </Menu>
        )}
        disabled={!mapReady}
        placement="bottom-start"
      >
        <Button
          active={activeTool === "draw"}
          disabled={!mapReady}
          icon="polygon-filter"
          minimal
          rightIcon="caret-down"
          small
          text={i18n.t("map.draw")}
        />
      </Popover>
      {captureMode !== "none" ? <Popover
        content={(
          <Menu>
            <MenuItem
              icon="clipboard"
              onClick={() => void onCapture("clipboard").then(setCaptureResult)}
              text={i18n.t("map.exportClipboard")}
            />
            {captureMode === "all" ? <MenuItem
              icon="download"
              onClick={() => void onCapture("file").then(setCaptureResult)}
              text={i18n.t("map.exportFile")}
            /> : null}
          </Menu>
        )}
        disabled={!mapReady}
        placement="bottom-start"
      >
        <Button
          disabled={!mapReady}
          icon="camera"
          minimal
          rightIcon="caret-down"
          small
          text={i18n.t("map.capture")}
        />
      </Popover> : null}
      {captureResult ? <Tag minimal>{i18n.t(captureMessageKeys[captureResult])}</Tag> : null}
      <Button
        active={activeTool === "measure"}
        disabled={!mapReady}
        icon="arrows-horizontal"
        minimal
        onClick={() => onToolChange("measure")}
        small
        text={i18n.t("map.measure")}
      />
      {measurementLabel ? <Tag minimal>{measurementLabel}</Tag> : null}
      <Popover
        content={(
          <Menu>
            <MenuItem
              active={annotationShape === "text"}
              icon="font"
              onClick={() => onAnnotationShapeChange("text")}
              text={i18n.t("map.annotationText")}
            />
            <MenuItem
              active={annotationShape === "line"}
              icon="minus"
              onClick={() => onAnnotationShapeChange("line")}
              text={i18n.t("map.annotationLine")}
            />
            <MenuItem
              active={annotationShape === "polygon"}
              icon="polygon-filter"
              onClick={() => onAnnotationShapeChange("polygon")}
              text={i18n.t("map.annotationPolygon")}
            />
            <MenuItem
              active={annotationShape === "rectangle"}
              icon="square"
              onClick={() => onAnnotationShapeChange("rectangle")}
              text={i18n.t("map.annotationRectangle")}
            />
            <MenuItem
              active={annotationShape === "circle"}
              icon="circle"
              onClick={() => onAnnotationShapeChange("circle")}
              text={i18n.t("map.annotationCircle")}
            />
          </Menu>
        )}
        disabled={!mapReady}
        placement="bottom-start"
      >
        <Button
          active={activeTool === "annotate"}
          disabled={!mapReady}
          icon="annotation"
          minimal
          rightIcon="caret-down"
          small
          text={i18n.t("map.annotate")}
        />
      </Popover>
      <Button
        disabled={!hasArtifacts && !hasSelection}
        icon="trash"
        minimal
        onClick={onClear}
        small
        text={i18n.t("map.delete")}
      />
    </div>
  );
}
