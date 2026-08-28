import type { SimulationProfileManifest } from "../../profile-registry/simulation_profile.js";
import configuredManifest from "./maritime_port_call_profile_manifest.json" with { type: "json" };

const PROFILE_MANIFEST_SCHEMA = "platform.simulation-profile-manifest/v1";

export const MARITIME_PORT_CALL_PROFILE_MANIFEST = resolveProfileManifest(configuredManifest);
export const MARITIME_PORT_CALL_PROFILE_ID = MARITIME_PORT_CALL_PROFILE_MANIFEST.profileId;
export const MARITIME_PORT_CALL_RECOMMENDATION_ACTION_TYPE_ID =
  MARITIME_PORT_CALL_PROFILE_MANIFEST.allowedActionTypeIds[0]!;

function resolveProfileManifest(value: unknown): SimulationProfileManifest {
  const root = requiredRecord(value, "maritime profile manifest");
  if (root.schemaVersion !== PROFILE_MANIFEST_SCHEMA) {
    throw new Error(`maritime profile manifest schemaVersion must be ${PROFILE_MANIFEST_SCHEMA}`);
  }
  const manifest = requiredRecord(root.manifest, "maritime profile manifest.manifest");
  const executionMode = requiredText(manifest.executionMode, "manifest.executionMode");
  if (executionMode !== "inline" && executionMode !== "worker" && executionMode !== "hybrid") {
    throw new Error("maritime profile manifest executionMode is unsupported");
  }
  const allowedActionTypeIds = uniqueTextList(manifest.allowedActionTypeIds, "manifest.allowedActionTypeIds");
  if (allowedActionTypeIds.length !== 1) {
    throw new Error("maritime port-call profile must declare exactly one governed recommendation ActionType");
  }
  const aliases = uniqueTextList(manifest.aliases ?? [], "manifest.aliases");
  const profileId = requiredText(manifest.profileId, "manifest.profileId");
  if (aliases.includes(profileId)) throw new Error("maritime profile aliases must not repeat profileId");
  return Object.freeze({
    profileId,
    profileVersion: requiredText(manifest.profileVersion, "manifest.profileVersion"),
    aliases,
    inputSchemaVersion: requiredText(manifest.inputSchemaVersion, "manifest.inputSchemaVersion"),
    executionMode,
    rulePack: componentReference(manifest.rulePack, "manifest.rulePack"),
    predictionModel: componentReference(manifest.predictionModel, "manifest.predictionModel"),
    solver: componentReference(manifest.solver, "manifest.solver"),
    supportedObjectTypeIds: uniqueTextList(manifest.supportedObjectTypeIds, "manifest.supportedObjectTypeIds"),
    eventTypePrefixes: uniqueTextList(manifest.eventTypePrefixes, "manifest.eventTypePrefixes"),
    metricKeyPrefixes: uniqueTextList(manifest.metricKeyPrefixes, "manifest.metricKeyPrefixes"),
    allowedActionTypeIds
  });
}

function componentReference(value: unknown, field: string): { readonly id: string; readonly version: string } {
  const record = requiredRecord(value, field);
  return Object.freeze({
    id: requiredText(record.id, `${field}.id`),
    version: requiredText(record.version, `${field}.version`)
  });
}

function uniqueTextList(value: unknown, field: string): readonly string[] {
  if (!Array.isArray(value)) throw new Error(`${field} must be an array`);
  const values = value.map((item, index) => requiredText(item, `${field}[${index}]`));
  if (new Set(values).size !== values.length) throw new Error(`${field} must not contain duplicates`);
  return Object.freeze(values);
}

function requiredRecord(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${field} must be an object`);
  return value as Record<string, unknown>;
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} must be a non-empty string`);
  return value.trim();
}
