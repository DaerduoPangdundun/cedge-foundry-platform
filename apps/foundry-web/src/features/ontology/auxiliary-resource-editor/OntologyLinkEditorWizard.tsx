import { Button, FormGroup, HTMLSelect, Icon, InputGroup, Tag, TextArea } from "@blueprintjs/core";
import { useState } from "react";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import { pluralizeObjectName } from "../../../shared/ontology-model";
import type { FileExplorerRecord, OntologyRegistryResponse, ProjectResourceBinding } from "../../../shared/types";
import {
  ontologyLinkBackingPropertyOptions,
  ontologyLinkCreationStepCanContinue,
  ontologyLinkForeignKeyPropertyOptions,
  ontologyLinkGeneratedJoinColumn,
  ontologyLinkObjectTypeOptions,
  ontologyLinkPropertyOptions,
  ontologyApiNameFromLabel,
  ontologyAuxiliaryResourceFormCanSubmit,
  type OntologyAuxiliaryResourceForm,
  type OntologyLinkCreationStep
} from "./OntologyAuxiliaryResourceModel";
import { LinkTypeChangeImpactPanel } from "./LinkTypeChangeImpactPanel";
import type { OntologyAuxiliaryResourceDraft } from "../../../shared/ontology-auxiliary-resource-model";
import {
  auxiliaryPayloadPath,
  LinkSideNameFields,
  localizedResourceName,
  WizardHeading
} from "./OntologyAuxiliaryResourceEditorParts";

const linkCreationSteps: Array<{ id: OntologyLinkCreationStep; labelKey: MessageKey }> = [
  { id: "relationship", labelKey: "ontology.linkWizard.relationshipType" },
  { id: "resources", labelKey: "ontology.linkWizard.resources" },
  { id: "names", labelKey: "ontology.linkWizard.names" },
  { id: "save", labelKey: "ontology.linkWizard.saveLocation" }
];

export function LinkTypeEditorWizard({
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
  const dialogTitle = i18n.t(editing ? "ontology.linkWizard.editTitle" : "ontology.linkWizard.title");
  const [step, setStep] = useState<OntologyLinkCreationStep>("relationship");
  const [impactPublishable, setImpactPublishable] = useState(!editing);
  const activeApiNamesLocked = editing && form.preservedLink?.developmentStatus === "active";
  const stepIndex = linkCreationSteps.findIndex((candidate) => candidate.id === step);
  const canContinue = ontologyLinkCreationStepCanContinue(form, step, registry, projectBinding);
  const canSubmit = ontologyAuxiliaryResourceFormCanSubmit(form, registry, projectBinding)
    && Boolean(projectBinding?.projectId)
    && (!editing || impactPublishable);
  const objectTypeOptions = [
    { label: i18n.t("ontology.linkWizard.selectObjectType"), value: "" },
    ...ontologyLinkObjectTypeOptions(registry, projectBinding)
  ];
  const backingObjectTypeOptions = [
    { label: "-", value: "" },
    ...objectTypeOptions.filter((option) =>
      option.value !== form.fromObjectTypeId && option.value !== form.toObjectTypeId
    )
  ];
  const targetObject = registry.objectTypes.find((candidate) => candidate.id === form.toObjectTypeId);
  const sourceObject = registry.objectTypes.find((candidate) => candidate.id === form.fromObjectTypeId);
  const sourcePropertyOptions = ontologyLinkForeignKeyPropertyOptions(
    registry,
    form.fromObjectTypeId,
    form.toObjectTypeId,
    projectBinding
  );
  const targetPropertyOptions = ontologyLinkPropertyOptions(registry, form.toObjectTypeId, projectBinding);
  const backingFromPropertyOptions = ontologyLinkBackingPropertyOptions(
    registry,
    form.backingObjectTypeId,
    form.fromObjectTypeId,
    projectBinding
  );
  const backingToPropertyOptions = ontologyLinkBackingPropertyOptions(
    registry,
    form.backingObjectTypeId,
    form.toObjectTypeId,
    projectBinding
  );
  const datasourceOptions = [
    { label: "-", value: "" },
    ...registry.dataSources.map((source) => ({
      label: localizedResourceName(source.label, source.name, source.id),
      value: source.id
    }))
  ];

  const projectOptionsForSelect = [
    { label: i18n.t("ontology.linkGovernance.projectRequired"), value: "" },
    ...projectOptions.map((project) => ({
      label: project.portfolio ? `${project.portfolio} / ${project.name}` : project.name,
      value: project.id
    }))
  ];
  const selectedProject = projectOptions.find((project) => project.id === projectBinding?.projectId);

  function selectJoinMethod(joinMethod: OntologyAuxiliaryResourceForm["joinMethod"]) {
    if (joinMethod === "registry_native" && form.preservedLink) {
      onPatch({
        joinMethod,
        cardinality: form.preservedLink.cardinality,
        fromObjectTypeId: form.preservedLink.from,
        toObjectTypeId: form.preservedLink.to,
        sourceProperty: form.preservedLink.sourceProperty ?? "",
        targetProperty: form.preservedLink.targetProperty ?? "",
        datasetJoinFromColumn: form.preservedLink.datasetJoin?.fromColumn ?? "",
        datasetJoinToColumn: form.preservedLink.datasetJoin?.toColumn ?? "",
        datasetJoinFromProperty: form.preservedLink.datasetJoin?.fromProperty ?? "",
        datasetJoinToProperty: form.preservedLink.datasetJoin?.toProperty ?? "",
        dataSourceIds: form.preservedLink.dataSources.join(", "),
        backingObjectTypeId: form.preservedLink.backingObject?.objectTypeId ?? "",
        backingObjectFromProperty: form.preservedLink.backingObject?.fromProperty ?? "",
        backingObjectToProperty: form.preservedLink.backingObject?.toProperty ?? ""
      });
      return;
    }
    onPatch({
      joinMethod,
      cardinality: joinMethod === "foreign_key" ? "many_to_one" : "many_to_many",
      sourceProperty: "",
      targetProperty: joinMethod === "foreign_key" ? targetObject?.primaryKey ?? "" : "",
      datasetJoinFromProperty: joinMethod === "dataset" ? sourceObject?.primaryKey ?? "" : "",
      datasetJoinToProperty: joinMethod === "dataset" ? targetObject?.primaryKey ?? "" : "",
      dataSourceIds: joinMethod === "dataset" ? form.dataSourceIds : "",
      backingObjectTypeId: joinMethod === "object_type" ? form.backingObjectTypeId : "",
      backingObjectFromProperty: "",
      backingObjectToProperty: ""
    });
  }

  function selectObject(field: "fromObjectTypeId" | "toObjectTypeId", value: string) {
    const objectType = registry.objectTypes.find((candidate) => candidate.id === value);
    const displayName = localizedResourceName(objectType?.label, objectType?.name, value);
    if (field === "fromObjectTypeId") {
      onPatch({
        fromObjectTypeId: value,
        fromSideDisplayName: displayName,
        fromSidePluralDisplayName: objectType?.pluralName ?? pluralizeObjectName(displayName),
        fromSideApiName: ontologyApiNameFromLabel(displayName) || "linkedObject",
        sourceProperty: "",
        datasetJoinFromProperty: form.joinMethod === "dataset" ? objectType?.primaryKey ?? "" : "",
        datasetJoinFromColumn: form.joinMethod === "dataset" && form.datasetJoinMode === "generated"
          ? ontologyLinkGeneratedJoinColumn(value, objectType?.primaryKey ?? "")
          : form.datasetJoinFromColumn,
        backingObjectFromProperty: ""
      });
      return;
    }
    onPatch({
      toObjectTypeId: value,
      toSideDisplayName: displayName,
      toSidePluralDisplayName: objectType?.pluralName ?? pluralizeObjectName(displayName),
      toSideApiName: ontologyApiNameFromLabel(displayName) || "linkedObject",
      sourceProperty: "",
      targetProperty: form.joinMethod === "foreign_key" ? objectType?.primaryKey ?? "" : "",
      datasetJoinToProperty: form.joinMethod === "dataset" ? objectType?.primaryKey ?? "" : "",
      datasetJoinToColumn: form.joinMethod === "dataset" && form.datasetJoinMode === "generated"
        ? ontologyLinkGeneratedJoinColumn(value, objectType?.primaryKey ?? "")
        : form.datasetJoinToColumn,
      backingObjectToProperty: ""
    });
  }

  function selectBackingObject(value: string) {
    onPatch({
      backingObjectTypeId: value,
      backingObjectFromProperty: "",
      backingObjectToProperty: ""
    });
  }

  function selectDatasetJoinMode(mode: OntologyAuxiliaryResourceForm["datasetJoinMode"]) {
    onPatch({
      datasetJoinMode: mode,
      dataSourceIds: mode === "generated" ? "" : form.dataSourceIds,
      datasetJoinFromColumn: mode === "generated"
        ? ontologyLinkGeneratedJoinColumn(form.fromObjectTypeId, sourceObject?.primaryKey ?? "")
        : form.datasetJoinFromColumn,
      datasetJoinToColumn: mode === "generated"
        ? ontologyLinkGeneratedJoinColumn(form.toObjectTypeId, targetObject?.primaryKey ?? "")
        : form.datasetJoinToColumn
    });
  }

  function move(delta: number) {
    const next = linkCreationSteps[stepIndex + delta];
    if (next) setStep(next.id);
  }

  return (
    <div className="object-wizard-backdrop action-type-wizard-backdrop" role="presentation">
      <section aria-label={dialogTitle} aria-modal="true" className="object-wizard-dialog action-type-wizard-dialog ontology-link-wizard" role="dialog">
        <header className="object-wizard-header">
          <h2>{dialogTitle}</h2>
          <Button aria-label={i18n.t("common.close")} disabled={saving} icon="cross" minimal onClick={onClose} />
        </header>
        <div className="object-wizard-body">
          <nav aria-label={dialogTitle} className="object-wizard-steps">
            {linkCreationSteps.map((candidate, index) => (
              <Button
                aria-current={candidate.id === step ? "step" : undefined}
                className={`object-wizard-step ${index <= stepIndex ? "active" : ""}`}
                disabled={index > stepIndex}
                key={candidate.id}
                type="button"
                onClick={() => setStep(candidate.id)}
              >
                <span>{index + 1}</span>
                <strong>{i18n.t(candidate.labelKey)}</strong>
              </Button>
            ))}
          </nav>
          <main className="object-wizard-content action-type-wizard-content">
            <div className="action-type-wizard-step-content">
              {step === "relationship" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.linkWizard.relationshipType")} description={i18n.t("ontology.linkWizard.relationshipDescription")} />
                  <div className="ontology-link-wizard__method-grid">
                    {form.preservedLink ? (
                      <Button className={form.joinMethod === "registry_native" ? "is-selected" : ""} type="button" onClick={() => selectJoinMethod("registry_native")}>
                        <Icon icon="data-lineage" />
                        <span><strong>{i18n.t("ontology.linkWizard.registryNative")}</strong><small>{i18n.t("ontology.linkWizard.registryNativeDescription")}</small></span>
                      </Button>
                    ) : null}
                    <Button className={form.joinMethod === "foreign_key" ? "is-selected" : ""} type="button" onClick={() => selectJoinMethod("foreign_key")}>
                      <Icon icon="key" />
                      <span><strong>{i18n.t("detail.foreignKey")}</strong><small>{i18n.t("ontology.linkWizard.foreignKeyDescription")}</small></span>
                    </Button>
                    <Button className={form.joinMethod === "dataset" ? "is-selected" : ""} type="button" onClick={() => selectJoinMethod("dataset")}>
                      <Icon icon="th" />
                      <span><strong>{i18n.t("detail.datasetJoin")}</strong><small>{i18n.t("ontology.linkWizard.datasetDescription")}</small></span>
                    </Button>
                    <Button className={form.joinMethod === "object_type" ? "is-selected" : ""} type="button" onClick={() => selectJoinMethod("object_type")}>
                      <Icon icon="cube" />
                      <span><strong>{i18n.t("detail.objectTypeJoin")}</strong><small>{i18n.t("ontology.linkWizard.objectTypeDescription")}</small></span>
                    </Button>
                  </div>
                  <FormGroup label={i18n.t("ontology.auxEditor.cardinality")} labelFor="ontology-link-wizard-cardinality">
                    <HTMLSelect
                      fill
                      disabled={form.joinMethod === "registry_native"}
                      id="ontology-link-wizard-cardinality"
                      value={form.cardinality}
                      onChange={(event) => onPatch({ cardinality: event.currentTarget.value as OntologyAuxiliaryResourceForm["cardinality"] })}
                    >
                      {(form.joinMethod === "registry_native"
                        ? [form.cardinality]
                          : form.joinMethod === "foreign_key"
                          ? ["one_to_one", "many_to_one"] as const
                          : ["many_to_many"] as const
                      ).map((cardinality) => (
                        <option key={cardinality} value={cardinality}>{i18n.t(`detail.cardinality.${cardinality}`)}</option>
                      ))}
                    </HTMLSelect>
                  </FormGroup>
                  <div className="ontology-link-wizard__deferred">
                    <Icon icon="info-sign" />
                    <span>{i18n.t(form.joinMethod === "registry_native"
                      ? "ontology.linkWizard.registryNativeNotice"
                      : "ontology.linkWizard.generatedJoinAvailable")}</span>
                  </div>
                </>
              ) : null}

              {step === "resources" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.linkWizard.resources")} description={i18n.t("ontology.linkWizard.resourcesDescription")} />
                  <div className="action-type-wizard-input-row">
                    <FormGroup label={i18n.t("detail.sourceObject")} labelFor="ontology-link-wizard-from">
                      <HTMLSelect disabled={form.joinMethod === "registry_native"} fill id="ontology-link-wizard-from" options={objectTypeOptions} value={form.fromObjectTypeId} onChange={(event) => selectObject("fromObjectTypeId", event.currentTarget.value)} />
                    </FormGroup>
                    <Icon icon="arrow-right" />
                    <FormGroup label={i18n.t("detail.targetObject")} labelFor="ontology-link-wizard-to">
                      <HTMLSelect disabled={form.joinMethod === "registry_native"} fill id="ontology-link-wizard-to" options={objectTypeOptions} value={form.toObjectTypeId} onChange={(event) => selectObject("toObjectTypeId", event.currentTarget.value)} />
                    </FormGroup>
                  </div>
                  {form.joinMethod === "registry_native" ? (
                    <div className="ontology-link-wizard__deferred">
                      <Icon icon="lock" />
                      <span>{i18n.t("ontology.linkWizard.registryNativeResources")}</span>
                    </div>
                  ) : null}
                  {form.joinMethod === "foreign_key" ? (
                    <div className="action-type-wizard-input-row">
                      <FormGroup label={i18n.t("ontology.linkWizard.foreignKeyProperty")} labelFor="ontology-link-wizard-source-property">
                        <HTMLSelect fill id="ontology-link-wizard-source-property" options={sourcePropertyOptions} value={form.sourceProperty} onChange={(event) => onPatch({ sourceProperty: event.currentTarget.value })} />
                      </FormGroup>
                      <Icon icon="exchange" />
                      <FormGroup label={i18n.t("ontology.linkWizard.primaryKeyProperty")} labelFor="ontology-link-wizard-target-property">
                        <HTMLSelect disabled fill id="ontology-link-wizard-target-property" options={targetPropertyOptions} value={form.targetProperty} onChange={(event) => onPatch({ targetProperty: event.currentTarget.value })} />
                      </FormGroup>
                    </div>
                  ) : null}
                  {form.joinMethod === "dataset" ? (
                    <>
                      <FormGroup label={i18n.t("ontology.linkWizard.joinTableMode")} labelFor="ontology-link-wizard-dataset-mode">
                        <HTMLSelect
                          fill
                          id="ontology-link-wizard-dataset-mode"
                          options={[
                            { label: i18n.t("ontology.linkWizard.existingJoinTable"), value: "existing" },
                            { label: i18n.t("ontology.linkWizard.generateJoinTable"), value: "generated" }
                          ]}
                          value={form.datasetJoinMode}
                          onChange={(event) => selectDatasetJoinMode(event.currentTarget.value as OntologyAuxiliaryResourceForm["datasetJoinMode"])}
                        />
                      </FormGroup>
                      {form.datasetJoinMode === "existing" ? (
                        <FormGroup label={i18n.t("ontology.linkWizard.backingDatasource")} labelFor="ontology-link-wizard-datasource">
                          <HTMLSelect fill id="ontology-link-wizard-datasource" options={datasourceOptions} value={form.dataSourceIds.split(",")[0] ?? ""} onChange={(event) => onPatch({ dataSourceIds: event.currentTarget.value })} />
                        </FormGroup>
                      ) : (
                        <div className="ontology-link-wizard__deferred">
                          <Icon icon="new-object" />
                          <span>{i18n.t("ontology.linkWizard.generatedJoinDescription")}</span>
                        </div>
                      )}
                      <div className="action-type-wizard-input-row">
                        <FormGroup label={i18n.t("ontology.linkWizard.sourceJoinColumn")} labelFor="ontology-link-wizard-from-column">
                          <InputGroup fill id="ontology-link-wizard-from-column" value={form.datasetJoinFromColumn} onChange={(event) => onPatch({ datasetJoinFromColumn: event.currentTarget.value })} />
                        </FormGroup>
                        <Icon icon="exchange" />
                        <FormGroup label={i18n.t("ontology.linkWizard.targetJoinColumn")} labelFor="ontology-link-wizard-to-column">
                          <InputGroup fill id="ontology-link-wizard-to-column" value={form.datasetJoinToColumn} onChange={(event) => onPatch({ datasetJoinToColumn: event.currentTarget.value })} />
                        </FormGroup>
                      </div>
                    </>
                  ) : null}
                  {form.joinMethod === "object_type" ? (
                    <>
                      <FormGroup label={i18n.t("ontology.linkWizard.backingObjectType")} labelFor="ontology-link-wizard-backing-object">
                        <HTMLSelect fill id="ontology-link-wizard-backing-object" options={backingObjectTypeOptions} value={form.backingObjectTypeId} onChange={(event) => selectBackingObject(event.currentTarget.value)} />
                      </FormGroup>
                      <div className="action-type-wizard-input-row">
                        <FormGroup label={i18n.t("ontology.linkWizard.backingSourceProperty")} labelFor="ontology-link-wizard-backing-from-property">
                          <HTMLSelect fill id="ontology-link-wizard-backing-from-property" options={backingFromPropertyOptions} value={form.backingObjectFromProperty} onChange={(event) => onPatch({ backingObjectFromProperty: event.currentTarget.value })} />
                        </FormGroup>
                        <Icon icon="exchange" />
                        <FormGroup label={i18n.t("ontology.linkWizard.backingTargetProperty")} labelFor="ontology-link-wizard-backing-to-property">
                          <HTMLSelect fill id="ontology-link-wizard-backing-to-property" options={backingToPropertyOptions} value={form.backingObjectToProperty} onChange={(event) => onPatch({ backingObjectToProperty: event.currentTarget.value })} />
                        </FormGroup>
                      </div>
                    </>
                  ) : null}
                </>
              ) : null}

              {step === "names" ? (
                <>
                  <WizardHeading title={i18n.t("ontology.linkWizard.names")} description={i18n.t("ontology.linkWizard.namesDescription")} />
                  <div className="ontology-link-side-metadata">
                    <LinkSideNameFields apiNameDisabled={activeApiNamesLocked} prefix="from" cardinality={form.cardinality} form={form} onPatch={onPatch} />
                    <LinkSideNameFields apiNameDisabled={activeApiNamesLocked} prefix="to" cardinality={form.cardinality} form={form} onPatch={onPatch} />
                  </div>
                  <FormGroup label={i18n.t("ontology.auxEditor.label")} labelFor="ontology-link-wizard-label">
                    <InputGroup fill id="ontology-link-wizard-label" value={form.label} onChange={(event) => onPatch({ label: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("detail.description")} labelFor="ontology-link-wizard-description">
                    <TextArea fill id="ontology-link-wizard-description" value={form.description} onChange={(event) => onPatch({ description: event.currentTarget.value })} />
                  </FormGroup>
                  <FormGroup label={i18n.t("detail.developmentStatus")} labelFor="ontology-link-wizard-development-status">
                    <HTMLSelect
                      fill
                      id="ontology-link-wizard-development-status"
                      value={form.developmentStatus}
                      onChange={(event) => onPatch({ developmentStatus: event.currentTarget.value as OntologyAuxiliaryResourceForm["developmentStatus"] })}
                    >
                      <option value="active">{i18n.status("active")}</option>
                      <option value="experimental">{i18n.status("experimental")}</option>
                      <option value="deprecated">{i18n.status("deprecated")}</option>
                      <option value="example">{i18n.status("example")}</option>
                    </HTMLSelect>
                  </FormGroup>
                </>
              ) : null}

              {step === "save" ? (
                <>
                  <WizardHeading
                    title={i18n.t("ontology.linkWizard.saveLocation")}
                    description={i18n.t(editing
                      ? "ontology.linkWizard.editSaveLocationDescription"
                      : "ontology.linkWizard.saveLocationDescription")}
                  />
                  <FormGroup label={i18n.t("ontology.linkWizard.project")} labelFor="ontology-link-wizard-project">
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
                        id="ontology-link-wizard-project"
                        options={projectOptionsForSelect}
                        value={projectBinding?.projectId ?? ""}
                        onChange={(event) => onProjectChange(event.currentTarget.value)}
                      />
                    </div>
                  </FormGroup>
                  <div className="action-type-wizard-input-row">
                    <FormGroup label={i18n.t("detail.identifier")} labelFor="ontology-link-wizard-id">
                      <InputGroup
                        disabled={editing}
                        fill
                        id="ontology-link-wizard-id"
                        value={form.id}
                        onChange={(event) => onPatch({ id: event.currentTarget.value })}
                      />
                    </FormGroup>
                    <Icon icon="arrow-right" />
                    <FormGroup label={i18n.t("detail.apiName")} labelFor="ontology-link-wizard-api-name">
                      <InputGroup
                        disabled={activeApiNamesLocked}
                        fill
                        id="ontology-link-wizard-api-name"
                        value={form.apiName}
                        onChange={(event) => onPatch({ apiName: event.currentTarget.value })}
                      />
                    </FormGroup>
                  </div>
                  <div className="action-type-wizard-function-note">
                    <Icon icon="git-new-branch" />
                    <span><strong>{draftPreview.title}</strong><small>{auxiliaryPayloadPath("linkType")}</small></span>
                    <Tag minimal>{draftPreview.id}</Tag>
                  </div>
                  <LinkTypeChangeImpactPanel
                    draft={draftPreview}
                    editing={editing}
                    projectBinding={projectBinding}
                    onPublishableChange={setImpactPublishable}
                  />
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
              <Button disabled={saving || !canContinue} intent="primary" onClick={() => move(1)}>{i18n.t("ontology.linkWizard.next")}</Button>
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
