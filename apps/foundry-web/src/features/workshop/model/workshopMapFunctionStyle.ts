import type {
  LogicFunctionDefinition,
  LogicParameterDefinition
} from "#shared/logic";
import type {
  WorkshopMapFunctionValueSource,
  WorkshopVariable
} from "#shared/workshop";
import type { MapFunctionValueSource, MapLayerState } from "../../map/model/shared/mapTypes";
import {
  mapFunctionStyleCandidateForSource,
  mapFunctionValueSource,
  mapFunctionValueSourceKey,
  workshopMapFunctionStyleCandidate,
  type MapFunctionStyleCandidate
} from "../../map/model/functions/mapFunctionStyle";

export function workshopMapFunctionStyleCandidates(
  definitions: readonly LogicFunctionDefinition[],
  projectId: string
): MapFunctionStyleCandidate[] {
  return definitions.flatMap((definition) => {
    const candidate = workshopMapFunctionStyleCandidate(definition, projectId);
    return candidate ? [candidate] : [];
  });
}

export function workshopMapFunctionValueSource(
  candidate: MapFunctionStyleCandidate,
  argumentBindings: Readonly<Record<string, string>> = {}
): WorkshopMapFunctionValueSource {
  return mapFunctionValueSource(candidate, argumentBindings);
}

export function workshopMapFunctionInputAcceptsVariable(
  input: LogicParameterDefinition,
  variable: WorkshopVariable
): boolean {
  if (["number", "double", "float", "integer", "long", "short"].includes(input.type)) {
    return variable.type.kind === "numeric";
  }
  return variable.type.kind === input.type;
}

export function workshopMapFunctionArgumentValuesBySource(
  layers: readonly MapLayerState[],
  runtimeValues: Readonly<Record<string, unknown>>
): Record<string, Record<string, unknown>> {
  const valuesBySource: Record<string, Record<string, unknown>> = {};
  for (const layer of layers) {
    for (const source of layerFunctionSources(layer)) {
      const values = Object.fromEntries(Object.entries(source.argumentBindings ?? {}).flatMap(
        ([inputId, variableId]) => runtimeValues[variableId] === undefined
          ? []
          : [[inputId, runtimeValues[variableId]]]
      ));
      valuesBySource[mapFunctionValueSourceKey(source)] = values;
    }
  }
  return valuesBySource;
}

function layerFunctionSources(layer: MapLayerState): MapFunctionValueSource[] {
  const color = layer.style.color;
  const sources = [
    ...(color && color.mode !== "fixed" && color.valueSource.type === "function"
      ? [color.valueSource]
      : []),
    ...layer.style.displays.flatMap((display) => (
      (display.type === "circle" || display.type === "icon")
      && display.radiusStyle?.mode === "value"
      && display.radiusStyle.valueSource.type === "function"
        ? [display.radiusStyle.valueSource]
        : []
    )),
    ...layer.style.displays.flatMap((display) => (
      display.type === "icon"
      && display.rotation?.mode === "value"
      && display.rotation.valueSource.type === "function"
        ? [display.rotation.valueSource]
        : []
    )),
    ...layer.style.displays.flatMap((display) => (
      (display.type === "circle" || display.type === "icon")
        ? (display.label?.rows ?? []).flatMap((row) => (
            row.type === "function" ? [row.valueSource] : []
          ))
        : []
    )),
    ...layer.style.displays.flatMap((display) => (
      (display.type === "line-segment" || display.type === "geoshape" || display.type === "h3-hexagon")
      && display.widthStyle?.mode === "value"
      && display.widthStyle.valueSource.type === "function"
        ? [display.widthStyle.valueSource]
        : []
    ))
  ];
  return [...new Map(sources.map((source) => [mapFunctionValueSourceKey(source), source])).values()];
}

export function workshopMapFunctionCandidateForSource(
  candidates: readonly MapFunctionStyleCandidate[],
  source: WorkshopMapFunctionValueSource,
  objectTypeId: string
): MapFunctionStyleCandidate | null {
  return mapFunctionStyleCandidateForSource(candidates, source, objectTypeId);
}
