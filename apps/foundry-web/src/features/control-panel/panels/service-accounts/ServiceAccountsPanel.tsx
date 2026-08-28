import { Alert, Button, Callout, Card, Collapse, FormGroup, Icon, InputGroup, Intent, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useState } from "react";
import { apiDelete, apiGet, apiPatch, apiPost } from "../../../../shared/api";
import { mergeKeyedItems } from "../../../../shared/mergeKeyedItems";
import { useI18n } from "../../../../i18n/context";
import type {
  PlatformAuthApiKeyCreateResponse,
  PlatformAuthApiKeyRevokeResponse,
  PlatformAuthApiKeysResponse,
  PlatformAuthCreateApiKeyRequest,
  PlatformAuthCreateServiceAccountRequest,
  PlatformAuthGrantCatalogResponse,
  PlatformAuthServiceAccount,
  PlatformAuthServiceAccountDeleteResponse,
  PlatformAuthServiceAccountResponse,
  PlatformAuthServiceAccountsResponse,
  PlatformAuthSessionResponse,
  PlatformAuthUpdateServiceAccountRequest
} from "../../../../shared/types";
import { AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION, sessionHasPlatformPermission } from "../../shared/access";
import {
  loadCompleteServiceAccountDirectory,
  serviceAccountApiKeyDirectoryPath,
  serviceAccountDirectoryPath
} from "../../shared/authDirectories";
import {
  compactDateTimeLabel,
  dateTimeInputToIso,
  joinListInput,
  isOptimisticConcurrencyConflict,
  normalizeServiceAccountForUi,
  normalizeServiceAccountsForUi,
  serviceAccountErrorMessage,
  splitListInput,
  upsertServiceAccount
} from "../../shared/utils";
import { AuthorizationChoiceField } from "../permissions/AuthorizationChoiceField";
import { serviceAccountGrantOptions } from "./serviceAccountGrantOptions";
import { buildServiceAccountRegistryCsv, serviceAccountRegistryDateSlug } from "./serviceAccountRegistryExport";

export function ControlPanelServiceAccounts({
  authSession
}: {
  authSession: PlatformAuthSessionResponse | null;
}) {
  const i18n = useI18n();
  const canManage = sessionHasPlatformPermission(authSession, AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION);
  const [serviceAccounts, setServiceAccounts] = useState<PlatformAuthServiceAccount[]>([]);
  const [directorySummary, setDirectorySummary] = useState<PlatformAuthServiceAccountsResponse["summary"] | null>(null);
  const [directoryPage, setDirectoryPage] = useState<PlatformAuthServiceAccountsResponse["page"] | null>(null);
  const [grantCatalog, setGrantCatalog] = useState<PlatformAuthGrantCatalogResponse | null>(null);
  const [selectedServiceAccountId, setSelectedServiceAccountId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMoreAccounts, setLoadingMoreAccounts] = useState(false);
  const [loadingMoreApiKeys, setLoadingMoreApiKeys] = useState(false);
  const [savingServiceAccount, setSavingServiceAccount] = useState(false);
  const [deletingServiceAccount, setDeletingServiceAccount] = useState(false);
  const [savingApiKey, setSavingApiKey] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [versionConflict, setVersionConflict] = useState(false);
  const [createServiceAccountOpen, setCreateServiceAccountOpen] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [apiKeyPendingRevokeId, setApiKeyPendingRevokeId] = useState<string | null>(null);
  const [newApiKeyToken, setNewApiKeyToken] = useState<string | null>(null);
  const [newApiKey, setNewApiKey] = useState({ name: "", expiresAt: "" });
  const [newServiceAccount, setNewServiceAccount] = useState({
    name: "",
    displayName: "",
    description: "",
    roles: "",
    groups: "",
    permissions: ""
  });
  const [editForm, setEditForm] = useState({
    displayName: "",
    description: "",
    roles: "",
    groups: "",
    permissions: ""
  });
  const selectedServiceAccount =
    serviceAccounts.find((item) => item.serviceAccountId === selectedServiceAccountId) ?? null;
  const apiKeyPendingRevoke = selectedServiceAccount?.apiKeys.find(
    (apiKey) => apiKey.apiKeyId === apiKeyPendingRevokeId
  ) ?? null;
  const { roles: roleOptions, groups: groupOptions, permissions: permissionOptions } = serviceAccountGrantOptions(grantCatalog, authSession, i18n);

  function updateNewServiceAccountForm(patch: Partial<typeof newServiceAccount>) {
    setNewServiceAccount((current) => ({ ...current, ...patch }));
  }

  function updateEditForm(patch: Partial<typeof editForm>) {
    setEditForm((current) => ({ ...current, ...patch }));
  }

  function updateNewApiKeyForm(patch: Partial<typeof newApiKey>) {
    setNewApiKey((current) => ({ ...current, ...patch }));
  }

  async function loadServiceAccounts(append = false, signal?: AbortSignal) {
    if (!canManage) return;
    append ? setLoadingMoreAccounts(true) : setLoading(true);
    setError(null);
    try {
      const cursor = append ? directoryPage?.nextCursor : undefined;
      const [response, catalog] = await Promise.all([
        apiGet<PlatformAuthServiceAccountsResponse>(
          serviceAccountDirectoryPath(cursor),
          signal ? { signal } : undefined
        ),
        apiGet<PlatformAuthGrantCatalogResponse>(
          "/api/auth/grant-catalog",
          signal ? { signal } : undefined
        )
      ]);
      if (signal?.aborted) return;
      const accounts = normalizeServiceAccountsForUi(response.items);
      setServiceAccounts((current) => append
        ? mergeKeyedItems(current, accounts, (account) => account.serviceAccountId)
        : accounts);
      setDirectorySummary(response.summary);
      setDirectoryPage(response.page);
      setGrantCatalog(catalog);
      setSelectedServiceAccountId((current) =>
        append || (current && accounts.some((account) => account.serviceAccountId === current))
          ? current
          : null
      );
    } catch (loadError) {
      if (signal?.aborted) return;
      setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.serviceAccounts.loadFailed")));
    } finally {
      if (signal?.aborted) return;
      append ? setLoadingMoreAccounts(false) : setLoading(false);
    }
  }

  async function loadMoreSelectedApiKeys() {
    if (!selectedServiceAccount?.apiKeyPage.nextCursor) return;
    setLoadingMoreApiKeys(true);
    setError(null);
    const cursor = selectedServiceAccount.apiKeyPage.nextCursor;
    try {
      const response = await apiGet<PlatformAuthApiKeysResponse>(
        serviceAccountApiKeyDirectoryPath(selectedServiceAccount.serviceAccountId, cursor)
      );
      setServiceAccounts((current) => current.map((account) => account.serviceAccountId === response.serviceAccountId
        ? {
            ...account,
            apiKeys: mergeKeyedItems(account.apiKeys, response.items, (apiKey) => apiKey.apiKeyId),
            apiKeySummary: response.summary,
            apiKeyPage: response.page
          }
        : account));
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.serviceAccounts.loadFailed")));
    } finally {
      setLoadingMoreApiKeys(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadServiceAccounts(false, controller.signal);
    return () => controller.abort();
  }, [canManage]);

  useEffect(() => {
    if (!selectedServiceAccount) {
      setEditForm({ displayName: "", description: "", roles: "", groups: "", permissions: "" });
      return;
    }
    setEditForm({
      displayName: selectedServiceAccount.displayName,
      description: selectedServiceAccount.description ?? "",
      roles: joinListInput(selectedServiceAccount.roles),
      groups: joinListInput(selectedServiceAccount.groups),
      permissions: joinListInput(selectedServiceAccount.permissions)
    });
  }, [selectedServiceAccount?.serviceAccountId]);

  useEffect(() => {
    setNewApiKey({ name: "", expiresAt: "" });
    setNewApiKeyToken(null);
    setApiKeyPendingRevokeId(null);
  }, [selectedServiceAccount?.serviceAccountId]);

  async function createServiceAccount() {
    const name = newServiceAccount.name.trim();
    if (!name) {
      setError(i18n.t("controlPanel.serviceAccounts.nameRequired"));
      return;
    }
    setSavingServiceAccount(true);
    setError(null);
    setMessage(null);
    setNewApiKeyToken(null);
    const body: PlatformAuthCreateServiceAccountRequest = {
      name,
      displayName: newServiceAccount.displayName.trim() || name,
      description: newServiceAccount.description.trim() || undefined,
      roles: splitListInput(newServiceAccount.roles),
      groups: splitListInput(newServiceAccount.groups),
      permissions: splitListInput(newServiceAccount.permissions)
    };
    try {
      const response = await apiPost<PlatformAuthServiceAccountResponse>("/api/auth/service-accounts", body);
      const account = normalizeServiceAccountForUi(response.serviceAccount);
      setServiceAccounts((current) => upsertServiceAccount(current, account));
      setSelectedServiceAccountId(null);
      setNewServiceAccount({ name: "", displayName: "", description: "", roles: "", groups: "", permissions: "" });
      setCreateServiceAccountOpen(false);
      setMessage(i18n.t("controlPanel.serviceAccounts.created"));
    } catch (createError) {
      setError(serviceAccountErrorMessage(createError, i18n.t("controlPanel.serviceAccounts.createFailed")));
    } finally {
      setSavingServiceAccount(false);
    }
  }

  async function updateSelectedServiceAccount() {
    if (!selectedServiceAccount) return;
    setSavingServiceAccount(true);
    setError(null);
    setMessage(null);
    const body: PlatformAuthUpdateServiceAccountRequest = {
      expectedUpdatedAt: selectedServiceAccount.updatedAt,
      displayName: editForm.displayName.trim() || selectedServiceAccount.name,
      description: editForm.description.trim() || undefined,
      status: selectedServiceAccount.status,
      roles: splitListInput(editForm.roles),
      groups: splitListInput(editForm.groups),
      permissions: splitListInput(editForm.permissions)
    };
    try {
      const response = await apiPatch<PlatformAuthServiceAccountResponse>(
        `/api/auth/service-accounts/${encodeURIComponent(selectedServiceAccount.serviceAccountId)}`,
        body
      );
      setServiceAccounts((current) => upsertServiceAccount(current, normalizeServiceAccountForUi(response.serviceAccount)));
      setMessage(i18n.t("controlPanel.serviceAccounts.updated"));
    } catch (updateError) {
      setVersionConflict(isOptimisticConcurrencyConflict(updateError));
      setError(serviceAccountErrorMessage(updateError, i18n.t("controlPanel.serviceAccounts.updateFailed")));
    } finally {
      setSavingServiceAccount(false);
    }
  }

  async function toggleSelectedServiceAccountStatus() {
    if (!selectedServiceAccount) return;
    setSavingServiceAccount(true);
    setError(null);
    setMessage(null);
    const body: PlatformAuthUpdateServiceAccountRequest = {
      expectedUpdatedAt: selectedServiceAccount.updatedAt,
      status: selectedServiceAccount.status === "active" ? "disabled" : "active",
      roles: selectedServiceAccount.roles,
      groups: selectedServiceAccount.groups,
      permissions: selectedServiceAccount.permissions
    };
    try {
      const response = await apiPatch<PlatformAuthServiceAccountResponse>(
        `/api/auth/service-accounts/${encodeURIComponent(selectedServiceAccount.serviceAccountId)}`,
        body
      );
      const account = normalizeServiceAccountForUi(response.serviceAccount);
      setServiceAccounts((current) => upsertServiceAccount(current, account));
      setMessage(account.status === "active"
        ? i18n.t("controlPanel.serviceAccounts.enabledMessage")
        : i18n.t("controlPanel.serviceAccounts.disabledMessage"));
    } catch (updateError) {
      setVersionConflict(isOptimisticConcurrencyConflict(updateError));
      setError(serviceAccountErrorMessage(updateError, i18n.t("controlPanel.serviceAccounts.updateFailed")));
    } finally {
      setSavingServiceAccount(false);
    }
  }

  async function deleteSelectedServiceAccount() {
    if (!selectedServiceAccount) return;
    setDeletingServiceAccount(true);
    setError(null);
    setMessage(null);
    setNewApiKeyToken(null);
    try {
      const response = await apiDelete<PlatformAuthServiceAccountDeleteResponse>(
        `/api/auth/service-accounts/${encodeURIComponent(selectedServiceAccount.serviceAccountId)}`,
        { expectedUpdatedAt: selectedServiceAccount.updatedAt }
      );
      setServiceAccounts((current) => current.filter((account) => account.serviceAccountId !== response.serviceAccountId));
      setSelectedServiceAccountId(null);
      setDeleteConfirmOpen(false);
      setMessage(i18n.t("controlPanel.serviceAccounts.deleted"));
    } catch (deleteError) {
      setVersionConflict(isOptimisticConcurrencyConflict(deleteError));
      setError(serviceAccountErrorMessage(deleteError, i18n.t("controlPanel.serviceAccounts.deleteFailed")));
    } finally {
      setDeletingServiceAccount(false);
    }
  }

  async function createApiKey() {
    if (!selectedServiceAccount) return;
    setSavingApiKey(true);
    setError(null);
    setMessage(null);
    setNewApiKeyToken(null);
    const body: PlatformAuthCreateApiKeyRequest = {
      name: newApiKey.name.trim() || i18n.t("controlPanel.serviceAccounts.defaultKeyName"),
      expiresAt: dateTimeInputToIso(newApiKey.expiresAt)
    };
    try {
      const response = await apiPost<PlatformAuthApiKeyCreateResponse>(
        `/api/auth/service-accounts/${encodeURIComponent(selectedServiceAccount.serviceAccountId)}/api-keys`,
        body
      );
      setServiceAccounts((current) => upsertServiceAccount(current, normalizeServiceAccountForUi(response.serviceAccount)));
      setNewApiKey({ name: "", expiresAt: "" });
      setNewApiKeyToken(response.token);
      setMessage(i18n.t("controlPanel.serviceAccounts.keyCreated"));
    } catch (createError) {
      setError(serviceAccountErrorMessage(createError, i18n.t("controlPanel.serviceAccounts.keyCreateFailed")));
    } finally {
      setSavingApiKey(false);
    }
  }

  async function revokeApiKey() {
    if (!selectedServiceAccount || !apiKeyPendingRevoke) return;
    setSavingApiKey(true);
    setError(null);
    setMessage(null);
    setNewApiKeyToken(null);
    try {
      const response = await apiDelete<PlatformAuthApiKeyRevokeResponse>(
        `/api/auth/service-accounts/${encodeURIComponent(selectedServiceAccount.serviceAccountId)}/api-keys/${encodeURIComponent(apiKeyPendingRevoke.apiKeyId)}`,
        { expectedUpdatedAt: apiKeyPendingRevoke.updatedAt }
      );
      setServiceAccounts((current) => upsertServiceAccount(current, normalizeServiceAccountForUi(response.serviceAccount)));
      setApiKeyPendingRevokeId(null);
      setMessage(i18n.t("controlPanel.serviceAccounts.keyRevoked"));
    } catch (revokeError) {
      setVersionConflict(isOptimisticConcurrencyConflict(revokeError));
      setError(serviceAccountErrorMessage(revokeError, i18n.t("controlPanel.serviceAccounts.keyRevokeFailed")));
    } finally {
      setSavingApiKey(false);
    }
  }

  async function copyToken() {
    if (!newApiKeyToken || !navigator.clipboard) return;
    await navigator.clipboard.writeText(newApiKeyToken);
    setMessage(i18n.t("controlPanel.serviceAccounts.tokenCopied"));
  }

  async function exportServiceAccountsCsv() {
    setLoading(true);
    setError(null);
    try {
      const accounts = normalizeServiceAccountsForUi(await loadCompleteServiceAccountDirectory());
      const blob = new Blob([buildServiceAccountRegistryCsv(accounts)], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `control-panel-service-accounts-${serviceAccountRegistryDateSlug(new Date())}.csv`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (exportError) {
      setError(serviceAccountErrorMessage(exportError, i18n.t("controlPanel.serviceAccounts.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("controlPanel.serviceAccounts.revoke")}
        icon="key"
        intent={Intent.DANGER}
        isOpen={Boolean(apiKeyPendingRevoke)}
        loading={savingApiKey}
        onCancel={() => setApiKeyPendingRevokeId(null)}
        onConfirm={() => void revokeApiKey()}
      >
        <p>
          {i18n.t("controlPanel.serviceAccounts.revokeConfirm", {
            name: apiKeyPendingRevoke?.name ?? ""
          })}
        </p>
      </Alert>
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("controlPanel.serviceAccounts.delete")}
        icon="trash"
        intent={Intent.DANGER}
        isOpen={deleteConfirmOpen}
        loading={deletingServiceAccount}
        onCancel={() => setDeleteConfirmOpen(false)}
        onConfirm={() => void deleteSelectedServiceAccount()}
      >
        <p>
          {i18n.t("controlPanel.serviceAccounts.deleteConfirm", {
            name: selectedServiceAccount?.displayName || selectedServiceAccount?.name || ""
          })}
        </p>
      </Alert>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("controlPanel.serviceAccounts.title")}</h1>
            <p>{i18n.t("controlPanel.serviceAccounts.subtitle")}</p>
          </div>
        </div>
      </header>
      <div className="control-panel-home-body">
        <Callout icon="key" title={i18n.t("controlPanel.serviceAccounts.credentialBoundaryTitle")}>
          {i18n.t("controlPanel.serviceAccounts.credentialBoundaryDescription")}
        </Callout>
        {!canManage ? (
          <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.serviceAccounts.permissionTitle")}>
            {i18n.t("controlPanel.serviceAccounts.permissionDescription")}
          </Callout>
        ) : null}
        {error ? <Callout intent={Intent.DANGER} title={i18n.t("controlPanel.serviceAccounts.errorTitle")}>{error}</Callout> : null}
        {versionConflict ? (
          <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.concurrency.title")}>
            <p>{i18n.t("controlPanel.concurrency.description")}</p>
            <Button icon="refresh" onClick={() => { setVersionConflict(false); void loadServiceAccounts(); }}>
              {i18n.t("controlPanel.concurrency.refresh")}
            </Button>
          </Callout>
        ) : null}
        {message ? <Callout intent={Intent.SUCCESS} title={i18n.t("controlPanel.serviceAccounts.messageTitle")}>{message}</Callout> : null}

        <section className="control-panel-service-metrics" aria-label={i18n.t("controlPanel.serviceAccounts.metrics")}>
          <div>
            <strong>{directorySummary?.total ?? serviceAccounts.length}</strong>
            <span>{i18n.t("controlPanel.serviceAccounts.totalAccounts")}</span>
          </div>
          <div>
            <strong>{directorySummary?.active ?? 0}</strong>
            <span>{i18n.t("controlPanel.serviceAccounts.activeAccounts")}</span>
          </div>
          <div>
            <strong>{directorySummary?.apiKeys.total ?? 0}</strong>
            <span>{i18n.t("controlPanel.serviceAccounts.totalKeys")}</span>
          </div>
          <div>
            <strong>{directorySummary?.apiKeys.active ?? 0}</strong>
            <span>{i18n.t("controlPanel.serviceAccounts.activeKeys")}</span>
          </div>
        </section>

        <section className="control-panel-home-panel">
          <header className="control-panel-service-create-header">
            <div>
              <h2>{i18n.t("controlPanel.serviceAccounts.createTitle")}</h2>
              <span>{i18n.t("controlPanel.serviceAccounts.createHint")}</span>
            </div>
            <Button
              className="control-panel-service-create-toggle"
              small
              icon={createServiceAccountOpen ? "chevron-up" : "plus"}
              intent={Intent.PRIMARY}
              onClick={() => setCreateServiceAccountOpen((current) => !current)}
              disabled={!canManage}
            >
              {createServiceAccountOpen ? i18n.t("common.close") : i18n.t("controlPanel.serviceAccounts.createTitle")}
            </Button>
          </header>
          <Collapse isOpen={createServiceAccountOpen} keepChildrenMounted={false}>
            <div className="control-panel-service-form">
              <FormGroup label={i18n.t("controlPanel.serviceAccounts.name")}>
                <InputGroup
                  value={newServiceAccount.name}
                  onChange={(event) => updateNewServiceAccountForm({ name: event.currentTarget.value })}
                  placeholder="dingding-mcp"
                />
              </FormGroup>
              <FormGroup label={i18n.t("controlPanel.serviceAccounts.displayName")}>
                <InputGroup
                  value={newServiceAccount.displayName}
                  onChange={(event) => updateNewServiceAccountForm({ displayName: event.currentTarget.value })}
                  placeholder={i18n.t("controlPanel.serviceAccounts.displayNamePlaceholder")}
                />
              </FormGroup>
              <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.serviceAccounts.description")}>
                <TextArea
                  fill
                  value={newServiceAccount.description}
                  onChange={(event) => updateNewServiceAccountForm({ description: event.currentTarget.value })}
                  rows={2}
                />
              </FormGroup>
              <AuthorizationChoiceField
                label={i18n.t("controlPanel.serviceAccounts.roles")}
                options={roleOptions}
                placeholder={i18n.t("controlPanel.permissions.selectRoles")}
                value={newServiceAccount.roles}
                onChange={(roles) => updateNewServiceAccountForm({ roles })}
              />
              <AuthorizationChoiceField
                helperText={i18n.t("controlPanel.serviceAccounts.groupsHelp")}
                label={i18n.t("controlPanel.serviceAccounts.groups")}
                options={groupOptions}
                placeholder={i18n.t("controlPanel.permissions.selectGroups")}
                value={newServiceAccount.groups}
                onChange={(groups) => updateNewServiceAccountForm({ groups })}
              />
              <AuthorizationChoiceField
                className="control-panel-service-form-wide"
                helperText={i18n.t("controlPanel.serviceAccounts.permissionsHelp")}
                label={i18n.t("controlPanel.serviceAccounts.permissions")}
                options={permissionOptions}
                placeholder={i18n.t("controlPanel.permissions.selectPermissions")}
                value={newServiceAccount.permissions}
                onChange={(permissions) => updateNewServiceAccountForm({ permissions })}
              />
              <div className="control-panel-service-form-actions">
                <Button intent="primary" loading={savingServiceAccount} onClick={() => void createServiceAccount()} disabled={!canManage || !grantCatalog}>
                  {i18n.t("controlPanel.serviceAccounts.create")}
                </Button>
              </div>
            </div>
          </Collapse>
        </section>

        <section className="control-panel-home-panel control-panel-service-list-panel">
          <header>
            <h2>{i18n.t("controlPanel.serviceAccounts.accounts")}</h2>
            <div className="control-panel-service-list-actions">
              <span>{loading ? i18n.t("common.loading") : i18n.t("controlPanel.serviceAccounts.registry")}</span>
              <Button icon="download" disabled={!serviceAccounts.length} loading={loading} onClick={() => void exportServiceAccountsCsv()}>
                {i18n.t("controlPanel.serviceAccounts.download")}
              </Button>
            </div>
          </header>
          <div className="control-panel-service-list">
            {serviceAccounts.length ? serviceAccounts.map((account) => {
              const isSelected = selectedServiceAccount?.serviceAccountId === account.serviceAccountId;
              return (
                <article className={`control-panel-service-card${isSelected ? " is-selected" : ""}`} key={account.serviceAccountId}>
                  <Card
                    className="control-panel-service-list-item"
                    interactive
                    onClick={() => setSelectedServiceAccountId((current) =>
                      current === account.serviceAccountId ? null : account.serviceAccountId
                    )}
                  >
                    <span className="control-panel-task-card-icon"><Icon icon="application" /></span>
                    <span>
                      <strong>{account.displayName || account.name}</strong>
                      <em>{account.name}</em>
                      <small>{account.apiKeySummary.total} {i18n.t("controlPanel.serviceAccounts.keys")}</small>
                    </span>
                    <span className="control-panel-service-card-meta">
                      <Tag minimal intent={account.status === "active" ? "success" : "warning"}>
                        {account.status === "active" ? i18n.t("controlPanel.serviceAccounts.active") : i18n.t("controlPanel.serviceAccounts.disabled")}
                      </Tag>
                      <Icon icon={isSelected ? "chevron-up" : "chevron-down"} />
                    </span>
                  </Card>
                  {isSelected ? (
                    <div className="control-panel-service-detail">
                      <div className="control-panel-service-detail-heading">
                        <h3>{account.displayName || account.name}</h3>
                        <div className="control-panel-service-detail-actions">
                          <Button
                            icon={account.status === "active" ? "disable" : "endorsed"}
                            loading={savingServiceAccount}
                            disabled={deletingServiceAccount}
                            onClick={() => void toggleSelectedServiceAccountStatus()}
                          >
                            {account.status === "active" ? i18n.t("controlPanel.serviceAccounts.disable") : i18n.t("controlPanel.serviceAccounts.enable")}
                          </Button>
                          <Button
                            intent="danger"
                            icon="trash"
                            loading={deletingServiceAccount}
                            disabled={savingServiceAccount}
                            onClick={() => setDeleteConfirmOpen(true)}
                          >
                            {i18n.t("controlPanel.serviceAccounts.delete")}
                          </Button>
                        </div>
                      </div>
                <div className="control-panel-service-summary">
                  <span>
                    <strong>{i18n.t("controlPanel.serviceAccounts.userId")}</strong>
                    <code>{account.userId}</code>
                  </span>
                  <span>
                    <strong>{i18n.t("controlPanel.serviceAccounts.createdAt")}</strong>
                    <em>{compactDateTimeLabel(account.createdAt)}</em>
                  </span>
                  <span>
                    <strong>{i18n.t("controlPanel.serviceAccounts.updatedAt")}</strong>
                    <em>{compactDateTimeLabel(account.updatedAt)}</em>
                  </span>
                </div>

                <div className="control-panel-service-form control-panel-service-edit-form">
                  <FormGroup label={i18n.t("controlPanel.serviceAccounts.displayName")}>
                    <InputGroup value={editForm.displayName} onChange={(event) => updateEditForm({ displayName: event.currentTarget.value })} />
                  </FormGroup>
                  <AuthorizationChoiceField
                    label={i18n.t("controlPanel.serviceAccounts.roles")}
                    options={roleOptions}
                    placeholder={i18n.t("controlPanel.permissions.selectRoles")}
                    value={editForm.roles}
                    onChange={(roles) => updateEditForm({ roles })}
                  />
                  <FormGroup className="control-panel-service-form-wide" label={i18n.t("controlPanel.serviceAccounts.description")}>
                    <TextArea fill value={editForm.description} rows={2} onChange={(event) => updateEditForm({ description: event.currentTarget.value })} />
                  </FormGroup>
                  <AuthorizationChoiceField
                    helperText={i18n.t("controlPanel.serviceAccounts.groupsHelp")}
                    label={i18n.t("controlPanel.serviceAccounts.groups")}
                    options={groupOptions}
                    placeholder={i18n.t("controlPanel.permissions.selectGroups")}
                    value={editForm.groups}
                    onChange={(groups) => updateEditForm({ groups })}
                  />
                  <AuthorizationChoiceField
                    className="control-panel-service-form-wide"
                    helperText={i18n.t("controlPanel.serviceAccounts.permissionsHelp")}
                    label={i18n.t("controlPanel.serviceAccounts.permissions")}
                    options={permissionOptions}
                    placeholder={i18n.t("controlPanel.permissions.selectPermissions")}
                    value={editForm.permissions}
                    onChange={(permissions) => updateEditForm({ permissions })}
                  />
                  <div className="control-panel-service-form-actions">
                    <Button intent="primary" loading={savingServiceAccount} onClick={() => void updateSelectedServiceAccount()}>
                      {i18n.t("common.save")}
                    </Button>
                  </div>
                </div>

                <section className="control-panel-service-keys">
                  <header>
                    <h3>{i18n.t("controlPanel.serviceAccounts.apiKeys")}</h3>
                    <span>{i18n.t("controlPanel.serviceAccounts.apiKeyHint")}</span>
                  </header>
                  <div className="control-panel-service-key-form">
                    <InputGroup
                      value={newApiKey.name}
                      onChange={(event) => updateNewApiKeyForm({ name: event.currentTarget.value })}
                      placeholder={i18n.t("controlPanel.serviceAccounts.keyNamePlaceholder")}
                    />
                    <InputGroup
                      type="datetime-local"
                      value={newApiKey.expiresAt}
                      onChange={(event) => updateNewApiKeyForm({ expiresAt: event.currentTarget.value })}
                      aria-label={i18n.t("controlPanel.serviceAccounts.expiresAt")}
                    />
                    <Button icon="key" loading={savingApiKey} onClick={() => void createApiKey()} disabled={account.status !== "active"}>
                      {i18n.t("controlPanel.serviceAccounts.createKey")}
                    </Button>
                  </div>
                  {newApiKeyToken ? (
                    <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.serviceAccounts.tokenOnceTitle")}>
                      <div className="control-panel-service-token">
                        <code>{newApiKeyToken}</code>
                        <Button small icon="clipboard" onClick={() => void copyToken()}>{i18n.t("controlPanel.serviceAccounts.copyToken")}</Button>
                      </div>
                    </Callout>
                  ) : null}
                  <div
                    aria-label={i18n.t("controlPanel.serviceAccounts.apiKeys")}
                    className="control-panel-service-key-list"
                    role="table"
                  >
                    {(account.apiKeys ?? []).length ? (
                      <>
                        <div className="control-panel-service-key-row is-header" role="row">
                          <span>{i18n.t("controlPanel.serviceAccounts.keyColumn")}</span>
                          <span>{i18n.t("controlPanel.serviceAccounts.lastUsedAt")}</span>
                          <span>{i18n.t("controlPanel.serviceAccounts.expiresAt")}</span>
                          <span>{i18n.t("controlPanel.serviceAccounts.status")}</span>
                          <span>{i18n.t("controlPanel.serviceAccounts.actions")}</span>
                        </div>
                        {(account.apiKeys ?? []).map((apiKey) => (
                      <div className="control-panel-service-key-row" key={apiKey.apiKeyId} role="row">
                        <span>
                          <strong>{apiKey.name}</strong>
                          <em>{apiKey.tokenPrefix}</em>
                        </span>
                        <span>{compactDateTimeLabel(apiKey.lastUsedAt)}</span>
                        <span>{compactDateTimeLabel(apiKey.expiresAt)}</span>
                        <span className="control-panel-service-key-status">
                          <Tag minimal intent={apiKey.status === "active" ? "success" : apiKey.status === "revoked" ? "danger" : "warning"}>
                            {i18n.t(`controlPanel.serviceAccounts.apiKeyStatus.${apiKey.status}`)}
                          </Tag>
                          {apiKey.revokedAt ? (
                            <small>{i18n.t("controlPanel.serviceAccounts.revokedAt", { date: compactDateTimeLabel(apiKey.revokedAt) })}</small>
                          ) : null}
                        </span>
                        <Button
                          small
                          minimal
                          intent="danger"
                          disabled={apiKey.status !== "active" || savingApiKey}
                          onClick={() => setApiKeyPendingRevokeId(apiKey.apiKeyId)}
                        >
                          {i18n.t("controlPanel.serviceAccounts.revoke")}
                        </Button>
                      </div>
                        ))}
                        {account.apiKeyPage.nextCursor !== null ? (
                          <Button
                            className="control-panel-service-load-more"
                            icon="more"
                            loading={loadingMoreApiKeys}
                            onClick={() => void loadMoreSelectedApiKeys()}
                          >
                            {i18n.t("controlPanel.serviceAccounts.loadMore")}
                          </Button>
                        ) : null}
                      </>
                    ) : (
                      <p className="control-panel-home-empty">{i18n.t("controlPanel.serviceAccounts.noKeys")}</p>
                    )}
                  </div>
                </section>
                    </div>
                  ) : null}
                </article>
              );
            }) : (
              <p className="control-panel-home-empty">{i18n.t("controlPanel.serviceAccounts.empty")}</p>
            )}
            {directoryPage?.nextCursor !== null ? (
              <Button
                className="control-panel-service-load-more"
                icon="more"
                loading={loadingMoreAccounts}
                onClick={() => void loadServiceAccounts(true)}
              >
                {i18n.t("controlPanel.serviceAccounts.loadMore")}
              </Button>
            ) : null}
          </div>
        </section>
      </div>
    </>
  );
}
