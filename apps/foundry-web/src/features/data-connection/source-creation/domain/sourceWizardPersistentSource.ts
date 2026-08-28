import type {
  DataConnectionCreateSourceRequest,
  DataConnectionCreateSourceResponse
} from "#shared/data-connection";
import type {
  Source,
  SourceConnectionMode,
  SourceProjectPickerItem,
  SourceSetupCredentialField,
  SourceSetupCredentialModeId
} from "./sourceCreationModel";

export function sourceRequestFromWizard(request: {
  connectionFields: Array<{ help: string; key: string; label: string; value: string }>;
  connectionFieldValues: Record<string, string>;
  connectionMode: SourceConnectionMode;
  credentialMode: SourceSetupCredentialModeId;
  egressPolicyId: string;
  localizedSourceDisplayName: string;
  selectedProject: SourceProjectPickerItem;
  sourceId: string;
  sourceTypeId: string;
}): DataConnectionCreateSourceRequest {
  return {
    sourceId: request.sourceId,
    sourceTypeId: request.sourceTypeId,
    name: request.localizedSourceDisplayName,
    locationPath: request.selectedProject.path,
    connectionMode: request.connectionMode,
    egressPolicyId: request.egressPolicyId,
    credentialMode: request.credentialMode,
    configuration: Object.fromEntries(
      request.connectionFields.flatMap((field) => {
        const value = cleanConnectionField(request.connectionFieldValues[field.key] ?? field.value);
        return value ? [[field.key, value]] : [];
      })
    )
  };
}

export function sourceFromCreatedSource({
  response
}: {
  response: DataConnectionCreateSourceResponse;
}): Source {
  return response.projectedSource;
}

export function sourceCredentialValuesFromWizard({
  credentialFields,
  credentialValues
}: {
  credentialFields: SourceSetupCredentialField[];
  credentialValues: Record<string, string>;
}): Record<string, string> | undefined {
  const values = Object.fromEntries(
    credentialFields.flatMap((field) => {
      const value = credentialValues[field.key]?.trim();
      return value ? [[field.key, value]] : [];
    })
  );
  return Object.keys(values).length ? values : undefined;
}

function cleanConnectionField(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (/^(?:optional|to be configured|configured through)\b/i.test(trimmed)) return undefined;
  return trimmed;
}
