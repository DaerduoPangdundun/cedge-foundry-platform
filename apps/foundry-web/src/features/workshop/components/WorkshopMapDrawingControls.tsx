import { Button, ButtonGroup, HTMLSelect, Icon, NumericInput } from "@blueprintjs/core";
import { useState } from "react";
import type { WorkshopMapDrawShape } from "#shared/workshop";
import { useI18n } from "../../../i18n/context";
import type { WorkshopMapDrawingRuntime } from "../runtime/useWorkshopMapDrawing";

const SHAPE_CONTROLS: Array<{
  shape: WorkshopMapDrawShape;
  icon: "map-marker" | "minus" | "polygon-filter" | "rectangle" | "circle";
  label: "workshop.map.drawShape.point"
    | "workshop.map.drawShape.line"
    | "workshop.map.drawShape.polygon"
    | "workshop.map.drawShape.rectangle"
    | "workshop.map.drawShape.circle";
}> = [
  { shape: "point", icon: "map-marker", label: "workshop.map.drawShape.point" },
  { shape: "line", icon: "minus", label: "workshop.map.drawShape.line" },
  { shape: "polygon", icon: "polygon-filter", label: "workshop.map.drawShape.polygon" },
  { shape: "rectangle", icon: "rectangle", label: "workshop.map.drawShape.rectangle" },
  { shape: "circle", icon: "circle", label: "workshop.map.drawShape.circle" }
];

export function WorkshopMapDrawingControls({
  runtime
}: {
  runtime: WorkshopMapDrawingRuntime;
}) {
  const i18n = useI18n();
  const [bufferDistance, setBufferDistance] = useState(1);
  const bufferUnit = runtime.distanceUnits === "imperial"
    ? i18n.t("workshop.map.bufferUnit.imperial")
    : runtime.distanceUnits === "nautical"
      ? i18n.t("workshop.map.bufferUnit.nautical")
      : i18n.t("workshop.map.bufferUnit.metric");
  return (
    <aside
      aria-label={i18n.t("workshop.map.drawing")}
      className="workshop-map-drawing-controls"
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <ButtonGroup minimal>
        {SHAPE_CONTROLS
          .filter((control) => runtime.allowedShapes.includes(control.shape))
          .map((control) => (
            <Button
              active={runtime.activeShape === control.shape}
              aria-label={i18n.t(control.label)}
              icon={control.icon}
              key={control.shape}
              onClick={() => runtime.begin(control.shape)}
            />
          ))}
      </ButtonGroup>
      {runtime.activeShape === "line" || runtime.activeShape === "polygon" ? (
        <Button
          disabled={runtime.draftPointCount < (runtime.activeShape === "line" ? 2 : 3)}
          icon="tick"
          minimal
          onClick={runtime.finish}
        >
          {i18n.t("workshop.map.finishShape")}
        </Button>
      ) : null}
      {runtime.activeShape ? (
        <Button icon="cross" minimal onClick={runtime.cancel} />
      ) : null}
      {runtime.shapes.length ? (
        <>
          <HTMLSelect
            aria-label={i18n.t("workshop.map.selectedShapeOutput")}
            minimal
            value={runtime.selectedShapeId ?? ""}
            onChange={(event) => runtime.select(event.currentTarget.value || null)}
          >
            <option value="">{i18n.t("common.none")}</option>
            {runtime.shapes.map((shape, index) => (
              <option key={shape.id} value={shape.id}>
                {i18n.t("workshop.map.shapeNumber", { number: index + 1 })}
              </option>
            ))}
          </HTMLSelect>
          {runtime.editingEnabled && runtime.selectedShapeId ? (
            <>
              <Button
                active={runtime.modifyMode === "points"}
                aria-label={i18n.t("workshop.map.editShapePoints")}
                icon="edit"
                minimal
                onClick={() => (
                  runtime.modifyMode === "points"
                    ? runtime.stopEditing()
                    : runtime.startEditing()
                )}
                title={i18n.t("workshop.map.editShapePoints")}
              />
              <Button
                active={runtime.modifyMode === "translate"}
                aria-label={i18n.t("workshop.map.translateShape")}
                icon="move"
                minimal
                onClick={() => (
                  runtime.modifyMode === "translate"
                    ? runtime.stopEditing()
                    : runtime.startTranslating()
                )}
                title={i18n.t("workshop.map.translateShape")}
              />
              <span className="workshop-map-shape-buffer">
                <NumericInput
                  aria-label={i18n.t("workshop.map.bufferDistance", { unit: bufferUnit })}
                  min={0}
                  minorStepSize={0.1}
                  onValueChange={(value) => setBufferDistance(value)}
                  small
                  value={bufferDistance}
                />
                <Button
                  aria-label={i18n.t("workshop.map.bufferShape")}
                  disabled={!Number.isFinite(bufferDistance) || bufferDistance === 0}
                  icon="ring"
                  minimal
                  onClick={() => runtime.bufferSelected(bufferDistance)}
                  title={i18n.t("workshop.map.bufferShape")}
                />
              </span>
              <Button
                aria-label={i18n.t("workshop.map.replaceShape")}
                icon="exchange"
                minimal
                onClick={runtime.replaceSelected}
                title={i18n.t("workshop.map.replaceShape")}
              />
            </>
          ) : null}
          {runtime.shapeSelectionEnabled && runtime.selectedShapeId ? (
            <Button
              aria-label={i18n.t("workshop.map.selectIntersectingObjects")}
              icon="multi-select"
              minimal
              onClick={runtime.selectIntersecting}
              title={i18n.t("workshop.map.selectIntersectingObjects")}
            />
          ) : null}
          {runtime.spatialSearchEnabled && runtime.selectedShapeId ? (
            <Button
              aria-label={i18n.t("workshop.map.searchWithin")}
              icon="search-around"
              minimal
              onClick={runtime.searchWithin}
              title={i18n.t("workshop.map.searchWithin")}
            />
          ) : null}
          {runtime.trackBreadcrumbFilterEnabled && runtime.selectedShapeId ? (
            <Button
              active={runtime.trackBreadcrumbFilterActive}
              aria-label={i18n.t("workshop.map.filterTrackBreadcrumbs" as Parameters<typeof i18n.t>[0])}
              icon="filter-list"
              minimal
              onClick={runtime.filterTrackBreadcrumbs}
              title={i18n.t("workshop.map.filterTrackBreadcrumbs" as Parameters<typeof i18n.t>[0])}
            />
          ) : null}
          <Button
            aria-label={i18n.t("workshop.map.clearShapes")}
            icon={<Icon icon="trash" />}
            intent="danger"
            minimal
            onClick={runtime.clear}
          />
        </>
      ) : null}
    </aside>
  );
}
