import {
  Button,
  Callout,
  Checkbox,
  Collapse,
  Divider,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type {
  ActionType,
  FileExplorerRecord,
  ObjectType,
  OntologyInterface,
  OntologyRegistryResponse,
  ProjectResourceBinding
} from "../../../shared/types";
import type { OntologyAuxiliaryResourceDraft } from "../../../shared/ontology-auxiliary-resource-model";
import type {
  OntologyInterfaceActionTypeConstraint,
  OntologyInterfaceImplementationDefinition,
  OntologyInterfaceLinkTypeConstraint,
  OntologyInterfacePropertyRequirement,
  OntologyPropertyType
} from "#shared/ontology";
import {
  ontologySharedPropertyIdsEqual,
  ontologyWritablePropertyTypes
} from "#shared/ontology";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import { readStorageItem, writeStorageItem } from "../../../shared/constants";
import { useI18n } from "../../../i18n/context";

import {
  emptyInterfacePropertyRequirement,
  interfaceApiNameAlreadyExists,
  interfaceDraft,
  interfacePropertyIdentifiersConflict,
  type InterfaceDraftInput
} from "./OntologyInterfaceModel";
import { InterfaceIcon, apiName, displayText, sharedPropertyOptionLabel } from "./OntologyInterfaceUi";
import { InterfaceWizardShell } from "./OntologyInterfaceWizardShell";
import type { InterfaceCopy } from "./ontologyInterfaceCopy";

export const ONTOLOGY_INTERFACE_OVERVIEW_HIDDEN_STORAGE_KEY = "platform-ontology-interface-overview-hidden-v1";

export function ontologyInterfaceOverviewHidden(): boolean {
  return readStorageItem(ONTOLOGY_INTERFACE_OVERVIEW_HIDDEN_STORAGE_KEY) === "true";
}

export function setOntologyInterfaceOverviewHidden(hidden: boolean): void {
  writeStorageItem(ONTOLOGY_INTERFACE_OVERVIEW_HIDDEN_STORAGE_KEY, String(hidden));
}

export function ontologyInterfaceInitialStep(existing: OntologyInterface | null): number {
  return existing || ontologyInterfaceOverviewHidden() ? 1 : 0;
}

export function duplicateInterfacePropertyIndexes(
  properties: OntologyInterfacePropertyRequirement[]
): number[] {
  const indexesByApiName = new Map<string, number[]>();
  properties.forEach((property, index) => {
    const normalized = (property.apiName || property.propertyId).trim();
    if (!normalized) return;
    indexesByApiName.set(normalized, [...(indexesByApiName.get(normalized) ?? []), index]);
  });
  return Array.from(indexesByApiName.values())
    .filter((indexes) => indexes.length > 1)
    .flat();
}

export function duplicateInterfacePropertyIdIndexes(
  properties: OntologyInterfacePropertyRequirement[]
): number[] {
  const duplicateIndexes = new Set<number>();
  properties.forEach((property, index) => {
    const propertyId = property.propertyId.trim();
    if (!propertyId) return;
    properties.slice(0, index).forEach((previous, previousIndex) => {
      const previousPropertyId = previous.propertyId.trim();
      if (!previousPropertyId) return;
      if (previousPropertyId === propertyId || ontologySharedPropertyIdsEqual(previousPropertyId, propertyId)) {
        duplicateIndexes.add(previousIndex);
        duplicateIndexes.add(index);
      }
    });
  });
  return Array.from(duplicateIndexes).sort((left, right) => left - right);
}

export function incompleteInterfacePropertyIndexes(
  properties: OntologyInterfacePropertyRequirement[],
  locale: string
): number[] {
  return properties
    .map((property, index) => {
      const hasDisplayName = displayText(property.label, locale).trim().length > 0;
      const hasPropertyId = property.propertyId.trim().length > 0;
      const hasApiName = Boolean(property.apiName?.trim());
      const hasType = Boolean(property.type?.trim());
      return hasDisplayName && hasPropertyId && hasApiName && hasType ? -1 : index;
    })
    .filter((index) => index >= 0);
}

export function InterfaceWizard({
  copy,
  existing,
  open,
  projectBinding,
  projectOptions,
  registry,
  saving,
  onClose,
  onSave
}: {
  copy: InterfaceCopy;
  existing: OntologyInterface | null;
  open: boolean;
  projectBinding?: ProjectResourceBinding;
  projectOptions: FileExplorerRecord[];
  registry: OntologyRegistryResponse;
  saving: boolean;
  onClose: () => void;
  onSave: (draft: OntologyAuxiliaryResourceDraft) => Promise<void>;
}) {
  const i18n = useI18n();
  const [step, setStep] = useState(() => ontologyInterfaceInitialStep(existing));
  const [hideOverviewAgain, setHideOverviewAgain] = useState(ontologyInterfaceOverviewHidden);
  const [form, setForm] = useState<InterfaceDraftInput>(() => interfaceForm(existing, i18n.locale));
  const [saveError, setSaveError] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState(
    existing?.projectBinding?.projectId ?? existing?.projectId ?? projectBinding?.projectId ?? ""
  );
  useEffect(() => {
    if (!open) return;
    const hideOverview = ontologyInterfaceOverviewHidden();
    setHideOverviewAgain(hideOverview);
    setStep(existing || hideOverview ? 1 : 0);
    setForm(interfaceForm(existing, i18n.locale));
    setSelectedProjectId(existing?.projectBinding?.projectId ?? existing?.projectId ?? projectBinding?.projectId ?? "");
    setSaveError(null);
  }, [existing, i18n.locale, open, projectBinding?.projectId]);
  const selectedProject = projectOptions.find((project) => project.id === selectedProjectId);
  const selectedProjectBinding: ProjectResourceBinding | undefined = selectedProjectId
    ? {
        projectId: selectedProjectId,
        ...(selectedProject?.name ? { resourceName: selectedProject.name } : {}),
        source: "ontology-interface-wizard"
      }
    : undefined;
  const duplicateInterfaceApiName = interfaceApiNameAlreadyExists(
    form.apiName,
    registry.interfaces ?? [],
    existing?.id
  );
  const duplicatePropertyIndexes = duplicateInterfacePropertyIndexes(form.propertyRequirements);
  const duplicatePropertyIdIndexes = duplicateInterfacePropertyIdIndexes(form.propertyRequirements);
  const incompletePropertyIndexes = incompleteInterfacePropertyIndexes(form.propertyRequirements, i18n.locale);
  const validMetadata = Boolean(
    form.label.trim() && form.apiName.trim() && form.id.trim() && !duplicateInterfaceApiName
  );
  const validProperties = duplicatePropertyIndexes.length === 0
    && duplicatePropertyIdIndexes.length === 0
    && incompletePropertyIndexes.length === 0;
  const canContinue = step === 0 || (step === 1 ? validMetadata : step === 2 ? validProperties : Boolean(selectedProjectBinding?.projectId));
  async function submit() {
    setSaveError(null);
    try {
      await onSave(interfaceDraft(form, selectedProjectBinding, existing));
      onClose();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    }
  }
  const steps = [
    { label: copy.overview },
    { label: copy.metadata },
    { label: copy.properties },
    { label: copy.saveLocation }
  ];
  return (
    <InterfaceWizardShell
      className="ontology-interface-wizard"
      currentStep={step}
      disabled={saving}
      stepLabel={copy.step}
      footer={(
        <>
          <Button disabled={saving} text={copy.cancel} minimal onClick={onClose} />
          <span />
          {step > 0 ? <Button disabled={saving} text={copy.back} onClick={() => setStep((current) => current - 1)} /> : null}
          {step < steps.length - 1 ? (
            <Button disabled={saving || !canContinue} intent="primary" text={copy.next} onClick={() => setStep((current) => current + 1)} />
          ) : (
            <Button
              disabled={saving || !canContinue}
              intent="primary"
              loading={saving}
              text={existing ? copy.saveChanges : copy.create}
              onClick={() => void submit()}
            />
          )}
        </>
      )}
      isOpen={open}
      steps={steps}
      title={existing ? copy.editInterface : copy.createNewInterface}
      onClose={saving ? () => undefined : onClose}
    >
        {saveError ? <Callout intent="danger" icon="error">{saveError}</Callout> : null}
        {step === 0 ? (
          <InterfaceAbout
            copy={copy}
            hideAgain={hideOverviewAgain}
            onHideAgainChange={(hidden) => {
              setHideOverviewAgain(hidden);
              setOntologyInterfaceOverviewHidden(hidden);
            }}
          />
        ) : null}
        {step === 1 ? (
          <InterfaceMetadata
            apiNameConflict={duplicateInterfaceApiName}
            copy={copy}
            form={form}
            onChange={setForm}
          />
        ) : null}
        {step === 2 ? (
          <InterfacePropertyEditor
            copy={copy}
            duplicatePropertyIdIndexes={duplicatePropertyIdIndexes}
            duplicatePropertyIndexes={duplicatePropertyIndexes}
            incompletePropertyIndexes={incompletePropertyIndexes}
            form={form}
            registry={registry}
            onChange={setForm}
          />
        ) : null}
        {step === 3 ? (
          <InterfaceSaveLocation
            copy={copy}
            form={form}
            projectBinding={selectedProjectBinding}
            projectOptions={projectOptions}
            onProjectChange={setSelectedProjectId}
          />
        ) : null}
    </InterfaceWizardShell>
  );
}

function InterfaceAbout({
  copy,
  hideAgain,
  onHideAgainChange
}: {
  copy: InterfaceCopy;
  hideAgain: boolean;
  onHideAgainChange: (hidden: boolean) => void;
}) {
  return (
    <div className="ontology-interface-about">
      <h2>{copy.aboutInterfaces}</h2>
      <p>{copy.aboutDescription}</p>
      <div className="ontology-interface-about__diagram">
        <div className="ontology-interface-about__sources">
          <span><Icon icon="properties" /> {copy.properties}</span>
          <span><Icon icon="git-merge" /> {copy.linkTypes}</span>
          <span><Icon icon="function" /> {copy.actions}</span>
        </div>
        <Icon icon="arrow-right" />
        <div className="ontology-interface-about__contract"><InterfaceIcon /><strong>{copy.interfaceType}</strong></div>
        <Icon icon="arrow-right" />
        <div className="ontology-interface-about__object">
          <span className="ontology-object-icon"><Icon icon="cube" /></span>
          <div className="ontology-interface-about__object-contract"><InterfaceIcon /><strong>{copy.interfaceType}</strong></div>
          <strong>{copy.objectType}</strong>
        </div>
      </div>
      <h2>{copy.howToUseInterfaces}</h2>
      <p>{copy.howToUseInterfacesDescription}</p>
      <Checkbox checked={hideAgain} label={copy.dontShowAgain} onChange={(event) => onHideAgainChange(event.currentTarget.checked)} />
    </div>
  );
}

function InterfaceMetadata({
  apiNameConflict,
  copy,
  form,
  onChange
}: {
  apiNameConflict: boolean;
  copy: InterfaceCopy;
  form: InterfaceDraftInput;
  onChange: (form: InterfaceDraftInput) => void;
}) {
  const update = (field: keyof InterfaceDraftInput, value: string) => onChange({ ...form, [field]: value });
  return (
    <div className="ontology-interface-metadata">
      <h2>{copy.interfaceMetadata}</h2>
      <div className="ontology-interface-form">
        <FormGroup className="ontology-interface-icon-field" label={copy.icon}>
          <span className="ontology-interface-icon-button">
            <InterfaceIcon icon={form.icon} />
          </span>
        </FormGroup>
        <div>
        <FormGroup label={copy.displayName} labelFor="interface-display-name">
          <InputGroup id="interface-display-name" value={form.label} onChange={(event) => {
            const label = event.currentTarget.value;
            const generated = apiName(label);
            onChange({ ...form, label, ...(form.apiName === apiName(form.label) || !form.apiName ? { apiName: generated, id: generated } : {}) });
          }} />
        </FormGroup>
        <FormGroup label={copy.descriptionOptional} labelFor="interface-description">
          <TextArea fill id="interface-description" value={form.description} onChange={(event) => update("description", event.currentTarget.value)} />
        </FormGroup>
        <FormGroup
          label={copy.apiName}
          labelFor="interface-api-name"
          helperText={apiNameConflict ? copy.duplicateInterfaceApiName : copy.apiNameNotice}
          intent={apiNameConflict ? "danger" : "none"}
        >
          <InputGroup
            id="interface-api-name"
            intent={apiNameConflict ? "danger" : "none"}
            value={form.apiName}
            onChange={(event) => onChange({ ...form, apiName: event.currentTarget.value, id: event.currentTarget.value })}
          />
        </FormGroup>
      </div>
      </div>
    </div>
  );
}

function InterfacePropertyEditor({
  copy,
  duplicatePropertyIdIndexes,
  duplicatePropertyIndexes,
  incompletePropertyIndexes,
  form,
  registry,
  onChange
}: {
  copy: InterfaceCopy;
  duplicatePropertyIdIndexes: number[];
  duplicatePropertyIndexes: number[];
  incompletePropertyIndexes: number[];
  form: InterfaceDraftInput;
  registry: OntologyRegistryResponse;
  onChange: (form: InterfaceDraftInput) => void;
}) {
  const i18n = useI18n();
  const properties = form.propertyRequirements;
  const duplicateApiNameIndexes = new Set(duplicatePropertyIndexes);
  const duplicatePropertyIdIndexSet = new Set(duplicatePropertyIdIndexes);
  const incompletePropertyIndexSet = new Set(incompletePropertyIndexes);
  const updateProperty = (index: number, patch: Partial<OntologyInterfacePropertyRequirement>) => {
    onChange({ ...form, propertyRequirements: properties.map((property, propertyIndex) => propertyIndex === index ? { ...property, ...patch } : property) });
  };
  return (
    <div className="ontology-interface-property-editor">
      <h2>{copy.properties}</h2>
      <p>{copy.propertiesInheritedDescription}</p>
      <section className="ontology-interface-property-section">
        <header>
          <span>{copy.interfaceProperties}<Tag minimal intent="primary">{copy.recommended}</Tag></span>
          <Button minimal icon="plus" text={copy.addProperty} onClick={() => onChange({
            ...form,
            propertyRequirements: [...properties, emptyInterfacePropertyRequirement()]
          })} />
        </header>
      <div className="ontology-interface-property-editor__list">
        {properties.map((property, index) => (
          <div className="ontology-interface-property-row" key={`${property.propertyId}:${index}`}>
            <HTMLSelect
              aria-label={copy.baseType}
              value={String(property.type || "string")}
              onChange={(event) => updateProperty(index, { type: event.currentTarget.value as OntologyPropertyType })}
            >
              {ontologyWritablePropertyTypes.map((type) => <option key={type} value={type}>{type}</option>)}
            </HTMLSelect>
            <InputGroup
              aria-label={copy.displayName}
              aria-invalid={duplicateApiNameIndexes.has(index) || duplicatePropertyIdIndexSet.has(index) || incompletePropertyIndexSet.has(index) || undefined}
              intent={duplicateApiNameIndexes.has(index) || duplicatePropertyIdIndexSet.has(index) || incompletePropertyIndexSet.has(index) ? "danger" : "none"}
              value={displayText(property.label, i18n.locale)}
              onChange={(event) => {
                const label = event.currentTarget.value;
                updateProperty(index, { label, propertyId: apiName(label), apiName: apiName(label) });
              }}
            />
            <HTMLSelect
              aria-label={copy.requirement}
              value={property.required ? "required" : "optional"}
              onChange={(event) => updateProperty(index, { required: event.currentTarget.value === "required" })}
            >
              <option value="required">{copy.required}</option>
              <option value="optional">{copy.optional}</option>
            </HTMLSelect>
            <Button icon="minus" minimal aria-label={copy.remove} onClick={() => onChange({ ...form, propertyRequirements: properties.filter((_, propertyIndex) => propertyIndex !== index) })} />
          </div>
        ))}
      </div>
      {duplicatePropertyIndexes.length ? (
        <Callout icon="error" intent="danger">{copy.duplicatePropertyApiName}</Callout>
      ) : null}
      {duplicatePropertyIdIndexes.length ? (
        <Callout icon="error" intent="danger">{copy.duplicatePropertyId}</Callout>
      ) : null}
      {incompletePropertyIndexes.length ? (
        <Callout icon="error" intent="danger">{copy.propertyFieldsRequired}</Callout>
      ) : null}
      {!properties.length ? <div className="ontology-interface-muted">{copy.noPropertiesYet}</div> : null}
      </section>
      <section className="ontology-interface-property-section ontology-interface-property-section--shared">
        <header>
          <span>{copy.sharedProperties}</span>
          <HTMLSelect
            value=""
            onChange={(event) => {
              const shared = registry.sharedProperties?.find((property) =>
                ontologySharedPropertyIdsEqual(property.id, event.currentTarget.value)
              );
              if (!shared) return;
              if (interfacePropertyIdentifiersConflict(shared.id, shared.apiName || shared.id, properties)) return;
              onChange({
                ...form,
                propertyRequirements: [...properties, {
                  propertyId: shared.id,
                  apiName: shared.apiName || shared.id,
                  label: shared.label,
                  type: shared.type,
                  required: true,
                  sharedPropertyId: shared.id,
                  valueTypeId: shared.valueTypeId
                }]
              });
            }}
          >
            <option value="">{copy.addSharedProperty}</option>
            {(registry.sharedProperties ?? []).filter((shared) => !interfacePropertyIdentifiersConflict(
              shared.id,
              shared.apiName || shared.id,
              properties
            )).map((shared) => (
              <option key={shared.id} value={shared.id}>{sharedPropertyOptionLabel(shared, i18n.locale)}</option>
            ))}
          </HTMLSelect>
        </header>
      </section>
    </div>
  );
}

function InterfaceSaveLocation({
  copy,
  form,
  projectBinding,
  projectOptions,
  onProjectChange
}: {
  copy: InterfaceCopy;
  form: InterfaceDraftInput;
  projectBinding?: ProjectResourceBinding;
  projectOptions: FileExplorerRecord[];
  onProjectChange: (projectId: string) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pendingProjectId, setPendingProjectId] = useState(projectBinding?.projectId ?? "");
  const selectedProject = projectOptions.find((project) => project.id === projectBinding?.projectId);
  const visibleProjects = projectOptions.filter((project) => {
    const needle = query.trim().toLowerCase();
    if (!needle) return true;
    return [project.name, project.id, project.portfolio, project.description]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });
  const role = selectedProject?.role;
  const roleLabel = role === "owner"
    ? copy.owner
    : role === "member"
      ? copy.member
      : role === "viewer"
        ? copy.viewer
        : copy.unknownRole;
  return (
    <div className="ontology-interface-save-location">
      <h2>{copy.saveLocation}</h2>
      <section className="ontology-interface-save-card">
        <p>{copy.selectSaveLocation}</p>
        <div className="ontology-interface-project-card">
          <Icon icon="folder-close" />
          <span><strong>{projectBinding?.resourceName || projectBinding?.projectId || copy.noProject}</strong><code>{projectBinding?.projectId}</code></span>
          <Button
            text={copy.browse}
            onClick={() => {
              setPendingProjectId(projectBinding?.projectId ?? "");
              setPickerOpen(true);
            }}
          />
        </div>
        <Button
          alignText="left"
          disabled={!projectBinding?.projectId}
          fill
          icon="info-sign"
          minimal
          rightIcon={permissionsOpen ? "chevron-up" : "chevron-down"}
          text={copy.permissions}
          onClick={() => setPermissionsOpen((open) => !open)}
        />
        <Collapse isOpen={permissionsOpen}>
          <div className="ontology-interface-save-permissions">
            <strong>{copy.projectPermissioning}</strong>
            <p>{copy.projectPermissionsInherited}</p>
            <dl>
              <dt>{copy.project}</dt>
              <dd>{projectBinding?.resourceName || projectBinding?.projectId}</dd>
              <dt>{copy.effectiveRole}</dt>
              <dd>{roleLabel}</dd>
            </dl>
          </div>
        </Collapse>
      </section>
      <LocalizedDialog
        className="ontology-interface-project-picker-dialog"
        isOpen={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title={copy.selectSaveLocation}
      >
        <InputGroup
          autoFocus
          leftIcon="search"
          placeholder={copy.searchProjects}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        <div className="ontology-interface-project-picker-list">
          {visibleProjects.map((project) => (
            <Button
              aria-pressed={pendingProjectId === project.id}
              className={pendingProjectId === project.id ? "is-selected" : ""}
              key={project.id}
              type="button"
              onClick={() => setPendingProjectId(project.id)}
              onDoubleClick={() => {
                onProjectChange(project.id);
                setPickerOpen(false);
              }}
            >
              <Icon icon={pendingProjectId === project.id ? "folder-open" : "folder-close"} />
              <span>
                <strong>{project.name}</strong>
                <small>{project.portfolio}</small>
              </span>
              <code>{project.id}</code>
              {pendingProjectId === project.id ? <Icon icon="tick-circle" intent="primary" /> : null}
            </Button>
          ))}
          {!visibleProjects.length ? (
            <div className="ontology-interface-project-picker-empty">
              <Icon icon="search" />
              <span>{copy.noMatchingProjects}</span>
            </div>
          ) : null}
        </div>
        <div className="ontology-interface-project-picker-footer">
          <Button text={copy.cancel} onClick={() => setPickerOpen(false)} />
          <Button
            disabled={!pendingProjectId}
            intent="primary"
            text={copy.confirm}
            onClick={() => {
              onProjectChange(pendingProjectId);
              setPickerOpen(false);
            }}
          />
        </div>
      </LocalizedDialog>
    </div>
  );
}

function interfaceForm(existing: OntologyInterface | null, locale: string): InterfaceDraftInput {
  const label = existing ? displayText(existing.label, locale) : "";
  return {
    id: existing?.id ?? "",
    apiName: existing?.apiName ?? "",
    icon: existing?.icon ?? "widget",
    label,
    description: existing ? displayText(existing.description, locale) : "",
    propertyRequirements: existing?.propertyRequirements ?? [],
    linkTypeConstraints: existing?.linkTypeConstraints ?? [],
    actionTypeConstraints: existing?.actionTypeConstraints ?? [],
    extendsInterfaceIds: existing?.extendsInterfaceIds ?? [],
    visibility: existing?.visibility ?? "project"
  };
}
