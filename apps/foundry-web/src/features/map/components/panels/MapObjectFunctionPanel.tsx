import {
  Button,
  Callout,
  Dialog,
  FormGroup,
  Icon,
  Menu,
  MenuItem,
  NumericInput,
  Popover,
  Tag
} from "@blueprintjs/core";
import type { LogicFunctionDefinition, LogicFunctionRunResponse } from "#shared/logic";
import { useMemo, useState } from "react";
import { useI18n } from "../../../../i18n/context";
import { apiPost } from "../../../../shared/api";
import { localizedLogicText } from "../../../../shared/ontology-function-model";
import { withProjectIdQuery } from "../../../../shared/project-query";
import {
  mapFunctionStyleCandidateForSource,
  mapFunctionValueSource,
  mapFunctionValueSourceKey,
  type MapFunctionStyleCandidate
} from "../../model/functions/mapFunctionStyle";
import {
  mapSelectionComputedFields,
  mapSelectionLayer
} from "../../model/selection/mapSelectionDetails";
import type {
  MapFunctionValuesBySource,
  MapLayerState,
  MapSelection
} from "../../model/shared/mapTypes";

export type MapObjectFunctionPanelProps = {
  functionStyleCandidates?: readonly MapFunctionStyleCandidate[];
  logicFunctionDefinitions?: readonly LogicFunctionDefinition[];
  functionStyleErrorsByLayerId?: Readonly<
    Record<string, Readonly<Record<string, string>>>
  >;
  functionStyleValuesByLayerId?: Readonly<Record<string, MapFunctionValuesBySource>>;
  layers: readonly MapLayerState[];
  onComputedFieldAdd?: (
    layerId: string,
    candidate: MapFunctionStyleCandidate
  ) => void;
  onComputedFieldRemove?: (layerId: string, fieldId: string) => void;
  projectId?: string;
  selection: MapSelection;
};

/**
 * Object-scoped, deterministic Function capability surface shared by
 * Properties and Situation. Candidates always come from the published Logic
 * registry; this component does not invent or hard-code Functions.
 */
export function MapObjectFunctionPanel({
  functionStyleCandidates = [],
  logicFunctionDefinitions = [],
  functionStyleErrorsByLayerId = {},
  functionStyleValuesByLayerId = {},
  layers,
  onComputedFieldAdd,
  onComputedFieldRemove,
  projectId,
  selection
}: MapObjectFunctionPanelProps) {
  const i18n = useI18n();
  const [scalarFunction, setScalarFunction] = useState<LogicFunctionDefinition | null>(null);
  const [scalarInputs, setScalarInputs] = useState<Record<string, number>>({});
  const [scalarResult, setScalarResult] = useState<number | null>(null);
  const [scalarError, setScalarError] = useState("");
  const [scalarRunning, setScalarRunning] = useState(false);
  const targetLayer = useMemo(
    () => mapSelectionLayer(selection, layers),
    [layers, selection]
  );
  const computedFields = useMemo(() => mapSelectionComputedFields(
    selection,
    layers,
    functionStyleValuesByLayerId,
    functionStyleErrorsByLayerId
  ), [
    functionStyleErrorsByLayerId,
    functionStyleValuesByLayerId,
    layers,
    selection
  ]);
  const availableFunctions = useMemo(() => {
    if (!targetLayer) return [];
    const configuredKeys = new Set(
      (targetLayer.style.computedFields ?? []).map(
        (field) => mapFunctionValueSourceKey(field.valueSource)
      )
    );
    return functionStyleCandidates.filter((candidate) => (
      candidate.objectInput.objectTypeId === targetLayer.objectType.id
      && !configuredKeys.has(
        mapFunctionValueSourceKey(mapFunctionValueSource(candidate))
      )
    ));
  }, [functionStyleCandidates, targetLayer]);
  const canAdd = Boolean(targetLayer && availableFunctions.length && onComputedFieldAdd);
  const scalarFunctions = useMemo(() => logicFunctionDefinitions.filter((definition) => (
    definition.status !== "draft"
    && definition.status !== "preview"
    && definition.execution.allowedModes.includes("read_only")
    && (
      definition.ontologyBinding.objectTypeIds.includes(selection.objectTypeId)
      || scalarFunctionInputsAvailable(definition, selection, layers)
    )
    && definition.inputs.length > 0
    && definition.inputs.every((input) => SCALAR_NUMBER_TYPES.has(input.type))
    && definition.outputs.length === 1
    && SCALAR_NUMBER_TYPES.has(definition.outputs[0]!.type)
  )), [layers, logicFunctionDefinitions, selection]);
  const canOpenMenu = canAdd || Boolean(projectId && scalarFunctions.length);

  function openScalarFunction(definition: LogicFunctionDefinition) {
    setScalarFunction(definition);
    setScalarInputs(defaultScalarFunctionInputs(definition, selection, layers));
    setScalarResult(null);
    setScalarError("");
  }

  async function runScalarFunction() {
    if (!scalarFunction || !projectId) return;
    if (scalarFunction.inputs.some((input) => !Number.isFinite(scalarInputs[input.id]))) {
      setScalarError("Complete every numeric input before running AIP Logic.");
      return;
    }
    setScalarRunning(true);
    setScalarError("");
    try {
      const response = await apiPost<LogicFunctionRunResponse>(
        withProjectIdQuery("/api/logic/runs", projectId),
        {
          functionId: scalarFunction.id,
          input: scalarInputs,
          mode: "read_only",
          dryRun: false
        }
      );
      const outputId = scalarFunction.outputs[0]!.id;
      const value = Number(response.run.outputs?.[outputId]);
      if (!Number.isFinite(value)) throw new Error("AIP Logic returned no numeric output.");
      setScalarResult(value);
    } catch (error) {
      setScalarError(error instanceof Error ? error.message : "AIP Logic run failed.");
    } finally {
      setScalarRunning(false);
    }
  }

  return (
    <section className="map-object-function-panel">
      <header className="map-object-situation__section-heading">
        <span>
          <Icon icon="function" />
          <strong>{i18n.t("map.function")}</strong>
        </span>
        <Tag minimal>{computedFields.length + scalarFunctions.length}</Tag>
      </header>
      <small className="map-object-function-panel__description">
        {i18n.t("map.computedFieldsDescription")}
      </small>
      <Popover
        content={(
          <Menu>
            {availableFunctions.map((candidate) => (
              <MenuItem
                key={mapFunctionValueSourceKey(mapFunctionValueSource(candidate))}
                label={i18n.t("map.functionVersion", {
                  version: candidate.definition.version
                })}
                onClick={() => {
                  if (targetLayer) onComputedFieldAdd?.(targetLayer.id, candidate);
                }}
                text={localizedLogicText(
                  candidate.definition.title,
                  i18n,
                  candidate.definition.id
                )}
              />
            ))}
            {scalarFunctions.map((definition) => (
              <MenuItem
                key={definition.id}
                label={i18n.t("map.functionVersion", { version: definition.version })}
                onClick={() => openScalarFunction(definition)}
                text={localizedLogicText(definition.title, i18n, definition.id)}
              />
            ))}
          </Menu>
        )}
        disabled={!canOpenMenu}
        placement="bottom-start"
      >
        <Button
          disabled={!canOpenMenu}
          icon="plus"
          small
          text={availableFunctions.length
            ? i18n.t("map.addComputedField")
            : scalarFunctions.length
              ? i18n.t("map.runFunction")
              : i18n.t("map.noCompatibleFunctions")}
        />
      </Popover>
      {computedFields.length ? (
        <section className="map-object-selection-detail__computed-fields">
          <header>
            <strong>{i18n.t("map.computedFields")}</strong>
            <span>{i18n.t("map.computedFieldsEvidence")}</span>
          </header>
          <dl className="map-application__selection-properties">
            {computedFields.map((field) => {
              const candidate = mapFunctionStyleCandidateForSource(
                functionStyleCandidates,
                field.source,
                selection.objectTypeId
              );
              return (
                <div key={field.id}>
                  <dt>{candidate ? localizedLogicText(
                    candidate.definition.title,
                    i18n,
                    candidate.definition.id
                  ) : field.source.functionId}</dt>
                  <dd>{field.error
                    ? i18n.t("map.computedFieldFailed")
                    : field.value ?? i18n.t("map.computedFieldPending")}</dd>
                  <small>
                    {field.source.outputId} · {field.source.version}
                  </small>
                  <Button
                    aria-label={i18n.t("map.removeComputedField")}
                    disabled={!targetLayer || !onComputedFieldRemove}
                    icon="trash"
                    minimal
                    onClick={() => {
                      if (targetLayer) onComputedFieldRemove?.(targetLayer.id, field.id);
                    }}
                    small
                    title={i18n.t("map.removeComputedField")}
                  />
                  {field.error ? <span role="alert">{field.error}</span> : null}
                </div>
              );
            })}
          </dl>
        </section>
      ) : !availableFunctions.length && !scalarFunctions.length ? (
        <Callout compact icon="info-sign">
          {i18n.t("map.noCompatibleFunctions")}
        </Callout>
      ) : null}
      <Dialog
        isOpen={Boolean(scalarFunction)}
        onClose={() => setScalarFunction(null)}
        title={scalarFunction
          ? localizedLogicText(scalarFunction.title, i18n, scalarFunction.id)
          : i18n.t("map.function")}
      >
        <div className="bp6-dialog-body">
          {scalarFunction?.inputs.map((input) => (
            <FormGroup key={input.id} label={localizedLogicText(input.label, i18n, input.id)}>
              <NumericInput
                fill
                onValueChange={(value) => setScalarInputs((current) => ({
                  ...current,
                  [input.id]: value
                }))}
                value={scalarInputs[input.id] ?? ""}
              />
            </FormGroup>
          ))}
          {scalarResult !== null ? (
            <Callout intent="success" title={i18n.t("map.objectFunction.aipLogicResult")}>
              {scalarFunction?.outputs[0]?.id}: {scalarResult} kn
            </Callout>
          ) : null}
          {scalarError ? <Callout intent="danger">{scalarError}</Callout> : null}
          <Callout compact icon="info-sign">
            {i18n.t("map.objectFunction.weatherAdvisoryReview")}
          </Callout>
        </div>
        <div className="bp6-dialog-footer">
          <div className="bp6-dialog-footer-actions">
            <Button onClick={() => setScalarFunction(null)} text={i18n.t("common.cancel")} />
            <Button
              intent="primary"
              loading={scalarRunning}
              onClick={() => void runScalarFunction()}
              text={i18n.t("map.runFunction")}
            />
          </div>
        </div>
      </Dialog>
    </section>
  );
}

const SCALAR_NUMBER_TYPES = new Set<LogicFunctionDefinition["inputs"][number]["type"]>([
  "number", "double", "float", "integer", "long", "short"
]);

function scalarFunctionInputsAvailable(
  definition: LogicFunctionDefinition,
  selection: MapSelection,
  layers: readonly MapLayerState[]
): boolean {
  const values = defaultScalarFunctionInputs(definition, selection, layers);
  return definition.inputs.every((input) => (
    !input.required || Number.isFinite(values[input.id])
  ));
}

function defaultScalarFunctionInputs(
  definition: LogicFunctionDefinition,
  selection: MapSelection,
  layers: readonly MapLayerState[]
): Record<string, number> {
  const latestWindSpeed = latestLayerProperty(layers, "SingaporeWindSpeedObservation", "windSpeedKnots");
  const latestWindDirection = latestLayerProperty(layers, "SingaporeWindDirectionObservation", "windDirectionDegrees");
  const properties = selection.record?.properties ?? {};
  const knownValues: Record<string, unknown> = {
    basespeedknots: 12,
    windspeedknots: latestWindSpeed,
    winddirectiondegrees: latestWindDirection,
    coursedegrees: properties.courseDegrees,
    grosstonnagesourcevalue: properties.grossTonnageSourceValue
  };
  return Object.fromEntries(definition.inputs.flatMap((input) => {
    const numeric = Number(knownValues[input.id.toLowerCase()] ?? properties[input.id]);
    return Number.isFinite(numeric) ? [[input.id, numeric]] : [];
  }));
}

function latestLayerProperty(
  layers: readonly MapLayerState[],
  objectTypeId: string,
  propertyId: string
): unknown {
  const records = layers
    .filter((layer) => layer.objectType.id === objectTypeId)
    .flatMap((layer) => layer.records)
    .sort((left, right) => recordTime(right) - recordTime(left));
  return records[0]?.properties[propertyId];
}

function recordTime(record: { properties: Record<string, unknown>; updatedAt?: string }): number {
  const value = record.properties.validFrom ?? record.properties.observedAt ?? record.updatedAt;
  const timestamp = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isFinite(timestamp) ? timestamp : 0;
}
