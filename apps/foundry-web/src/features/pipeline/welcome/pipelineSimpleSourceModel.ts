import type {
  DataConnectionCreateSourceRequest,
  DataConnectionSourceType
} from "#shared/data-connection";
import { sourceSetupEgressPolicySuggestion } from "../../data-connection/source-creation/domain/sourceCreationModel";

export function pipelineSimpleSourceTypeIsConfigurable(sourceType: DataConnectionSourceType): boolean {
  return Boolean(
    sourceType.configuration
    && sourceType.creationAvailability === "wizard"
    && sourceType.runtimeAvailability === "executable"
  );
}

export function pipelineSimpleSourceRequest({
  configuration,
  connectionMode,
  credentialMode,
  locationPath,
  name,
  sourceId,
  sourceType
}: {
  configuration: Record<string, string>;
  connectionMode: "direct" | "agent";
  credentialMode: string;
  locationPath: string;
  name: string;
  sourceId: string;
  sourceType: DataConnectionSourceType;
}): DataConnectionCreateSourceRequest {
  return {
    sourceId,
    sourceTypeId: sourceType.id,
    name: name.trim(),
    locationPath,
    connectionMode,
    egressPolicyId: sourceSetupEgressPolicySuggestion(sourceType, undefined).id,
    credentialMode,
    configuration: Object.fromEntries(
      (sourceType.configuration?.fields ?? []).flatMap((field) => {
        const value = (configuration[field.key] ?? field.defaultValue ?? "").trim();
        return value ? [[field.key, value]] : [];
      })
    )
  };
}

export function pipelineSimpleSourceCredentialValues(
  credentials: Record<string, string>
): Record<string, string> | undefined {
  const values = Object.fromEntries(
    Object.entries(credentials)
      .map(([key, value]) => [key, value.trim()])
      .filter(([, value]) => Boolean(value))
  );
  return Object.keys(values).length ? values : undefined;
}
