import {
  Button,
  Callout,
  Checkbox,
  Dialog,
  DialogBody,
  DialogFooter,
  FormGroup,
  HTMLSelect,
  InputGroup,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useState } from "react";
import type { OntologyObjectSecurityMetadata, OntologyOperationalStatus } from "#shared/ontology";
import type { PlatformProjectPrincipalDirectoryResponse, PlatformProjectPrincipalRecord } from "#shared/projects";
import type { I18nApi } from "../../../i18n";
import { apiGet } from "../../../shared/api";
import { localizedText } from "../../../shared/localized-text";
import type { ObjectType } from "../../../shared/types";
import {
  buildObjectSecurityMetadata,
  createObjectSecurityEditorDraft,
  createObjectSecurityPolicyDraft,
  securityIdList,
  updateSecurityPolicyLabel,
  type ObjectSecurityEditorDraft,
  type ObjectSecurityPolicyDraft,
  type ObjectSecurityPolicyKind
} from "./ObjectSecurityPolicyEditorModel";

const policyStatuses: OntologyOperationalStatus[] = [
  "ready",
  "partial",
  "blocked",
  "failed",
  "not_started",
  "unknown"
];

interface ObjectSecurityReferenceDirectory {
  users: ObjectSecurityReferenceOption[];
  groups: ObjectSecurityReferenceOption[];
}

interface ObjectSecurityReferenceOption {
  id: string;
  label: string;
  description?: string;
}

const emptyReferenceDirectory: ObjectSecurityReferenceDirectory = {
  users: [],
  groups: []
};

export function ObjectSecurityPolicyEditorDialog({
  busy,
  i18n,
  isOpen,
  objectType,
  onClose,
  onSave
}: {
  busy: boolean;
  i18n: I18nApi;
  isOpen: boolean;
  objectType: ObjectType;
  onClose: () => void;
  onSave: (security: OntologyObjectSecurityMetadata) => void;
}) {
  const [draft, setDraft] = useState(() => createObjectSecurityEditorDraft(objectType.security));
  const [error, setError] = useState<string | null>(null);
  const [referenceDirectory, setReferenceDirectory] = useState(emptyReferenceDirectory);
  const [principalOptions, setPrincipalOptions] = useState<PlatformProjectPrincipalRecord[]>([]);
  const [referenceSearch, setReferenceSearch] = useState("");
  const [principalsLoading, setPrincipalsLoading] = useState(false);
  const [referenceError, setReferenceError] = useState<string | null>(null);
  const projectId = objectType.projectBinding?.projectId ?? objectType.projectId;
  const referenceLoading = principalsLoading;

  useEffect(() => {
    if (!isOpen) return;
    setDraft(createObjectSecurityEditorDraft(objectType.security));
    setError(null);
    setReferenceSearch("");
  }, [isOpen, objectType.id, objectType.security]);

  useEffect(() => {
    if (!isOpen || !projectId) {
      setPrincipalOptions([]);
      return;
    }
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      const params = new URLSearchParams({ projectId, limit: "100", status: "active" });
      if (referenceSearch.trim()) params.set("search", referenceSearch.trim());
      setPrincipalsLoading(true);
      setReferenceError(null);
      void apiGet<PlatformProjectPrincipalDirectoryResponse>(
        `/api/projects/principals?${params.toString()}`,
        { signal: controller.signal, retry: false }
      ).then((directory) => setPrincipalOptions(directory.items))
        .catch((cause: unknown) => {
          if (!controller.signal.aborted) setReferenceError(cause instanceof Error ? cause.message : String(cause));
        }).finally(() => {
          if (!controller.signal.aborted) setPrincipalsLoading(false);
        });
    }, referenceSearch ? 250 : 0);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [isOpen, projectId, referenceSearch]);

  useEffect(() => {
    setReferenceDirectory((current) => ({
      ...current,
      users: principalOptions.filter((principal) => principal.principalType === "user")
        .map(principalReferenceOption),
      groups: principalOptions.filter((principal) => principal.principalType === "group")
        .map(principalReferenceOption)
    }));
  }, [principalOptions]);

  function addPolicy(kind: ObjectSecurityPolicyKind) {
    const key = policyKey(kind);
    setDraft((current) => ({
      ...current,
      [key]: [...current[key], createObjectSecurityPolicyDraft(kind, current[key].length)]
    }));
  }

  function updatePolicy(
    kind: ObjectSecurityPolicyKind,
    index: number,
    update: (entry: ObjectSecurityPolicyDraft) => ObjectSecurityPolicyDraft
  ) {
    const key = policyKey(kind);
    setDraft((current) => ({
      ...current,
      [key]: current[key].map((entry, candidate) => candidate === index ? update(entry) : entry)
    }));
  }

  function removePolicy(kind: ObjectSecurityPolicyKind, index: number) {
    const key = policyKey(kind);
    setDraft((current) => ({
      ...current,
      [key]: current[key].filter((_, candidate) => candidate !== index)
    }));
  }

  function save() {
    const result = buildObjectSecurityMetadata(draft, objectType.primaryKey);
    if (!result.metadata) {
      setError(result.error ?? i18n.t("detail.securityPolicyEditorInvalid"));
      return;
    }
    setError(null);
    onSave(result.metadata);
  }

  return (
    <Dialog
      className="object-security-policy-editor"
      isOpen={isOpen}
      title={i18n.t("detail.securityPolicyEditorTitle")}
      onClose={busy ? undefined : onClose}
    >
      <DialogBody>
        <Callout icon="shield" intent="primary">
          {i18n.t("detail.securityPolicyEditorDescription")}
        </Callout>
        <FormGroup label={i18n.t("detail.securityPolicyInheritance")}>
          <HTMLSelect
            disabled={busy}
            fill
            value={draft.inheritance}
            options={[
              { value: "datasource", label: i18n.t("detail.securityPolicyDatasource") },
              { value: "override", label: i18n.t("detail.securityPolicyOverride") },
              { value: "unknown", label: i18n.status("unknown") }
            ]}
            onChange={(event) => setDraft((current) => ({
              ...current,
              inheritance: event.currentTarget.value as ObjectSecurityEditorDraft["inheritance"]
            }))}
          />
        </FormGroup>
        {draft.inheritance === "override" ? (
          <>
            <FormGroup
              label={i18n.t("detail.securityPolicyDirectorySearch")}
              helperText={i18n.t("detail.securityPolicyDirectorySearchHelp")}
            >
              <InputGroup
                disabled={busy || !projectId}
                leftIcon="search"
                placeholder={i18n.t("detail.securityPolicyDirectorySearchPlaceholder")}
                value={referenceSearch}
                onChange={(event) => setReferenceSearch(event.currentTarget.value)}
              />
            </FormGroup>
            {referenceLoading ? <Callout icon="refresh">{i18n.t("detail.securityPolicyDirectoryLoading")}</Callout> : null}
            {referenceError ? (
              <Callout intent="danger" title={i18n.t("detail.securityPolicyDirectoryFailed")}>{referenceError}</Callout>
            ) : null}
            {!projectId ? (
              <Callout intent="warning">{i18n.t("detail.securityPolicyDirectoryProjectRequired")}</Callout>
            ) : null}
            <PolicySection
              busy={busy}
              entries={draft.objectPolicies}
              i18n={i18n}
              kind="object"
              objectType={objectType}
              referenceDirectory={referenceDirectory}
              referenceUnavailable={referenceLoading || Boolean(referenceError) || !projectId}
              onAdd={() => addPolicy("object")}
              onRemove={(index) => removePolicy("object", index)}
              onUpdate={(index, update) => updatePolicy("object", index, update)}
            />
            <PolicySection
              busy={busy}
              entries={draft.propertyPolicies}
              i18n={i18n}
              kind="property"
              objectType={objectType}
              referenceDirectory={referenceDirectory}
              referenceUnavailable={referenceLoading || Boolean(referenceError) || !projectId}
              onAdd={() => addPolicy("property")}
              onRemove={(index) => removePolicy("property", index)}
              onUpdate={(index, update) => updatePolicy("property", index, update)}
            />
          </>
        ) : (
          <Callout icon="database">{i18n.t("detail.securityPolicyDatasourceDescription")}</Callout>
        )}
        {error ? <Callout intent="danger" title={i18n.t("detail.securityPolicyEditorInvalid")}>{error}</Callout> : null}
      </DialogBody>
      <DialogFooter actions={(
        <>
          <Button disabled={busy} text={i18n.t("common.cancel")} onClick={onClose} />
          <Button
            disabled={busy}
            icon="floppy-disk"
            intent="primary"
            loading={busy}
            text={i18n.t("detail.securityPolicySaveDraft")}
            onClick={save}
          />
        </>
      )} />
    </Dialog>
  );
}

function PolicySection({
  busy,
  entries,
  i18n,
  kind,
  objectType,
  referenceDirectory,
  referenceUnavailable,
  onAdd,
  onRemove,
  onUpdate
}: {
  busy: boolean;
  entries: ObjectSecurityPolicyDraft[];
  i18n: I18nApi;
  kind: ObjectSecurityPolicyKind;
  objectType: ObjectType;
  referenceDirectory: ObjectSecurityReferenceDirectory;
  referenceUnavailable: boolean;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onUpdate: (index: number, update: (entry: ObjectSecurityPolicyDraft) => ObjectSecurityPolicyDraft) => void;
}) {
  return (
    <section className="object-security-policy-editor__section">
      <header>
        <span>
          <strong>{i18n.t(kind === "object" ? "detail.objectSecurityPolicies" : "detail.propertySecurityPolicies")}</strong>
          <small>{i18n.t(kind === "object" ? "detail.securityObjectPolicyHelp" : "detail.securityPropertyPolicyHelp")}</small>
        </span>
        <Button disabled={busy} icon="add" small text={i18n.t("detail.securityPolicyAdd")} onClick={onAdd} />
      </header>
      {entries.map((entry, index) => (
        <PolicyCard
          busy={busy}
          entry={entry}
          i18n={i18n}
          key={`${kind}-${index}`}
          kind={kind}
          objectType={objectType}
          referenceDirectory={referenceDirectory}
          referenceUnavailable={referenceUnavailable}
          onRemove={() => onRemove(index)}
          onUpdate={(update) => onUpdate(index, update)}
        />
      ))}
      {!entries.length ? <Callout icon="info-sign">{i18n.t("detail.securityPolicyEmpty")}</Callout> : null}
    </section>
  );
}

function PolicyCard({
  busy,
  entry,
  i18n,
  kind,
  objectType,
  referenceDirectory,
  referenceUnavailable,
  onRemove,
  onUpdate
}: {
  busy: boolean;
  entry: ObjectSecurityPolicyDraft;
  i18n: I18nApi;
  kind: ObjectSecurityPolicyKind;
  objectType: ObjectType;
  referenceDirectory: ObjectSecurityReferenceDirectory;
  referenceUnavailable: boolean;
  onRemove: () => void;
  onUpdate: (update: (entry: ObjectSecurityPolicyDraft) => ObjectSecurityPolicyDraft) => void;
}) {
  const policy = entry.policy;
  const updatePolicy = (patch: Partial<ObjectSecurityPolicyDraft["policy"]>) =>
    onUpdate((current) => ({ ...current, policy: { ...current.policy, ...patch } }));
  return (
    <article className="object-security-policy-editor__card">
      <header>
        <strong>{localizedText(policy.label, i18n.locale) ?? policy.id}</strong>
        <Button disabled={busy} icon="trash" intent="danger" minimal small onClick={onRemove} />
      </header>
      <div className="object-security-policy-editor__grid">
        <FormGroup label={i18n.t("detail.securityPolicyId")}>
          <InputGroup disabled={busy} value={policy.id} onChange={(event) => updatePolicy({ id: event.currentTarget.value })} />
        </FormGroup>
        <FormGroup label={i18n.t("detail.securityPolicyLabel")}>
          <InputGroup
            disabled={busy}
            value={localizedText(policy.label, i18n.locale) ?? ""}
            onChange={(event) => updatePolicy({
              label: updateSecurityPolicyLabel(policy.label, i18n.locale, event.currentTarget.value)
            })}
          />
        </FormGroup>
        <FormGroup label={i18n.t("detail.securityPolicyStatus")}>
          <HTMLSelect
            disabled={busy}
            fill
            value={policy.status}
            options={policyStatuses.map((status) => ({ value: status, label: i18n.status(status) }))}
            onChange={(event) => updatePolicy({ status: event.currentTarget.value as OntologyOperationalStatus })}
          />
        </FormGroup>
      </div>
      {kind === "property" ? (
        <FormGroup label={i18n.t("detail.securityPolicyProperties")} helperText={i18n.t("detail.securityPolicyPropertiesHelp")}>
          <div
            className="object-security-policy-editor__properties"
            role="group"
          >
            {(objectType.properties ?? []).filter((property) => property.id !== objectType.primaryKey).map((property) => (
              <Checkbox
                checked={(policy.propertyIds ?? []).includes(property.id)}
                disabled={busy}
                key={property.id}
                label={`${localizedText(property.label, i18n.locale) ?? property.id} (${property.id})`}
                onChange={() => updatePolicy({
                  propertyIds: toggleSelection(policy.propertyIds ?? [], property.id)
                })}
              />
            ))}
          </div>
        </FormGroup>
      ) : null}
      <div className="object-security-policy-editor__grid">
        <IdListField busy={busy} i18n={i18n} label="detail.securityPolicyMarkings" values={policy.markingIds} onChange={(markingIds) => updatePolicy({ markingIds })} />
        <IdListField busy={busy} i18n={i18n} label="detail.securityPolicyOrganizations" values={policy.organizationIds} onChange={(organizationIds) => updatePolicy({ organizationIds })} />
        <IdListField busy={busy} i18n={i18n} label="detail.securityPolicyClassifications" values={policy.classificationIds} onChange={(classificationIds) => updatePolicy({ classificationIds })} />
        <ReferenceMultiSelect busy={busy || referenceUnavailable} choices={referenceDirectory.users} i18n={i18n} label="detail.securityPolicyUsers" values={policy.principalRequirements?.userIds} onChange={(userIds) => updatePolicy({ principalRequirements: { ...policy.principalRequirements, userIds } })} />
        <ReferenceMultiSelect busy={busy || referenceUnavailable} choices={referenceDirectory.groups} i18n={i18n} label="detail.securityPolicyGroups" values={policy.principalRequirements?.groupIds} onChange={(groupIds) => updatePolicy({ principalRequirements: { ...policy.principalRequirements, groupIds } })} />
      </div>
      <FormGroup label={i18n.t("detail.securityPolicyCondition")} helperText={i18n.t("detail.securityPolicyConditionHelp")}>
        <TextArea
          disabled={busy}
          fill
          rows={8}
          value={entry.conditionText}
          onChange={(event) => onUpdate((current) => ({ ...current, conditionText: event.currentTarget.value }))}
        />
      </FormGroup>
    </article>
  );
}

function IdListField({
  busy,
  i18n,
  label,
  values,
  onChange
}: {
  busy: boolean;
  i18n: I18nApi;
  label: Parameters<I18nApi["t"]>[0];
  values?: string[];
  onChange: (values: string[]) => void;
}) {
  return (
    <FormGroup label={i18n.t(label)} helperText={i18n.t("detail.securityPolicyIdListHelp")}>
      <InputGroup disabled={busy} value={(values ?? []).join(", ")} onChange={(event) => onChange(securityIdList(event.currentTarget.value))} />
    </FormGroup>
  );
}

function ReferenceMultiSelect({
  busy,
  choices,
  i18n,
  label,
  values,
  onChange
}: {
  busy: boolean;
  choices: ObjectSecurityReferenceOption[];
  i18n: I18nApi;
  label: Parameters<I18nApi["t"]>[0];
  values?: string[];
  onChange: (values: string[]) => void;
}) {
  const options = referenceOptionsWithSelections(choices, values ?? []);
  return (
    <FormGroup label={i18n.t(label)} helperText={i18n.t("detail.securityPolicyDirectorySelectionHelp")}>
      <div
        className="object-security-policy-editor__references"
        role="group"
      >
        {options.map((option) => (
          <Checkbox
            checked={(values ?? []).includes(option.id)}
            disabled={busy}
            key={option.id}
            label={option.label === option.id ? option.id : `${option.label} (${option.id})`}
            onChange={() => onChange(toggleSelection(values ?? [], option.id))}
            title={option.description}
          />
        ))}
      </div>
    </FormGroup>
  );
}

function referenceOptionsWithSelections(
  choices: ObjectSecurityReferenceOption[],
  values: string[]
): ObjectSecurityReferenceOption[] {
  const options = [...choices];
  const known = new Set(options.map((option) => option.id.toLowerCase()));
  for (const value of values) {
    if (known.has(value.toLowerCase())) continue;
    known.add(value.toLowerCase());
    options.push({ id: value, label: value });
  }
  return options.sort((left, right) => left.label.localeCompare(right.label));
}

function toggleSelection(values: string[], id: string): string[] {
  return values.includes(id) ? values.filter((value) => value !== id) : [...values, id];
}

function principalReferenceOption(principal: PlatformProjectPrincipalRecord): ObjectSecurityReferenceOption {
  return {
    id: principal.principalId,
    label: principal.displayName
  };
}

function policyKey(kind: ObjectSecurityPolicyKind): "objectPolicies" | "propertyPolicies" {
  return kind === "object" ? "objectPolicies" : "propertyPolicies";
}
