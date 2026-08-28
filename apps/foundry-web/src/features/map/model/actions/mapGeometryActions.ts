import type { ActionParameter, ActionType } from "../../../../shared/types";
import {
  actionProjectId,
  actionTitle,
  mapActionParametersFromDrafts,
  type MapActionDrafts,
  type MapActionSubmission
} from "./mapActions";
import {
  mapDrawingGeometry,
  type MapDrawing
} from "../tools/mapTools";

export type MapGeometryActionBinding =
  | { kind: "geopoint"; parameterId: string }
  | { kind: "coordinates"; latitudeParameterId: string; longitudeParameterId: string }
  | { kind: "geojson"; parameterId: string };

export function mapGeometryActionBinding(
  action: ActionType,
  drawing: MapDrawing
): MapGeometryActionBinding | null {
  const parameters = action.parameters ?? [];
  if (drawing.shape === "point") {
    const geopoints = parameters.filter((parameter) => (
      parameter.type === "string" && hasGeoTypeClass(parameter, "geopoint")
    ));
    const latitudes = parameters.filter((parameter) => (
      parameter.type === "number" && hasGeoTypeClass(parameter, "latitude")
    ));
    const longitudes = parameters.filter((parameter) => (
      parameter.type === "number" && hasGeoTypeClass(parameter, "longitude")
    ));
    const hasGeopointBinding = geopoints.length === 1
      && latitudes.length === 0
      && longitudes.length === 0;
    const hasCoordinateBinding = geopoints.length === 0
      && latitudes.length === 1
      && longitudes.length === 1;
    if (hasGeopointBinding) {
      return { kind: "geopoint", parameterId: geopoints[0]!.id };
    }
    return hasCoordinateBinding ? {
      kind: "coordinates",
      latitudeParameterId: latitudes[0]!.id,
      longitudeParameterId: longitudes[0]!.id
    } : null;
  }
  const geojson = parameters.filter((parameter) => (
    parameter.type === "string" && hasGeoTypeClass(parameter, "geojson")
  ));
  return geojson.length === 1
    ? { kind: "geojson", parameterId: geojson[0]!.id }
    : null;
}

export function mapApplicableGeometryActions(
  actions: ActionType[],
  drawing: MapDrawing | null,
  projectId?: string
): ActionType[] {
  if (!drawing || !projectId) return [];
  return actions
    .filter((action) => (
      actionProjectId(action) === projectId
      && action.executionMode === "proposal_only"
      && mapGeometryActionBinding(action, drawing)
    ))
    .sort((left, right) => actionTitle(left).localeCompare(actionTitle(right)));
}

export function mapGeometryActionOperatorParameters(
  action: ActionType,
  binding: MapGeometryActionBinding
): ActionParameter[] {
  const boundIds = new Set(binding.kind === "coordinates"
    ? [binding.latitudeParameterId, binding.longitudeParameterId]
    : [binding.parameterId]);
  return (action.parameters ?? []).filter((parameter) => (
    !boundIds.has(parameter.id)
    && parameter.visibility !== "hidden"
    && parameter.inputMode !== "read_only"
  ));
}

export function mapGeometryActionSubmission(
  action: ActionType,
  drawing: MapDrawing,
  drafts: MapActionDrafts
): { submission?: MapActionSubmission; missingParameterId?: string } {
  const binding = mapGeometryActionBinding(action, drawing);
  if (!binding) return { missingParameterId: "geometry_binding_missing" };
  const automaticParameters = mapGeometryActionParameters(drawing, binding);
  const prepared = mapActionParametersFromDrafts(
    mapGeometryActionOperatorParameters(action, binding),
    drafts,
    automaticParameters
  );
  if (!prepared.parameters) return { missingParameterId: prepared.missingParameterId };
  const rationaleParameter = (action.parameters ?? []).find((parameter) => (
    parameter.id.toLowerCase() === "rationale"
  ));
  return {
    submission: {
      parameters: prepared.parameters,
      rationale: rationaleParameter
        ? String(prepared.parameters[rationaleParameter.id] ?? "").trim()
        : ""
    }
  };
}

function mapGeometryActionParameters(
  drawing: MapDrawing,
  binding: MapGeometryActionBinding
): Record<string, unknown> {
  const geometry = mapDrawingGeometry(drawing);
  if (binding.kind === "geojson") {
    return { [binding.parameterId]: JSON.stringify(geometry) };
  }
  const [longitude, latitude] = drawing.coordinates[0]!;
  if (binding.kind === "geopoint") {
    return { [binding.parameterId]: `${latitude},${longitude}` };
  }
  return {
    [binding.latitudeParameterId]: latitude,
    [binding.longitudeParameterId]: longitude
  };
}

function hasGeoTypeClass(parameter: ActionParameter, name: string): boolean {
  return (parameter.typeClasses ?? []).some((typeClass) => (
    typeClass.kind.trim().toLowerCase() === "geo"
    && typeClass.name.trim().toLowerCase() === name
  ));
}
