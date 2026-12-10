import type {
  WorkshopMapObjectLayer,
  WorkshopMapPointLabelStyle,
  WorkshopVariable
} from "#shared/workshop";
import { Card, FormGroup, HTMLSelect, Switch } from "@blueprintjs/core";
import type { ObjectType } from "../../../../shared/types";
import type { MapRelatedLink } from "../../../map/model/data/mapData";
import type { MapFunctionStyleCandidate } from "../../../map/model/functions/mapFunctionStyle";
import { WorkshopMapLabelConfiguration } from "./WorkshopMapLabelConfiguration";
import { useI18n } from "../../../../i18n/context";

export function WorkshopMapTooltipConfiguration({
  layer,
  objectType,
  relatedLinks,
  variables,
  functionCandidates,
  onChange
}: {
  layer: WorkshopMapObjectLayer;
  objectType?: ObjectType;
  relatedLinks: readonly MapRelatedLink[];
  variables: readonly WorkshopVariable[];
  functionCandidates: readonly MapFunctionStyleCandidate[];
  onChange: (updates: Partial<WorkshopMapObjectLayer>) => void;
}) {
  const i18n = useI18n();
  const enabled = Boolean(layer.tooltip?.rows?.length || layer.tooltipPropertyIds?.length);
  const tooltip = tooltipStyle(layer);
  return <Card compact>
    <Switch
      checked={enabled}
      label={i18n.t("workshop.map.tooltip.richHover")}
      onChange={(event) => onChange(event.currentTarget.checked
        ? { tooltip, tooltipPropertyIds: undefined }
        : { tooltip: undefined, tooltipPropertyIds: undefined })}
    />
    {enabled ? <>
      <FormGroup label={i18n.t("workshop.map.tooltip.style")}>
        <HTMLSelect fill value={tooltip.presentation} onChange={(event) => onChange({
          tooltip: { ...tooltip, presentation: event.currentTarget.value as WorkshopMapPointLabelStyle["presentation"] },
          tooltipPropertyIds: undefined
        })}>
          <option value="card">{i18n.t("workshop.map.labelConfig.card")}</option>
          <option value="minimal">{i18n.t("workshop.map.labelConfig.minimal")}</option>
        </HTMLSelect>
      </FormGroup>
      <Switch
        checked={tooltip.enableHeader}
        label={i18n.t("workshop.map.labelConfig.useFirstAsHeader")}
        onChange={(event) => onChange({
          tooltip: { ...tooltip, enableHeader: event.currentTarget.checked },
          tooltipPropertyIds: undefined
        })}
      />
      <WorkshopMapLabelConfiguration
        functionCandidates={functionCandidates}
        label={tooltip}
        mode="tooltip"
        objectType={objectType}
        relatedLinks={relatedLinks}
        variables={variables}
        onChange={(next) => onChange({
          tooltip: { ...next, visibility: "hover", presentation: next.presentation ?? "card" },
          tooltipPropertyIds: undefined
        })}
      />
    </> : null}
  </Card>;
}

function tooltipStyle(layer: WorkshopMapObjectLayer): WorkshopMapPointLabelStyle {
  if (layer.tooltip?.rows?.length) {
    return {
      ...layer.tooltip,
      visibility: "hover",
      presentation: layer.tooltip.presentation ?? "card"
    };
  }
  const rows = (layer.tooltipPropertyIds ?? []).map((propertyId) => ({
    type: "property" as const,
    propertyId
  }));
  return {
    visibility: "hover",
    presentation: "card",
    rows: rows.length ? rows : [{ type: "display-name" }],
    enableHeader: false,
    showMissingData: false,
    zoom: { min: 0, max: 24 }
  };
}
