// @ts-nocheck -- restored legacy Workshop UI baseline; migrate to canonical contracts before activation.
import { Button, NumericInput, Switch } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import { workshopBackgroundSwatches } from "../../workshopConfig";
import type { CanvasSection, LayoutDirection } from "../../workshopTypes";
import {
  WORKSHOP_SECTION_ABSOLUTE_WIDTH_MAX,
  WORKSHOP_SECTION_ABSOLUTE_WIDTH_MIN,
  WORKSHOP_SECTION_FLEX_WIDTH_MAX,
  WORKSHOP_SECTION_FLEX_WIDTH_MIN
} from "../../model/workshopSectionLayout";

export function WorkshopSectionInspector({
  hideDividers,
  layoutDirection,
  sectionHeader,
  sectionFormat,
  selectedSectionTitle,
  onLayoutDirectionChange,
  onSectionFormatChange,
  onSectionHeaderChange,
  onSectionTitleChange,
  onToggleHideDividers
}: {
  hideDividers: boolean;
  layoutDirection: LayoutDirection;
  sectionHeader: boolean;
  sectionFormat: Pick<CanvasSection, "headerFormat" | "backgroundColor" | "borderStyle" | "widthMode" | "widthValue" | "titleAlignment" | "titleBold">;
  selectedSectionTitle: string;
  onLayoutDirectionChange: (layoutDirection: LayoutDirection) => void;
  onSectionFormatChange: (updates: Partial<Pick<CanvasSection, "headerFormat" | "backgroundColor" | "borderStyle" | "widthMode" | "widthValue" | "titleAlignment" | "titleBold">>) => void;
  onSectionHeaderChange: (sectionHeader: boolean) => void;
  onSectionTitleChange: (title: string) => void;
  onToggleHideDividers: () => void;
}) {
  const i18n = useI18n();
  const sectionWidthMode = sectionFormat.widthMode ?? "absolute";
  const sectionWidthValue = sectionFormat.widthValue ?? (sectionWidthMode === "absolute" ? 320 : 1);
  const sectionWidthMin = sectionWidthMode === "absolute"
    ? WORKSHOP_SECTION_ABSOLUTE_WIDTH_MIN
    : WORKSHOP_SECTION_FLEX_WIDTH_MIN;
  const sectionWidthMax = sectionWidthMode === "absolute"
    ? WORKSHOP_SECTION_ABSOLUTE_WIDTH_MAX
    : WORKSHOP_SECTION_FLEX_WIDTH_MAX;

  return (
    <>
      <header className="workshop-inspector-titlebar">
        <h2>{i18n.t("workshop.inspector.section")}</h2>
        <span>{i18n.t("workshop.inspector.emptySection")}</span>
      </header>

      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.inspector.dimensions")}</h3>
        <div className="workshop-dimension-field">
          <span>{i18n.t("workshop.inspector.columnWidth")}</span>
          <div className="workshop-inline-control workshop-inline-control--section-width">
            <span className="workshop-mini-segmented">
              <button
                aria-pressed={sectionWidthMode === "absolute"}
                className={sectionWidthMode === "absolute" ? "active" : ""}
                onClick={() => onSectionFormatChange({ widthMode: "absolute", widthValue: 320 })}
                type="button"
              >
                {i18n.t("workshop.inspector.absolute")}
              </button>
              <button
                aria-pressed={sectionWidthMode === "flex"}
                className={sectionWidthMode === "flex" ? "active" : ""}
                onClick={() => onSectionFormatChange({ widthMode: "flex", widthValue: 1 })}
                type="button"
              >
                {i18n.t("workshop.inspector.flex")}
              </button>
            </span>
            <NumericInput
              allowNumericCharactersOnly
              buttonPosition="right"
              fill
              majorStepSize={sectionWidthMode === "absolute" ? 100 : 2}
              max={sectionWidthMax}
              min={sectionWidthMin}
              minorStepSize={null}
              onValueChange={(value) => {
                if (!Number.isFinite(value)) return;
                onSectionFormatChange({
                  widthMode: sectionWidthMode,
                  widthValue: Math.min(sectionWidthMax, Math.max(sectionWidthMin, Math.round(value)))
                });
              }}
              stepSize={sectionWidthMode === "absolute" ? 20 : 1}
              value={sectionWidthValue}
            />
            <span>{sectionWidthMode === "absolute" ? i18n.t("workshop.inspector.unitPx") : "fr"}</span>
          </div>
        </div>
        <Switch className="workshop-inspector-switch" checked={false} disabled label={i18n.t("workshop.inspector.resizable")} />
      </section>

      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.inspector.section")}</h3>
        <Switch
          className="workshop-inspector-switch"
          checked={sectionHeader}
          label={i18n.t("workshop.inspector.sectionHeader")}
          onChange={(event) => onSectionHeaderChange(event.currentTarget.checked)}
        />
        <label>
          <span>{i18n.t("workshop.inspector.style")}</span>
          <div className="workshop-control-row">
            <select disabled value="subheader">
              <option value="subheader">{i18n.t("workshop.inspector.subheader")}</option>
            </select>
            <Button
              active={(sectionFormat.titleAlignment ?? "left") === "left"}
              small
              icon="align-left"
              aria-label={i18n.t("workshop.inspector.alignLeft")}
              onClick={() => onSectionFormatChange({ titleAlignment: "left" })}
            />
            <Button
              active={sectionFormat.titleAlignment === "center"}
              small
              icon="vertical-distribution"
              aria-label={i18n.t("workshop.inspector.alignCenter")}
              onClick={() => onSectionFormatChange({ titleAlignment: "center" })}
            />
          </div>
        </label>
        <label>
          <span className="workshop-label-row">
            <span>{i18n.t("workshop.inspector.title")}</span>
            <button disabled type="button">{i18n.t("workshop.inspector.useVariable")}</button>
          </span>
          <div className="workshop-control-row">
            <input value={selectedSectionTitle} onChange={(event) => onSectionTitleChange(event.currentTarget.value)} />
            <Button
              active={sectionFormat.titleBold === true}
              small
              icon="bold"
              aria-label={i18n.t("workshop.inspector.boldTitle")}
              onClick={() => onSectionFormatChange({ titleBold: sectionFormat.titleBold !== true })}
            />
          </div>
        </label>
        <Switch
          className="workshop-inspector-switch"
          checked={false}
          disabled
          label={i18n.t("workshop.inspector.description")}
        />
        <label>
          <span>{i18n.t("workshop.inspector.icon")}</span>
          <select disabled value="">
            <option value="">{i18n.t("workshop.inspector.selectIcon")}</option>
          </select>
        </label>
        <Switch
          className="workshop-inspector-switch"
          checked={false}
          disabled
          label={i18n.t("workshop.inspector.customColor")}
        />
        <Switch
          className="workshop-inspector-switch"
          checked={false}
          disabled
          label={i18n.t("workshop.inspector.customHeight")}
        />
        <Switch
          className="workshop-inspector-switch"
          checked={false}
          disabled
          label={i18n.t("workshop.inspector.alignWithSectionPadding")}
        />
        <label>
          <span className="workshop-label-row">
            <span>{i18n.t("workshop.inspector.textContentMaxWidth")}</span>
            <button disabled type="button">
              {i18n.t("workshop.inspector.usePx")}
            </button>
          </span>
          <div className="workshop-inline-control workshop-inline-control--compact">
            <input disabled value="60" readOnly />
            <span className="workshop-stepper">
              <Button disabled small minimal icon="chevron-up" aria-label={i18n.t("workshop.inspector.increaseMaxWidth")} />
              <Button disabled small minimal icon="chevron-down" aria-label={i18n.t("workshop.inspector.decreaseMaxWidth")} />
            </span>
          </div>
        </label>
        <Switch
          className="workshop-inspector-switch"
          checked={false}
          disabled
          label={i18n.t("workshop.inspector.conditionalVisibility")}
        />
        <Switch
          className="workshop-inspector-switch"
          checked={false}
          disabled
          label={i18n.t("workshop.inspector.collapsible")}
        />
        <Switch
          className="workshop-inspector-switch"
          checked={false}
          disabled
          label={i18n.t("workshop.inspector.enableTabs")}
        />
        <Switch className="workshop-inspector-switch" checked={hideDividers} label={i18n.t("workshop.hideSectionDividers")} onChange={onToggleHideDividers} />
        <div className="workshop-section-layout-row">
          <div className="workshop-segmented workshop-segmented--layout" role="group" aria-label={i18n.t("workshop.layoutDirection")}>
            <button className={layoutDirection === "columns" ? "active" : ""} onClick={() => onLayoutDirectionChange("columns")} type="button">
              {i18n.t("workshop.columns")}
            </button>
            <button className={layoutDirection === "rows" ? "active" : ""} onClick={() => onLayoutDirectionChange("rows")} type="button">
              {i18n.t("workshop.rows")}
            </button>
            <button className={layoutDirection === "f_pattern" ? "active" : ""} onClick={() => onLayoutDirectionChange("f_pattern")} type="button">
              {i18n.t("workshop.fPattern")}
            </button>
          </div>
        </div>
      </section>

      <section className="workshop-config-section">
        <h3>{i18n.t("workshop.inspector.formatting")}</h3>
        <span className="workshop-inspector-field-label">{i18n.t("workshop.inspector.headerFormat")}</span>
        <div className="workshop-header-format-options">
          {([
            ["block", "workshop.inspector.headerFormatBlock"],
            ["contained", "workshop.inspector.headerFormatContained"],
            ["floating", "workshop.inspector.headerFormatFloating"]
          ] as const).map(([format, label]) => (
            <button
              aria-label={i18n.t(label)}
              className={(sectionFormat.headerFormat ?? "block") === format ? "active" : ""}
              key={format}
              onClick={() => onSectionFormatChange({ headerFormat: format })}
              type="button"
            >
              <strong>{i18n.t(label)}</strong>
              <span />
            </button>
          ))}
        </div>
        <span className="workshop-inspector-field-label">{i18n.t("workshop.inspector.backgroundColor")}</span>
        <div className="workshop-swatches">
          <button
            aria-label={i18n.t("workshop.inspector.transparent")}
            className={`workshop-swatch-empty${sectionFormat.backgroundColor === "transparent" ? " active" : ""}`}
            onClick={() => onSectionFormatChange({ backgroundColor: "transparent" })}
            type="button"
          >/</button>
          {workshopBackgroundSwatches.map((color) => (
            <button
              aria-label={color}
              className={(sectionFormat.backgroundColor ?? "#ffffff") === color ? "active" : ""}
              key={color}
              onClick={() => onSectionFormatChange({ backgroundColor: color })}
              style={{ background: color }}
              type="button"
            />
          ))}
        </div>
        <span className="workshop-inspector-field-label">{i18n.t("workshop.inspector.borderStyle")}</span>
        <div className="workshop-border-style-options">
          <button className={sectionFormat.borderStyle === "borderless" ? "active" : ""} onClick={() => onSectionFormatChange({ borderStyle: "borderless" })} type="button">{i18n.t("workshop.inspector.borderNone")}</button>
          <button className={(sectionFormat.borderStyle ?? "bordered") === "bordered" ? "active" : ""} onClick={() => onSectionFormatChange({ borderStyle: "bordered" })} type="button">{i18n.t("workshop.inspector.borderLine")}</button>
          <button className={sectionFormat.borderStyle === "outer_shadow" ? "active" : ""} onClick={() => onSectionFormatChange({ borderStyle: "outer_shadow" })} type="button">{i18n.t("workshop.inspector.borderPanel")}</button>
        </div>
      </section>
    </>
  );
}
