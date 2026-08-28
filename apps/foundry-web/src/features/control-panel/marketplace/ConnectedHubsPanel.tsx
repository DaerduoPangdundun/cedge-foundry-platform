import {
  Button,
  Callout,
  Card,
  Checkbox,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  HTMLSelect,
  InputGroup,
  Intent,
  NonIdealState,
  Spinner,
  Switch,
  Tag,
  TextArea,
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  MarketplaceConnectedHub,
  MarketplaceConnectedHubPublishRunResult,
  MarketplaceConnectedHubsResponse,
  MarketplaceConnectedHubUpsertRequest,
  MarketplaceResourceKind,
  MarketplaceStore,
  MarketplaceStoresResponse,
} from "#shared/marketplace";
import { apiGet, apiPost, apiPut } from "../../../shared/api";
import type { PlatformAuthSessionResponse } from "../../../shared/types";
import { useI18n } from "../../../i18n/context";
import { PLATFORM_ADMIN_PERMISSION, sessionHasPlatformPermission } from "../shared/access";
import { compactDateTimeLabel, serviceAccountErrorMessage } from "../shared/utils";
import "./ConnectedHubsPanel.css";

const RESOURCE_KINDS: MarketplaceResourceKind[] = [
  "ontology_object_type", "ontology_link", "action_type", "workshop_module", "toolbox",
  "scenario", "vertex_graph", "code_template", "data_source", "function", "runtime_plugin",
  "agent", "chatbot", "model", "media", "document", "data_pipeline", "developer_application",
];

type HubForm = {
  hubId: string;
  name: string;
  hubUrl: string;
  apolloSpaceId: string;
  clientId: string;
  clientSecret: string;
  publishingStoreIds: string[];
  attachedEnvironmentId: string;
  thirdPartyInstallationsEnabled: boolean;
  deniedResourceKinds: MarketplaceResourceKind[];
  spaceMode: "any" | "allowlist" | "denylist";
  spaceIds: string;
  classificationMarkingId: string;
  classificationRank: string;
  organizationMarkingIds: string;
  mandatoryMarkingIds: string;
};

export function ControlPanelConnectedHubs({ authSession }: { authSession: PlatformAuthSessionResponse | null }) {
  const i18n = useI18n();
  const canManage = sessionHasPlatformPermission(authSession, PLATFORM_ADMIN_PERMISSION);
  const [response, setResponse] = useState<MarketplaceConnectedHubsResponse | null>(null);
  const [stores, setStores] = useState<MarketplaceStore[]>([]);
  const [selectedHubId, setSelectedHubId] = useState<string | null>(null);
  const [form, setForm] = useState<HubForm | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const selected = response?.hubs.find((hub) => hub.hubId === selectedHubId) ?? response?.hubs[0] ?? null;
  const localStores = useMemo(() => stores.filter((store) => store.kind === "local"), [stores]);

  async function load(signal?: AbortSignal) {
    if (!canManage) return;
    setLoading(true);
    setError(null);
    try {
      const [hubs, storeResponse] = await Promise.all([
        apiGet<MarketplaceConnectedHubsResponse>("/api/marketplace/connected-hubs", signal ? { signal } : undefined),
        apiGet<MarketplaceStoresResponse>("/api/marketplace/stores", signal ? { signal } : undefined),
      ]);
      if (signal?.aborted) return;
      setResponse(hubs);
      setStores(storeResponse.stores);
      setSelectedHubId((current) => current && hubs.hubs.some((hub) => hub.hubId === current)
        ? current
        : hubs.hubs[0]?.hubId ?? null);
    } catch (loadError) {
      if (!signal?.aborted) setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.connectedHubs.loadFailed")));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [canManage]);

  async function saveHub() {
    if (!form) return;
    setSaving(true);
    setError(null);
    try {
      const request = hubRequest(form);
      const saved = await apiPut<MarketplaceConnectedHub>(
        `/api/marketplace/connected-hubs/${encodeURIComponent(request.hubId)}`,
        request,
      );
      setForm(null);
      setSelectedHubId(saved.hubId);
      setNotice(i18n.t("controlPanel.connectedHubs.saved"));
      await load();
    } catch (saveError) {
      setError(serviceAccountErrorMessage(saveError, i18n.t("controlPanel.connectedHubs.saveFailed")));
    } finally {
      setSaving(false);
    }
  }

  async function verifyHub(hubId: string) {
    setSaving(true);
    setError(null);
    try {
      await apiPost(`/api/marketplace/connected-hubs/${encodeURIComponent(hubId)}/verify`);
      setNotice(i18n.t("controlPanel.connectedHubs.verified"));
      await load();
    } catch (verifyError) {
      setError(serviceAccountErrorMessage(verifyError, i18n.t("controlPanel.connectedHubs.verifyFailed")));
    } finally {
      setSaving(false);
    }
  }

  async function publish() {
    setSaving(true);
    setError(null);
    try {
      const result = await apiPost<MarketplaceConnectedHubPublishRunResult>("/api/marketplace/connected-hubs/publish");
      setNotice(i18n.t("controlPanel.connectedHubs.publishResult", {
        published: result.published,
        retrying: result.retrying,
        ineligible: result.ineligible,
      }));
      await load();
    } catch (publishError) {
      setError(serviceAccountErrorMessage(publishError, i18n.t("controlPanel.connectedHubs.publishFailed")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <header className="control-panel-home-header">
        <div className="control-panel-home-heading">
          <div><h1>{i18n.t("controlPanel.connectedHubs.title")}</h1><p>{i18n.t("controlPanel.connectedHubs.subtitle")}</p></div>
          <div className="connected-hubs-actions">
            <Button icon="refresh" loading={loading} onClick={() => void load()}>{i18n.t("common.refresh")}</Button>
            <Button icon="cloud-upload" loading={saving} onClick={() => void publish()}>{i18n.t("controlPanel.connectedHubs.publishNow")}</Button>
            <Button intent={Intent.PRIMARY} icon="add" onClick={() => setForm(emptyForm())}>{i18n.t("controlPanel.connectedHubs.add")}</Button>
          </div>
        </div>
      </header>
      {!canManage ? (
        <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.connectedHubs.permissionTitle")}>{i18n.t("controlPanel.connectedHubs.permissionDescription")}</Callout>
      ) : error ? <Callout intent={Intent.DANGER}>{error}</Callout>
      : loading && !response ? <div className="connected-hubs-loading"><Spinner /></div>
      : response ? (
        <div className="connected-hubs-layout">
          {notice ? <Callout intent={Intent.SUCCESS}>{notice}</Callout> : null}
          <InfrastructureSummary response={response} />
          {!response.hubs.length ? (
            <NonIdealState icon="exchange" title={i18n.t("controlPanel.connectedHubs.emptyTitle")} description={i18n.t("controlPanel.connectedHubs.emptyDescription")} />
          ) : (
            <div className="connected-hubs-workspace">
              <section className="connected-hubs-directory">
                {response.hubs.map((hub) => (
                  <Button alignText="left" className={hub.hubId === selected?.hubId ? "is-selected" : ""} fill key={hub.hubId}
                    onClick={() => setSelectedHubId(hub.hubId)} rightIcon={<ConnectionTag hub={hub} />}
                    text={<span><strong>{hub.name}</strong><small>{hub.hubUrl}</small></span>} />
                ))}
              </section>
              {selected ? <HubDetail hub={selected} onEdit={() => setForm(formFromHub(selected))} onVerify={() => void verifyHub(selected.hubId)} saving={saving} /> : null}
            </div>
          )}
        </div>
      ) : null}
      <HubDialog form={form} localStores={localStores} saving={saving} onChange={setForm} onClose={() => setForm(null)} onSave={() => void saveHub()} />
    </>
  );
}

function InfrastructureSummary({ response }: { response: MarketplaceConnectedHubsResponse }) {
  const i18n = useI18n();
  return <section className="connected-hubs-infrastructure">
    {(["persistence", "secretStore", "providerAdapter"] as const).map((key) => <Card compact key={key}>
      <Tag intent={response.infrastructure[key] ? Intent.SUCCESS : Intent.DANGER}>{response.infrastructure[key] ? i18n.t("status.ready") : i18n.t("status.blocked")}</Tag>
      <span>{i18n.t(`controlPanel.connectedHubs.infrastructure.${key}`)}</span>
    </Card>)}
  </section>;
}

function ConnectionTag({ hub }: { hub: MarketplaceConnectedHub }) {
  return <Tag minimal intent={hub.connection.status === "valid" ? Intent.SUCCESS : hub.connection.status === "invalid" ? Intent.DANGER : Intent.WARNING}>{hub.connection.status}</Tag>;
}

function HubDetail({ hub, onEdit, onVerify, saving }: { hub: MarketplaceConnectedHub; onEdit: () => void; onVerify: () => void; saving: boolean }) {
  const i18n = useI18n();
  return <Card className="connected-hubs-detail">
    <div className="connected-hubs-detail-title"><div><h2>{hub.name}</h2><p>{hub.hubId}</p></div><ConnectionTag hub={hub} /></div>
    {hub.connection.message ? <Callout intent={hub.connection.status === "invalid" ? Intent.DANGER : Intent.NONE}>{hub.connection.message}</Callout> : null}
    <div className="connected-hubs-detail-actions"><Button icon="edit" onClick={onEdit}>{i18n.t("common.edit")}</Button><Button icon="confirm" loading={saving} onClick={onVerify}>{i18n.t("controlPanel.connectedHubs.verify")}</Button></div>
    <dl>
      <dt>{i18n.t("controlPanel.connectedHubs.apolloSpace")}</dt><dd>{hub.apolloSpaceId}</dd>
      <dt>{i18n.t("controlPanel.connectedHubs.clientId")}</dt><dd>{hub.clientId}</dd>
      <dt>{i18n.t("controlPanel.connectedHubs.environment")}</dt><dd>{hub.attachedEnvironmentId ?? "—"}</dd>
      <dt>{i18n.t("controlPanel.connectedHubs.lastChecked")}</dt><dd>{hub.connection.checkedAt ? compactDateTimeLabel(hub.connection.checkedAt) : "—"}</dd>
      <dt>{i18n.t("controlPanel.connectedHubs.publishingStores")}</dt><dd>{hub.publishingStoreIds.join(", ") || "—"}</dd>
      <dt>{i18n.t("controlPanel.connectedHubs.thirdParty")}</dt><dd>{hub.thirdPartyInstallationsEnabled ? i18n.t("aipControl.enabled") : i18n.t("aipControl.disabled")}</dd>
      <dt>{i18n.t("controlPanel.connectedHubs.deniedResources")}</dt><dd>{hub.installationPolicy.deniedResourceKinds.join(", ") || "—"}</dd>
      <dt>{i18n.t("controlPanel.connectedHubs.spaceRestriction")}</dt><dd>{hub.installationPolicy.spaceRestriction.mode}{hub.installationPolicy.spaceRestriction.mode === "any" ? "" : `: ${hub.installationPolicy.spaceRestriction.spaceIds.join(", ")}`}</dd>
    </dl>
  </Card>;
}

function HubDialog({ form, localStores, saving, onChange, onClose, onSave }: { form: HubForm | null; localStores: MarketplaceStore[]; saving: boolean; onChange: (form: HubForm | null) => void; onClose: () => void; onSave: () => void }) {
  const i18n = useI18n();
  if (!form) return null;
  const update = <K extends keyof HubForm>(key: K, value: HubForm[K]) => onChange({ ...form, [key]: value });
  return <Dialog className="connected-hubs-dialog" isOpen onClose={onClose} title={i18n.t("controlPanel.connectedHubs.configure")}>
    <DialogBody>
      <div className="connected-hubs-form-grid">
        <FormGroup label={i18n.t("controlPanel.connectedHubs.hubId")}><InputGroup disabled={Boolean(form.hubId && form.clientSecret === "")} value={form.hubId} onChange={(event) => update("hubId", event.target.value)} /></FormGroup>
        <FormGroup label={i18n.t("controlPanel.connectedHubs.name")}><InputGroup value={form.name} onChange={(event) => update("name", event.target.value)} /></FormGroup>
        <FormGroup label={i18n.t("controlPanel.connectedHubs.hubUrl")}><InputGroup value={form.hubUrl} onChange={(event) => update("hubUrl", event.target.value)} /></FormGroup>
        <FormGroup label={i18n.t("controlPanel.connectedHubs.apolloSpace")}><InputGroup value={form.apolloSpaceId} onChange={(event) => update("apolloSpaceId", event.target.value)} /></FormGroup>
        <FormGroup label={i18n.t("controlPanel.connectedHubs.clientId")}><InputGroup value={form.clientId} onChange={(event) => update("clientId", event.target.value)} /></FormGroup>
        <FormGroup helperText={i18n.t("controlPanel.connectedHubs.secretHint")} label={i18n.t("controlPanel.connectedHubs.clientSecret")}><InputGroup type="password" value={form.clientSecret} onChange={(event) => update("clientSecret", event.target.value)} /></FormGroup>
        <FormGroup label={i18n.t("controlPanel.connectedHubs.environment")}><InputGroup value={form.attachedEnvironmentId} onChange={(event) => update("attachedEnvironmentId", event.target.value)} /></FormGroup>
        <FormGroup label={i18n.t("controlPanel.connectedHubs.spaceRestriction")}><HTMLSelect fill value={form.spaceMode} onChange={(event) => update("spaceMode", event.target.value as HubForm["spaceMode"])}><option value="any">any</option><option value="allowlist">allowlist</option><option value="denylist">denylist</option></HTMLSelect></FormGroup>
        {form.spaceMode !== "any" ? <FormGroup label={i18n.t("controlPanel.connectedHubs.spaceIds")}><TextArea fill value={form.spaceIds} onChange={(event) => update("spaceIds", event.target.value)} /></FormGroup> : null}
        <FormGroup label={i18n.t("controlPanel.connectedHubs.classificationId")}><InputGroup value={form.classificationMarkingId} onChange={(event) => update("classificationMarkingId", event.target.value)} /></FormGroup>
        <FormGroup label={i18n.t("controlPanel.connectedHubs.classificationRank")}><InputGroup type="number" min={0} value={form.classificationRank} onChange={(event) => update("classificationRank", event.target.value)} /></FormGroup>
        <FormGroup label={i18n.t("controlPanel.connectedHubs.organizationMarkings")}><TextArea fill value={form.organizationMarkingIds} onChange={(event) => update("organizationMarkingIds", event.target.value)} /></FormGroup>
        <FormGroup label={i18n.t("controlPanel.connectedHubs.mandatoryMarkings")}><TextArea fill value={form.mandatoryMarkingIds} onChange={(event) => update("mandatoryMarkingIds", event.target.value)} /></FormGroup>
      </div>
      <Switch checked={form.thirdPartyInstallationsEnabled} label={i18n.t("controlPanel.connectedHubs.thirdParty")} onChange={(event) => update("thirdPartyInstallationsEnabled", event.currentTarget.checked)} />
      <section className="connected-hubs-options"><h3>{i18n.t("controlPanel.connectedHubs.publishingStores")}</h3>{localStores.map((store) => <Checkbox checked={form.publishingStoreIds.includes(store.storeId)} key={store.storeId} label={`${store.name} (${store.storeId})`} onChange={() => update("publishingStoreIds", toggle(form.publishingStoreIds, store.storeId))} />)}</section>
      <section className="connected-hubs-options"><h3>{i18n.t("controlPanel.connectedHubs.deniedResources")}</h3><div>{RESOURCE_KINDS.map((kind) => <Checkbox checked={form.deniedResourceKinds.includes(kind)} key={kind} label={kind} onChange={() => update("deniedResourceKinds", toggle(form.deniedResourceKinds, kind))} />)}</div></section>
    </DialogBody>
    <DialogFooter actions={<><Button onClick={onClose}>{i18n.t("common.cancel")}</Button><Button intent={Intent.PRIMARY} loading={saving} onClick={onSave}>{i18n.t("common.save")}</Button></>} />
  </Dialog>;
}

function emptyForm(): HubForm {
  return { hubId: "", name: "", hubUrl: "", apolloSpaceId: "", clientId: "", clientSecret: "", publishingStoreIds: [], attachedEnvironmentId: "", thirdPartyInstallationsEnabled: false, deniedResourceKinds: [], spaceMode: "any", spaceIds: "", classificationMarkingId: "", classificationRank: "0", organizationMarkingIds: "", mandatoryMarkingIds: "" };
}

function formFromHub(hub: MarketplaceConnectedHub): HubForm {
  return { hubId: hub.hubId, name: hub.name, hubUrl: hub.hubUrl, apolloSpaceId: hub.apolloSpaceId, clientId: hub.clientId, clientSecret: "", publishingStoreIds: [...hub.publishingStoreIds], attachedEnvironmentId: hub.attachedEnvironmentId ?? "", thirdPartyInstallationsEnabled: hub.thirdPartyInstallationsEnabled, deniedResourceKinds: [...hub.installationPolicy.deniedResourceKinds], spaceMode: hub.installationPolicy.spaceRestriction.mode, spaceIds: hub.installationPolicy.spaceRestriction.mode === "any" ? "" : hub.installationPolicy.spaceRestriction.spaceIds.join("\n"), classificationMarkingId: hub.installationPolicy.highestClassification?.markingId ?? "", classificationRank: String(hub.installationPolicy.highestClassification?.rank ?? 0), organizationMarkingIds: hub.installationPolicy.organizationMarkingIds.join("\n"), mandatoryMarkingIds: hub.installationPolicy.mandatoryMarkingIds.join("\n") };
}

function hubRequest(form: HubForm): MarketplaceConnectedHubUpsertRequest {
  return { hubId: form.hubId.trim(), name: form.name.trim(), hubUrl: form.hubUrl.trim(), apolloSpaceId: form.apolloSpaceId.trim(), clientId: form.clientId.trim(), ...(form.clientSecret ? { clientSecret: form.clientSecret } : {}), publishingStoreIds: form.publishingStoreIds, ...(form.attachedEnvironmentId.trim() ? { attachedEnvironmentId: form.attachedEnvironmentId.trim() } : {}), thirdPartyInstallationsEnabled: form.thirdPartyInstallationsEnabled, installationPolicy: { deniedResourceKinds: form.deniedResourceKinds, spaceRestriction: form.spaceMode === "any" ? { mode: "any" } : { mode: form.spaceMode, spaceIds: lines(form.spaceIds) }, ...(form.classificationMarkingId.trim() ? { highestClassification: { markingId: form.classificationMarkingId.trim(), rank: Number(form.classificationRank) } } : {}), organizationMarkingIds: lines(form.organizationMarkingIds), mandatoryMarkingIds: lines(form.mandatoryMarkingIds) } };
}

function lines(value: string): string[] { return [...new Set(value.split(/[\s,]+/u).map((item) => item.trim()).filter(Boolean))]; }
function toggle<T extends string>(values: T[], value: T): T[] { return values.includes(value) ? values.filter((item) => item !== value) : [...values, value].sort(); }
