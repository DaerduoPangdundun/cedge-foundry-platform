import { Alert, Button, Callout, Card, Checkbox, Collapse, FormGroup, HTMLSelect, Icon, InputGroup, Intent, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { apiDelete, apiGet, apiPatch, apiPost } from "../../../../shared/api";
import { mergeKeyedItems } from "../../../../shared/mergeKeyedItems";
import { useI18n } from "../../../../i18n/context";
import type {
  PlatformAuthCreateIdentitySourceRequest,
  PlatformAuthIdentitySource,
  PlatformAuthIdentitySourceDeleteResponse,
  PlatformAuthIdentitySourceResponse,
  PlatformAuthIdentitySourcesResponse,
  PlatformAuthSessionResponse,
  PlatformAuthUpdateIdentitySourceRequest
} from "../../../../shared/types";
import {
  AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION,
  sessionHasPlatformPermission
} from "../../shared/access";
import {
  identitySourceDirectoryPath,
  loadCompleteIdentitySourceDirectory
} from "../../shared/authDirectories";
import {
  identityAuthenticationLabel,
  identityProvisioningLabel,
  identitySourceTypeLabel,
  joinListInput,
  isOptimisticConcurrencyConflict,
  serviceAccountErrorMessage,
  splitListInput,
  upsertIdentitySource
} from "../../shared/utils";
import { IdentitySourceProtocolFields } from "./IdentitySourceProtocolFields";
import {
  emptyIdentitySourceProtocolDraft,
  identitySourceProtocolDraftFromSource,
  identitySourceProtocolRequest
} from "./identitySourceProtocolModel";
import { buildIdentitySourceRegistryCsv, identitySourceRegistryDateSlug } from "./identitySourceRegistryExport";

export function ControlPanelAuthentication({ authSession }: { authSession: PlatformAuthSessionResponse | null }) {
  const i18n = useI18n();
  const canManageIdentitySources = sessionHasPlatformPermission(authSession, AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION);
  const [identitySources, setIdentitySources] = useState<PlatformAuthIdentitySource[]>([]);
  const [directorySummary, setDirectorySummary] = useState<PlatformAuthIdentitySourcesResponse["summary"] | null>(null);
  const [directoryPage, setDirectoryPage] = useState<PlatformAuthIdentitySourcesResponse["page"] | null>(null);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [loadingIdentity, setLoadingIdentity] = useState(false);
  const [loadingMoreIdentity, setLoadingMoreIdentity] = useState(false);
  const [savingIdentity, setSavingIdentity] = useState(false);
  const [deleteIdentityConfirmOpen, setDeleteIdentityConfirmOpen] = useState(false);
  const [createIdentitySourceOpen, setCreateIdentitySourceOpen] = useState(false);
  const [deletingIdentitySource, setDeletingIdentitySource] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [versionConflict, setVersionConflict] = useState(false);
  const [newIdentitySource, setNewIdentitySource] = useState({
    name: "",
    realmId: "",
    displayName: "",
    description: "",
    type: "oidc" as PlatformAuthIdentitySource["type"],
    authenticationMode: "external_sso" as PlatformAuthIdentitySource["authenticationMode"],
    userProvisioning: "just_in_time" as PlatformAuthIdentitySource["userProvisioning"],
    groupProvisioning: "external_managed" as PlatformAuthIdentitySource["groupProvisioning"],
    emailDomains: "",
    protocol: emptyIdentitySourceProtocolDraft(),
    loginEnabled: true
  });
  const [editIdentitySource, setEditIdentitySource] = useState({
    displayName: "",
    description: "",
    status: "active" as PlatformAuthIdentitySource["status"],
    authenticationMode: "external_sso" as PlatformAuthIdentitySource["authenticationMode"],
    userProvisioning: "just_in_time" as PlatformAuthIdentitySource["userProvisioning"],
    groupProvisioning: "external_managed" as PlatformAuthIdentitySource["groupProvisioning"],
    emailDomains: "",
    protocol: emptyIdentitySourceProtocolDraft(),
    loginEnabled: true
  });
  const selectedSource = identitySources.find((source) => source.sourceId === selectedSourceId) ?? identitySources[0] ?? null;

  function updateNewIdentitySourceForm(patch: Partial<typeof newIdentitySource>) {
    setNewIdentitySource((current) => ({ ...current, ...patch }));
  }

  function updateEditIdentitySourceForm(patch: Partial<typeof editIdentitySource>) {
    setEditIdentitySource((current) => ({ ...current, ...patch }));
  }

  async function loadAuthentication(append = false, signal?: AbortSignal) {
    setError(null);
    if (!canManageIdentitySources) {
      setIdentitySources([]);
      setLoadingIdentity(false);
      return;
    }
    append ? setLoadingMoreIdentity(true) : setLoadingIdentity(true);
    const cursor = append ? directoryPage?.nextCursor : undefined;
    await apiGet<PlatformAuthIdentitySourcesResponse>(
      identitySourceDirectoryPath(cursor),
      signal ? { signal } : undefined
    )
      .then((response) => {
        if (signal?.aborted) return;
        setIdentitySources((current) => append
          ? mergeKeyedItems(current, response.items, (source) => source.sourceId)
          : response.items);
        setDirectorySummary(response.summary);
        setDirectoryPage(response.page);
        setSelectedSourceId((current) =>
          append || (current && response.items.some((source) => source.sourceId === current))
            ? current
            : response.items[0]?.sourceId ?? null
        );
      })
      .catch((sourceError) => {
        if (!signal?.aborted) {
          setError(serviceAccountErrorMessage(sourceError, i18n.t("controlPanel.authentication.sourcesLoadFailed")));
        }
      })
      .finally(() => {
        if (!signal?.aborted) append ? setLoadingMoreIdentity(false) : setLoadingIdentity(false);
      });
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadAuthentication(false, controller.signal);
    return () => controller.abort();
  }, [canManageIdentitySources]);

  useEffect(() => {
    if (!selectedSource) {
      setEditIdentitySource({
        displayName: "",
        description: "",
        status: "active",
        authenticationMode: "external_sso",
        userProvisioning: "just_in_time",
        groupProvisioning: "external_managed",
        emailDomains: "",
        protocol: emptyIdentitySourceProtocolDraft(),
        loginEnabled: true
      });
      return;
    }
    setEditIdentitySource({
      displayName: selectedSource.displayName,
      description: selectedSource.description ?? "",
      status: selectedSource.status,
      authenticationMode: selectedSource.authenticationMode,
      userProvisioning: selectedSource.userProvisioning,
      groupProvisioning: selectedSource.groupProvisioning,
      emailDomains: joinListInput(selectedSource.emailDomains),
      protocol: identitySourceProtocolDraftFromSource(selectedSource),
      loginEnabled: selectedSource.loginEnabled
    });
  }, [selectedSource?.sourceId]);

  async function createIdentitySource() {
    const name = newIdentitySource.name.trim();
    const realmId = newIdentitySource.realmId.trim() || name;
    if (!name || !realmId) {
      setError(i18n.t("controlPanel.authentication.sourceNameRequired"));
      return;
    }
    setSavingIdentity(true);
    setError(null);
    setMessage(null);
    const body: PlatformAuthCreateIdentitySourceRequest = {
      name,
      realmId,
      displayName: newIdentitySource.displayName.trim() || name,
      description: newIdentitySource.description.trim() || undefined,
      type: newIdentitySource.type,
      status: newIdentitySource.loginEnabled ? "active" : "disabled",
      authenticationMode: newIdentitySource.authenticationMode,
      userProvisioning: newIdentitySource.userProvisioning,
      groupProvisioning: newIdentitySource.groupProvisioning,
      managedInPlatform: newIdentitySource.userProvisioning === "platform_managed",
      loginEnabled: newIdentitySource.loginEnabled,
      emailDomains: splitListInput(newIdentitySource.emailDomains),
      ...identitySourceProtocolRequest(newIdentitySource.type, newIdentitySource.protocol)
    };
    try {
      const response = await apiPost<PlatformAuthIdentitySourceResponse>("/api/auth/identity-sources", body);
      setIdentitySources((current) => upsertIdentitySource(current, response.source));
      setSelectedSourceId(response.source.sourceId);
      setNewIdentitySource({
        name: "",
        realmId: "",
        displayName: "",
        description: "",
        type: "oidc",
        authenticationMode: "external_sso",
        userProvisioning: "just_in_time",
        groupProvisioning: "external_managed",
        emailDomains: "",
        protocol: emptyIdentitySourceProtocolDraft(),
        loginEnabled: true
      });
      setCreateIdentitySourceOpen(false);
      setMessage(i18n.t("controlPanel.authentication.sourceCreated"));
    } catch (createError) {
      setError(serviceAccountErrorMessage(createError, i18n.t("controlPanel.authentication.sourceCreateFailed")));
    } finally {
      setSavingIdentity(false);
    }
  }

  async function updateSelectedIdentitySource(patch: Partial<PlatformAuthUpdateIdentitySourceRequest> = {}) {
    if (!selectedSource || selectedSource.type === "internal") return;
    setSavingIdentity(true);
    setError(null);
    setMessage(null);
    const body: PlatformAuthUpdateIdentitySourceRequest = {
      expectedUpdatedAt: selectedSource.updatedAt,
      displayName: editIdentitySource.displayName.trim() || selectedSource.name,
      description: editIdentitySource.description.trim() || undefined,
      status: editIdentitySource.status,
      authenticationMode: editIdentitySource.authenticationMode,
      userProvisioning: editIdentitySource.userProvisioning,
      groupProvisioning: editIdentitySource.groupProvisioning,
      managedInPlatform: editIdentitySource.userProvisioning === "platform_managed",
      loginEnabled: editIdentitySource.loginEnabled,
      emailDomains: splitListInput(editIdentitySource.emailDomains),
      ...identitySourceProtocolRequest(selectedSource.type, editIdentitySource.protocol),
      ...patch
    };
    try {
      const response = await apiPatch<PlatformAuthIdentitySourceResponse>(
        `/api/auth/identity-sources/${encodeURIComponent(selectedSource.sourceId)}`,
        body
      );
      setIdentitySources((current) => upsertIdentitySource(current, response.source));
      setMessage(i18n.t("controlPanel.authentication.sourceUpdated"));
    } catch (updateError) {
      setVersionConflict(isOptimisticConcurrencyConflict(updateError));
      setError(serviceAccountErrorMessage(updateError, i18n.t("controlPanel.authentication.sourceUpdateFailed")));
    } finally {
      setSavingIdentity(false);
    }
  }

  async function toggleSelectedIdentityLogin() {
    if (!selectedSource || selectedSource.type === "internal") return;
    await updateSelectedIdentitySource({ loginEnabled: !selectedSource.loginEnabled });
  }

  async function deleteSelectedIdentitySource() {
    if (!selectedSource || selectedSource.type === "internal") return;
    setDeletingIdentitySource(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiDelete<PlatformAuthIdentitySourceDeleteResponse>(
        `/api/auth/identity-sources/${encodeURIComponent(selectedSource.sourceId)}`,
        { expectedUpdatedAt: selectedSource.updatedAt }
      );
      setIdentitySources((current) => {
        const next = current.filter((source) => source.sourceId !== response.sourceId);
        setSelectedSourceId(next[0]?.sourceId ?? null);
        return next;
      });
      setDeleteIdentityConfirmOpen(false);
      setMessage(i18n.t("controlPanel.authentication.sourceDeleted"));
    } catch (deleteError) {
      setVersionConflict(isOptimisticConcurrencyConflict(deleteError));
      setError(serviceAccountErrorMessage(deleteError, i18n.t("controlPanel.authentication.sourceDeleteFailed")));
    } finally {
      setDeletingIdentitySource(false);
    }
  }

  async function exportAuthenticationCsv() {
    setLoadingIdentity(true);
    setError(null);
    try {
      const sources = await loadCompleteIdentitySourceDirectory();
      const blob = new Blob([buildIdentitySourceRegistryCsv(sources)], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `control-panel-authentication-${identitySourceRegistryDateSlug(new Date())}.csv`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(serviceAccountErrorMessage(exportError, i18n.t("controlPanel.authentication.sourcesLoadFailed")));
    } finally {
      setLoadingIdentity(false);
    }
  }

  return (
    <>
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("controlPanel.authentication.deleteSource")}
        icon="trash"
        intent={Intent.DANGER}
        isOpen={deleteIdentityConfirmOpen}
        loading={deletingIdentitySource}
        onCancel={() => setDeleteIdentityConfirmOpen(false)}
        onConfirm={() => void deleteSelectedIdentitySource()}
      >
        <p>
          {i18n.t("controlPanel.authentication.deleteSourceConfirm", {
            name: selectedSource?.displayName || selectedSource?.name || ""
          })}
        </p>
      </Alert>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("controlPanel.authentication.title")}</h1>
            <p>{i18n.t("controlPanel.authentication.subtitle")}</p>
          </div>
          <div className="control-panel-authentication-header-actions">
            <Button icon="download" disabled={!identitySources.length} loading={loadingIdentity} onClick={() => void exportAuthenticationCsv()}>
              {i18n.t("controlPanel.authentication.download")}
            </Button>
            <Button icon="refresh" loading={loadingIdentity} onClick={() => void loadAuthentication(false)}>
              {i18n.t("controlPanel.authentication.refresh")}
            </Button>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        <Callout icon="shield" title={i18n.t("controlPanel.authentication.credentialBoundaryTitle")}>
          {i18n.t("controlPanel.authentication.credentialBoundaryDescription")}
        </Callout>
        {!canManageIdentitySources ? (
          <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.authentication.permissionTitle")}>
            {i18n.t("controlPanel.authentication.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("controlPanel.authentication.errorTitle")}>{error}</Callout> : null}
        {versionConflict ? (
          <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.concurrency.title")}>
            <p>{i18n.t("controlPanel.concurrency.description")}</p>
            <Button icon="refresh" onClick={() => { setVersionConflict(false); void loadAuthentication(); }}>
              {i18n.t("controlPanel.concurrency.refresh")}
            </Button>
          </Callout>
        ) : null}
        {message ? <Callout intent={Intent.SUCCESS} title={i18n.t("controlPanel.authentication.messageTitle")}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("controlPanel.authentication.metrics")}>
          <div>
            <strong>{directorySummary?.total ?? identitySources.length}</strong>
            <span>{i18n.t("controlPanel.authentication.identitySources")}</span>
          </div>
          <div>
            <strong>{directorySummary?.loginEnabled ?? 0}</strong>
            <span>{i18n.t("controlPanel.authentication.loginEnabled")}</span>
          </div>
          <div>
            <strong>{directorySummary?.external ?? 0}</strong>
            <span>{i18n.t("controlPanel.authentication.externalSources")}</span>
          </div>
        </section>

        {canManageIdentitySources ? (
          <section className="control-panel-home-panel">
            <header className="control-panel-service-create-header">
              <div>
                <h2>{i18n.t("controlPanel.authentication.createSourceTitle")}</h2>
                <span>{i18n.t("controlPanel.authentication.createSourceHint")}</span>
              </div>
              <Button
                className="control-panel-service-create-toggle"
                icon={createIdentitySourceOpen ? "chevron-up" : "plus"}
                intent={Intent.PRIMARY}
                small
                onClick={() => setCreateIdentitySourceOpen((current) => !current)}
              >
                {createIdentitySourceOpen
                  ? i18n.t("common.close")
                  : i18n.t("controlPanel.authentication.createSourceTitle")}
              </Button>
            </header>
            <Collapse isOpen={createIdentitySourceOpen} keepChildrenMounted={false}>
              <div className="control-panel-service-form">
              <FormGroup label={i18n.t("controlPanel.authentication.sourceName")}>
                <InputGroup value={newIdentitySource.name} onChange={(event) => updateNewIdentitySourceForm({ name: event.currentTarget.value })} placeholder="corporate-sso" />
              </FormGroup>
              <FormGroup label={i18n.t("controlPanel.authentication.realmId")}>
                <InputGroup value={newIdentitySource.realmId} onChange={(event) => updateNewIdentitySourceForm({ realmId: event.currentTarget.value })} placeholder="corporate" />
              </FormGroup>
              <FormGroup label={i18n.t("controlPanel.authentication.displayName")}>
                <InputGroup value={newIdentitySource.displayName} onChange={(event) => updateNewIdentitySourceForm({ displayName: event.currentTarget.value })} />
              </FormGroup>
              <FormGroup label={i18n.t("controlPanel.authentication.type")}>
                <HTMLSelect fill value={newIdentitySource.type} onChange={(event) => updateNewIdentitySourceForm({ type: event.currentTarget.value as PlatformAuthIdentitySource["type"] })}>
                  <option value="oidc">{i18n.t("controlPanel.authentication.typeOidc")}</option>
                  <option value="saml">{i18n.t("controlPanel.authentication.typeSaml")}</option>
                  <option value="adfs">{i18n.t("controlPanel.authentication.typeAdfs")}</option>
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("controlPanel.authentication.userProvisioning")}>
                <HTMLSelect fill value={newIdentitySource.userProvisioning} onChange={(event) => updateNewIdentitySourceForm({ userProvisioning: event.currentTarget.value as PlatformAuthIdentitySource["userProvisioning"] })}>
                  <option value="just_in_time">{i18n.t("controlPanel.authentication.justInTime")}</option>
                  <option value="external_managed">{i18n.t("controlPanel.authentication.externalManaged")}</option>
                  <option value="platform_managed">{i18n.t("controlPanel.authentication.platformManaged")}</option>
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("controlPanel.authentication.groupProvisioning")}>
                <HTMLSelect fill value={newIdentitySource.groupProvisioning} onChange={(event) => updateNewIdentitySourceForm({ groupProvisioning: event.currentTarget.value as PlatformAuthIdentitySource["groupProvisioning"] })}>
                  <option value="external_managed">{i18n.t("controlPanel.authentication.externalManaged")}</option>
                  <option value="platform_managed">{i18n.t("controlPanel.authentication.platformManaged")}</option>
                  <option value="just_in_time">{i18n.t("controlPanel.authentication.justInTime")}</option>
                </HTMLSelect>
              </FormGroup>
              <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.authentication.description")}>
                <TextArea fill rows={2} value={newIdentitySource.description} onChange={(event) => updateNewIdentitySourceForm({ description: event.currentTarget.value })} />
              </FormGroup>
              <FormGroup label={i18n.t("controlPanel.authentication.emailDomains")}>
                <InputGroup value={newIdentitySource.emailDomains} onChange={(event) => updateNewIdentitySourceForm({ emailDomains: event.currentTarget.value })} placeholder="example.com, example.org" />
              </FormGroup>
              <IdentitySourceProtocolFields
                disabled={false}
                sourceType={newIdentitySource.type}
                value={newIdentitySource.protocol}
                onChange={(protocol) => updateNewIdentitySourceForm({
                  protocol: { ...newIdentitySource.protocol, ...protocol }
                })}
              />
              <Checkbox
                className="control-panel-auth-check"
                checked={newIdentitySource.loginEnabled}
                label={i18n.t("controlPanel.authentication.enableLogin")}
                onChange={(event) => updateNewIdentitySourceForm({ loginEnabled: event.currentTarget.checked })}
              />
              <small className="control-panel-auth-check-hint">
                {i18n.t("controlPanel.authentication.createLoginHint")}
              </small>
              <div className="control-panel-service-form-actions">
                <Button intent="primary" loading={savingIdentity} onClick={() => void createIdentitySource()}>{i18n.t("controlPanel.authentication.createSource")}</Button>
              </div>
              </div>
            </Collapse>
          </section>
        ) : null}

        <section className="control-panel-service-layout">
          <section className="control-panel-home-panel">
            <header>
              <h2>{i18n.t("controlPanel.authentication.providerDirectory")}</h2>
              <span>{loadingIdentity ? i18n.t("common.loading") : i18n.t("controlPanel.authentication.providerDirectoryHint")}</span>
            </header>
            <div className="control-panel-service-list">
              {identitySources.length ? identitySources.map((source) => (
                <Card
                  className={`control-panel-service-list-item${selectedSource?.sourceId === source.sourceId ? " is-selected" : ""}`}
                  interactive
                  key={source.sourceId}
                  onClick={() => setSelectedSourceId(source.sourceId)}
                >
                  <span className="control-panel-task-card-icon"><Icon icon={source.type === "internal" ? "database" : "cloud"} /></span>
                  <span>
                    <strong>{source.displayName}</strong>
                    <em>{identitySourceTypeLabel(source.type, i18n)} / {source.realmId}</em>
                    <small>{source.emailDomains?.length ? source.emailDomains.join(", ") : i18n.t("controlPanel.authentication.noDomains")}</small>
                  </span>
                  <Tag minimal intent={source.status === "active" ? "success" : "warning"}>
                    {source.loginEnabled ? i18n.t("controlPanel.authentication.loginEnabledShort") : i18n.t("controlPanel.authentication.loginPaused")}
                  </Tag>
                </Card>
              )) : (
                <p className="control-panel-home-empty">
                  {canManageIdentitySources ? i18n.t("controlPanel.authentication.noSources") : i18n.t("controlPanel.authentication.sourcesHidden")}
                </p>
              )}
              {directoryPage?.nextCursor !== null ? (
                <Button
                  className="control-panel-service-load-more"
                  icon="more"
                  loading={loadingMoreIdentity}
                  onClick={() => void loadAuthentication(true)}
                >
                  {i18n.t("controlPanel.authentication.loadMore")}
                </Button>
              ) : null}
            </div>
          </section>

          <section className="control-panel-home-panel">
            <header>
              <h2>{selectedSource ? selectedSource.displayName : i18n.t("controlPanel.authentication.providerDetail")}</h2>
              {selectedSource && selectedSource.type !== "internal" ? (
                <div className="control-panel-service-header-actions">
                  <Button icon={selectedSource.loginEnabled ? "pause" : "play"} loading={savingIdentity} onClick={() => void toggleSelectedIdentityLogin()}>
                    {selectedSource.loginEnabled ? i18n.t("controlPanel.authentication.pauseLogin") : i18n.t("controlPanel.authentication.enableLogin")}
                  </Button>
                  <Button
                    icon="trash"
                    intent={Intent.DANGER}
                    loading={deletingIdentitySource}
                    onClick={() => setDeleteIdentityConfirmOpen(true)}
                  >
                    {i18n.t("controlPanel.authentication.deleteSource")}
                  </Button>
                </div>
              ) : null}
            </header>
            {selectedSource ? (
              <div className="control-panel-service-detail">
                {selectedSource.type === "internal" ? (
                  <Callout intent={Intent.PRIMARY} title={i18n.t("controlPanel.authentication.internalSourceTitle")}>
                    {i18n.t("controlPanel.authentication.internalSourceDescription")}
                  </Callout>
                ) : null}
                <div className="control-panel-service-summary">
                  <span>
                    <strong>{i18n.t("controlPanel.authentication.authenticationMode")}</strong>
                    <em>{identityAuthenticationLabel(selectedSource.authenticationMode, i18n)}</em>
                  </span>
                  <span>
                    <strong>{i18n.t("controlPanel.authentication.users")}</strong>
                    <em>{selectedSource.userCount}</em>
                  </span>
                  <span>
                    <strong>{i18n.t("controlPanel.authentication.groups")}</strong>
                    <em>{selectedSource.groupCount}</em>
                  </span>
                </div>
                <div className="control-panel-service-form control-panel-service-edit-form">
                  <FormGroup label={i18n.t("controlPanel.authentication.displayName")}>
                    <InputGroup disabled={selectedSource.type === "internal"} value={editIdentitySource.displayName} onChange={(event) => updateEditIdentitySourceForm({ displayName: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("controlPanel.authentication.status")}>
                    <HTMLSelect fill disabled={selectedSource.type === "internal"} value={editIdentitySource.status} onChange={(event) => updateEditIdentitySourceForm({ status: event.currentTarget.value as PlatformAuthIdentitySource["status"] })}>
                      <option value="active">{i18n.t("controlPanel.authentication.active")}</option>
                      <option value="disabled">{i18n.t("controlPanel.authentication.disabled")}</option>
                    </HTMLSelect>
                  </FormGroup>
                  <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.authentication.description")}>
                    <TextArea fill disabled={selectedSource.type === "internal"} rows={2} value={editIdentitySource.description} onChange={(event) => updateEditIdentitySourceForm({ description: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("controlPanel.authentication.userProvisioning")}>
                    <HTMLSelect fill disabled={selectedSource.type === "internal"} value={editIdentitySource.userProvisioning} onChange={(event) => updateEditIdentitySourceForm({ userProvisioning: event.currentTarget.value as PlatformAuthIdentitySource["userProvisioning"] })}>
                      <option value="just_in_time">{i18n.t("controlPanel.authentication.justInTime")}</option>
                      <option value="external_managed">{i18n.t("controlPanel.authentication.externalManaged")}</option>
                      <option value="platform_managed">{i18n.t("controlPanel.authentication.platformManaged")}</option>
                    </HTMLSelect>
                  </FormGroup>
                  <FormGroup label={i18n.t("controlPanel.authentication.groupProvisioning")}>
                    <HTMLSelect fill disabled={selectedSource.type === "internal"} value={editIdentitySource.groupProvisioning} onChange={(event) => updateEditIdentitySourceForm({ groupProvisioning: event.currentTarget.value as PlatformAuthIdentitySource["groupProvisioning"] })}>
                      <option value="external_managed">{i18n.t("controlPanel.authentication.externalManaged")}</option>
                      <option value="platform_managed">{i18n.t("controlPanel.authentication.platformManaged")}</option>
                      <option value="just_in_time">{i18n.t("controlPanel.authentication.justInTime")}</option>
                    </HTMLSelect>
                  </FormGroup>
                  <FormGroup label={i18n.t("controlPanel.authentication.emailDomains")}>
                    <InputGroup disabled={selectedSource.type === "internal"} value={editIdentitySource.emailDomains} onChange={(event) => updateEditIdentitySourceForm({ emailDomains: event.currentTarget.value })} />
                  </FormGroup>
                  <IdentitySourceProtocolFields
                    disabled={selectedSource.type === "internal"}
                    secretPlaceholder={selectedSource.clientSecretRef?.status === "configured"
                      ? i18n.t("controlPanel.authentication.secretConfigured")
                      : undefined}
                    sourceType={selectedSource.type}
                    value={editIdentitySource.protocol}
                    onChange={(protocol) => updateEditIdentitySourceForm({
                      protocol: { ...editIdentitySource.protocol, ...protocol }
                    })}
                  />
                  <Checkbox
                    className="control-panel-auth-check"
                    checked={editIdentitySource.loginEnabled}
                    disabled={selectedSource.type === "internal"}
                    label={i18n.t("controlPanel.authentication.enableLogin")}
                    onChange={(event) => updateEditIdentitySourceForm({ loginEnabled: event.currentTarget.checked })}
                  />
                  <div className="control-panel-service-form-actions">
                    <Button intent="primary" loading={savingIdentity} disabled={selectedSource.type === "internal"} onClick={() => void updateSelectedIdentitySource()}>
                      {i18n.t("common.save")}
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <p className="control-panel-home-empty">{i18n.t("controlPanel.authentication.noSourceSelected")}</p>
            )}
          </section>
        </section>

      </div>
    </>
  );
}
