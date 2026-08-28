import { Callout, HTMLSelect, Icon } from "@blueprintjs/core";
import { useI18n } from "../../../../../i18n/context";
import type { MapLoadingMethodCapability } from "../../../model/layers/mapLoadingMethod";
import type { MapDisplayLoadingMethod } from "../../../model/shared/mapTypes";

export type MapLoadingMethodEditorProps = {
  capability: MapLoadingMethodCapability;
  tileCapability: MapLoadingMethodCapability;
  value: MapDisplayLoadingMethod;
  onChange: (value: MapDisplayLoadingMethod) => void;
};

export function MapLoadingMethodEditor({
  capability,
  tileCapability,
  value,
  onChange
}: MapLoadingMethodEditorProps) {
  const i18n = useI18n();
  return (
    <section className="map-application__loading-method">
      <header>
        <span>{i18n.t("map.loadingMethod")}</span>
        <output>{i18n.t("map.effectiveLoadingMethod", {
          method: i18n.t(`map.loadingMethod.${capability.effective}`)
        })}</output>
      </header>
      <HTMLSelect
        fill
        onChange={(event) => onChange(
          event.currentTarget.value as MapDisplayLoadingMethod
        )}
        value={value}
      >
        <option value="auto">{i18n.t("map.loadingMethod.auto")}</option>
        <option disabled={!tileCapability.tileSupported} value="tile">
          {i18n.t("map.loadingMethod.tile")}
        </option>
        <option value="object">{i18n.t("map.loadingMethod.object")}</option>
      </HTMLSelect>
      <p>{i18n.t(`map.loadingMethod.${value}.description`)}</p>
      {!tileCapability.tileSupported ? (
        <Callout
          compact
          icon={<Icon icon="info-sign" />}
          intent="none"
          title={i18n.t("map.tileLoadingUnavailable")}
        >
          <ul className="map-application__loading-method-blockers">
            {[...new Set(tileCapability.tileBlockers)].map((blocker) => (
              <li key={blocker}>
                {i18n.t(`map.loadingMethod.tile.blocker.${blocker}`)}
              </li>
            ))}
          </ul>
        </Callout>
      ) : null}
    </section>
  );
}
