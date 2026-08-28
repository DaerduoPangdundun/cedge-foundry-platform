import { Button, Callout, HTMLSelect } from "@blueprintjs/core";
import { useMemo } from "react";
import { useI18n } from "../../../../../i18n/context";
import { localizedLogicText } from "../../../../../shared/ontology-function-model";
import {
  mapFunctionComputedFieldsWithCandidate,
  mapFunctionComputedFieldsWithoutField,
  mapFunctionStyleCandidateForSource,
  mapFunctionValueSource,
  mapFunctionValueSourceKey,
  type MapFunctionStyleCandidate
} from "../../../model/functions/mapFunctionStyle";
import type {
  MapComputedField,
  MapLayerState,
  MapLayerStyleUpdate
} from "../../../model/shared/mapTypes";

export type MapComputedFieldsEditorProps = {
  candidates: MapFunctionStyleCandidate[];
  errors?: Readonly<Record<string, string>>;
  layer: MapLayerState;
  onStyleChange: (layerId: string, style: MapLayerStyleUpdate) => void;
};

export function MapComputedFieldsEditor({
  candidates,
  errors,
  layer,
  onStyleChange
}: MapComputedFieldsEditorProps) {
  const i18n = useI18n();
  const compatible = useMemo(() => candidates.filter(
    (candidate) => candidate.objectInput.objectTypeId === layer.objectType.id
  ), [candidates, layer.objectType.id]);
  const configured = layer.style.computedFields ?? [];
  const configuredKeys = new Set(
    configured.map((field) => mapFunctionValueSourceKey(field.valueSource))
  );
  const available = compatible.filter(
    (candidate) => !configuredKeys.has(mapFunctionValueSourceKey(
      mapFunctionValueSource(candidate)
    ))
  );

  function update(fields: MapComputedField[]) {
    onStyleChange(layer.id, { computedFields: fields });
  }

  function add(sourceKey: string) {
    const candidate = available.find((item) => (
      mapFunctionValueSourceKey(mapFunctionValueSource(item)) === sourceKey
    ));
    if (!candidate) return;
    update(mapFunctionComputedFieldsWithCandidate(configured, candidate));
  }

  return (
    <section className="map-application__computed-fields">
      <header>
        <strong>{i18n.t("map.computedFields")}</strong>
        <small>{i18n.t("map.computedFieldsDescription")}</small>
      </header>
      {configured.map((field) => {
        const candidate = mapFunctionStyleCandidateForSource(
          compatible,
          field.valueSource,
          layer.objectType.id
        );
        const error = errors?.[mapFunctionValueSourceKey(field.valueSource)];
        return (
          <div className="map-application__computed-field" key={field.id}>
            <span>
              <strong>{candidate ? localizedLogicText(
                candidate.definition.title,
                i18n,
                candidate.definition.id
              ) : field.valueSource.functionId}</strong>
              <small>
                {field.valueSource.outputId} · {field.valueSource.version}
              </small>
            </span>
            <Button
              aria-label={i18n.t("map.removeComputedField")}
              icon="trash"
              minimal
              onClick={() => update(mapFunctionComputedFieldsWithoutField(
                configured,
                field.id
              ))}
              small
            />
            {error ? <Callout intent="danger">{error}</Callout> : null}
          </div>
        );
      })}
      <HTMLSelect
        disabled={!available.length}
        fill
        onChange={(event) => add(event.currentTarget.value)}
        value=""
      >
        <option value="">{available.length
          ? i18n.t("map.addComputedField")
          : i18n.t("map.noCompatibleFunctions")}</option>
        {available.map((candidate) => {
          const source = mapFunctionValueSource(candidate);
          return (
            <option
              key={mapFunctionValueSourceKey(source)}
              value={mapFunctionValueSourceKey(source)}
            >
              {localizedLogicText(
                candidate.definition.title,
                i18n,
                candidate.definition.id
              )} · {candidate.definition.version}
            </option>
          );
        })}
      </HTMLSelect>
    </section>
  );
}
