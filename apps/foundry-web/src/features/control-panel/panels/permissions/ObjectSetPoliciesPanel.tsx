import {
  Button,
  Callout,
  Card,
  Checkbox,
  FormGroup,
  HTMLSelect,
  InputGroup,
  Intent,
  Spinner,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type {
  PlatformObjectSetAccessMode,
  PlatformObjectSetPolicyDescriptor,
  PlatformObjectSetPolicyRegistryResponse,
  PlatformObjectSetPolicyResponse,
  PlatformObjectSetPolicySaveRequest,
  PlatformObjectSetPolicyStatus
} from "#shared/objects";
import { useI18n } from "../../../../i18n/context";
import { apiGet, apiPost } from "../../../../shared/api";
import type { PlatformProjectPrincipalDirectoryResponse } from "../../../../shared/types";
import { serviceAccountErrorMessage } from "../../shared/utils";
import {
  AuthorizationChoiceField,
  authorizationChoiceText,
  authorizationChoiceValues,
  type AuthorizationChoiceOption
} from "./AuthorizationChoiceField";

const OBJECT_SET_MODES: readonly PlatformObjectSetAccessMode[] = ["read", "write", "use"];

export interface ObjectSetPolicyEditorDraft {
  policyId: string;
  label: string;
  description: string;
  status: PlatformObjectSetPolicyStatus;
  public: boolean;
  modes: PlatformObjectSetAccessMode[];
  groupIds: string;
}

export function objectSetPolicyEditorDraft(
  policy?: PlatformObjectSetPolicyDescriptor
): ObjectSetPolicyEditorDraft {
  return {
    policyId: policy?.policyId ?? "",
    label: policy?.label ?? "",
    description: policy?.description ?? "",
    status: policy?.status ?? (policy ? "active" : "draft"),
    public: policy?.public === true,
    modes: policy?.modes?.length ? [...policy.modes] : ["read"],
    groupIds: authorizationChoiceText(policy?.groupIds ?? [])
  };
}

export function objectSetPolicySaveRequest(
  draft: ObjectSetPolicyEditorDraft,
  existing?: PlatformObjectSetPolicyDescriptor
): PlatformObjectSetPolicySaveRequest {
  return {
    policyId: draft.policyId.trim(),
    expectedUpdatedAt: existing?.updatedAt ?? null,
    label: draft.label.trim() || undefined,
    description: draft.description.trim() || undefined,
    status: draft.status,
    public: draft.public,
    modes: [...draft.modes],
    groupIds: draft.public ? [] : authorizationChoiceValues(draft.groupIds),
    ...(existing?.permissions?.length ? { permissions: [...existing.permissions] } : {})
  };
}

export function uniqueObjectSetPolicyPermissions(
  permissions: readonly string[] | undefined
): string[] {
  return [...new Set(permissions ?? [])];
}

export function ObjectSetPoliciesPanel({
  canManage
}: {
  canManage: boolean;
}) {
  const i18n = useI18n();
  const [policies, setPolicies] = useState<PlatformObjectSetPolicyDescriptor[]>([]);
  const [groupOptions, setGroupOptions] = useState<AuthorizationChoiceOption[]>([]);
  const [selectedPolicyId, setSelectedPolicyId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ObjectSetPolicyEditorDraft>(() => objectSetPolicyEditorDraft());
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const selectedPolicy = policies.find((policy) => policy.policyId === selectedPolicyId);
  const readOnly = !canManage || selectedPolicy?.source === "builtin";
  const canSave = !readOnly
    && Boolean(draft.policyId.trim())
    && draft.modes.length > 0
    && !saving;

  async function loadPolicies(preferredPolicyId?: string) {
    if (!canManage) return;
    setLoading(true);
    setError(null);
    try {
      const [response, availableGroups] = await Promise.all([
        apiGet<PlatformObjectSetPolicyRegistryResponse>("/api/object-sets/policies"),
        loadObjectSetPolicyGroupOptions()
      ]);
      setPolicies(response.policies);
      setGroupOptions(availableGroups);
      const nextId = preferredPolicyId
        ?? selectedPolicyId
        ?? response.policies.find((policy) => policy.source === "custom")?.policyId
        ?? response.policies[0]?.policyId
        ?? null;
      const nextPolicy = response.policies.find((policy) => policy.policyId === nextId);
      setSelectedPolicyId(nextPolicy?.policyId ?? null);
      setDraft(objectSetPolicyEditorDraft(nextPolicy));
      setCreating(false);
    } catch (loadError) {
      setError(serviceAccountErrorMessage(loadError, i18n.t("controlPanel.objectSetPolicies.loadFailed")));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadPolicies();
  // The management permission is the lifecycle boundary for this tenant-scoped catalog.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canManage]);

  function selectPolicy(policy: PlatformObjectSetPolicyDescriptor) {
    setSelectedPolicyId(policy.policyId);
    setDraft(objectSetPolicyEditorDraft(policy));
    setCreating(false);
    setError(null);
    setMessage(null);
  }

  function startCreate() {
    setSelectedPolicyId(null);
    setDraft(objectSetPolicyEditorDraft());
    setCreating(true);
    setError(null);
    setMessage(null);
  }

  function toggleMode(mode: PlatformObjectSetAccessMode) {
    setDraft((current) => ({
      ...current,
      modes: current.modes.includes(mode)
        ? current.modes.filter((candidate) => candidate !== mode)
        : [...current.modes, mode]
    }));
  }

  async function savePolicy() {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const response = await apiPost<PlatformObjectSetPolicyResponse>(
        "/api/object-sets/policies",
        objectSetPolicySaveRequest(draft, selectedPolicy)
      );
      setMessage(i18n.t("controlPanel.objectSetPolicies.saved"));
      await loadPolicies(response.policy.policyId);
    } catch (saveError) {
      setError(serviceAccountErrorMessage(saveError, i18n.t("controlPanel.objectSetPolicies.saveFailed")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="control-panel-home-panel">
      <header>
        <div>
          <h2>{i18n.t("controlPanel.objectSetPolicies.title")}</h2>
          <span>{i18n.t("controlPanel.objectSetPolicies.subtitle")}</span>
        </div>
        <div className="control-panel-home-actions">
          <Button disabled={!canManage || loading} icon="refresh" loading={loading} onClick={() => void loadPolicies()}>
            {i18n.t("common.refresh")}
          </Button>
          <Button disabled={!canManage} icon="add" intent={Intent.PRIMARY} onClick={startCreate}>
            {i18n.t("controlPanel.objectSetPolicies.create")}
          </Button>
        </div>
      </header>

      {!canManage ? (
        <Callout intent={Intent.WARNING} title={i18n.t("controlPanel.objectSetPolicies.permissionTitle")}>
          {i18n.t("controlPanel.objectSetPolicies.permissionDescription")}
        </Callout>
      ) : null}
      {error ? <Callout intent={Intent.DANGER} title={i18n.t("controlPanel.permissions.errorTitle")}>{error}</Callout> : null}
      {message ? <Callout intent={Intent.SUCCESS} title={i18n.t("controlPanel.permissions.messageTitle")}>{message}</Callout> : null}

      {loading && !policies.length ? <Spinner size={28} /> : (
        <div className="control-panel-permission-create-grid">
          <div className="control-panel-permission-role-grid">
            {policies.map((policy) => (
              <Card
                className="control-panel-permission-role-card"
                elevation={policy.policyId === selectedPolicyId ? 2 : 0}
                interactive
                key={policy.policyId}
                onClick={() => selectPolicy(policy)}
              >
                <strong>{policy.label}</strong>
                <span>{policy.policyId}</span>
                <p>{policy.description || i18n.t("controlPanel.objectSetPolicies.noDescription")}</p>
                <div>
                  <Tag minimal intent={policy.status === "active" ? "success" : policy.status === "retired" ? "danger" : "warning"}>
                    {policy.status ?? "active"}
                  </Tag>
                  <Tag minimal>{policy.source ?? "custom"}</Tag>
                  {policy.public ? <Tag minimal intent="primary">{i18n.t("controlPanel.objectSetPolicies.public")}</Tag> : null}
                </div>
              </Card>
            ))}
          </div>

          {creating || selectedPolicy ? (
            <Card className="control-panel-service-form">
              {selectedPolicy?.source === "builtin" ? (
                <Callout intent={Intent.PRIMARY} title={i18n.t("controlPanel.objectSetPolicies.builtinTitle")}>
                  {i18n.t("controlPanel.objectSetPolicies.builtinDescription")}
                </Callout>
              ) : null}
              <FormGroup label={i18n.t("controlPanel.objectSetPolicies.policyId")}>
                <InputGroup
                  disabled={!creating || readOnly}
                  value={draft.policyId}
                  onChange={(event) => setDraft((current) => ({ ...current, policyId: event.currentTarget.value }))}
                />
              </FormGroup>
              <FormGroup label={i18n.t("controlPanel.objectSetPolicies.label")}>
                <InputGroup
                  disabled={readOnly}
                  value={draft.label}
                  onChange={(event) => setDraft((current) => ({ ...current, label: event.currentTarget.value }))}
                />
              </FormGroup>
              <FormGroup label={i18n.t("controlPanel.objectSetPolicies.description")}>
                <TextArea
                  disabled={readOnly}
                  fill
                  value={draft.description}
                  onChange={(event) => setDraft((current) => ({ ...current, description: event.currentTarget.value }))}
                />
              </FormGroup>
              <FormGroup label={i18n.t("controlPanel.objectSetPolicies.status")}>
                <HTMLSelect
                  disabled={readOnly}
                  fill
                  value={draft.status}
                  onChange={(event) => setDraft((current) => ({
                    ...current,
                    status: event.currentTarget.value as PlatformObjectSetPolicyStatus
                  }))}
                >
                  <option value="draft">{i18n.t("controlPanel.objectSetPolicies.statusDraft")}</option>
                  <option value="active">{i18n.t("controlPanel.objectSetPolicies.statusActive")}</option>
                  <option value="retired">{i18n.t("controlPanel.objectSetPolicies.statusRetired")}</option>
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("controlPanel.objectSetPolicies.modes")}>
                <div className="control-panel-authorization-choice-tags">
                  {OBJECT_SET_MODES.map((mode) => (
                    <Checkbox
                      checked={draft.modes.includes(mode)}
                      disabled={readOnly}
                      key={mode}
                      label={i18n.t(`controlPanel.objectSetPolicies.mode.${mode}`)}
                      onChange={() => toggleMode(mode)}
                    />
                  ))}
                </div>
              </FormGroup>
              <Checkbox
                checked={draft.public}
                disabled={readOnly}
                label={i18n.t("controlPanel.objectSetPolicies.publicDescription")}
                onChange={(event) => setDraft((current) => ({ ...current, public: event.currentTarget.checked }))}
              />
              <AuthorizationChoiceField
                disabled={readOnly || draft.public}
                helperText={i18n.t("controlPanel.objectSetPolicies.groupsHelp")}
                label={i18n.t("controlPanel.objectSetPolicies.groups")}
                options={groupOptions}
                placeholder={i18n.t("controlPanel.objectSetPolicies.selectGroups")}
                value={draft.groupIds}
                onChange={(groupIds) => setDraft((current) => ({ ...current, groupIds }))}
              />
              {selectedPolicy?.permissions?.length ? (
                <FormGroup helperText={i18n.t("controlPanel.objectSetPolicies.permissionsReadOnly")} label={i18n.t("controlPanel.objectSetPolicies.permissions")}>
                  <div className="control-panel-authorization-choice-tags">
                    {uniqueObjectSetPolicyPermissions(selectedPolicy.permissions).map((permission) => (
                      <Tag key={permission} minimal>{permission}</Tag>
                    ))}
                  </div>
                </FormGroup>
              ) : null}
              <div className="control-panel-service-form-actions">
                <Button disabled={!canSave} intent={Intent.PRIMARY} loading={saving} onClick={() => void savePolicy()}>
                  {i18n.t("common.save")}
                </Button>
              </div>
            </Card>
          ) : (
            <p className="control-panel-home-empty">{i18n.t("controlPanel.objectSetPolicies.emptySelection")}</p>
          )}
        </div>
      )}
    </section>
  );
}

async function loadObjectSetPolicyGroupOptions(): Promise<AuthorizationChoiceOption[]> {
  const options: AuthorizationChoiceOption[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < 20; page += 1) {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
    const response = await apiGet<PlatformProjectPrincipalDirectoryResponse>(
      `/api/object-sets/policy-groups${query}`
    );
    for (const principal of response.items) {
      if (principal.principalType !== "group" || seen.has(principal.principalId)) continue;
      seen.add(principal.principalId);
      options.push({
        id: principal.principalId,
        label: principal.displayName || principal.principalId,
        assignable: principal.status === "active"
      });
    }
    if (!response.page.nextCursor) return options;
    cursor = response.page.nextCursor;
  }
  throw new Error("Saved ObjectSet policy group directory exceeded its page limit");
}
