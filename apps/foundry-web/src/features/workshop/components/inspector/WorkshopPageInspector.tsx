// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { Button, Switch } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import { workshopBackgroundSwatches } from "../../workshopConfig";
import type { LayoutDirection } from "../../workshopTypes";

export function WorkshopPageInspector({
  appTitle,
  hideDividers,
  layoutDirection,
  onAppTitleChange,
  onLayoutDirectionChange,
  onToggleHideDividers
}: {
  appTitle: string;
  hideDividers: boolean;
  layoutDirection: LayoutDirection;
  onAppTitleChange: (title: string) => void;
  onLayoutDirectionChange: (layoutDirection: LayoutDirection) => void;
  onToggleHideDividers: () => void;
}) {
  const i18n = useI18n();

  return (
    <>
      <header className="workshop-inspector-titlebar">
        <h2>{i18n.t("workshop.page")}</h2>
        <span>{i18n.t("workshop.page")}</span>
      </header>

      <section className="workshop-config-section">
        <label>
          <span className="workshop-inspector-field-label">{i18n.t("workshop.pageName")}</span>
          <input value={appTitle} onChange={(event) => onAppTitleChange(event.currentTarget.value)} />
        </label>
        <label>
          <span className="workshop-inspector-field-label">{i18n.t("workshop.pageId")}</span>
          <input value="page" readOnly />
        </label>
        <div className="workshop-default-page">
          <Switch
            className="workshop-inspector-switch"
            checked
            disabled
            label={i18n.t("workshop.currentDefaultPage")}
          />
        </div>
      </section>

      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.formatting")}</h3>
        <span className="workshop-inspector-field-label">{i18n.t("workshop.backgroundColor")}</span>
        <div className="workshop-swatches">
          <button aria-label={i18n.t("workshop.inspector.transparent")} className="workshop-swatch-empty" disabled type="button">/</button>
          {workshopBackgroundSwatches.map((color, index) => (
            <button aria-label={color} className={index === 0 ? "active" : ""} disabled key={color} style={{ background: color }} type="button" />
          ))}
        </div>
      </section>

      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.layout")}</h3>
        <span className="workshop-inspector-field-label">{i18n.t("workshop.paddingControls")}</span>
        <select disabled value="none">
          <option value="none">{i18n.t("workshop.noPadding")}</option>
        </select>
        <Switch
          className="workshop-inspector-switch"
          checked={hideDividers}
          label={i18n.t("workshop.hideSectionDividers")}
          onChange={onToggleHideDividers}
        />
        <div className="workshop-segmented workshop-segmented--layout" role="group" aria-label={i18n.t("workshop.layoutDirection")}>
          <Button className={layoutDirection === "columns" ? "active" : ""} onClick={() => onLayoutDirectionChange("columns")}>
            {i18n.t("workshop.columns")}
          </Button>
          <Button className={layoutDirection === "rows" ? "active" : ""} onClick={() => onLayoutDirectionChange("rows")}>
            {i18n.t("workshop.rows")}
          </Button>
          <Button className={layoutDirection === "f_pattern" ? "active" : ""} onClick={() => onLayoutDirectionChange("f_pattern")}>
            {i18n.t("workshop.fPattern")}
          </Button>
        </div>
      </section>
    </>
  );
}
