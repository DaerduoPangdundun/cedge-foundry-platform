import {
  Button,
  Callout,
  Card,
  Checkbox,
  FormGroup,
  Icon,
  InputGroup,
  Intent,
  NonIdealState,
  Spinner,
  Switch,
  Tag
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost } from "../../../shared/api";
import { useI18n } from "../../../i18n/context";
import type {
  MarketplaceRemoteStoreGovernanceRecord,
  MarketplaceRemoteStoreGovernanceResponse,
  MarketplaceRemoteStorePolicyDraftResponse,
  PlatformAuthGroup,
  PlatformAuthSessionResponse
} from "../../../shared/types";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { loadCompleteGroupDirectory } from "../shared/authDirectories";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "../shared/utils";
import {
  remoteMarketplaceStorePolicyChanged,
  remoteMarketplaceStorePolicyForm,
  remoteMarketplaceStorePolicyRequest,
  type RemoteMarketplaceStorePolicyForm
} from "./RemoteMarketplaceStoresModel";
import "./RemoteMarketplaceStoresPanel.css";

export function ControlPanelRemoteMarketplaceStores({
  authSession
}: {
  authSession: PlatformAuthSessionResponse | null;
}) {
  const i18n = useI18n();
  const canManage = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [records, setRecords] = useState<MarketplaceRemoteStoreGovernanceRecord[]>([]);
  const [groups, setGroups] = useState<PlatformAuthGroup[]>([]);
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [selectedStoreId, setSelectedStoreId] = useState<string | null>(null);
  const [form, setForm] = useState<RemoteMarketplaceStorePolicyForm | null>(null);
  const [groupQuery, setGroupQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<MarketplaceRemoteStorePolicyDraftResponse["draft"] | null>(null);

  const selected = records.find((record) => record.store.storeId === selectedStoreId)
    ?? records[0]
    ?? null;
  const filteredGroups = useMemo(() => {
    const query = groupQuery.trim().toLowerCase();
    return groups.filter((group) => group.status === "active" && (
      !query
      || group.groupId.toLowerCase().includes(query)
      || group.name.toLowerCase().includes(query)
      || group.displayName.toLowerCase().includes(query)
    ));
  }, [groupQuery, groups]);
  const changed = Boolean(selected && form && remoteMarketplaceStorePolicyChanged(selected, form));

  async function load(signal?: AbortSignal) {
    if (!canManage) return;
    setLoading(true);
    setError(null);
    try {
      const [governance, directory] = await Promise.all([
        apiGet<MarketplaceRemoteStoreGovernanceResponse>(
          "/api/marketplace/remote-stores/governance",
          signal ? { signal } : undefined
        ),
        loadCompleteGroupDirectory({ signal })
      ]);
      if (signal?.aborted) return;
      setRecords(governance.stores);
      setGroups(directory);
      setOrganizationId(governance.organizationId ?? null);
      setSelectedStoreId((current) => (
        current && governance.stores.some((record) => record.store.storeId === current)
          ? current
          : governance.stores[0]?.store.storeId ?? null
      ));
    } catch (loadError) {
      if (signal?.aborted) return;
      setError(serviceAccountErrorMessage(
        loadError,
        i18n.t("aipControl.marketplaceStores.loadFailed")
      ));
    } finally {
      if (signal?.aborted) return;
      setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [canManage]);

  useEffect(() => {
    setForm(selected ? remoteMarketplaceStorePolicyForm(selected) : null);
    setGroupQuery("");
    setDraft(null);
  }, [selected?.store.storeId, selected?.policy?.updatedAt]);

  function toggleGroup(groupId: string, checked: boolean) {
    setForm((current) => {
      if (!current) return current;
      const allowedGroupIds = new Set(current.allowedGroupIds);
      if (checked) allowedGroupIds.add(groupId);
      else allowedGroupIds.delete(groupId);
      return { ...current, allowedGroupIds };
    });
  }

  async function createPolicyDraft() {
    if (!selected || !form || !changed || saving) return;
    setSaving(true);
    setError(null);
    setDraft(null);
    try {
      const response = await apiPost<MarketplaceRemoteStorePolicyDraftResponse>(
        `/api/marketplace/remote-stores/${encodeURIComponent(selected.store.storeId)}/policy-drafts`,
        remoteMarketplaceStorePolicyRequest(form)
      );
      setDraft(response.draft);
    } catch (saveError) {
      setError(serviceAccountErrorMessage(
        saveError,
        i18n.t("aipControl.marketplaceStores.saveFailed")
      ));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div>
            <h1>{i18n.t("aipControl.marketplaceStores.title")}</h1>
            <p>{i18n.t("aipControl.marketplaceStores.subtitle")}</p>
          </div>
          <Button
            icon="refresh"
            loading={loading}
            disabled={!canManage}
            onClick={() => void load()}
          >
            {i18n.t("common.refresh")}
          </Button>
        </div>
      </header>
      <div className="control-panel-home-body">
        {!canManage ? (
          <Callout intent={Intent.WARNING} title={i18n.t("aipControl.marketplaceStores.permissionTitle")}>
            {i18n.t("aipControl.marketplaceStores.permissionDescription")}
          </Callout>
        ) : null}
        <Callout icon="cloud" intent={Intent.PRIMARY} title={i18n.t("aipControl.marketplaceStores.providerBoundaryTitle")}>
          {i18n.t("aipControl.marketplaceStores.providerBoundaryDescription")}
        </Callout>
        {organizationId ? (
          <div className="remote-marketplace-stores__scope">
            <span>{i18n.t("aipControl.marketplaceStores.organization")}</span>
            <code>{organizationId}</code>
          </div>
        ) : null}
        {error ? <Callout intent={Intent.DANGER}>{error}</Callout> : null}
        {draft ? (
          <Callout intent={Intent.SUCCESS} title={i18n.t("aipControl.marketplaceStores.draftCreated")}>
            {i18n.t("aipControl.marketplaceStores.draftCreatedDescription", { draftId: draft.draftId })}
          </Callout>
        ) : null}

        {loading && !records.length ? (
          <div className="remote-marketplace-stores__loading"><Spinner size={28} /></div>
        ) : records.length ? (
          <div className="remote-marketplace-stores">
            <aside className="remote-marketplace-stores__directory" aria-label={i18n.t("aipControl.marketplaceStores.directory")}>
              {records.map((record) => (
                <button
                  className={record.store.storeId === selected?.store.storeId ? "is-active" : undefined}
                  key={record.store.storeId}
                  onClick={() => setSelectedStoreId(record.store.storeId)}
                  type="button"
                >
                  <span className="remote-marketplace-stores__directory-icon"><Icon icon="cloud" /></span>
                  <span>
                    <strong>{record.store.name}</strong>
                    <small>{record.store.remote?.provider}</small>
                  </span>
                  <Tag
                    intent={record.store.remote?.syncStatus === "ready" ? Intent.SUCCESS : Intent.WARNING}
                    minimal
                  >
                    {i18n.t(`aipControl.marketplaceStores.sync.${record.store.remote?.syncStatus ?? "failed"}`)}
                  </Tag>
                </button>
              ))}
            </aside>

            {selected && form ? (
              <Card className="remote-marketplace-stores__editor">
                <div className="remote-marketplace-stores__editor-heading">
                  <div>
                    <div className="remote-marketplace-stores__title-row">
                      <Icon icon="cloud" />
                      <h2>{selected.store.name}</h2>
                      <Tag minimal>{selected.store.productCount} {i18n.t("aipControl.marketplaceStores.products")}</Tag>
                    </div>
                    <p>{selected.store.description}</p>
                  </div>
                  <Tag
                    intent={selected.effectiveEnabled ? Intent.SUCCESS : Intent.NONE}
                    minimal
                  >
                    {selected.effectiveEnabled
                      ? i18n.t("aipControl.marketplaceStores.enabled")
                      : i18n.t("aipControl.marketplaceStores.disabled")}
                  </Tag>
                </div>

                <dl className="remote-marketplace-stores__metadata">
                  <div><dt>{i18n.t("aipControl.marketplaceStores.provider")}</dt><dd>{selected.store.remote?.provider}</dd></div>
                  <div><dt>{i18n.t("aipControl.marketplaceStores.sourceEnrollment")}</dt><dd>{selected.store.remote?.sourceEnrollment ?? i18n.t("status.unknown")}</dd></div>
                  <div><dt>{i18n.t("aipControl.marketplaceStores.lastSynced")}</dt><dd>{selected.store.remote?.lastSyncedAt ? compactDateTimeLabel(selected.store.remote.lastSyncedAt) : i18n.t("status.unknown")}</dd></div>
                  <div><dt>{i18n.t("aipControl.marketplaceStores.policyUpdated")}</dt><dd>{selected.policy?.updatedAt ? compactDateTimeLabel(selected.policy.updatedAt) : i18n.t("aipControl.marketplaceStores.defaultPolicy")}</dd></div>
                </dl>

                {selected.store.remote?.syncStatus !== "ready" ? (
                  <Callout intent={Intent.WARNING} title={i18n.t("aipControl.marketplaceStores.syncBlockedTitle")}>
                    {selected.store.remote?.failureReason
                      ?? i18n.t("aipControl.marketplaceStores.syncBlockedDescription")}
                  </Callout>
                ) : null}

                <div className="remote-marketplace-stores__policy">
                  <div>
                    <h3>{i18n.t("aipControl.marketplaceStores.visibilityPolicy")}</h3>
                    <p>{i18n.t("aipControl.marketplaceStores.visibilityPolicyDescription")}</p>
                  </div>
                  <Switch
                    checked={form.enabled}
                    disabled={!canManage}
                    label={form.enabled
                      ? i18n.t("aipControl.marketplaceStores.enabled")
                      : i18n.t("aipControl.marketplaceStores.disabled")}
                    onChange={(event) => setForm((current) => current
                      ? { ...current, enabled: event.currentTarget.checked }
                      : current)}
                  />
                </div>

                <FormGroup
                  label={i18n.t("aipControl.marketplaceStores.allowedGroups")}
                  helperText={form.allowedGroupIds.size
                    ? i18n.t("aipControl.marketplaceStores.selectedGroups", { count: form.allowedGroupIds.size })
                    : i18n.t("aipControl.marketplaceStores.allGroups")}
                >
                  <InputGroup
                    leftIcon="search"
                    placeholder={i18n.t("aipControl.marketplaceStores.searchGroups")}
                    value={groupQuery}
                    onChange={(event) => setGroupQuery(event.currentTarget.value)}
                  />
                </FormGroup>
                <div className="remote-marketplace-stores__groups">
                  {filteredGroups.map((group) => (
                    <Checkbox
                      checked={form.allowedGroupIds.has(group.groupId)}
                      key={group.groupId}
                      labelElement={(
                        <span>
                          <strong>{group.displayName || group.name}</strong>
                          <small>{group.groupId}</small>
                        </span>
                      )}
                      onChange={(event) => toggleGroup(group.groupId, event.currentTarget.checked)}
                    />
                  ))}
                  {!filteredGroups.length ? (
                    <p>{i18n.t("aipControl.marketplaceStores.noGroups")}</p>
                  ) : null}
                </div>

                <div className="remote-marketplace-stores__actions">
                  <Button
                    disabled={!changed || !canManage}
                    onClick={() => setForm(remoteMarketplaceStorePolicyForm(selected))}
                  >
                    {i18n.t("common.cancel")}
                  </Button>
                  <Button
                    intent={Intent.PRIMARY}
                    loading={saving}
                    disabled={!changed || !canManage}
                    onClick={() => void createPolicyDraft()}
                  >
                    {i18n.t("aipControl.marketplaceStores.createDraft")}
                  </Button>
                </div>
              </Card>
            ) : null}
          </div>
        ) : canManage ? (
          <NonIdealState
            icon="cloud"
            title={i18n.t("aipControl.marketplaceStores.emptyTitle")}
            description={i18n.t("aipControl.marketplaceStores.emptyDescription")}
          />
        ) : null}
      </div>
    </>
  );
}
