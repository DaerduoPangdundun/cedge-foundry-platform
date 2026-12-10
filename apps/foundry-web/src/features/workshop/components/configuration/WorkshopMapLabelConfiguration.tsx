import type {
  WorkshopMapPointLabelRow,
  WorkshopMapPointLabelStyle,
  WorkshopMapStyleValueSource,
  WorkshopVariable
} from "#shared/workshop";
import {
  Button,
  Card,
  FormGroup,
  HTMLSelect,
  InputGroup,
  NumericInput,
  Switch
} from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { ObjectType } from "../../../../shared/types";
import type { MapFunctionStyleCandidate } from "../../../map/model/functions/mapFunctionStyle";
import type { MapRelatedLink } from "../../../map/model/data/mapData";
import { WorkshopMapValueSourceEditor } from "./WorkshopMapValueSourceEditor";
import {
  WorkshopMapLinkedObjectCountEditor,
  workshopLinkedObjectCountRow
} from "./WorkshopMapLinkedObjectCountEditor";

export function WorkshopMapLabelConfiguration({
  label,
  objectType,
  relatedLinks = [],
  mode = "label",
  variables,
  functionCandidates,
  onChange
}: {
  label: WorkshopMapPointLabelStyle;
  objectType?: ObjectType;
  relatedLinks?: readonly MapRelatedLink[];
  mode?: "label" | "tooltip";
  variables: readonly WorkshopVariable[];
  functionCandidates: readonly MapFunctionStyleCandidate[];
  onChange: (label: WorkshopMapPointLabelStyle) => void;
}) {
  const i18n = useI18n();
  const isTooltip = mode === "tooltip";
  return <Card compact>
    {!isTooltip ? <FormGroup label={i18n.t("workshop.map.labelConfig.visibility")}>
      <HTMLSelect
        fill
        value={label.visibility}
        onChange={(event) => onChange({
          ...label,
          visibility: event.currentTarget.value as WorkshopMapPointLabelStyle["visibility"]
        })}
      >
        <option value="always">{i18n.t("workshop.map.labelConfig.always")}</option>
        <option value="hover">{i18n.t("workshop.map.labelConfig.onHover")}</option>
        <option value="hidden">{i18n.t("workshop.map.labelConfig.hidden")}</option>
      </HTMLSelect>
    </FormGroup> : null}
    {label.visibility !== "hidden" ? <>
      {!isTooltip && label.visibility === "always" ? <FormGroup label={i18n.t("workshop.map.labelConfig.style")}>
        <HTMLSelect
          fill
          value={label.presentation}
          onChange={(event) => onChange({
            ...label,
            presentation: event.currentTarget.value as WorkshopMapPointLabelStyle["presentation"]
          })}
        >
          <option value="card">{i18n.t("workshop.map.labelConfig.card")}</option>
          <option value="minimal">{i18n.t("workshop.map.labelConfig.minimal")}</option>
        </HTMLSelect>
      </FormGroup> : null}
      {label.rows.map((row, index) => <LabelRowEditor
        functionCandidates={functionCandidates}
        key={`${row.type}-${index}`}
        objectType={objectType}
        relatedLinks={relatedLinks}
        onChange={(next) => onChange({
          ...label,
          rows: label.rows.map((candidate, candidateIndex) => (
            candidateIndex === index ? next : candidate
          ))
        })}
        onMove={(direction) => onChange({
          ...label,
          rows: moveRow(label.rows, index, index + direction)
        })}
        onRemove={() => onChange({
          ...label,
          rows: label.rows.filter((_, candidateIndex) => candidateIndex !== index)
        })}
        removable={label.rows.length > 1}
        row={row}
        variables={variables}
      />)}
      <Button
        disabled={label.rows.length >= 8}
        icon="add"
        minimal
        onClick={() => onChange({
          ...label,
          rows: [...label.rows, nextWorkshopMapLabelRow(label.rows, objectType)]
        })}
        text={isTooltip ? i18n.t("workshop.map.labelConfig.addTooltipRow") : i18n.t("workshop.map.labelConfig.addLabelRow")}
      />
      {!isTooltip && label.visibility === "always" ? <Switch
        checked={label.enableHeader}
        label={i18n.t("workshop.map.labelConfig.useFirstAsHeader")}
        onChange={(event) => onChange({ ...label, enableHeader: event.currentTarget.checked })}
      /> : null}
      <Switch
        checked={label.showMissingData}
        label={i18n.t("workshop.map.labelConfig.showMissingData")}
        onChange={(event) => onChange({ ...label, showMissingData: event.currentTarget.checked })}
      />
      <div className="workshop-canonical__map-zoom-range">
        <ZoomInput
          label={isTooltip ? i18n.t("workshop.map.labelConfig.tooltipMinimumZoom") : i18n.t("workshop.map.labelConfig.labelMinimumZoom")}
          value={label.zoom?.min ?? 0}
          onChange={(min) => onChange({ ...label, zoom: { min, max: label.zoom?.max ?? 24 } })}
        />
        <ZoomInput
          label={i18n.t("workshop.map.labelConfig.labelMaximumZoom")}
          value={label.zoom?.max ?? 24}
          onChange={(max) => onChange({ ...label, zoom: { min: label.zoom?.min ?? 0, max } })}
        />
      </div>
    </> : null}
  </Card>;
}

function LabelRowEditor({
  row,
  objectType,
  relatedLinks,
  variables,
  functionCandidates,
  removable,
  onChange,
  onMove,
  onRemove
}: {
  row: WorkshopMapPointLabelRow;
  objectType?: ObjectType;
  relatedLinks: readonly MapRelatedLink[];
  variables: readonly WorkshopVariable[];
  functionCandidates: readonly MapFunctionStyleCandidate[];
  removable: boolean;
  onChange: (row: WorkshopMapPointLabelRow) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  const i18n = useI18n();
  const source = labelRowSource(row, objectType);
  return <Card className="workshop-canonical__map-display" compact>
    <div className="workshop-canonical__map-display-header">
      <strong>{i18n.t("workshop.map.labelConfig.labelRow")}</strong>
      <div>
        <Button aria-label={i18n.t("workshop.map.labelConfig.moveUpAria")} icon="arrow-up" minimal onClick={() => onMove(-1)} />
        <Button aria-label={i18n.t("workshop.map.labelConfig.moveDownAria")} icon="arrow-down" minimal onClick={() => onMove(1)} />
        <Button aria-label={i18n.t("workshop.map.labelConfig.removeAria")} disabled={!removable} icon="trash" intent="danger" minimal onClick={onRemove} />
      </div>
    </div>
    <FormGroup label={i18n.t("workshop.map.labelConfig.contentType")}>
      <HTMLSelect fill value={row.type === "display-name" ? "display-name" : row.type === "linked-object-count" ? "linked-object-count" : "value"} onChange={(event) => {
        const type = event.currentTarget.value;
        onChange(type === "display-name"
          ? { type: "display-name", ...rowPresentation(row) }
          : type === "linked-object-count" && relatedLinks[0]
            ? { ...workshopLinkedObjectCountRow(relatedLinks[0]), ...rowPresentation(row) }
            : { type: "property", propertyId: objectType?.properties?.[0]?.id ?? "", ...rowPresentation(row) });
      }}>
        <option value="display-name">{i18n.t("workshop.map.labelConfig.objectDisplayName")}</option>
        <option disabled={!objectType?.properties?.length && !functionCandidates.length} value="value">
          {i18n.t("workshop.map.labelConfig.valueSourceTypes")}
        </option>
        <option disabled={!relatedLinks.length} value="linked-object-count">{i18n.t("workshop.map.labelConfig.linkedObjectCount")}</option>
      </HTMLSelect>
    </FormGroup>
    {row.type !== "display-name" && row.type !== "linked-object-count" && source ? <WorkshopMapValueSourceEditor
      allowTimeSeries
      functionCandidates={functionCandidates}
      label={i18n.t("workshop.map.labelConfig.valueSource")}
      objectType={objectType}
      onChange={(value) => onChange(labelRowFromSource(value, row))}
      value={source}
      variables={variables}
    /> : null}
    {row.type === "linked-object-count" ? <WorkshopMapLinkedObjectCountEditor
      relatedLinks={relatedLinks}
      row={row}
      onChange={(next) => onChange({ ...next, ...rowPresentation(row) })}
    /> : null}
    <FormGroup label={i18n.t("workshop.map.labelConfig.rowDisplayName")}>
      <InputGroup
        maxLength={120}
        placeholder={i18n.t("workshop.map.labelConfig.useSourceName")}
        value={row.displayName ?? ""}
        onChange={(event) => onChange({ ...row, displayName: event.currentTarget.value || undefined })}
      />
    </FormGroup>
    <Switch
      checked={row.showTitle === true}
      label={i18n.t("workshop.map.labelConfig.showRowTitle")}
      onChange={(event) => onChange({ ...row, showTitle: event.currentTarget.checked })}
    />
  </Card>;
}

export function defaultWorkshopMapLabel(
  legacyPropertyId?: string
): WorkshopMapPointLabelStyle {
  return {
    visibility: legacyPropertyId ? "hover" : "hidden",
    presentation: "minimal",
    rows: legacyPropertyId
      ? [{ type: "property", propertyId: legacyPropertyId }]
      : [{ type: "display-name" }],
    enableHeader: false,
    showMissingData: false,
    zoom: { min: 0, max: 24 }
  };
}

export function nextWorkshopMapLabelRow(
  rows: readonly WorkshopMapPointLabelRow[],
  objectType?: ObjectType
): WorkshopMapPointLabelRow {
  const used = new Set(rows.flatMap((row) => row.type === "property" ? [row.propertyId] : []));
  const propertyId = objectType?.properties?.find((property) => !used.has(property.id))?.id;
  return propertyId ? { type: "property", propertyId } : { type: "display-name" };
}

function labelRowSource(
  row: WorkshopMapPointLabelRow,
  objectType?: ObjectType
): WorkshopMapStyleValueSource | undefined {
  if (row.type === "property") return { type: "property", propertyId: row.propertyId };
  if (row.type === "series" || row.type === "time-series-property") {
    return { type: "time-series", propertyId: row.propertyId };
  }
  if (row.type === "function") return row.valueSource;
  const propertyId = objectType?.properties?.[0]?.id;
  return propertyId ? { type: "property", propertyId } : undefined;
}

function labelRowFromSource(
  source: WorkshopMapStyleValueSource,
  current: WorkshopMapPointLabelRow
): WorkshopMapPointLabelRow {
  const presentation = rowPresentation(current);
  if (source.type === "property") return { type: "property", propertyId: source.propertyId, ...presentation };
  if (source.type === "time-series") {
    return { type: "series", propertyId: source.propertyId, ...presentation };
  }
  return { type: "function", valueSource: source, ...presentation };
}

function rowPresentation(row: WorkshopMapPointLabelRow) {
  return {
    ...(row.displayName ? { displayName: row.displayName } : {}),
    ...(row.showTitle ? { showTitle: true } : {})
  };
}

function moveRow(
  rows: readonly WorkshopMapPointLabelRow[],
  from: number,
  to: number
): WorkshopMapPointLabelRow[] {
  if (to < 0 || to >= rows.length) return [...rows];
  const next = [...rows];
  const [moved] = next.splice(from, 1);
  if (!moved) return [...rows];
  next.splice(to, 0, moved);
  return next;
}

function ZoomInput({ label, value, onChange }: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return <FormGroup label={label}><NumericInput
    fill
    max={24}
    min={0}
    value={value}
    onValueChange={(next) => Number.isFinite(next) && onChange(Math.max(0, Math.min(24, next)))}
  /></FormGroup>;
}
