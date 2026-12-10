import { Button, Callout, Checkbox, FormGroup, HTMLSelect, Icon, InputGroup, Tag, TextArea } from "@blueprintjs/core";
import { useMemo, useState } from "react";
import {
  normalizedOntologyPhysicalType,
  ontologyPropertyRenderHints,
  ontologyPropertyRenderHintsAreValid,
  ontologyStructFieldTypes,
  ontologyWritablePropertyTypes,
  type OntologyStructFieldDefinition
} from "#shared/ontology";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import { pluralizeObjectName } from "../../../shared/ontology-model";
import type { FileExplorerRecord, LinkType, OntologyCodeRepository, OntologyGroup, OntologyInterface, OntologyRegistryResponse, ProjectResourceBinding, SharedProperty, ValueType } from "../../../shared/types";
import {
  createOntologyAuxiliaryResourceForm,
  ontologyAuxiliaryResourceDraftFromForm,
  ontologyAuxiliaryResourceFormCanSubmit,
  ontologyLinkJoinMethodPatch,
  type OntologyAuxiliaryResourceForm
} from "./OntologyAuxiliaryResourceModel";
import { LinkTypeEditorWizard } from "./OntologyLinkEditorWizard";
import {
  auxiliaryPayloadPath,
  linkSideVisibilityOptions,
  localizedResourceName,
  WizardHeading
} from "./OntologyAuxiliaryResourceEditorParts";
import { isValueTypeResource, OntologyValueTypeFields } from "./OntologyValueTypeFields";
import { valueTypeBaseTypePatch } from "./OntologyValueTypeEditorModel";
import { LinkTypeChangeImpactPanel } from "./LinkTypeChangeImpactPanel";
import type {
  OntologyAuxiliaryResourceDraft,
  OntologyAuxiliaryResourceEditorKind,
  OntologyLinkEditorJoinMethod
} from "../../../shared/ontology-auxiliary-resource-model";
import "../create-action-type/CreateActionTypeDialog.css";
import "./OntologyAuxiliaryResourceEditor.css";
import { projectBindingFromUnknown } from "../../../shared/project-binding-model";
import type { OntologyLinkResourceScope } from "./OntologyLinkEditorModel";

const propertyTypeOptions = [...ontologyWritablePropertyTypes];
const visibilityOptions = ["public", "project", "private"];
const statusOptions = ["ready", "partial", "blocked", "planned"];
const ontologyCodeSourceOptions = ["code_repository", "foundry_config", "generated"];

type OntologyAuxiliaryResourceEditorProps = {
  branchId?: string;
  initialObjectTypeId?: string;
  initialLinkJoinMethod?: OntologyLinkEditorJoinMethod;
  kind: OntologyAuxiliaryResourceEditorKind;
  open: boolean;
  projectBinding?: ProjectResourceBinding;
  projectOptions?: FileExplorerRecord[];
  registry: OntologyRegistryResponse;
  resource?: LinkType | SharedProperty | OntologyGroup | OntologyInterface | ValueType | OntologyCodeRepository | null;
  saving: boolean;
  spaceId?: string;
  onClose: () => void;
  onSubmit: (draft: OntologyAuxiliaryResourceDraft) => Promise<void>;
};

export function OntologyAuxiliaryResourceEditor(props: OntologyAuxiliaryResourceEditorProps) {
  if (!props.open) return null;
  const { branchId, initialObjectTypeId, kind, projectBinding, resource, spaceId } = props;
  const scope = resource?.projectBinding;
  const key = JSON.stringify([
    kind, resource?.id, initialObjectTypeId, spaceId, branchId,
    scope?.projectId ?? resource?.projectId ?? projectBinding?.projectId,
    scope?.resourceId ?? resource?.resourceId ?? projectBinding?.resourceId,
    scope?.resourceType ?? resource?.resourceType ?? projectBinding?.resourceType
  ]);
  return <OntologyAuxiliaryResourceEditorSession key={key} {...props} />;
}

function OntologyAuxiliaryResourceEditorSession({
  branchId,
  initialObjectTypeId,
  initialLinkJoinMethod,
  kind,
  projectBinding,
  projectOptions = [],
  registry,
  resource,
  saving,
  spaceId = "",
  onClose,
  onSubmit
}: Omit<OntologyAuxiliaryResourceEditorProps, "open">) {
  const i18n = useI18n();
  const initialBinding = useMemo(() => kind === "linkType"
    ? projectBindingFromUnknown(resource) ?? projectBinding
    : projectBinding, [kind, projectBinding, resource]);
  const [form, setForm] = useState<OntologyAuxiliaryResourceForm>(() => {
    const initialForm = createOntologyAuxiliaryResourceForm({ initialObjectTypeId, kind, projectBinding: initialBinding, registry, resource, spaceId });
    return kind === "linkType" && initialLinkJoinMethod
      ? { ...initialForm, ...ontologyLinkJoinMethodPatch(initialForm, initialLinkJoinMethod, registry, initialBinding) }
      : initialForm;
  });
  const [selectedProjectId, setSelectedProjectId] = useState(
    resource?.projectBinding?.projectId ?? resource?.projectId ?? projectBinding?.projectId ?? ""
  );
  const [linkResourceScope, setLinkResourceScope] = useState<OntologyLinkResourceScope>();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const title = i18n.t(auxiliaryTitleKey(kind));
  const selectedProject = projectOptions.find((project) => project.id === selectedProjectId);
  const effectiveProjectBinding = useMemo<ProjectResourceBinding | undefined>(() => {
    if (!selectedProjectId) return undefined;
    const project = initialBinding && selectedProjectId === initialBinding.projectId ? initialBinding : {
      projectId: selectedProjectId,
      source: kind === "linkType"
        ? "ontology-link-wizard"
        : kind === "sharedProperty"
          ? "ontology-shared-property-wizard"
          : kind === "group"
            ? "ontology-group-wizard"
            : kind === "ontologyCode"
              ? "ontology-code-wizard"
          : "ontology-auxiliary-resource-editor"
    };
    const scope = linkResourceScope === undefined ? project : {
      projectId: selectedProjectId,
      ...(project.source ? { source: project.source } : {}),
      ...linkResourceScope
    };
    return { ...scope, ...(!scope.resourceId && selectedProject?.name ? { resourceName: selectedProject.name } : {}) };
  }, [initialBinding, kind, linkResourceScope, selectedProject?.name, selectedProjectId]);
  const draftPreview = useMemo(
    () => ontologyAuxiliaryResourceDraftFromForm(form, effectiveProjectBinding),
    [effectiveProjectBinding, form]
  );
  const canSubmit = ontologyAuxiliaryResourceFormCanSubmit(form, registry, effectiveProjectBinding);

  function update(field: keyof OntologyAuxiliaryResourceForm, value: string | boolean) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function patch(values: Partial<OntologyAuxiliaryResourceForm>) {
    setForm((current) => ({ ...current, ...values }));
  }

  async function submit() {
    setSubmitError(null);
    try {
      await onSubmit(draftPreview);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : String(error));
    }
  }

  if (kind === "linkType") {
    return (
      <LinkTypeEditorWizard
        branchId={branchId}
        draftPreview={draftPreview}
        editing={Boolean(resource)}
        form={form}
        projectBinding={effectiveProjectBinding}
        projectOptions={projectOptions}
        registry={registry}
        saving={saving}
        submitError={submitError}
        onClose={onClose}
        onPatch={patch}
        onProjectChange={(projectId) => {
          setSelectedProjectId(projectId);
          setLinkResourceScope(undefined);
        }}
        onResourceScopeChange={setLinkResourceScope}
        onSubmit={() => void submit()}
      />
    );
  }

  if (kind === "sharedProperty") {
    return (
      <SharedPropertyEditorWizard
        draftPreview={draftPreview}
        editing={Boolean(resource)}
        form={form}
        projectBinding={effectiveProjectBinding}
        projectOptions={projectOptions}
        registry={registry}
        saving={saving}
        submitError={submitError}
        onClose={onClose}
        onPatch={patch}
        onProjectChange={setSelectedProjectId}
        onSubmit={() => void submit()}
      />
    );
  }

  if (kind === "group") {
    return (
      <GroupEditorWizard
        draftPreview={draftPreview}
        editing={Boolean(resource)}
        form={form}
        projectBinding={effectiveProjectBinding}
        projectOptions={projectOptions}
        registry={registry}
        saving={saving}
        submitError={submitError}
        onClose={onClose}
        onPatch={patch}
        onProjectChange={setSelectedProjectId}
        onSubmit={() => void submit()}
      />
    );
  }

  if (kind === "valueType") {
    return (
      <ValueTypeEditorWizard
        draftPreview={draftPreview}
        editing={Boolean(resource)}
        form={form}
        resource={resource && isValueTypeResource(resource) ? resource : null}
        valueTypes={registry.valueTypes ?? []}
        saving={saving}
        submitError={submitError}
        onClose={onClose}
        onPatch={patch}
        onSubmit={() => void submit()}
      />
    );
  }

  if (kind === "ontologyCode") {
    return (
      <OntologyCodeEditorWizard
        draftPreview={draftPreview}
        editing={Boolean(resource)}
        form={form}
        projectBinding={effectiveProjectBinding}
        projectOptions={projectOptions}
        saving={saving}
        submitError={submitError}
        onClose={onClose}
        onPatch={patch}
        onProjectChange={setSelectedProjectId}
        onSubmit={() => void submit()}
      />
    );
  }

  return (
    <div className="object-wizard-backdrop action-type-wizard-backdrop" role="presentation">
      <section aria-label={title} aria-modal="true" className="object-wizard-dialog action-type-wizard-dialog" role="dialog">
        <header className="object-wizard-header">
          <h2>{title}</h2>
          <Button aria-label={i18n.t("common.close")} disabled={saving} icon="cross" minimal onClick={onClose} />
        </header>
        <div className="object-wizard-body">
          <nav aria-label={i18n.t("ontology.auxEditor.resource")} className="object-wizard-steps">
            <div aria-current="step" className="object-wizard-step active">
              <span>1</span>
              <strong>{i18n.t("ontology.auxEditor.metadata")}</strong>
            </div>
            <div className="object-wizard-step active">
              <span>2</span>
              <strong>{i18n.t(auxiliarySecondStepKey(kind))}</strong>
            </div>
          </nav>
          <main className="object-wizard-content action-type-wizard-content">
            <div className="action-type-wizard-step-content">
              <div className="object-wizard-step-title">
                <small>{i18n.t("ontology.auxEditor.resource")}</small>
                <h3>{title}</h3>
                <p>{i18n.t(auxiliaryDescriptionKey(kind))}</p>
              </div>
              <div className="action-type-wizard-function-fields">
                <FormGroup label={i18n.t("ontology.auxEditor.label")} labelFor="ontology-aux-label">
                  <InputGroup
                    fill
                    id="ontology-aux-label"
                    value={form.label}
                    onChange={(event) => update("label", event.currentTarget.value)}
                  />
                </FormGroup>
                <div className="action-type-wizard-input-row">
                  <FormGroup label={i18n.t("detail.identifier")} labelFor="ontology-aux-id">
                    <InputGroup
                      fill
                      id="ontology-aux-id"
                      value={form.id}
                      onChange={(event) => update("id", event.currentTarget.value)}
                    />
                  </FormGroup>
                  <Icon icon="arrow-right" />
                  <FormGroup label={i18n.t("detail.apiName")} labelFor="ontology-aux-api-name">
                    <InputGroup
                      fill
                      id="ontology-aux-api-name"
                      value={form.apiName}
                      onChange={(event) => update("apiName", event.currentTarget.value)}
                    />
                  </FormGroup>
                </div>
                <FormGroup label={i18n.t("detail.description")} labelFor="ontology-aux-description">
                  <TextArea
                    fill
                    id="ontology-aux-description"
                    value={form.description}
                    onChange={(event) => update("description", event.currentTarget.value)}
                  />
                </FormGroup>
                <FormGroup label={i18n.t("detail.visibility")} labelFor="ontology-aux-visibility">
                  <HTMLSelect
                    fill
                    id="ontology-aux-visibility"
                    options={visibilityOptions}
                    value={form.visibility}
                    onChange={(event) => update("visibility", event.currentTarget.value)}
                  />
                </FormGroup>
                <FormGroup label={i18n.t("ontology.auxEditor.status")} labelFor="ontology-aux-status">
                  <HTMLSelect
                    fill
                    id="ontology-aux-status"
                    options={statusOptions}
                    value={form.status}
                    onChange={(event) => update("status", event.currentTarget.value)}
                  />
                </FormGroup>
                <InterfaceFields form={form} onUpdate={update} />
                <div className="action-type-wizard-function-note">
                  <Icon icon="git-new-branch" />
                  <span>
                    <strong>{draftPreview.title}</strong>
                    <small>{auxiliaryPayloadPath(kind)}</small>
                  </span>
                  <Tag minimal>{draftPreview.id}</Tag>
                </div>
                {submitError ? (
                  <div className="action-type-wizard-submit-error" role="alert">
                    <Icon icon="error" />
                    <span>{submitError}</span>
                  </div>
                ) : null}
              </div>
            </div>
          </main>
        </div>
        <footer className="object-wizard-footer action-type-wizard-footer">
          <Button disabled={saving} onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <div>
            <Button disabled={saving || !canSubmit} intent="success" loading={saving} onClick={() => void submit()}>
              {i18n.t("ontology.auxEditor.createDraft")}
            </Button>
          </div>
        </footer>
      </section>
    </div>
  );
}

type SharedPropertyCreationStep = "metadata" | "configuration" | "save";

const sharedPropertyCreationSteps: Array<{ id: SharedPropertyCreationStep; labelKey: MessageKey }> = [
  { id: "metadata", labelKey: "ontology.auxEditor.metadata" },
  { id: "configuration", labelKey: "ontology.configure" },
  { id: "save", labelKey: "ontology.linkWizard.saveLocation" }
];

function SharedPropertyEditorWizard({
  draftPreview,
  editing,
  form,
  projectBinding,
  projectOptions,
  registry,
  saving,
  submitError,
  onClose,
  onPatch,
  onProjectChange,
  onSubmit
}: {
  draftPreview: OntologyAuxiliaryResourceDraft;
  editing: boolean;
  form: OntologyAuxiliaryResourceForm;
  projectBinding?: ProjectResourceBinding;
  projectOptions: FileExplorerRecord[];
  registry: OntologyRegistryResponse;
  saving: boolean;
  submitError: string | null;
  onClose: () => void;
  onPatch: (values: Partial<OntologyAuxiliaryResourceForm>) => void;
  onProjectChange: (projectId: string) => void;
  onSubmit: () => void;
}) {
  const i18n = useI18n();
  const [step, setStep] = useState<SharedPropertyCreationStep>("metadata");
  const stepIndex = sharedPropertyCreationSteps.findIndex((candidate) => candidate.id === step);
  const selectedProject = projectOptions.find((project) => project.id === projectBinding?.projectId);
  const projectOptionsForSelect = [
    { label: i18n.t("ontology.linkGovernance.projectRequired"), value: "" },
    ...projectOptions.map((project) => ({
      label: project.name,
      value: project.id
    }))
  ];
  const selectedValueType = form.valueTypeId
    ? (registry.valueTypes ?? []).find((valueType) => valueType.id === form.valueTypeId)
    : undefined;
  const valueTypeCompatible = !selectedValueType
    || normalizedOntologyPhysicalType(selectedValueType.baseType) === normalizedOntologyPhysicalType(form.propertyType);
  const valueTypeOptions = [
    { label: "-", value: "" },
    ...(registry.valueTypes ?? [])
      .filter((valueType) => normalizedOntologyPhysicalType(valueType.baseType) === normalizedOntologyPhysicalType(form.propertyType) || valueType.id === form.valueTypeId)
      .map((valueType) => ({
      label: localizedResourceName(valueType.label, valueType.name, valueType.id),
      value: valueType.id
      }))
  ];
  const selectedRenderHints = form.renderHints.split(",").map((value) => value.trim()).filter(Boolean);
  const metadataComplete = Boolean(form.label.trim() && form.id.trim() && form.apiName.trim());
  const renderHintsValid = ontologyPropertyRenderHintsAreValid(
    selectedRenderHints.filter((hint): hint is typeof ontologyPropertyRenderHints[number] =>
      (ontologyPropertyRenderHints as readonly string[]).includes(hint)
    )
  ) && selectedRenderHints.every((hint) => (ontologyPropertyRenderHints as readonly string[]).includes(hint));
  const structFields = form.structFields ?? [];
  const structFieldApiNames = structFields.map((field) => field.apiName.trim()).filter(Boolean);
  const structFieldsValid = form.propertyType !== "struct" || (
    structFields.length > 0
    && structFieldApiNames.length === structFields.length
    && new Set(structFieldApiNames).size === structFieldApiNames.length
    && structFields.every((field) => ontologyStructFieldTypes.includes(field.type))
  );
  const configurationComplete = Boolean(form.propertyType.trim())
    && renderHintsValid
    && valueTypeCompatible
    && structFieldsValid;
  const canSubmit = ontologyAuxiliaryResourceFormCanSubmit(form)
    && configurationComplete
    && Boolean(projectBinding?.projectId);

  function move(offset: -1 | 1) {
    const next = sharedPropertyCreationSteps[stepIndex + offset]?.id;
    if (next) setStep(next);
  }

  function toggleRenderHint(hint: string, enabled: boolean) {
    const values = new Set(form.renderHints.split(",").map((value) => value.trim()).filter(Boolean));
    if (enabled) values.add(hint);
    else values.delete(hint);
    onPatch({ renderHints: [...values].join(", ") });
  }

  return (
    <div className="object-wizard-backdrop action-type-wizard-backdrop" role="presentation">
      <section aria-label={i18n.t("ontology.auxEditor.sharedPropertyTitle")} aria-modal="true" className="object-wizard-dialog action-type-wizard-dialog ontology-shared-property-wizard" role="dialog">
        <header className="object-wizard-header">
          <h2>{i18n.t("ontology.auxEditor.sharedPropertyTitle")}</h2>
          <Button aria-label={i18n.t("common.close")} disabled={saving} icon="cross" minimal onClick={onClose} />
        </header>
        <div className="object-wizard-body">
          <nav aria-label={i18n.t("ontology.auxEditor.sharedPropertyTitle")} className="object-wizard-steps">
            {sharedPropertyCreationSteps.map((candidate, index) => (
              <Button
                aria-current={candidate.id === step ? "step" : undefined}
                className={`object-wizard-step ${index <= stepIndex ? "active" : ""}`}
                disabled={index > stepIndex}
                key={candidate.id}
                onClick={() => setStep(candidate.id)}
                type="button"
              >
                <span>{index + 1}</span>
                <strong>{i18n.t(candidate.labelKey)}</strong>
              </Button>
            ))}
          </nav>
          <main className="object-wizard-content action-type-wizard-content">
            <div className="action-type-wizard-step-content">
              {step === "metadata" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.auxEditor.metadata")} description={i18n.t("ontology.auxEditor.sharedPropertyDescription")} />
                  <FormGroup label={i18n.t("ontology.auxEditor.label")} labelFor="ontology-shared-property-label">
                    <InputGroup fill id="ontology-shared-property-label" value={form.label} onChange={(event) => onPatch({ label: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("detail.description")} labelFor="ontology-shared-property-description">
                    <TextArea fill id="ontology-shared-property-description" value={form.description} onChange={(event) => onPatch({ description: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("detail.aliases")} labelFor="ontology-shared-property-aliases">
                    <InputGroup fill id="ontology-shared-property-aliases" value={form.aliases} onChange={(event) => onPatch({ aliases: event.currentTarget.value })} />
                  </FormGroup>
                  <div className="action-type-wizard-input-row">
                    <FormGroup label={i18n.t("detail.identifier")} labelFor="ontology-shared-property-id">
                      <InputGroup disabled={editing} fill id="ontology-shared-property-id" value={form.id} onChange={(event) => onPatch({ id: event.currentTarget.value })} />
                    </FormGroup>
                    <Icon icon="arrow-right" />
                    <FormGroup label={i18n.t("detail.apiName")} labelFor="ontology-shared-property-api-name">
                      <InputGroup fill id="ontology-shared-property-api-name" value={form.apiName} onChange={(event) => onPatch({ apiName: event.currentTarget.value })} />
                    </FormGroup>
                  </div>
                </>
              ) : null}

              {step === "configuration" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.configure")} description={i18n.t("ontology.auxEditor.sharedPropertyDescription")} />
                  <div className="action-type-wizard-input-row">
                    <FormGroup label={i18n.t("ontology.auxEditor.baseType")} labelFor="ontology-shared-property-type">
                      <HTMLSelect
                        fill
                        id="ontology-shared-property-type"
                        options={propertyTypeOptions}
                        value={form.propertyType}
                        onChange={(event) => {
                          const propertyType = event.currentTarget.value;
                          const currentValueType = form.valueTypeId
                            ? (registry.valueTypes ?? []).find((valueType) => valueType.id === form.valueTypeId)
                            : undefined;
                          onPatch({
                            propertyType,
                            ...(propertyType === "struct"
                              ? { structFields: form.structFields?.length ? form.structFields : [defaultSharedStructField()] }
                              : { structFields: [] }),
                            ...(currentValueType
                              && normalizedOntologyPhysicalType(currentValueType.baseType) !== normalizedOntologyPhysicalType(propertyType)
                              ? { valueTypeId: "" }
                              : {})
                          });
                        }}
                      />
                    </FormGroup>
                    <Icon icon="arrow-right" />
                    <FormGroup label={i18n.t("ontology.auxEditor.valueTypeId")} labelFor="ontology-shared-property-value-type">
                      <HTMLSelect fill id="ontology-shared-property-value-type" options={valueTypeOptions} value={form.valueTypeId} onChange={(event) => onPatch({ valueTypeId: event.currentTarget.value })} />
                    </FormGroup>
                  </div>
                  {!valueTypeCompatible ? (
                    <Callout intent="danger">
                      {i18n.t("detail.validation.propertyValueTypeIncompatible", {
                        property: form.label || form.id,
                        valueType: selectedValueType?.id ?? "",
                        propertyType: form.propertyType,
                        valueTypeBaseType: selectedValueType?.baseType ?? ""
                      })}
                    </Callout>
                  ) : null}
                  {form.propertyType === "struct" ? (
                    <SharedStructFieldsEditor
                      fields={structFields}
                      onChange={(fields) => onPatch({ structFields: fields })}
                    />
                  ) : null}
                  {form.propertyType === "struct" && !structFieldsValid ? (
                    <Callout intent="danger">{i18n.t("detail.validation.structFieldsRequired")}</Callout>
                  ) : null}
                  <div className="action-type-wizard-input-row">
                    <FormGroup label={i18n.t("detail.visibility")} labelFor="ontology-shared-property-display-visibility">
                      <HTMLSelect fill id="ontology-shared-property-display-visibility" options={linkSideVisibilityOptions} value={form.displayVisibility} onChange={(event) => onPatch({ displayVisibility: event.currentTarget.value as OntologyAuxiliaryResourceForm["displayVisibility"] })} />
                    </FormGroup>
                    <Icon icon="arrow-right" />
                    <FormGroup label={i18n.t("ontology.auxEditor.status")} labelFor="ontology-shared-property-status">
                      <HTMLSelect fill id="ontology-shared-property-status" options={statusOptions} value={form.status} onChange={(event) => onPatch({ status: event.currentTarget.value as OntologyAuxiliaryResourceForm["status"] })} />
                    </FormGroup>
                  </div>
                  <Checkbox checked={form.required} label={i18n.t("detail.required")} onChange={(event) => onPatch({ required: event.currentTarget.checked })} />
                  <FormGroup label={i18n.t("ontology.auxEditor.typeClasses")} labelFor="ontology-shared-property-type-classes">
                    <InputGroup fill id="ontology-shared-property-type-classes" value={form.typeClasses} onChange={(event) => onPatch({ typeClasses: event.currentTarget.value })} />
                  </FormGroup>
                  <section className="ontology-shared-property-wizard__render-hints" aria-label={i18n.t("detail.renderHints")}>
                    <strong>{i18n.t("detail.renderHints")}</strong>
                    <div>
                      {ontologyPropertyRenderHints.map((hint) => (
                        <Checkbox
                          checked={selectedRenderHints.includes(hint)}
                          key={hint}
                          label={i18n.t(`detail.renderHint.${hint}` as MessageKey)}
                          onChange={(event) => toggleRenderHint(hint, event.currentTarget.checked)}
                        />
                      ))}
                    </div>
                  </section>
                  {!renderHintsValid ? (
                    <div className="action-type-wizard-submit-error" role="alert">
                      <Icon icon="error" />
                      <span>{i18n.t("detail.validation.renderHintsRequireSearchable", { property: form.label })}</span>
                    </div>
                  ) : null}
                  {editing && (form.objectTypeIds || form.propertyIds) ? (
                    <div className="ontology-link-wizard__deferred">
                      <Icon icon="globe-network" />
                      <span>{[form.objectTypeIds, form.propertyIds].filter(Boolean).join("  /  ")}</span>
                    </div>
                  ) : null}
                </>
              ) : null}

              {step === "save" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.linkWizard.saveLocation")} description={i18n.t("ontology.linkWizard.saveLocationDescription")} />
                  <FormGroup label={i18n.t("ontology.linkWizard.project")} labelFor="ontology-shared-property-project">
                    <div className="ontology-link-wizard__project-location">
                      <Icon icon="folder-close" />
                      <span>
                        <strong>{selectedProject?.name ?? projectBinding?.resourceName ?? projectBinding?.projectId}</strong>
                        <code>{projectBinding?.projectId}</code>
                        {selectedProject?.role ? <small>{selectedProject.role}</small> : null}
                      </span>
                      <HTMLSelect
                        disabled={editing || projectOptions.length === 0}
                        fill
                        id="ontology-shared-property-project"
                        options={projectOptionsForSelect}
                        value={projectBinding?.projectId ?? ""}
                        onChange={(event) => onProjectChange(event.currentTarget.value)}
                      />
                    </div>
                  </FormGroup>
                  <div className="action-type-wizard-function-note">
                    <Icon icon="git-new-branch" />
                    <span><strong>{draftPreview.title}</strong><small>{auxiliaryPayloadPath("sharedProperty")}</small></span>
                    <Tag minimal>{draftPreview.id}</Tag>
                  </div>
                  {submitError ? <div className="action-type-wizard-submit-error" role="alert"><Icon icon="error" /><span>{submitError}</span></div> : null}
                </>
              ) : null}
            </div>
          </main>
        </div>
        <footer className="object-wizard-footer action-type-wizard-footer">
          <Button disabled={saving} onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <div>
            {stepIndex > 0 ? <Button disabled={saving} onClick={() => move(-1)}>{i18n.t("ontology.linkWizard.previous")}</Button> : null}
            {step !== "save" ? (
              <Button
                disabled={saving || (step === "metadata" ? !metadataComplete : !configurationComplete)}
                intent="primary"
                onClick={() => move(1)}
              >
                {i18n.t("ontology.linkWizard.next")}
              </Button>
            ) : (
              <Button disabled={saving || !canSubmit} intent="success" loading={saving} onClick={onSubmit}>
                {i18n.t(editing ? "ontology.linkWizard.saveDraft" : "ontology.auxEditor.createDraft")}
              </Button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}

type GroupCreationStep = "metadata" | "objectTypes" | "save";

const groupCreationSteps: Array<{ id: GroupCreationStep; labelKey: MessageKey }> = [
  { id: "metadata", labelKey: "ontology.auxEditor.metadata" },
  { id: "objectTypes", labelKey: "ontology.auxEditor.objectTypes" },
  { id: "save", labelKey: "ontology.linkWizard.saveLocation" }
];

function GroupEditorWizard({
  draftPreview,
  editing,
  form,
  projectBinding,
  projectOptions,
  registry,
  saving,
  submitError,
  onClose,
  onPatch,
  onProjectChange,
  onSubmit
}: {
  draftPreview: OntologyAuxiliaryResourceDraft;
  editing: boolean;
  form: OntologyAuxiliaryResourceForm;
  projectBinding?: ProjectResourceBinding;
  projectOptions: FileExplorerRecord[];
  registry: OntologyRegistryResponse;
  saving: boolean;
  submitError: string | null;
  onClose: () => void;
  onPatch: (values: Partial<OntologyAuxiliaryResourceForm>) => void;
  onProjectChange: (projectId: string) => void;
  onSubmit: () => void;
}) {
  const i18n = useI18n();
  const [step, setStep] = useState<GroupCreationStep>("metadata");
  const [objectQuery, setObjectQuery] = useState("");
  const stepIndex = groupCreationSteps.findIndex((candidate) => candidate.id === step);
  const selectedObjectTypeIds = form.objectTypeIds.split(",").map((value) => value.trim()).filter(Boolean);
  const selectedObjectTypeIdSet = new Set(selectedObjectTypeIds);
  const normalizedQuery = objectQuery.trim().toLocaleLowerCase();
  const visibleObjectTypes = registry.objectTypes.filter((objectType) => {
    if (!normalizedQuery) return true;
    const label = localizedResourceName(objectType.label, objectType.name, objectType.id);
    return `${label} ${objectType.id}`.toLocaleLowerCase().includes(normalizedQuery);
  });
  const selectedProject = projectOptions.find((project) => project.id === projectBinding?.projectId);
  const projectOptionsForSelect = [
    { label: i18n.t("ontology.linkGovernance.projectRequired"), value: "" },
    ...projectOptions.map((project) => ({
      label: project.name,
      value: project.id
    }))
  ];
  const metadataComplete = Boolean(form.label.trim() && form.id.trim() && form.apiName.trim());
  const canSubmit = ontologyAuxiliaryResourceFormCanSubmit(form)
    && selectedObjectTypeIds.length > 0
    && Boolean(projectBinding?.projectId);

  function move(offset: -1 | 1) {
    const next = groupCreationSteps[stepIndex + offset]?.id;
    if (next) setStep(next);
  }

  function toggleObjectType(objectTypeId: string, enabled: boolean) {
    const values = new Set(selectedObjectTypeIds);
    if (enabled) values.add(objectTypeId);
    else values.delete(objectTypeId);
    onPatch({ objectTypeIds: [...values].join(", ") });
  }

  return (
    <div className="object-wizard-backdrop action-type-wizard-backdrop" role="presentation">
      <section aria-label={i18n.t("ontology.auxEditor.groupTitle")} aria-modal="true" className="object-wizard-dialog action-type-wizard-dialog ontology-group-wizard" role="dialog">
        <header className="object-wizard-header">
          <h2>{i18n.t("ontology.auxEditor.groupTitle")}</h2>
          <Button aria-label={i18n.t("common.close")} icon="cross" minimal onClick={onClose} />
        </header>
        <div className="object-wizard-body">
          <nav aria-label={i18n.t("ontology.auxEditor.groupTitle")} className="object-wizard-steps">
            {groupCreationSteps.map((candidate, index) => (
              <Button
                aria-current={candidate.id === step ? "step" : undefined}
                className={`object-wizard-step ${index <= stepIndex ? "active" : ""}`}
                disabled={index > stepIndex}
                key={candidate.id}
                onClick={() => setStep(candidate.id)}
                type="button"
              >
                <span>{index + 1}</span>
                <strong>{i18n.t(candidate.labelKey)}</strong>
              </Button>
            ))}
          </nav>
          <main className="object-wizard-content action-type-wizard-content">
            <div className="action-type-wizard-step-content">
              {step === "metadata" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.auxEditor.metadata")} description={i18n.t("ontology.auxEditor.groupDescription")} />
                  <FormGroup label={i18n.t("ontology.auxEditor.label")} labelFor="ontology-group-label">
                    <InputGroup fill id="ontology-group-label" value={form.label} onChange={(event) => onPatch({ label: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("detail.description")} labelFor="ontology-group-description">
                    <TextArea fill id="ontology-group-description" value={form.description} onChange={(event) => onPatch({ description: event.currentTarget.value })} />
                  </FormGroup>
                  <div className="action-type-wizard-input-row">
                    <FormGroup label={i18n.t("detail.identifier")} labelFor="ontology-group-id">
                      <InputGroup disabled={editing} fill id="ontology-group-id" value={form.id} onChange={(event) => onPatch({ id: event.currentTarget.value })} />
                    </FormGroup>
                    <Icon icon="arrow-right" />
                    <FormGroup label={i18n.t("detail.apiName")} labelFor="ontology-group-api-name">
                      <InputGroup fill id="ontology-group-api-name" value={form.apiName} onChange={(event) => onPatch({ apiName: event.currentTarget.value })} />
                    </FormGroup>
                  </div>
                  <div className="action-type-wizard-input-row">
                    <FormGroup label={i18n.t("detail.visibility")} labelFor="ontology-group-visibility">
                      <HTMLSelect fill id="ontology-group-visibility" options={visibilityOptions} value={form.visibility} onChange={(event) => onPatch({ visibility: event.currentTarget.value as OntologyAuxiliaryResourceForm["visibility"] })} />
                    </FormGroup>
                    <Icon icon="arrow-right" />
                    <FormGroup label={i18n.t("ontology.auxEditor.status")} labelFor="ontology-group-status">
                      <HTMLSelect fill id="ontology-group-status" options={statusOptions} value={form.status} onChange={(event) => onPatch({ status: event.currentTarget.value as OntologyAuxiliaryResourceForm["status"] })} />
                    </FormGroup>
                  </div>
                </>
              ) : null}

              {step === "objectTypes" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.auxEditor.objectTypes")} description={i18n.t("ontology.auxEditor.groupObjectTypesDescription")} />
                  <InputGroup fill leftIcon="search" placeholder={i18n.t("common.search")} value={objectQuery} onChange={(event) => setObjectQuery(event.currentTarget.value)} />
                  <section className="ontology-group-wizard__object-types" aria-label={i18n.t("ontology.auxEditor.objectTypes")}>
                    {visibleObjectTypes.map((objectType) => (
                      <label key={objectType.id}>
                        <Checkbox
                          checked={selectedObjectTypeIdSet.has(objectType.id)}
                          onChange={(event) => toggleObjectType(objectType.id, event.currentTarget.checked)}
                        />
                        <Icon icon="cube" />
                        <span>
                          <strong>{localizedResourceName(objectType.label, objectType.name, objectType.id)}</strong>
                          <code>{objectType.id}</code>
                        </span>
                      </label>
                    ))}
                    {!visibleObjectTypes.length ? <small>{i18n.t("ontology.auxEditor.noMatchingObjectTypes")}</small> : null}
                  </section>
                  <div className="action-type-wizard-input-row">
                    <Checkbox checked={form.searchable} label={i18n.t("ontology.auxEditor.searchable")} onChange={(event) => onPatch({ searchable: event.currentTarget.checked })} />
                    <Icon icon="arrow-right" />
                    <Checkbox checked={form.filterable} label={i18n.t("ontology.auxEditor.filterable")} onChange={(event) => onPatch({ filterable: event.currentTarget.checked })} />
                  </div>
                  <Tag minimal>{i18n.t("ontology.auxEditor.selectedObjectTypeCount", { count: i18n.number(selectedObjectTypeIds.length) })}</Tag>
                </>
              ) : null}

              {step === "save" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.linkWizard.saveLocation")} description={i18n.t("ontology.linkWizard.saveLocationDescription")} />
                  <FormGroup label={i18n.t("ontology.linkWizard.project")} labelFor="ontology-group-project">
                    <div className="ontology-link-wizard__project-location">
                      <Icon icon="folder-close" />
                      <span>
                        <strong>{selectedProject?.name ?? projectBinding?.resourceName ?? projectBinding?.projectId}</strong>
                        <code>{projectBinding?.projectId}</code>
                        {selectedProject?.role ? <small>{selectedProject.role}</small> : null}
                      </span>
                      <HTMLSelect
                        disabled={editing || projectOptions.length === 0}
                        fill
                        id="ontology-group-project"
                        options={projectOptionsForSelect}
                        value={projectBinding?.projectId ?? ""}
                        onChange={(event) => onProjectChange(event.currentTarget.value)}
                      />
                    </div>
                  </FormGroup>
                  <div className="action-type-wizard-function-note">
                    <Icon icon="git-new-branch" />
                    <span><strong>{draftPreview.title}</strong><small>{auxiliaryPayloadPath("group")}</small></span>
                    <Tag minimal>{draftPreview.id}</Tag>
                  </div>
                  {submitError ? <div className="action-type-wizard-submit-error" role="alert"><Icon icon="error" /><span>{submitError}</span></div> : null}
                </>
              ) : null}
            </div>
          </main>
        </div>
        <footer className="object-wizard-footer action-type-wizard-footer">
          <Button disabled={saving} onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <div>
            {stepIndex > 0 ? <Button disabled={saving} onClick={() => move(-1)}>{i18n.t("ontology.linkWizard.previous")}</Button> : null}
            {step !== "save" ? (
              <Button disabled={saving || (step === "metadata" ? !metadataComplete : selectedObjectTypeIds.length === 0)} intent="primary" onClick={() => move(1)}>
                {i18n.t("ontology.linkWizard.next")}
              </Button>
            ) : (
              <Button disabled={saving || !canSubmit} intent="success" loading={saving} onClick={onSubmit}>
                {i18n.t(editing ? "ontology.linkWizard.saveDraft" : "ontology.auxEditor.createDraft")}
              </Button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}

function SharedStructFieldsEditor({
  fields,
  onChange
}: {
  fields: OntologyStructFieldDefinition[];
  onChange: (fields: OntologyStructFieldDefinition[]) => void;
}) {
  const i18n = useI18n();
  const updateField = (index: number, patch: Partial<OntologyStructFieldDefinition>) => {
    onChange(fields.map((field, candidateIndex) => candidateIndex === index
      ? { ...field, ...patch, ...(patch.apiName !== undefined && patch.apiName !== field.apiName ? { rid: undefined } : {}) }
      : field));
  };
  return (
    <section className="ontology-shared-property-wizard__struct-fields">
      <header>
        <span><strong>{i18n.t("detail.structFields")}</strong><small>{i18n.t("detail.structFieldsDescription")}</small></span>
        <Button
          icon="add"
          minimal
          small
          text={i18n.t("detail.addStructField")}
          onClick={() => onChange([...fields, nextSharedStructField(fields)])}
        />
      </header>
      {fields.map((field, index) => (
        <div className="ontology-shared-property-wizard__struct-field" key={field.rid ?? `${field.id}:${index}`}>
          <InputGroup
            aria-label={i18n.t("detail.apiName")}
            value={field.apiName}
            onChange={(event) => updateField(index, {
              id: event.currentTarget.value,
              apiName: event.currentTarget.value,
              label: event.currentTarget.value
            })}
          />
          <HTMLSelect
            aria-label={i18n.t("detail.type")}
            value={field.type}
            onChange={(event) => updateField(index, { type: event.currentTarget.value as OntologyStructFieldDefinition["type"] })}
          >
            {ontologyStructFieldTypes.map((type) => <option key={type} value={type}>{type}</option>)}
          </HTMLSelect>
          <Checkbox
            checked={field.mainField === true}
            label={i18n.t("detail.structMainField")}
            onChange={(event) => updateField(index, { mainField: event.currentTarget.checked || undefined })}
          />
          <Button
            aria-label={i18n.t("common.delete")}
            disabled={fields.length <= 1}
            icon="trash"
            minimal
            onClick={() => onChange(fields.filter((_, candidateIndex) => candidateIndex !== index))}
          />
        </div>
      ))}
    </section>
  );
}

function defaultSharedStructField(): OntologyStructFieldDefinition {
  return { id: "field_1", apiName: "field_1", label: "Field 1", type: "string" };
}

function nextSharedStructField(fields: OntologyStructFieldDefinition[]): OntologyStructFieldDefinition {
  const used = new Set(fields.map((field) => field.id));
  let ordinal = fields.length + 1;
  let id = `field_${ordinal}`;
  while (used.has(id)) id = `field_${++ordinal}`;
  return { id, apiName: id, label: `Field ${ordinal}`, type: "string" };
}
type ValueTypeCreationStep = "metadata" | "constraints" | "preview" | "save";

const valueTypeCreationSteps: Array<{ id: ValueTypeCreationStep; labelKey: MessageKey }> = [
  { id: "metadata", labelKey: "ontology.auxEditor.metadata" },
  { id: "constraints", labelKey: "ontology.auxEditor.constraints" },
  { id: "preview", labelKey: "ontology.auxEditor.preview" },
  { id: "save", labelKey: "ontology.linkWizard.saveLocation" }
];

function ValueTypeEditorWizard({
  draftPreview,
  editing,
  form,
  resource,
  valueTypes,
  saving,
  submitError,
  onClose,
  onPatch,
  onSubmit
}: {
  draftPreview: OntologyAuxiliaryResourceDraft;
  editing: boolean;
  form: OntologyAuxiliaryResourceForm;
  resource?: ValueType | null;
  valueTypes: ValueType[];
  saving: boolean;
  submitError: string | null;
  onClose: () => void;
  onPatch: (values: Partial<OntologyAuxiliaryResourceForm>) => void;
  onSubmit: () => void;
}) {
  const i18n = useI18n();
  const [step, setStep] = useState<ValueTypeCreationStep>("metadata");
  const stepIndex = valueTypeCreationSteps.findIndex((candidate) => candidate.id === step);
  const metadataComplete = Boolean(form.label.trim() && form.id.trim() && form.apiName.trim() && form.propertyType.trim());
  const canSubmit = ontologyAuxiliaryResourceFormCanSubmit(form);

  function move(offset: -1 | 1) {
    const next = valueTypeCreationSteps[stepIndex + offset]?.id;
    if (next) setStep(next);
  }

  function changeBaseType(nextType: string) {
    onPatch(valueTypeBaseTypePatch(form, nextType));
  }

  return (
    <div className="object-wizard-backdrop action-type-wizard-backdrop" role="presentation">
      <section aria-label={i18n.t("ontology.auxEditor.valueTypeTitle")} aria-modal="true" className="object-wizard-dialog action-type-wizard-dialog ontology-value-type-wizard" role="dialog">
        <header className="object-wizard-header">
          <h2>{i18n.t("ontology.auxEditor.valueTypeTitle")}</h2>
          <Button aria-label={i18n.t("common.close")} disabled={saving} icon="cross" minimal onClick={onClose} />
        </header>
        <div className="object-wizard-body">
          <nav aria-label={i18n.t("ontology.auxEditor.valueTypeTitle")} className="object-wizard-steps">
            {valueTypeCreationSteps.map((candidate, index) => (
              <Button
                aria-current={candidate.id === step ? "step" : undefined}
                className={`object-wizard-step ${index <= stepIndex ? "active" : ""}`}
                disabled={index > stepIndex}
                key={candidate.id}
                onClick={() => setStep(candidate.id)}
                type="button"
              >
                <span>{index + 1}</span>
                <strong>{i18n.t(candidate.labelKey)}</strong>
              </Button>
            ))}
          </nav>
          <main className="object-wizard-content action-type-wizard-content">
            <div className="action-type-wizard-step-content">
              {step === "metadata" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.auxEditor.metadata")} description={i18n.t("ontology.auxEditor.valueTypeDescription")} />
                  <FormGroup label={i18n.t("ontology.auxEditor.label")} labelFor="ontology-value-type-label">
                    <InputGroup fill id="ontology-value-type-label" value={form.label} onChange={(event) => onPatch({ label: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("detail.description")} labelFor="ontology-value-type-description">
                    <TextArea fill id="ontology-value-type-description" value={form.description} onChange={(event) => onPatch({ description: event.currentTarget.value })} />
                  </FormGroup>
                  <div className="action-type-wizard-input-row">
                    <FormGroup label={i18n.t("detail.identifier")} labelFor="ontology-value-type-id">
                      <InputGroup disabled={editing} fill id="ontology-value-type-id" value={form.id} onChange={(event) => onPatch({ id: event.currentTarget.value })} />
                    </FormGroup>
                    <Icon icon="arrow-right" />
                    <FormGroup label={i18n.t("detail.apiName")} labelFor="ontology-value-type-api-name">
                      <InputGroup fill id="ontology-value-type-api-name" value={form.apiName} onChange={(event) => onPatch({ apiName: event.currentTarget.value })} />
                    </FormGroup>
                  </div>
                  <div className="action-type-wizard-input-row">
                    <FormGroup label={i18n.t("ontology.auxEditor.baseType")} labelFor="ontology-value-type-base-type">
                      <HTMLSelect disabled={editing} fill id="ontology-value-type-base-type" options={propertyTypeOptions} value={form.propertyType} onChange={(event) => changeBaseType(event.currentTarget.value)} />
                    </FormGroup>
                    <Icon icon="arrow-right" />
                    <FormGroup label={i18n.t("ontology.auxEditor.status")} labelFor="ontology-value-type-status">
                      <HTMLSelect fill id="ontology-value-type-status" options={statusOptions} value={form.status} onChange={(event) => onPatch({ status: event.currentTarget.value as OntologyAuxiliaryResourceForm["status"] })} />
                    </FormGroup>
                  </div>
                </>
              ) : null}

              {step === "constraints" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.auxEditor.constraints")} description={i18n.t("ontology.auxEditor.valueTypeConstraintsDescription")} />
                  <OntologyValueTypeFields form={form} resource={resource} valueTypes={valueTypes} section="constraints" onUpdate={(field, value) => onPatch({ [field]: value })} />
                </>
              ) : null}

              {step === "preview" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.auxEditor.preview")} description={i18n.t("ontology.auxEditor.valueTypePreviewDescription")} />
                  <OntologyValueTypeFields form={form} resource={resource} valueTypes={valueTypes} section="preview" onUpdate={(field, value) => onPatch({ [field]: value })} />
                  <div className="ontology-value-type-wizard__preview">
                    <Icon icon="eye-open" />
                    <span>
                      <strong>{form.previewValue || "-"}</strong>
                      <small>{form.propertyType}  /  {form.version}</small>
                    </span>
                  </div>
                </>
              ) : null}

              {step === "save" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.linkWizard.saveLocation")} description={i18n.t("ontology.auxEditor.valueTypeSpaceDescription")} />
                  <div className="ontology-value-type-wizard__space">
                    <Icon icon="applications" />
                    <span>
                      <strong>{i18n.t("ontology.auxEditor.space")}</strong>
                      <code>{form.spaceId || i18n.t("ontology.auxEditor.spaceUnavailable")}</code>
                    </span>
                    <Tag intent={form.spaceId ? "success" : "danger"} minimal>{form.spaceId ? i18n.t("ontology.auxEditor.spaceScoped") : i18n.t("ontology.auxEditor.spaceRequired")}</Tag>
                  </div>
                  <div className="action-type-wizard-function-note">
                    <Icon icon="git-new-branch" />
                    <span><strong>{draftPreview.title}</strong><small>{auxiliaryPayloadPath("valueType")}</small></span>
                    <Tag minimal>{draftPreview.id}</Tag>
                  </div>
                  {submitError ? <div className="action-type-wizard-submit-error" role="alert"><Icon icon="error" /><span>{submitError}</span></div> : null}
                </>
              ) : null}
            </div>
          </main>
        </div>
        <footer className="object-wizard-footer action-type-wizard-footer">
          <Button disabled={saving} onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <div>
            {stepIndex > 0 ? <Button disabled={saving} onClick={() => move(-1)}>{i18n.t("ontology.linkWizard.previous")}</Button> : null}
            {step !== "save" ? (
              <Button disabled={saving || (step === "metadata" && !metadataComplete)} intent="primary" onClick={() => move(1)}>
                {i18n.t("ontology.linkWizard.next")}
              </Button>
            ) : (
              <Button disabled={saving || !canSubmit} intent="success" loading={saving} onClick={onSubmit}>
                {i18n.t(editing ? "ontology.linkWizard.saveDraft" : "ontology.auxEditor.createDraft")}
              </Button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}

type OntologyCodeCreationStep = "metadata" | "repository" | "imports" | "save";

const ontologyCodeCreationSteps: Array<{ id: OntologyCodeCreationStep; labelKey: MessageKey }> = [
  { id: "metadata", labelKey: "ontology.auxEditor.metadata" },
  { id: "repository", labelKey: "ontology.auxEditor.repository" },
  { id: "imports", labelKey: "ontology.auxEditor.imports" },
  { id: "save", labelKey: "ontology.linkWizard.saveLocation" }
];

function OntologyCodeEditorWizard({
  draftPreview,
  editing,
  form,
  projectBinding,
  projectOptions,
  saving,
  submitError,
  onClose,
  onPatch,
  onProjectChange,
  onSubmit
}: {
  draftPreview: OntologyAuxiliaryResourceDraft;
  editing: boolean;
  form: OntologyAuxiliaryResourceForm;
  projectBinding?: ProjectResourceBinding;
  projectOptions: FileExplorerRecord[];
  saving: boolean;
  submitError: string | null;
  onClose: () => void;
  onPatch: (values: Partial<OntologyAuxiliaryResourceForm>) => void;
  onProjectChange: (projectId: string) => void;
  onSubmit: () => void;
}) {
  const i18n = useI18n();
  const [step, setStep] = useState<OntologyCodeCreationStep>("metadata");
  const stepIndex = ontologyCodeCreationSteps.findIndex((candidate) => candidate.id === step);
  const selectedProject = projectOptions.find((project) => project.id === projectBinding?.projectId);
  const projectOptionsForSelect = [
    { label: i18n.t("ontology.linkGovernance.projectRequired"), value: "" },
    ...projectOptions.map((project) => ({
      label: project.name,
      value: project.id
    }))
  ];
  const metadataComplete = Boolean(form.label.trim() && form.id.trim() && form.apiName.trim());
  const repositoryComplete = Boolean(form.repositoryId.trim() && form.branch.trim() && form.filePaths.split(",").some((value) => value.trim()));
  const canSubmit = ontologyAuxiliaryResourceFormCanSubmit(form) && Boolean(projectBinding?.projectId);

  function move(offset: -1 | 1) {
    const next = ontologyCodeCreationSteps[stepIndex + offset]?.id;
    if (next) setStep(next);
  }

  return (
    <div className="object-wizard-backdrop action-type-wizard-backdrop" role="presentation">
      <section aria-label={i18n.t("ontology.auxEditor.ontologyCodeTitle")} aria-modal="true" className="object-wizard-dialog action-type-wizard-dialog ontology-code-wizard" role="dialog">
        <header className="object-wizard-header">
          <h2>{i18n.t("ontology.auxEditor.ontologyCodeTitle")}</h2>
          <Button aria-label={i18n.t("common.close")} disabled={saving} icon="cross" minimal onClick={onClose} />
        </header>
        <div className="object-wizard-body">
          <nav aria-label={i18n.t("ontology.auxEditor.ontologyCodeTitle")} className="object-wizard-steps">
            {ontologyCodeCreationSteps.map((candidate, index) => (
              <Button
                aria-current={candidate.id === step ? "step" : undefined}
                className={`object-wizard-step ${index <= stepIndex ? "active" : ""}`}
                disabled={index > stepIndex}
                key={candidate.id}
                onClick={() => setStep(candidate.id)}
                type="button"
              >
                <span>{index + 1}</span>
                <strong>{i18n.t(candidate.labelKey)}</strong>
              </Button>
            ))}
          </nav>
          <main className="object-wizard-content action-type-wizard-content">
            <div className="action-type-wizard-step-content">
              {step === "metadata" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.auxEditor.metadata")} description={i18n.t("ontology.auxEditor.ontologyCodeDescription")} />
                  <FormGroup label={i18n.t("ontology.auxEditor.label")} labelFor="ontology-code-label">
                    <InputGroup fill id="ontology-code-label" value={form.label} onChange={(event) => onPatch({ label: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("detail.description")} labelFor="ontology-code-description">
                    <TextArea fill id="ontology-code-description" value={form.description} onChange={(event) => onPatch({ description: event.currentTarget.value })} />
                  </FormGroup>
                  <div className="action-type-wizard-input-row">
                    <FormGroup label={i18n.t("detail.identifier")} labelFor="ontology-code-id">
                      <InputGroup disabled={editing} fill id="ontology-code-id" value={form.id} onChange={(event) => onPatch({ id: event.currentTarget.value })} />
                    </FormGroup>
                    <Icon icon="arrow-right" />
                    <FormGroup label={i18n.t("detail.apiName")} labelFor="ontology-code-api-name">
                      <InputGroup fill id="ontology-code-api-name" value={form.apiName} onChange={(event) => onPatch({ apiName: event.currentTarget.value })} />
                    </FormGroup>
                  </div>
                </>
              ) : null}

              {step === "repository" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.auxEditor.repository")} description={i18n.t("ontology.auxEditor.ontologyCodeRepositoryDescription")} />
                  <FormGroup label={i18n.t("ontology.auxEditor.repositoryId")} labelFor="ontology-code-repository-id">
                    <InputGroup fill id="ontology-code-repository-id" value={form.repositoryId} onChange={(event) => onPatch({ repositoryId: event.currentTarget.value })} />
                  </FormGroup>
                  <div className="action-type-wizard-input-row">
                    <FormGroup label={i18n.t("ontology.auxEditor.branch")} labelFor="ontology-code-branch">
                      <InputGroup fill id="ontology-code-branch" value={form.branch} onChange={(event) => onPatch({ branch: event.currentTarget.value })} />
                    </FormGroup>
                    <Icon icon="arrow-right" />
                    <FormGroup label={i18n.t("ontology.auxEditor.source")} labelFor="ontology-code-source">
                      <HTMLSelect fill id="ontology-code-source" options={ontologyCodeSourceOptions} value={form.source} onChange={(event) => onPatch({ source: event.currentTarget.value as OntologyAuxiliaryResourceForm["source"] })} />
                    </FormGroup>
                  </div>
                  <FormGroup label={i18n.t("ontology.auxEditor.filePaths")} labelFor="ontology-code-file-paths">
                    <InputGroup fill id="ontology-code-file-paths" value={form.filePaths} onChange={(event) => onPatch({ filePaths: event.currentTarget.value })} />
                  </FormGroup>
                </>
              ) : null}

              {step === "imports" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.auxEditor.imports")} description={i18n.t("ontology.auxEditor.ontologyCodeImportsDescription")} />
                  <FormGroup label={i18n.t("ontology.auxEditor.objectTypeIds")} labelFor="ontology-code-object-types">
                    <InputGroup fill id="ontology-code-object-types" value={form.objectTypeIds} onChange={(event) => onPatch({ objectTypeIds: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("ontology.auxEditor.linkTypeIds")} labelFor="ontology-code-link-types">
                    <InputGroup fill id="ontology-code-link-types" value={form.linkTypeIds} onChange={(event) => onPatch({ linkTypeIds: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("ontology.auxEditor.interfaceIds")} labelFor="ontology-code-interfaces">
                    <InputGroup fill id="ontology-code-interfaces" value={form.interfaceIds} onChange={(event) => onPatch({ interfaceIds: event.currentTarget.value })} />
                  </FormGroup>
                  <div className="ontology-link-wizard__deferred">
                    <Icon icon="info-sign" />
                    <span>{i18n.t("ontology.auxEditor.ontologyCodeImportsOptional")}</span>
                  </div>
                </>
              ) : null}

              {step === "save" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.linkWizard.saveLocation")} description={i18n.t("ontology.linkWizard.saveLocationDescription")} />
                  <FormGroup label={i18n.t("ontology.linkWizard.project")} labelFor="ontology-code-project">
                    <div className="ontology-link-wizard__project-location">
                      <Icon icon="folder-close" />
                      <span>
                        <strong>{selectedProject?.name ?? projectBinding?.resourceName ?? projectBinding?.projectId}</strong>
                        <code>{projectBinding?.projectId}</code>
                        {selectedProject?.role ? <small>{selectedProject.role}</small> : null}
                      </span>
                      <HTMLSelect
                        disabled={editing || projectOptions.length === 0}
                        fill
                        id="ontology-code-project"
                        options={projectOptionsForSelect}
                        value={projectBinding?.projectId ?? ""}
                        onChange={(event) => onProjectChange(event.currentTarget.value)}
                      />
                    </div>
                  </FormGroup>
                  <div className="action-type-wizard-function-note">
                    <Icon icon="git-new-branch" />
                    <span><strong>{draftPreview.title}</strong><small>{auxiliaryPayloadPath("ontologyCode")}</small></span>
                    <Tag minimal>{draftPreview.id}</Tag>
                  </div>
                  {submitError ? <div className="action-type-wizard-submit-error" role="alert"><Icon icon="error" /><span>{submitError}</span></div> : null}
                </>
              ) : null}
            </div>
          </main>
        </div>
        <footer className="object-wizard-footer action-type-wizard-footer">
          <Button disabled={saving} onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <div>
            {stepIndex > 0 ? <Button disabled={saving} onClick={() => move(-1)}>{i18n.t("ontology.linkWizard.previous")}</Button> : null}
            {step !== "save" ? (
              <Button
                disabled={saving || (step === "metadata" ? !metadataComplete : step === "repository" ? !repositoryComplete : false)}
                intent="primary"
                onClick={() => move(1)}
              >
                {i18n.t("ontology.linkWizard.next")}
              </Button>
            ) : (
              <Button disabled={saving || !canSubmit} intent="success" loading={saving} onClick={onSubmit}>
                {i18n.t(editing ? "ontology.linkWizard.saveDraft" : "ontology.auxEditor.createDraft")}
              </Button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}

function InterfaceFields({
  form,
  onUpdate
}: {
  form: OntologyAuxiliaryResourceForm;
  onUpdate: (field: keyof OntologyAuxiliaryResourceForm, value: string | boolean) => void;
}) {
  const i18n = useI18n();
  return (
    <>
      <FormGroup label={i18n.t("ontology.auxEditor.propertyIds")} labelFor="ontology-aux-interface-properties">
        <InputGroup
          fill
          id="ontology-aux-interface-properties"
          value={form.propertyIds}
          onChange={(event) => onUpdate("propertyIds", event.currentTarget.value)}
        />
      </FormGroup>
      <FormGroup label={i18n.t("ontology.auxEditor.requiredPropertyIds")} labelFor="ontology-aux-interface-required-properties">
        <InputGroup
          fill
          id="ontology-aux-interface-required-properties"
          value={form.requiredPropertyIds}
          onChange={(event) => onUpdate("requiredPropertyIds", event.currentTarget.value)}
        />
      </FormGroup>
      <div className="action-type-wizard-input-row">
        <FormGroup label={i18n.t("ontology.auxEditor.implementedBy")} labelFor="ontology-aux-interface-implemented-by">
          <InputGroup
            fill
            id="ontology-aux-interface-implemented-by"
            value={form.implementedBy}
            onChange={(event) => onUpdate("implementedBy", event.currentTarget.value)}
          />
        </FormGroup>
        <Icon icon="arrow-right" />
        <FormGroup label={i18n.t("ontology.auxEditor.extendsInterfaceIds")} labelFor="ontology-aux-interface-extends">
          <InputGroup
            fill
            id="ontology-aux-interface-extends"
            value={form.extendsInterfaceIds}
            onChange={(event) => onUpdate("extendsInterfaceIds", event.currentTarget.value)}
          />
        </FormGroup>
      </div>
      <FormGroup label={i18n.t("ontology.auxEditor.actionTypeIds")} labelFor="ontology-aux-interface-actions">
        <InputGroup
          fill
          id="ontology-aux-interface-actions"
          value={form.actionTypeIds}
          onChange={(event) => onUpdate("actionTypeIds", event.currentTarget.value)}
        />
      </FormGroup>
      <FormGroup label={i18n.t("ontology.auxEditor.linkTypeConstraints")} labelFor="ontology-aux-interface-link-constraints">
        <TextArea
          fill
          id="ontology-aux-interface-link-constraints"
          value={form.linkTypeConstraints}
          onChange={(event) => onUpdate("linkTypeConstraints", event.currentTarget.value)}
        />
      </FormGroup>
    </>
  );
}

function auxiliaryTitleKey(kind: OntologyAuxiliaryResourceEditorKind): MessageKey {
  if (kind === "linkType") return "ontology.auxEditor.linkTypeTitle";
  if (kind === "sharedProperty") return "ontology.auxEditor.sharedPropertyTitle";
  if (kind === "group") return "ontology.auxEditor.groupTitle";
  if (kind === "interface") return "ontology.auxEditor.interfaceTitle";
  if (kind === "ontologyCode") return "ontology.auxEditor.ontologyCodeTitle";
  return "ontology.auxEditor.valueTypeTitle";
}

function auxiliaryDescriptionKey(kind: OntologyAuxiliaryResourceEditorKind): MessageKey {
  if (kind === "linkType") return "ontology.auxEditor.linkTypeDescription";
  if (kind === "sharedProperty") return "ontology.auxEditor.sharedPropertyDescription";
  if (kind === "group") return "ontology.auxEditor.groupDescription";
  if (kind === "interface") return "ontology.auxEditor.interfaceDescription";
  if (kind === "ontologyCode") return "ontology.auxEditor.ontologyCodeDescription";
  return "ontology.auxEditor.valueTypeDescription";
}

function auxiliarySecondStepKey(kind: OntologyAuxiliaryResourceEditorKind): MessageKey {
  if (kind === "linkType") return "ontology.auxEditor.relationship";
  if (kind === "valueType") return "ontology.auxEditor.constraints";
  if (kind === "interface") return "ontology.auxEditor.contract";
  if (kind === "ontologyCode") return "ontology.auxEditor.imports";
  return "ontology.auxEditor.bindings";
}
