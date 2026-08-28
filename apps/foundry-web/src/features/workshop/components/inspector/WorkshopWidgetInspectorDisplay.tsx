import { Button, Switch } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { ObjectType } from "../../../../shared/types";
import { workshopBackgroundSwatches } from "../../workshopConfig";
import type {
  ObjectSetVariable,
  PlacedWidget,
} from "../../workshopTypes";
import { ObjectSetVariableSelect } from "./WorkshopObjectSetVariableControls";

export function WidgetDisplaySetup({
  objectTypes,
  objectVariables,
  selectedSectionTitle,
  selectedWidgetInstance,
  widgetVariable,
  onObjectListDisplayChange,
  onWidgetVariableChange,
}: {
  objectTypes: ObjectType[];
  objectVariables: ObjectSetVariable[];
  selectedSectionTitle: string;
  selectedWidgetInstance: PlacedWidget;
  widgetVariable: ObjectSetVariable | null;
  onObjectListDisplayChange: (
    updates: Partial<
      Pick<
        PlacedWidget,
        | "objectListPropertyIds"
        | "objectListRowHeightMode"
        | "objectListRowHeight"
      >
    >,
  ) => void;
  onWidgetVariableChange: (variableId: string) => void;
}) {
  const i18n = useI18n();
  if (selectedWidgetInstance.kind === "objectList") {
    return (
      <ObjectListDisplaySetup
        selectedWidgetInstance={selectedWidgetInstance}
        onObjectListDisplayChange={onObjectListDisplayChange}
      />
    );
  }
  return (
    <>
      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.inspector.display")}</h3>
        <dl>
          <dt>{i18n.t("workshop.selectedSection")}</dt>
          <dd>{selectedSectionTitle}</dd>
          <dt>{i18n.t("workshop.dataBinding")}</dt>
          <dd>
            <ObjectSetVariableSelect
              objectTypes={objectTypes}
              objectVariables={objectVariables}
              value={widgetVariable?.id ?? ""}
              onChange={onWidgetVariableChange}
            />
          </dd>
          <dt>{i18n.t("workshop.widgetType")}</dt>
          <dd>{selectedWidgetInstance.kind}</dd>
        </dl>
      </section>
      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.inspector.formatting")}</h3>
        <span>{i18n.t("workshop.inspector.backgroundColor")}</span>
        <div className="workshop-swatches">
          {workshopBackgroundSwatches.map((color) => (
            <button
              aria-label={color}
              disabled
              key={color}
              style={{ background: color }}
              type="button"
            />
          ))}
        </div>
      </section>
    </>
  );
}

function ObjectListDisplaySetup({
  selectedWidgetInstance,
  onObjectListDisplayChange,
}: {
  selectedWidgetInstance: PlacedWidget;
  onObjectListDisplayChange: (
    updates: Partial<
      Pick<
        PlacedWidget,
        | "objectListPropertyIds"
        | "objectListRowHeightMode"
        | "objectListRowHeight"
      >
    >,
  ) => void;
}) {
  const i18n = useI18n();
  const rowHeightMode =
    selectedWidgetInstance.objectListRowHeightMode ?? "flex";
  const rowHeight = selectedWidgetInstance.objectListRowHeight ?? 1;
  const normalizedRowHeight = Math.max(1, Math.min(12, Math.round(rowHeight)));
  function updateRowHeight(value: number) {
    onObjectListDisplayChange({
      objectListRowHeight: Math.max(1, Math.min(12, Math.round(value))),
    });
  }
  return (
    <>
      <section className="workshop-config-section workshop-object-list-display">
        <h3>{i18n.t("workshop.inspector.dimensions")}</h3>
        <label>
          <span>{i18n.t("workshop.objectList.rowHeight")}</span>
          <div className="workshop-object-list-row-height-control">
            <span className="workshop-mini-segmented workshop-mini-segmented--three">
              <button
                className={rowHeightMode === "autoMax" ? "active" : ""}
                onClick={() =>
                  onObjectListDisplayChange({
                    objectListRowHeightMode: "autoMax",
                  })
                }
                type="button"
              >
                {i18n.t("workshop.objectList.autoMax")}
              </button>
              <button
                className={rowHeightMode === "absolute" ? "active" : ""}
                onClick={() =>
                  onObjectListDisplayChange({
                    objectListRowHeightMode: "absolute",
                  })
                }
                type="button"
              >
                {i18n.t("workshop.inspector.absolute")}
              </button>
              <button
                className={rowHeightMode === "flex" ? "active" : ""}
                onClick={() =>
                  onObjectListDisplayChange({ objectListRowHeightMode: "flex" })
                }
                type="button"
              >
                {i18n.t("workshop.inspector.flex")}
              </button>
            </span>
            <input
              aria-label={i18n.t("workshop.objectList.rowHeight")}
              inputMode="numeric"
              value={String(normalizedRowHeight)}
              onChange={(event) =>
                updateRowHeight(Number(event.currentTarget.value) || 1)
              }
            />
            <span className="workshop-stepper">
              <Button
                small
                minimal
                icon="chevron-up"
                aria-label={i18n.t("workshop.objectList.increaseRowHeight")}
                onClick={() => updateRowHeight(normalizedRowHeight + 1)}
              />
              <Button
                small
                minimal
                icon="chevron-down"
                aria-label={i18n.t("workshop.objectList.decreaseRowHeight")}
                onClick={() => updateRowHeight(normalizedRowHeight - 1)}
              />
            </span>
          </div>
        </label>
        <Switch
          className="workshop-inspector-switch"
          checked={false}
          disabled
          label={i18n.t("workshop.objectList.overrideSectionWidth")}
        />
      </section>
      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.inspector.formatting")}</h3>
        <span className="workshop-inspector-field-label">
          {i18n.t("workshop.inspector.backgroundColor")}
        </span>
        <div className="workshop-swatches">
          <button
            aria-label={i18n.t("workshop.inspector.transparent")}
            className="workshop-swatch-empty"
            disabled
            type="button"
          >
            /
          </button>
          {workshopBackgroundSwatches.map((color) => (
            <button
              aria-label={color}
              disabled
              key={color}
              style={{ background: color }}
              type="button"
            />
          ))}
        </div>
        <span className="workshop-inspector-field-label">
          {i18n.t("workshop.inspector.borderStyle")}
        </span>
        <div className="workshop-border-style-options">
          <button className="active" disabled type="button">
            {i18n.t("workshop.inspector.borderNone")}
          </button>
          <button disabled type="button">
            {i18n.t("workshop.inspector.borderLine")}
          </button>
          <button disabled type="button">
            {i18n.t("workshop.inspector.borderPanel")}
          </button>
        </div>
      </section>
    </>
  );
}
