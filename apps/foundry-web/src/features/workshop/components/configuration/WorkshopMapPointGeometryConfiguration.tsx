import type { WorkshopMapGeometryDisplay } from "#shared/workshop";
import { FormGroup, HTMLSelect } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import { WorkshopMapTrackConfiguration } from "./WorkshopMapTrackConfiguration";

export function WorkshopMapPointGeometryConfiguration({
  display,
  pointBindings,
  trackBindings,
  onChange
}: {
  display: WorkshopMapGeometryDisplay;
  pointBindings: Array<{ id: string; label: string }>;
  trackBindings: Array<{ id: string; label: string }>;
  onChange: (updates: Partial<WorkshopMapGeometryDisplay>) => void;
}) {
  const i18n = useI18n();
  const source = display.geometrySource;
  return <>
    <FormGroup label={i18n.t("map.geometrySource")}>
      <HTMLSelect
        disabled={!pointBindings.length && !trackBindings.length}
        fill
        value={source ? `${source.type}:${source.bindingId}` : ""}
        onChange={(event) => {
          const [type, ...bindingParts] = event.currentTarget.value.split(":");
          const bindingId = bindingParts.join(":");
          if (!bindingId) return;
          if (type === "track") {
            onChange({
              geometrySource: { type: "track", bindingId },
              interpolationMode: display.interpolationMode ?? "linear",
              maxTimeGapSeconds: display.maxTimeGapSeconds ?? 3_600,
              cluster: display.cluster ? { ...display.cluster, enabled: false } : undefined,
              loadingMethod: "object"
            });
            return;
          }
          onChange({
            geometrySource: { type: "geopoint", bindingId },
            interpolationMode: undefined,
            maxTimeGapSeconds: undefined,
            ...(display.rotation?.mode === "automatic"
              ? { rotation: { mode: "fixed", degrees: 0 } }
              : {})
          });
        }}
      >
        <option value="">{i18n.t("workshop.map.selectBinding")}</option>
        {pointBindings.map((binding) => (
          <option key={`geopoint:${binding.id}`} value={`geopoint:${binding.id}`}>
            {i18n.t("map.geometrySource.geopoint")}: {binding.label}
          </option>
        ))}
        {trackBindings.map((binding) => (
          <option key={`track:${binding.id}`} value={`track:${binding.id}`}>
            {i18n.t("map.geometrySource.track")}: {binding.label}
          </option>
        ))}
      </HTMLSelect>
    </FormGroup>
    {source?.type === "track"
      ? <WorkshopMapTrackConfiguration display={display} onChange={onChange} />
      : null}
  </>;
}
