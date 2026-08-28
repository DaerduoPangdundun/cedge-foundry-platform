import {
  Button,
  Callout,
  FormGroup,
  HTMLSelect,
  InputGroup
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  DataConnectionCreateSourceResponse,
  DataConnectionSourceType
} from "#shared/data-connection";
import type { I18nApi } from "../../../i18n";
import {
  createDataConnectionSource,
  rotateDataConnectionSourceCredential
} from "../../data-connection/shared/services/dataConnectionClient";
import {
  pipelineSimpleSourceCredentialValues,
  pipelineSimpleSourceRequest,
  pipelineSimpleSourceTypeIsConfigurable
} from "./pipelineSimpleSourceModel";

export function PipelineSimpleSourceForm({
  i18n,
  locationPath,
  projectId,
  sourceTypes,
  onCancel,
  onCreated
}: {
  i18n: I18nApi;
  locationPath: string;
  projectId: string;
  sourceTypes: DataConnectionSourceType[];
  onCancel: () => void;
  onCreated: (response: DataConnectionCreateSourceResponse) => void;
}) {
  const configurableTypes = useMemo(
    () => sourceTypes.filter(pipelineSimpleSourceTypeIsConfigurable),
    [sourceTypes]
  );
  const [sourceTypeId, setSourceTypeId] = useState(configurableTypes[0]?.id ?? "");
  useEffect(() => {
    if (configurableTypes.some((candidate) => candidate.id === sourceTypeId)) return;
    setSourceTypeId(configurableTypes[0]?.id ?? "");
    setConfiguration({});
    setCredentials({});
    setCredentialMode("");
  }, [configurableTypes, sourceTypeId]);
  const sourceType = configurableTypes.find((candidate) => candidate.id === sourceTypeId);
  const [name, setName] = useState("");
  const [configuration, setConfiguration] = useState<Record<string, string>>({});
  const [credentialMode, setCredentialMode] = useState("");
  const [credentials, setCredentials] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const credentialModes = sourceType?.configuration?.credentialModes ?? [];
  const selectedCredentialMode = credentialModes.find(
    (candidate) => candidate.id === credentialMode
  ) ?? credentialModes[0];
  const connectionMode = sourceType?.configuration?.defaultConnectionMode ?? "direct";
  const requiredConfigurationReady = sourceType?.configuration?.fields.every((field) =>
    !field.required || Boolean((configuration[field.key] ?? field.defaultValue)?.trim())
  ) ?? false;
  const requiredCredentialsReady = selectedCredentialMode?.fields.every((field) =>
    !field.required || Boolean(credentials[field.key]?.trim())
  ) ?? true;
  const canSubmit = Boolean(sourceType && name.trim() && requiredConfigurationReady && requiredCredentialsReady);

  const submit = async () => {
    if (!sourceType || !canSubmit) return;
    setPending(true);
    setError("");
    try {
      const response = await createDataConnectionSource({
        projectId,
        source: pipelineSimpleSourceRequest({
          sourceId: `source-${window.crypto.randomUUID()}`,
          sourceType,
          name: name.trim(),
          locationPath,
          connectionMode,
          credentialMode: selectedCredentialMode?.id ?? "none",
          configuration
        })
      });
      const credentialValues = pipelineSimpleSourceCredentialValues(credentials);
      if (credentialValues) {
        await rotateDataConnectionSourceCredential({
          projectId,
          sourceId: response.projectedSource.id,
          values: credentialValues,
          label: `${response.projectedSource.name} source credential`
        });
      }
      onCreated(response);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : i18n.t("pipeline.sourceConfig.failed"));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="pipeline-simple-source-form">
      {error ? <Callout intent="danger">{error}</Callout> : null}
      <FormGroup label={i18n.t("pipeline.sourceConfig.type")}>
        <HTMLSelect
          fill
          value={sourceTypeId}
          onChange={(event) => {
            const nextSourceTypeId = (event.target as HTMLSelectElement | null)?.value ?? "";
            setSourceTypeId(nextSourceTypeId);
            setConfiguration({});
            setCredentials({});
            setCredentialMode("");
          }}
        >
          {configurableTypes.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
          ))}
        </HTMLSelect>
      </FormGroup>
      {sourceType?.runtimeSummary ? <Callout intent="primary">{sourceType.runtimeSummary}</Callout> : null}
      <FormGroup label={i18n.t("pipeline.sourceConfig.name")}>
        <InputGroup
          value={name}
          onChange={(event) => setName((event.target as HTMLInputElement | null)?.value ?? "")}
        />
      </FormGroup>
      {(sourceType?.configuration?.fields ?? []).map((field) => (
        <FormGroup
          helperText={field.description}
          key={field.key}
          label={field.label}
          labelInfo={field.required ? i18n.t("pipeline.sourceConfig.required") : undefined}
        >
          <InputGroup
            type={field.type === "secret" ? "password" : field.type === "number" ? "number" : "text"}
            value={configuration[field.key] ?? field.defaultValue ?? ""}
            onChange={(event) => {
              const value = (event.target as HTMLInputElement | null)?.value ?? "";
              setConfiguration((current) => ({ ...current, [field.key]: value }));
            }}
          />
        </FormGroup>
      ))}
      {credentialModes.length > 1 ? (
        <FormGroup label={i18n.t("pipeline.sourceConfig.credentialMode")}>
          <HTMLSelect
            fill
            value={selectedCredentialMode?.id ?? ""}
            onChange={(event) => setCredentialMode((event.target as HTMLSelectElement | null)?.value ?? "")}
          >
            {credentialModes.map((mode) => (
              <option key={mode.id} value={mode.id}>{mode.label}</option>
            ))}
          </HTMLSelect>
        </FormGroup>
      ) : null}
      {(selectedCredentialMode?.fields ?? []).map((field) => (
        <FormGroup key={field.key} label={field.label} labelInfo={field.required ? i18n.t("pipeline.sourceConfig.required") : undefined}>
          <InputGroup
            type="password"
            value={credentials[field.key] ?? ""}
            onChange={(event) => {
              const value = (event.target as HTMLInputElement | null)?.value ?? "";
              setCredentials((current) => ({ ...current, [field.key]: value }));
            }}
          />
        </FormGroup>
      ))}
      {!configurableTypes.length ? (
        <Callout>{i18n.t("pipeline.sourceConfig.none")}</Callout>
      ) : null}
      <div className="pipeline-simple-source-form__actions">
        <Button disabled={pending} onClick={onCancel}>{i18n.t("common.cancel")}</Button>
        <Button disabled={!canSubmit || pending} intent="primary" loading={pending} onClick={submit}>
          {i18n.t("pipeline.sourceConfig.create")}
        </Button>
      </div>
    </div>
  );
}
