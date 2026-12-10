import { Button, Callout, Card, Checkbox, FormGroup, HTMLSelect, Icon, InputGroup, Intent, Radio, Switch, Tag, TextArea } from "@blueprintjs/core";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { useI18n } from "../../../i18n/context";
import type {
  AipAccessMode,
  AipAccessPolicy,
  AipEmbeddingRequestFormat,
  AipLlmConnectionTestResponse,
  AipModelCapability,
  AipModelCredentialsResponse,
  AipProviderConnection,
  AipRegisteredModel,
  AipRegisteredModelKind,
  AipRegisteredModelProvider,
  AipRegisteredModelStatus,
  AipSpeechResponseFormat,
  PlatformSecretMetadata,
  PlatformSecretRef,
  PlatformSecretScope
} from "../../../shared/types";
import {
  defaultProviderAuthMode,
  labelFromModel,
  nowIso,
  providerDefaultsForKind,
  providerDisplayName
} from "./ModelRegistryModel";

export type CredentialWritePermissions = {
  canWriteUserCredential: boolean;
  canWritePlatformCredential: boolean;
};

const modelProviderOptions: AipRegisteredModelProvider[] = [
  "deepseek",
  "openai_compatible",
  "openai_mimo",
  "openai",
  "azure_openai",
  "anthropic",
  "google",
  "local"
];

const modelCapabilityOptions: AipModelCapability[] = [
  "chat",
  "tools",
  "reasoning",
  "vision",
  "audio_input",
  "audio_output",
  "video",
  "speech_synthesis",
  "embeddings"
];
const embeddingRequestFormatOptions: AipEmbeddingRequestFormat[] = ["input_only", "openai"];
const embeddingRequestFormatLabels: Record<AipEmbeddingRequestFormat, "aipControl.requestFormat.input_only" | "aipControl.requestFormat.openai"> = {
  input_only: "aipControl.requestFormat.input_only",
  openai: "aipControl.requestFormat.openai"
};

const accessModes: Array<{
  mode: AipAccessMode;
  titleKey: "aipControl.accessEveryone" | "aipControl.accessGroups" | "aipControl.accessNobody";
  descriptionKey: "aipControl.accessEveryoneDescription" | "aipControl.accessGroupsDescription" | "aipControl.accessNobodyDescription";
}> = [
  { mode: "everyone", titleKey: "aipControl.accessEveryone", descriptionKey: "aipControl.accessEveryoneDescription" },
  { mode: "groups", titleKey: "aipControl.accessGroups", descriptionKey: "aipControl.accessGroupsDescription" },
  { mode: "nobody", titleKey: "aipControl.accessNobody", descriptionKey: "aipControl.accessNobodyDescription" }
];

function optionalNumber(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

function modelWithUpdate(model: AipRegisteredModel, patch: Partial<AipRegisteredModel>): AipRegisteredModel {
  return {
    ...model,
    ...patch,
    updatedAt: nowIso()
  };
}

function capabilitiesForModelKind(kind: AipRegisteredModelKind, capabilities: readonly AipModelCapability[] = []): AipModelCapability[] {
  if (kind === "embedding") return ["embeddings"];
  if (kind === "speech") return ["speech_synthesis"];
  const next = capabilities.filter((capability) => capability !== "embeddings");
  return next.includes("chat") ? [...new Set(next)] : ["chat", ...new Set(next)];
}

function defaultCredentialScope(
  model: AipRegisteredModel,
  permissions: CredentialWritePermissions
): PlatformSecretScope {
  return defaultCredentialScopeForRefs(model.credentialRefs, permissions);
}

function defaultCredentialScopeForRefs(
  credentialRefs: readonly PlatformSecretRef[] | undefined,
  permissions: CredentialWritePermissions
): PlatformSecretScope {
  const credentialRef = primaryCredentialRef(credentialRefs);
  if (credentialRef?.scope === "platform" && permissions.canWritePlatformCredential) return "platform";
  if (credentialRef?.scope === "user" && permissions.canWriteUserCredential) return "user";
  if (permissions.canWriteUserCredential) return "user";
  if (permissions.canWritePlatformCredential) return "platform";
  return "user";
}

function primaryModelCredentialRef(model: AipRegisteredModel): PlatformSecretRef | undefined {
  return primaryCredentialRef(model.credentialRefs);
}

function primaryProviderCredentialRef(connection: AipProviderConnection | undefined): PlatformSecretRef | undefined {
  return primaryCredentialRef(connection?.credentialRefs);
}

function primaryCredentialRef(credentialRefs: readonly PlatformSecretRef[] | undefined): PlatformSecretRef | undefined {
  return credentialRefs?.[0];
}

function providerConnectionForModel(
  model: AipRegisteredModel,
  providerConnections: readonly AipProviderConnection[]
): AipProviderConnection | undefined {
  const connectionId = model.providerConnectionId?.trim() || model.provider;
  return providerConnections.find((connection) => connection.id === connectionId)
    ?? providerConnections.find((connection) => connection.provider === model.provider && connection.kind === model.kind)
    ?? providerConnections.find((connection) => connection.provider === model.provider);
}

export function AccessPolicySection({
  description,
  policy,
  title,
  onChange
}: {
  description: string;
  policy: AipAccessPolicy;
  title: string;
  onChange: (policy: AipAccessPolicy) => void;
}) {
  const i18n = useI18n();
  return (
    <section className="aip-control-card">
      <header>
        <h2>{title}</h2>
      </header>
      <div className="aip-control-card-body">
        <p>{description}</p>
        <div className="aip-control-access-options" role="radiogroup" aria-label={title}>
          {accessModes.map((option) => (
            <label className={`aip-control-access-option${policy.mode === option.mode ? " is-selected" : ""}`} key={option.mode}>
              <Radio
                checked={policy.mode === option.mode}
                name={title}
                value={option.mode}
                onChange={() => onChange({ ...policy, mode: option.mode })}
              />
              <span className="aip-control-radio-dot" aria-hidden="true" />
              <span>
                <strong>{i18n.t(option.titleKey)}</strong>
                <small>{i18n.t(option.descriptionKey)}</small>
              </span>
            </label>
          ))}
        </div>
      </div>
    </section>
  );
}

export function AdvancedSettings({
  aipEnabled,
  allowExperimentalModels,
  canManageConfiguration,
  geoRestriction,
  onAipEnabledChange,
  onExperimentalModelsChange
}: {
  aipEnabled: boolean;
  allowExperimentalModels: boolean;
  canManageConfiguration: boolean;
  geoRestriction: string;
  onAipEnabledChange: (value: boolean) => void;
  onExperimentalModelsChange: (value: boolean) => void;
}) {
  const i18n = useI18n();
  return (
    <section className="aip-control-card">
      <header>
        <h2>{i18n.t("aipControl.advanced")}</h2>
      </header>
      <div className="aip-control-card-body aip-control-advanced-body">
        <SettingsRow label={i18n.t("aipControl.geoRestriction")} note={i18n.t("aipControl.geoRestrictionDescription")}>
          <strong>{geoRestriction}</strong>
        </SettingsRow>
        <SettingsRow label={i18n.t("aipControl.aipEnabled")} note={i18n.t("aipControl.aipEnablementDescription")}>
          <Switch checked={aipEnabled} disabled={!canManageConfiguration} large onChange={(event) => onAipEnabledChange(event.currentTarget.checked)} />
        </SettingsRow>
        <SettingsRow label={i18n.t("aipControl.experimentalModels")} note={i18n.t("aipControl.experimentalModelsDescription")}>
          <Switch checked={allowExperimentalModels} disabled={!canManageConfiguration} large onChange={(event) => onExperimentalModelsChange(event.currentTarget.checked)} />
        </SettingsRow>
      </div>
    </section>
  );
}

export function SettingsRow({
  children,
  label,
  note
}: {
  children: ReactNode;
  label: string;
  note?: string;
}) {
  return (
    <div className="aip-control-settings-row">
      <div>
        <strong>{label}</strong>
        {note ? <p>{note}</p> : null}
      </div>
      <div className="aip-control-settings-row-control">{children}</div>
    </div>
  );
}

export function ProviderConnectionRegistry({
  canManageConfiguration,
  connections,
  credentialPermissions,
  palantirModelAccess,
  registeredModelAccess,
  savingCredentialProviderId,
  onPalantirModelAccessChange,
  onRegisteredModelAccessChange,
  onAddConnection,
  onConnectionChange,
  onRemoveConnection,
  onSaveCredential
}: {
  canManageConfiguration: boolean;
  connections: AipProviderConnection[];
  credentialPermissions: CredentialWritePermissions;
  palantirModelAccess: AipAccessPolicy;
  registeredModelAccess: AipAccessPolicy;
  savingCredentialProviderId: string | null;
  onPalantirModelAccessChange: (policy: AipAccessPolicy) => void;
  onRegisteredModelAccessChange: (policy: AipAccessPolicy) => void;
  onAddConnection: () => void;
  onConnectionChange: (index: number, connection: AipProviderConnection) => void;
  onRemoveConnection: (index: number, connection: AipProviderConnection) => void;
  onSaveCredential: (connection: AipProviderConnection, apiKey: string, scope: PlatformSecretScope) => void | Promise<void>;
}) {
  const i18n = useI18n();
  return (
    <section className="aip-control-card">
      <header>
        <h2>{i18n.t("aipControl.providerConnections")}</h2>
        <Button disabled={!canManageConfiguration} icon="plus" minimal small onClick={onAddConnection}>
          {i18n.t("aipControl.addProviderConnection")}
        </Button>
      </header>
      <div className="aip-control-card-body">
        <p>{i18n.t("aipControl.providerConnectionsDescription")}</p>
        <div className="aip-control-provider-access-grid">
          <InlineAccessPolicy
            canManageConfiguration={canManageConfiguration}
            description={i18n.t("aipControl.palantirAccessDescription")}
            policy={palantirModelAccess}
            title={i18n.t("aipControl.palantirAccess")}
            onChange={onPalantirModelAccessChange}
          />
          <InlineAccessPolicy
            canManageConfiguration={canManageConfiguration}
            description={i18n.t("aipControl.registeredAccessDescription")}
            policy={registeredModelAccess}
            title={i18n.t("aipControl.registeredAccess")}
            onChange={onRegisteredModelAccessChange}
          />
        </div>
        <div className="aip-control-provider-connection-list">
          {connections.map((connection, index) => (
            <ProviderConnectionRow
              canManageConfiguration={canManageConfiguration}
              connection={connection}
              credentialPermissions={credentialPermissions}
              index={index}
              key={`${connection.id}-${index}`}
              saving={savingCredentialProviderId === connection.id}
              onConnectionChange={onConnectionChange}
              onRemoveConnection={onRemoveConnection}
              onSaveCredential={onSaveCredential}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

function InlineAccessPolicy({
  canManageConfiguration,
  description,
  policy,
  title,
  onChange
}: {
  canManageConfiguration: boolean;
  description: string;
  policy: AipAccessPolicy;
  title: string;
  onChange: (policy: AipAccessPolicy) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="aip-control-provider-access-policy">
      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
      <div className="aip-control-access-options compact" role="radiogroup" aria-label={title}>
        {accessModes.map((option) => (
          <label className={`aip-control-access-option${policy.mode === option.mode ? " is-selected" : ""}`} key={option.mode}>
            <Radio
              checked={policy.mode === option.mode}
              disabled={!canManageConfiguration}
              name={title}
              value={option.mode}
              onChange={() => onChange({ ...policy, mode: option.mode })}
            />
            <span className="aip-control-radio-dot" aria-hidden="true" />
            <span>
              <strong>{i18n.t(option.titleKey)}</strong>
              <small>{i18n.t(option.descriptionKey)}</small>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

function ProviderConnectionRow({
  canManageConfiguration,
  connection,
  credentialPermissions,
  index,
  saving,
  onConnectionChange,
  onRemoveConnection,
  onSaveCredential
}: {
  canManageConfiguration: boolean;
  connection: AipProviderConnection;
  credentialPermissions: CredentialWritePermissions;
  index: number;
  saving: boolean;
  onConnectionChange: (index: number, connection: AipProviderConnection) => void;
  onRemoveConnection: (index: number, connection: AipProviderConnection) => void;
  onSaveCredential: (connection: AipProviderConnection, apiKey: string, scope: PlatformSecretScope) => void | Promise<void>;
}) {
  const i18n = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [credentialValue, setCredentialValue] = useState("");
  const [credentialEditing, setCredentialEditing] = useState(false);
  const [credentialScope, setCredentialScope] = useState<PlatformSecretScope>(() =>
    defaultCredentialScopeForRefs(connection.credentialRefs, credentialPermissions)
  );
  useEffect(() => {
    setCredentialScope(defaultCredentialScopeForRefs(connection.credentialRefs, credentialPermissions));
    setCredentialValue("");
    setCredentialEditing(false);
  }, [
    credentialPermissions.canWritePlatformCredential,
    credentialPermissions.canWriteUserCredential,
    connection.credentialRefs?.[0]?.ref,
    connection.credentialRefs?.[0]?.scope
  ]);
  const update = (patch: Partial<AipProviderConnection>) => onConnectionChange(index, {
    ...connection,
    ...patch,
    updatedAt: nowIso()
  });
  const hasAnyCredentialWritePermission = credentialPermissions.canWritePlatformCredential
    || credentialPermissions.canWriteUserCredential;
  const canSaveSelectedCredentialScope = credentialScope === "platform"
    ? credentialPermissions.canWritePlatformCredential
    : credentialPermissions.canWriteUserCredential;
  const credentialRef = primaryProviderCredentialRef(connection);
  const credentialNotRequired = connection.authMode === "none" || connection.provider === "local";
  const hasConfiguredCredential = credentialRef?.status === "configured";
  const credentialInputValue = hasConfiguredCredential && !credentialEditing && !credentialValue ? "********" : credentialValue;
  const credentialStatusLabel = credentialRef?.status === "configured"
    ? i18n.t("aipControl.providerCredentialConfigured", {
      scope: credentialRef.scope === "platform"
        ? i18n.t("aipControl.credentialScopePlatform")
        : i18n.t("aipControl.credentialScopeUser")
    })
    : credentialNotRequired
      ? i18n.t("aipControl.providerCredentialNotRequired")
      : i18n.t("aipControl.providerCredentialNotConfigured");

  return (
    <Card className={`aip-control-provider-connection-row${expanded ? " is-expanded" : " is-collapsed"}`}>
      <div className="aip-control-model-row-summary">
        <div>
          <strong>{connection.displayName}</strong>
          <small>{connection.provider} / {connection.apiBase ?? i18n.t("aipControl.inheritedFromRuntime")}</small>
        </div>
        <div className="aip-control-model-tags">
          <Tag minimal intent={connection.kind === "chat" ? Intent.PRIMARY : Intent.NONE}>
            {i18n.t(`aipControl.modelKind.${connection.kind}`)}
          </Tag>
          <Tag minimal intent={connection.status === "enabled" ? Intent.SUCCESS : Intent.WARNING}>{i18n.status(connection.status)}</Tag>
          {credentialRef?.status === "configured" ? (
            <Tag minimal intent={Intent.SUCCESS}>{i18n.t("aipControl.credentialConfiguredShort")}</Tag>
          ) : credentialNotRequired ? (
            <Tag minimal>{i18n.t("aipControl.credentialNotRequired")}</Tag>
          ) : (
            <Tag minimal intent={Intent.WARNING}>{i18n.t("aipControl.credentialMissingShort")}</Tag>
          )}
          <Button
            aria-label={i18n.t("aipControl.removeProviderConnection")}
            disabled={!canManageConfiguration}
            icon="trash"
            intent={Intent.DANGER}
            minimal
            small
            title={i18n.t("aipControl.removeProviderConnection")}
            onClick={() => onRemoveConnection(index, connection)}
          />
          <Button
            aria-expanded={expanded}
            aria-label={i18n.t(expanded ? "aipControl.collapseProviderDetails" : "aipControl.expandProviderDetails")}
            icon={expanded ? "chevron-up" : "chevron-down"}
            minimal
            small
            title={i18n.t(expanded ? "aipControl.collapseProviderDetails" : "aipControl.expandProviderDetails")}
            onClick={() => setExpanded((current) => !current)}
          />
        </div>
      </div>
      {expanded ? (
        <>
          <div className="aip-control-provider-connection-editor">
        <FormGroup label={i18n.t("aipControl.modelKind")}>
          <HTMLSelect
            disabled={!canManageConfiguration}
            fill
            value={connection.kind}
            onChange={(event) => {
              const kind = event.currentTarget.value as AipRegisteredModelKind;
              const defaults = providerDefaultsForKind(kind, connection.provider);
              update({
                kind,
                apiBase: defaults.apiBase ?? connection.apiBase,
                authMode: defaultProviderAuthMode(kind, connection.provider)
              });
            }}
          >
            <option value="chat">{i18n.t("aipControl.modelKind.chat")}</option>
            <option value="omni">{i18n.t("aipControl.modelKind.omni")}</option>
            <option value="embedding">{i18n.t("aipControl.modelKind.embedding")}</option>
            <option value="speech">{i18n.t("aipControl.modelKind.speech")}</option>
          </HTMLSelect>
        </FormGroup>
        <FormGroup label={i18n.t("aipControl.displayName")}>
          <InputGroup disabled={!canManageConfiguration} value={connection.displayName} onChange={(event) => update({ displayName: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("aipControl.provider")}>
          <HTMLSelect
            disabled={!canManageConfiguration}
            fill
            value={connection.provider}
            onChange={(event) => {
              const provider = event.currentTarget.value as AipRegisteredModelProvider;
              const defaults = providerDefaultsForKind(connection.kind, provider);
              update({
                provider,
                displayName: providerDisplayName(provider),
                apiBase: defaults.apiBase ?? connection.apiBase,
                authMode: defaultProviderAuthMode(connection.kind, provider)
              });
            }}
          >
            {modelProviderOptions.map((provider) => <option key={provider} value={provider}>{providerDisplayName(provider)} ({provider})</option>)}
          </HTMLSelect>
        </FormGroup>
        <FormGroup label={i18n.t("aipControl.apiBase")}>
          <InputGroup
            autoComplete="url"
            disabled={!canManageConfiguration}
            inputMode="url"
            name={`aip-provider-api-base-${connection.id}`}
            type="url"
            value={connection.apiBase ?? ""}
            onChange={(event) => update({ apiBase: event.currentTarget.value || undefined })}
          />
        </FormGroup>
        <FormGroup label={i18n.t("aipControl.status")}>
          <HTMLSelect disabled={!canManageConfiguration} fill value={connection.status} onChange={(event) => update({ status: event.currentTarget.value as AipRegisteredModelStatus })}>
            <option value="enabled">{i18n.t("aipControl.enabled")}</option>
            <option value="disabled">{i18n.t("aipControl.disabled")}</option>
          </HTMLSelect>
        </FormGroup>
        <FormGroup label={i18n.t("aipControl.authenticationMode")}>
          <HTMLSelect
            disabled={!canManageConfiguration || connection.provider === "local"}
            fill
            value={connection.authMode ?? defaultProviderAuthMode(connection.kind, connection.provider)}
            onChange={(event) => update({ authMode: event.currentTarget.value as "api_key" | "api_key_header" | "none" })}
          >
            <option value="api_key">{i18n.t("aipControl.authenticationMode.apiKey")}</option>
            <option value="api_key_header">{i18n.t("aipControl.authenticationMode.apiKeyHeader")}</option>
            <option value="none">{i18n.t("aipControl.authenticationMode.none")}</option>
          </HTMLSelect>
        </FormGroup>
          </div>
          <div className="aip-control-model-credential">
        <strong>{i18n.t("aipControl.providerCredential")}</strong>
        <div className="aip-control-model-credential-row">
          <HTMLSelect disabled={credentialNotRequired} fill value={credentialScope} onChange={(event) => setCredentialScope(event.currentTarget.value as PlatformSecretScope)}>
            {credentialPermissions.canWriteUserCredential ? (
              <option value="user">{i18n.t("aipControl.credentialScopeUser")}</option>
            ) : null}
            {credentialPermissions.canWritePlatformCredential ? (
              <option value="platform">{i18n.t("aipControl.credentialScopePlatform")}</option>
            ) : null}
            {!hasAnyCredentialWritePermission ? (
              <option value="user">{i18n.t("aipControl.credentialScopeUser")}</option>
            ) : null}
          </HTMLSelect>
          <InputGroup
            autoComplete="new-password"
            disabled={credentialNotRequired}
            name={`aip-provider-api-key-${connection.id}`}
            placeholder={i18n.t("aipControl.providerCredentialPlaceholder")}
            type="password"
            value={credentialInputValue}
            onChange={(event) => {
              setCredentialEditing(true);
              setCredentialValue(event.currentTarget.value);
            }}
            onFocus={() => {
              if (hasConfiguredCredential && !credentialEditing && !credentialValue) {
                setCredentialEditing(true);
              }
            }}
            onBlur={() => {
              if (!credentialValue) {
                setCredentialEditing(false);
              }
            }}
          />
          <Button
            disabled={credentialNotRequired || !credentialValue.trim() || !canSaveSelectedCredentialScope}
            icon="key"
            loading={saving}
            small
            onClick={() => {
              const nextCredentialValue = credentialValue;
              setCredentialValue("");
              setCredentialEditing(false);
              void onSaveCredential(connection, nextCredentialValue, credentialScope);
            }}
          >
            {i18n.t("aipControl.saveCredential")}
          </Button>
        </div>
        <small>{credentialStatusLabel}</small>
          </div>
        </>
      ) : null}
    </Card>
  );
}

export function ModelRegistry({
  addLabel,
  additionalAddActions = [],
  canManageConfiguration,
  credentialPermissions,
  defaultModelId,
  defaultModelLabel,
  kind,
  includedKinds,
  modelTestResults,
  models,
  providerConnections,
  savingCredentialModelId,
  title,
  testingModelId,
  onAddModel,
  onDefaultModelChange,
  onModelChange,
  onRemoveModel,
  onSaveCredential,
  onTestModel
}: {
  addLabel: string;
  additionalAddActions?: Array<{ kind: AipRegisteredModelKind; label: string }>;
  canManageConfiguration: boolean;
  credentialPermissions: CredentialWritePermissions;
  defaultModelId: string;
  defaultModelLabel: string;
  kind: AipRegisteredModelKind;
  includedKinds?: AipRegisteredModelKind[];
  modelTestResults: Record<string, AipLlmConnectionTestResponse>;
  models: AipRegisteredModel[];
  providerConnections: AipProviderConnection[];
  savingCredentialModelId: string | null;
  title: string;
  testingModelId: string | null;
  onAddModel: (kind: AipRegisteredModelKind) => void;
  onDefaultModelChange: (value: string) => void;
  onModelChange: (index: number, model: AipRegisteredModel) => void;
  onRemoveModel: (index: number) => void;
  onSaveCredential: (index: number, model: AipRegisteredModel, apiKey: string, scope: PlatformSecretScope) => void | Promise<void>;
  onTestModel: (index: number, model: AipRegisteredModel) => void;
}) {
  const i18n = useI18n();
  const visibleKinds = includedKinds ?? [kind];
  const modelEntries = models
    .map((model, index) => ({ index, model }))
    .filter((entry) => visibleKinds.includes(entry.model.kind));
  return (
    <section className="aip-control-card">
      <header>
        <h2>{title}</h2>
        <div className="aip-control-registry-actions">
          <Button disabled={!canManageConfiguration} icon="plus" minimal small onClick={() => onAddModel(kind)}>{addLabel}</Button>
          {additionalAddActions.map((action) => (
            <Button disabled={!canManageConfiguration} icon="plus" key={action.kind} minimal small onClick={() => onAddModel(action.kind)}>
              {action.label}
            </Button>
          ))}
        </div>
      </header>
      <div className="aip-control-card-body">
        <FormGroup className="aip-control-registry-default" label={defaultModelLabel}>
          <HTMLSelect disabled={!canManageConfiguration} fill value={defaultModelId} onChange={(event) => onDefaultModelChange(event.currentTarget.value)}>
            {modelEntries.map(({ model }) => (
              <option key={model.id} value={model.id}>{model.displayName}</option>
            ))}
          </HTMLSelect>
        </FormGroup>
        <div className="aip-control-model-list">
          {modelEntries.map(({ model, index }) => (
            <ModelRow
              canManageConfiguration={canManageConfiguration}
              index={index}
              key={`${model.id}-${index}`}
              model={model}
              providerConnections={providerConnections}
              selected={model.id === defaultModelId}
              testResult={modelTestResults[model.id]}
              testing={testingModelId === model.id}
              credentialSaving={savingCredentialModelId === model.id}
              credentialPermissions={credentialPermissions}
              onDefaultModelChange={onDefaultModelChange}
              onModelChange={onModelChange}
              onRemoveModel={onRemoveModel}
              onSaveCredential={onSaveCredential}
              onTestModel={onTestModel}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

export function ModelCredentialInventory({
  credentials,
  error,
  loading,
  deletingCredentialRef,
  visibility,
  onDeleteCredential,
  onRefresh
}: {
  credentials: PlatformSecretMetadata[];
  error: string | null;
  loading: boolean;
  deletingCredentialRef: string | null;
  visibility: AipModelCredentialsResponse["visibility"];
  onDeleteCredential: (credential: PlatformSecretMetadata) => void;
  onRefresh: () => void;
}) {
  const i18n = useI18n();
  return (
    <section className="aip-control-credential-inventory" aria-label={i18n.t("aipControl.credentialsInventory")}>
      <header>
        <div>
          <h3>{i18n.t("aipControl.credentialsInventory")}</h3>
          <p>
            {visibility === "all"
              ? i18n.t("aipControl.credentialsInventoryAll")
              : i18n.t("aipControl.credentialsInventoryVisible")}
          </p>
        </div>
        <Button icon="refresh" loading={loading} minimal small onClick={onRefresh}>
          {i18n.t("common.refresh")}
        </Button>
      </header>
      {error ? <Callout intent={Intent.DANGER}>{error}</Callout> : null}
      {credentials.length ? (
        <div className="aip-control-credential-table" role="table">
          <div className="aip-control-credential-table__header" role="row">
            <span>{i18n.t("aipControl.credentialScope")}</span>
            <span>{i18n.t("aipControl.credentialOwner")}</span>
            <span>{i18n.t("aipControl.credentialLabel")}</span>
            <span>{i18n.t("aipControl.credentialActions")}</span>
            <span>{i18n.t("aipControl.credentialUpdated")}</span>
          </div>
          {credentials.map((credential) => (
            <div className="aip-control-credential-table__row" key={credential.ref} role="row">
              <span>
                <Tag minimal intent={credential.scope === "platform" ? Intent.PRIMARY : Intent.SUCCESS}>
                  {credential.scope === "platform"
                    ? i18n.t("aipControl.credentialScopePlatform")
                    : i18n.t("aipControl.credentialScopeUser")}
                </Tag>
              </span>
              <span>{credentialOwnerLabel(credential, i18n.t("aipControl.credentialOwnerPlatform"))}</span>
              <span title={credential.ref}>{credential.label ?? credential.ref}</span>
              <span className="aip-control-credential-table__actions">
                <Button
                  icon="trash"
                  intent={Intent.DANGER}
                  loading={deletingCredentialRef === credential.ref}
                  minimal
                  small
                  title={i18n.t("aipControl.deleteCredential")}
                  onClick={() => onDeleteCredential(credential)}
                >
                  {i18n.t("aipControl.deleteCredential")}
                </Button>
              </span>
              <span>
                {dateTimeLabel(credential.updatedAt, i18n)}
                {credential.updatedBy ? <small>{i18n.t("aipControl.credentialUpdatedBy", { actor: credential.updatedBy })}</small> : null}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="aip-control-credential-empty">
          {loading ? i18n.t("aipControl.credentialsLoading") : i18n.t("aipControl.credentialsEmpty")}
        </p>
      )}
    </section>
  );
}

function credentialOwnerLabel(credential: PlatformSecretMetadata, platformLabel: string): string {
  if (credential.scope === "platform") return platformLabel;
  return credential.ownerUsername ?? credential.ownerUserId ?? "-";
}

function dateTimeLabel(value: string | undefined, i18n: ReturnType<typeof useI18n>): string {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return i18n.dateTime(date);
}

function ModelRow({
  canManageConfiguration,
  index,
  model,
  providerConnections,
  selected,
  testResult,
  testing,
  credentialSaving,
  credentialPermissions,
  onDefaultModelChange,
  onModelChange,
  onRemoveModel,
  onSaveCredential,
  onTestModel
}: {
  canManageConfiguration: boolean;
  index: number;
  model: AipRegisteredModel;
  providerConnections: AipProviderConnection[];
  selected: boolean;
  testResult?: AipLlmConnectionTestResponse;
  testing: boolean;
  credentialSaving: boolean;
  credentialPermissions: CredentialWritePermissions;
  onDefaultModelChange: (value: string) => void;
  onModelChange: (index: number, model: AipRegisteredModel) => void;
  onRemoveModel: (index: number) => void;
  onSaveCredential: (index: number, model: AipRegisteredModel, apiKey: string, scope: PlatformSecretScope) => void | Promise<void>;
  onTestModel: (index: number, model: AipRegisteredModel) => void;
}) {
  const i18n = useI18n();
  const isActiveDefault = selected && model.status === "enabled";
  const [expanded, setExpanded] = useState(false);
  const visibleCapabilities = expanded ? model.capabilities : model.capabilities.slice(0, 2);
  const hiddenCapabilityCount = model.capabilities.length - visibleCapabilities.length;
  const [credentialValue, setCredentialValue] = useState("");
  const [credentialEditing, setCredentialEditing] = useState(false);
  const [credentialScope, setCredentialScope] = useState<PlatformSecretScope>(() =>
    defaultCredentialScope(model, credentialPermissions)
  );
  useEffect(() => {
    setCredentialScope(defaultCredentialScope(model, credentialPermissions));
    setCredentialValue("");
    setCredentialEditing(false);
  }, [
    credentialPermissions.canWritePlatformCredential,
    credentialPermissions.canWriteUserCredential,
    model.credentialRefs?.[0]?.ref,
    model.credentialRefs?.[0]?.scope
  ]);
  const update = (patch: Partial<AipRegisteredModel>) => onModelChange(index, modelWithUpdate(model, patch));
  const updateProvider = (provider: AipRegisteredModelProvider) => {
    const defaults = providerDefaultsForKind(model.kind, provider);
    update({
      provider,
      providerConnectionId: model.kind === "speech" ? `${provider}-speech` : model.kind === "omni" ? `${provider}-omni` : provider,
      apiBase: defaults.apiBase,
      apiPath: defaults.apiPath,
      requestFormat: defaults.requestFormat,
      speech: model.kind === "speech" ? { defaultVoice: "", responseFormat: "wav", speed: 1 } : undefined,
      capabilities: capabilitiesForModelKind(model.kind, defaults.capabilities ?? model.capabilities),
      model: ""
    });
  };
  const updateProviderConnection = (connectionId: string) => {
    const connection = providerConnections.find((candidate) => candidate.id === connectionId);
    if (!connection) return;
    update({
      provider: connection.provider,
      providerConnectionId: connection.id,
      apiBase: connection.apiBase
    });
  };
  const toggleCapability = (capability: AipModelCapability) => {
    if (
      (model.kind === "embedding" && capability === "embeddings")
      || (model.kind === "speech" && capability === "speech_synthesis")
      || ((model.kind === "chat" || model.kind === "omni") && capability === "chat")
    ) return;
    const capabilities = model.capabilities.includes(capability)
      ? model.capabilities.filter((item) => item !== capability)
      : [...model.capabilities, capability];
    update({ capabilities: capabilitiesForModelKind(model.kind, capabilities) });
  };
  const canSaveSelectedCredentialScope = credentialScope === "platform"
    ? credentialPermissions.canWritePlatformCredential
    : credentialPermissions.canWriteUserCredential;
  const hasAnyCredentialWritePermission = credentialPermissions.canWritePlatformCredential
    || credentialPermissions.canWriteUserCredential;
  const primaryCredentialRef = primaryModelCredentialRef(model);
  const providerConnection = providerConnectionForModel(model, providerConnections);
  const credentialNotRequired = providerConnection?.authMode === "none" || model.provider === "local";
  const inheritedCredentialRef = primaryProviderCredentialRef(providerConnection);
  const hasConfiguredCredential = primaryCredentialRef?.status === "configured";
  const credentialInputValue = hasConfiguredCredential && !credentialEditing && !credentialValue ? "********" : credentialValue;
  const credentialStatusLabel = primaryCredentialRef?.status === "configured"
    ? i18n.t("aipControl.modelCredentialOverrideConfigured", {
      scope: primaryCredentialRef.scope === "platform"
        ? i18n.t("aipControl.credentialScopePlatform")
        : i18n.t("aipControl.credentialScopeUser")
    })
    : inheritedCredentialRef?.status === "configured"
      ? i18n.t("aipControl.modelCredentialInherited", {
        provider: providerConnection?.displayName ?? model.provider,
        scope: inheritedCredentialRef.scope === "platform"
          ? i18n.t("aipControl.credentialScopePlatform")
          : i18n.t("aipControl.credentialScopeUser")
      })
      : credentialNotRequired
        ? i18n.t("aipControl.providerCredentialNotRequired")
        : i18n.t("aipControl.modelCredentialInheritedMissing", {
          provider: providerConnection?.displayName ?? model.provider
        });
  const credentialBoundaryLabel = !hasAnyCredentialWritePermission
    ? i18n.t("aipControl.credentialNoWritePermission")
    : credentialPermissions.canWritePlatformCredential
      ? i18n.t("aipControl.credentialPlatformPermissionNote")
      : i18n.t("aipControl.credentialPrivateAccountNote");

  return (
    <Card className={`aip-control-model-row${expanded ? " is-expanded" : " is-collapsed"}${selected ? " is-selected" : ""}${isActiveDefault ? " is-active-default" : ""}${model.status === "enabled" ? " is-enabled" : ""}`}>
      <div className="aip-control-model-row-summary">
        <div>
          <strong>{model.displayName}</strong>
          <small>{model.provider} / {model.model}</small>
        </div>
        <div className="aip-control-model-tags">
          {selected ? <Tag minimal intent={Intent.PRIMARY}>{i18n.t("aipControl.default")}</Tag> : null}
          <Tag minimal>{i18n.t(`aipControl.modelKind.${model.kind}`)}</Tag>
          <Tag minimal intent={model.status === "enabled" ? Intent.SUCCESS : Intent.WARNING}>{i18n.status(model.status)}</Tag>
          {model.experimental ? <Tag minimal intent={Intent.WARNING}>{i18n.t("aipControl.experimental")}</Tag> : null}
          {testResult ? (
            <Tag minimal intent={testResult.ok ? Intent.SUCCESS : Intent.DANGER}>
              {i18n.status(testResult.status)}
            </Tag>
          ) : null}
          {visibleCapabilities.map((capability) => <Tag key={capability} minimal>{capability}</Tag>)}
          {hiddenCapabilityCount > 0 ? <Tag minimal>+{hiddenCapabilityCount}</Tag> : null}
          <Button
            aria-expanded={expanded}
            aria-label={i18n.t(expanded ? "aipControl.collapseModelDetails" : "aipControl.expandModelDetails")}
            icon={expanded ? "chevron-up" : "chevron-down"}
            minimal
            small
            title={i18n.t(expanded ? "aipControl.collapseModelDetails" : "aipControl.expandModelDetails")}
            onClick={() => setExpanded((current) => !current)}
          />
        </div>
      </div>
      {expanded ? (
        <>
      {testResult ? (
        <div className={`aip-control-model-test-result${testResult.ok ? " is-ready" : " is-failed"}`}>
          <Icon icon={testResult.ok ? "tick-circle" : "error"} />
          <span>
            {testResult.ok
              ? i18n.t("aipControl.testResultReady", { model: testResult.model, duration: testResult.durationMs })
              : i18n.t("aipControl.testResultFailed", { error: testResult.error ?? testResult.status })}
          </span>
        </div>
      ) : null}
      <div className="aip-control-model-editor">
        <FormGroup label={i18n.t("aipControl.displayName")}>
          <InputGroup disabled={!canManageConfiguration} value={model.displayName} onChange={(event) => update({ displayName: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("aipControl.modelId")}>
          <InputGroup disabled={!canManageConfiguration} value={model.id} onChange={(event) => update({ id: event.currentTarget.value })} />
        </FormGroup>
        {(model.kind === "chat" || model.kind === "omni") ? (
          <FormGroup label={i18n.t("aipControl.modelKind")}>
            <HTMLSelect
              disabled={!canManageConfiguration}
              fill
              value={model.kind}
              onChange={(event) => {
                const kind = event.currentTarget.value as "chat" | "omni";
                update({
                  kind,
                  capabilities: capabilitiesForModelKind(kind, model.capabilities)
                });
              }}
            >
              <option value="chat">{i18n.t("aipControl.modelKind.chat")}</option>
              <option value="omni">{i18n.t("aipControl.modelKind.omni")}</option>
            </HTMLSelect>
          </FormGroup>
        ) : null}
        <FormGroup label={i18n.t("aipControl.providerConnection")}>
          {providerConnections.length ? (
            <HTMLSelect
              disabled={!canManageConfiguration}
              fill
              value={providerConnection?.id ?? ""}
              onChange={(event) => updateProviderConnection(event.currentTarget.value)}
            >
              {!providerConnection ? <option disabled value="">{model.provider}</option> : null}
              {providerConnections.map((connection) => (
                <option key={connection.id} value={connection.id}>
                  {connection.displayName} · {connection.provider}
                </option>
              ))}
            </HTMLSelect>
          ) : (
            <HTMLSelect disabled={!canManageConfiguration} fill value={model.provider} onChange={(event) => updateProvider(event.currentTarget.value as AipRegisteredModelProvider)}>
              {modelProviderOptions.map((provider) => <option key={provider} value={provider}>{providerDisplayName(provider)} ({provider})</option>)}
            </HTMLSelect>
          )}
        </FormGroup>
        <FormGroup label={i18n.t("aipControl.modelName")}>
          <InputGroup disabled={!canManageConfiguration} value={model.model} onChange={(event) => update({ model: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("aipControl.apiBase")}>
          <InputGroup
            autoComplete="url"
            disabled={!canManageConfiguration}
            inputMode="url"
            name={`aip-model-api-base-${model.id}`}
            type="url"
            value={model.apiBase ?? ""}
            onChange={(event) => update({ apiBase: event.currentTarget.value || undefined })}
          />
        </FormGroup>
        {model.kind === "embedding" ? (
          <>
            <FormGroup label={i18n.t("aipControl.apiPath")}>
              <InputGroup disabled={!canManageConfiguration} value={model.apiPath ?? ""} onChange={(event) => update({ apiPath: event.currentTarget.value || undefined })} />
            </FormGroup>
            <FormGroup label={i18n.t("aipControl.requestFormat")}>
              <HTMLSelect
                disabled={!canManageConfiguration}
                fill
                value={model.requestFormat ?? "input_only"}
                onChange={(event) => update({ requestFormat: event.currentTarget.value as AipEmbeddingRequestFormat })}
              >
                {embeddingRequestFormatOptions.map((format) => (
                  <option key={format} value={format}>{i18n.t(embeddingRequestFormatLabels[format])}</option>
                ))}
              </HTMLSelect>
            </FormGroup>
          </>
        ) : null}
        {model.kind === "speech" ? (
          <>
            <FormGroup label={i18n.t("aipControl.apiPath")}>
              <InputGroup disabled={!canManageConfiguration} value={model.apiPath ?? "/audio/speech"} onChange={(event) => update({ apiPath: event.currentTarget.value || undefined })} />
            </FormGroup>
            <FormGroup label={i18n.t("aipControl.speech.defaultVoice")}>
              <InputGroup
                disabled={!canManageConfiguration}
                value={model.speech?.defaultVoice ?? ""}
                onChange={(event) => update({ speech: { defaultVoice: event.currentTarget.value, responseFormat: model.speech?.responseFormat ?? "wav", speed: model.speech?.speed ?? 1 } })}
              />
            </FormGroup>
            <FormGroup label={i18n.t("aipControl.speech.responseFormat")}>
              <HTMLSelect
                disabled={!canManageConfiguration}
                fill
                value={model.speech?.responseFormat ?? "wav"}
                onChange={(event) => update({ speech: { defaultVoice: model.speech?.defaultVoice ?? "", responseFormat: event.currentTarget.value as AipSpeechResponseFormat, speed: model.speech?.speed ?? 1 } })}
              >
                {(["wav", "mp3", "opus", "aac", "flac", "pcm"] as AipSpeechResponseFormat[]).map((format) => <option key={format} value={format}>{format.toUpperCase()}</option>)}
              </HTMLSelect>
            </FormGroup>
            <FormGroup label={i18n.t("aipControl.speech.speed")}>
              <InputGroup
                disabled={!canManageConfiguration}
                min={0.25}
                max={4}
                step={0.05}
                type="number"
                value={String(model.speech?.speed ?? 1)}
                onChange={(event) => update({ speech: { defaultVoice: model.speech?.defaultVoice ?? "", responseFormat: model.speech?.responseFormat ?? "wav", speed: optionalNumber(event.currentTarget.value) ?? 1 } })}
              />
            </FormGroup>
          </>
        ) : null}
        <div className="aip-control-model-credential">
          <strong>{i18n.t("aipControl.modelCredentialOverride")}</strong>
          <div className="aip-control-model-credential-row">
            <HTMLSelect disabled={credentialNotRequired} fill value={credentialScope} onChange={(event) => setCredentialScope(event.currentTarget.value as PlatformSecretScope)}>
              {credentialPermissions.canWriteUserCredential ? (
                <option value="user">{i18n.t("aipControl.credentialScopeUser")}</option>
              ) : null}
              {credentialPermissions.canWritePlatformCredential ? (
                <option value="platform">{i18n.t("aipControl.credentialScopePlatform")}</option>
              ) : null}
              {!hasAnyCredentialWritePermission ? (
                <option value="user">{i18n.t("aipControl.credentialScopeUser")}</option>
              ) : null}
            </HTMLSelect>
            <InputGroup
              autoComplete="new-password"
              disabled={credentialNotRequired}
              name={`aip-model-api-key-${model.id}`}
              placeholder={i18n.t("aipControl.modelCredentialOverridePlaceholder")}
              type="password"
              value={credentialInputValue}
              onChange={(event) => {
                setCredentialEditing(true);
                setCredentialValue(event.currentTarget.value);
              }}
              onFocus={() => {
                if (hasConfiguredCredential && !credentialEditing && !credentialValue) {
                  setCredentialEditing(true);
                }
              }}
              onBlur={() => {
                if (!credentialValue) {
                  setCredentialEditing(false);
                }
              }}
            />
            <Button
              disabled={credentialNotRequired || !model.id || !credentialValue.trim() || !canSaveSelectedCredentialScope}
              icon="key"
              loading={credentialSaving}
              small
              onClick={() => {
                const nextCredentialValue = credentialValue;
                setCredentialValue("");
                setCredentialEditing(false);
                void onSaveCredential(index, model, nextCredentialValue, credentialScope);
              }}
            >
              {i18n.t("aipControl.saveCredential")}
            </Button>
          </div>
          <small>{credentialStatusLabel}</small>
          {providerConnection ? (
            <small>
              {i18n.t("aipControl.modelProviderConnection", { provider: providerConnection.displayName })}
            </small>
          ) : null}
          <small>{credentialBoundaryLabel}</small>
        </div>
        <FormGroup label={i18n.t("aipControl.status")}>
          <HTMLSelect disabled={!canManageConfiguration} fill value={model.status} onChange={(event) => update({ status: event.currentTarget.value as AipRegisteredModelStatus })}>
            <option value="enabled">{i18n.t("aipControl.enabled")}</option>
            <option value="disabled">{i18n.t("aipControl.disabled")}</option>
          </HTMLSelect>
        </FormGroup>
        {model.kind !== "speech" ? <FormGroup label={i18n.t("aipControl.contextWindow")}>
          <InputGroup
            disabled={!canManageConfiguration}
            min={1}
            type="number"
            value={model.contextWindow === undefined ? "" : String(model.contextWindow)}
            onChange={(event) => update({ contextWindow: optionalNumber(event.currentTarget.value) })}
          />
        </FormGroup> : null}
        {(model.kind === "chat" || model.kind === "omni") ? <FormGroup label={i18n.t("aipControl.maxOutputTokens")}>
          <InputGroup
            disabled={!canManageConfiguration}
            min={1}
            type="number"
            value={model.maxOutputTokens === undefined ? "" : String(model.maxOutputTokens)}
            onChange={(event) => update({ maxOutputTokens: optionalNumber(event.currentTarget.value) })}
          />
        </FormGroup> : null}
        {(model.kind === "chat" || model.kind === "omni") ? <FormGroup label={i18n.t("aipControl.temperature")}>
          <InputGroup
            disabled={!canManageConfiguration}
            max={2}
            min={0}
            step={0.1}
            type="number"
            value={model.temperature === undefined ? "" : String(model.temperature)}
            onChange={(event) => update({ temperature: optionalNumber(event.currentTarget.value) })}
          />
        </FormGroup> : null}
        {(model.kind === "chat" || model.kind === "omni") ? <FormGroup label={i18n.t("aipControl.thinkingMode")}>
          <HTMLSelect
            disabled={!canManageConfiguration}
            fill
            value={model.thinkingMode ?? ""}
            onChange={(event) => update({
              thinkingMode: event.currentTarget.value === "enabled" || event.currentTarget.value === "disabled"
                ? event.currentTarget.value
                : undefined
            })}
          >
            <option value="">{i18n.t("aipControl.thinkingModeDefault")}</option>
            <option value="enabled">{i18n.t("aipControl.enabled")}</option>
            <option value="disabled">{i18n.t("aipControl.disabled")}</option>
          </HTMLSelect>
        </FormGroup> : null}
        <FormGroup className="aip-control-model-editor-wide" label={i18n.t("aipControl.notes")}>
          <TextArea disabled={!canManageConfiguration} fill value={model.notes ?? ""} onChange={(event) => update({ notes: event.currentTarget.value || undefined })} />
        </FormGroup>
        <div className="aip-control-model-capabilities">
          <strong>{i18n.t("aipControl.capabilities")}</strong>
          <div>
            {modelCapabilityOptions.map((capability) => (
              <Checkbox
                checked={model.capabilities.includes(capability)}
                disabled={!canManageConfiguration || (model.kind === "embedding" && capability === "embeddings") || (model.kind === "speech" && capability === "speech_synthesis") || ((model.kind === "chat" || model.kind === "omni") && capability === "chat")}
                key={capability}
                label={capability}
                onChange={() => toggleCapability(capability)}
              />
            ))}
          </div>
        </div>
        <div className="aip-control-model-experimental">
          <Switch checked={model.experimental === true} disabled={!canManageConfiguration} label={i18n.t("aipControl.experimental")} onChange={(event) => update({ experimental: event.currentTarget.checked })} />
        </div>
      </div>
      <div className="aip-control-model-row-actions">
        <Button disabled={!canManageConfiguration || !model.id} icon="pulse" loading={testing} minimal small onClick={() => onTestModel(index, model)}>
          {i18n.t("aipControl.testModel")}
        </Button>
        <Button disabled={!canManageConfiguration || selected || !model.id} icon="tick" minimal small onClick={() => onDefaultModelChange(model.id)}>
          {model.kind === "embedding"
            ? i18n.t("aipControl.makeDefaultEmbedding")
            : model.kind === "speech"
              ? i18n.t("aipControl.makeDefaultSpeech")
              : i18n.t("aipControl.makeDefaultChat")}
        </Button>
        <Button disabled={!canManageConfiguration || (selected && model.status === "enabled")} icon="trash" intent={Intent.DANGER} minimal small onClick={() => onRemoveModel(index)}>
          {i18n.t("aipControl.removeModel")}
        </Button>
      </div>
        </>
      ) : null}
    </Card>
  );
}
