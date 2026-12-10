import { Button, Callout, Checkbox, HTMLSelect, Icon, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { ontologyInterfaceContract } from "#shared/ontology";
import { apiGet } from "../../../shared/api";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import type {
  LinkType,
  ObjectType,
  OntologyActionTypeCreateRequest,
  OntologyInterface,
  ProjectLogicListResponse
} from "../../../shared/types";
import { objectTypeDisplayName, propertyDisplayName } from "../../../shared/foundry-model";
import { interfaceActionPropertyMetadata } from "../../../shared/ontology-action-type-model";
import {
  actionTypeDraftPayload,
  actionTypeBatchInput,
  actionTypeInitialTab,
  actionTypeFunctionOptionsFromProjectDrafts,
  actionTypeFunctionOptionsFromRequest,
  mergeActionTypeFunctionOptions,
  actionTypeWizardStepClassName,
  actionTypeWizardTabs,
  type ActionTypeFunctionOption,
  type InterfaceActionRuleKind,
  type LinkActionRuleKind,
  type ObjectActionRuleKind,
  type ActionTypeSubmissionScope,
  type ActionTypeSubmitterMode,
  type ActionTypeWizardTab
} from "./CreateActionTypeModel";
import "./CreateActionTypeDialog.css";

const actionTypeWizardTabLabels: Record<ActionTypeWizardTab, MessageKey> = {
  object: "actionTypeWizard.tab.object",
  link: "actionTypeWizard.tab.link",
  function: "actionTypeWizard.tab.function",
  interface: "actionTypeWizard.tab.interface"
};

export function CreateActionTypeDialog({
  actionName,
  interfaces,
  links,
  objectTypes,
  projectId,
  request,
  onActionNameChange,
  onClose,
  onSubmit
}: {
  actionName: string;
  interfaces: OntologyInterface[];
  links: LinkType[];
  objectTypes: ObjectType[];
  projectId: string | null;
  request: OntologyActionTypeCreateRequest;
  onActionNameChange: (name: string) => void;
  onClose: () => void;
  onSubmit: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const i18n = useI18n();
  const [activeStep, setActiveStep] = useState(0);
  const [activeTab, setActiveTab] = useState<ActionTypeWizardTab>(() => actionTypeInitialTab(request));
  const [autoUpgrade, setAutoUpgrade] = useState(false);
  const [batchExecution, setBatchExecution] = useState(false);
  const [description, setDescription] = useState("");
  const [objectRuleKind, setObjectRuleKind] = useState<ObjectActionRuleKind>("update");
  const [linkRuleKind, setLinkRuleKind] = useState<LinkActionRuleKind>("create_link");
  const [selectedLinkTypeId, setSelectedLinkTypeId] = useState("");
  const [interfaceRuleKind, setInterfaceRuleKind] = useState<InterfaceActionRuleKind>("update_interface");
  const [selectedInterfaceId, setSelectedInterfaceId] = useState("");
  const [selectedInterfaceLinkConstraintId, setSelectedInterfaceLinkConstraintId] = useState("");
  const [selectedInterfacePropertyIds, setSelectedInterfacePropertyIds] = useState<string[]>([]);
  const [selectedObjectTypeId, setSelectedObjectTypeId] = useState(request.initialObjectTypeId ?? "");
  const [selectedPropertyIds, setSelectedPropertyIds] = useState<string[]>([]);
  const [submissionScope, setSubmissionScope] = useState<ActionTypeSubmissionScope>("organization");
  const [submitterMode, setSubmitterMode] = useState<ActionTypeSubmitterMode>("everyone_in_scope");
  const [submittingActionsOpen, setSubmittingActionsOpen] = useState(false);
  const [functionOptions, setFunctionOptions] = useState<ActionTypeFunctionOption[]>(() =>
    actionTypeFunctionOptionsFromRequest(request)
  );
  const [selectedFunctionId, setSelectedFunctionId] = useState(request.publishedFunction?.functionId ?? "");
  const [functionLoading, setFunctionLoading] = useState(false);
  const [functionError, setFunctionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const requestOptions = useMemo(() => actionTypeFunctionOptionsFromRequest(request), [request]);
  const selectedFunction =
    functionOptions.find((option) => option.functionId === selectedFunctionId) ??
    requestOptions.find((option) => option.functionId === selectedFunctionId) ??
    null;
  const selectedObjectType = objectTypes.find((objectType) => objectType.id === selectedObjectTypeId) ?? null;
  const selectedLinkType = links.find((linkType) => linkType.id === selectedLinkTypeId) ?? null;
  const selectedInterface = interfaces.find((ontologyInterface) => ontologyInterface.id === selectedInterfaceId) ?? null;
  const interfaceContract = selectedInterface ? ontologyInterfaceContract(selectedInterface, interfaces) : undefined;
  const selectedInterfaceLinkConstraint = interfaceContract?.linkTypeConstraints
    .find((constraint) => constraint.id === selectedInterfaceLinkConstraintId);
  const interfaceLinkOperation = interfaceRuleKind === "create_interface_link"
    || interfaceRuleKind === "delete_interface_link";
  const sourceConfigured = activeTab === "object"
    ? Boolean(selectedObjectType && (objectRuleKind === "delete" || selectedPropertyIds.length))
    : activeTab === "function"
      ? Boolean(selectedFunction)
      : activeTab === "link"
        ? Boolean(selectedLinkType)
        : activeTab === "interface"
          ? Boolean(selectedInterface && (interfaceLinkOperation
              ? selectedInterfaceLinkConstraint
              : interfaceRuleKind === "delete_interface" || selectedInterfacePropertyIds.length
            ))
          : false;
  const steps = useMemo(
    () => [
      i18n.t("actionTypeWizard.step.actionType"),
      i18n.t("actionTypeWizard.step.metadata"),
      i18n.t("actionTypeWizard.step.submissionCriteria")
    ],
    [i18n]
  );

  useEffect(() => {
    setFunctionOptions(requestOptions);
    setSelectedFunctionId((current) => current || request.publishedFunction?.functionId || "");
  }, [request.publishedFunction?.functionId, requestOptions]);

  useEffect(() => {
    const targetProjectId = request.publishedFunction?.projectId ?? projectId;
    if (!targetProjectId) return;
    let cancelled = false;
    setFunctionLoading(true);
    setFunctionError(null);
    apiGet<ProjectLogicListResponse>(`/api/projects/${encodeURIComponent(targetProjectId)}/logic?limit=100`)
      .then((response) => {
        if (cancelled) return;
        const projectOptions = actionTypeFunctionOptionsFromProjectDrafts(response.drafts ?? []);
        setFunctionOptions(mergeActionTypeFunctionOptions(requestOptions, projectOptions));
        setSelectedFunctionId((current) =>
          current || request.publishedFunction?.functionId || projectOptions[0]?.functionId || ""
        );
      })
      .catch(() => {
        if (!cancelled) setFunctionError(i18n.t("actionTypeWizard.functionLoadFailed"));
      })
      .finally(() => {
        if (!cancelled) setFunctionLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [i18n, projectId, request.publishedFunction?.functionId, request.publishedFunction?.projectId, requestOptions]);

  async function next() {
    if (activeStep >= 2) {
      setSubmitting(true);
      setSubmitError(null);
      try {
        await onSubmit(actionTypeDraftPayload({
          actionName,
          activeTab,
          autoUpgrade,
          batchExecution,
          description,
          objectRule: activeTab === "object"
            ? {
                kind: objectRuleKind,
                objectType: selectedObjectType,
                propertyIds: selectedPropertyIds
              }
            : undefined,
          linkRule: activeTab === "link"
            ? { kind: linkRuleKind, linkType: selectedLinkType }
            : undefined,
          interfaceRule: activeTab === "interface"
            ? {
                kind: interfaceRuleKind,
                ontologyInterface: selectedInterface,
                propertyIds: selectedInterfacePropertyIds,
                ...interfaceActionPropertyMetadata(interfaceContract, interfacePropertyTypes(selectedInterface, objectTypes)),
                linkConstraintId: selectedInterfaceLinkConstraint?.id,
                linkTargetKind: selectedInterfaceLinkConstraint?.targetKind,
                linkTargetId: selectedInterfaceLinkConstraint?.targetId,
                linkTargetObjectTypeIds: selectedInterfaceLinkConstraint?.targetKind === "interface"
                  ? interfaces.find((candidate) => candidate.id === selectedInterfaceLinkConstraint.targetId)?.implementedBy ?? []
                  : selectedInterfaceLinkConstraint?.targetId
                    ? [selectedInterfaceLinkConstraint.targetId]
                    : []
              }
            : undefined,
          request,
          selectedFunction,
          submissionScope,
          submitterMode
        }));
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : String(error));
      } finally {
        setSubmitting(false);
      }
      return;
    }
    setActiveStep((step) => Math.min(step + 1, 2));
  }

  function back() {
    setActiveStep((step) => Math.max(step - 1, 0));
  }

  return (
    <div className="object-wizard-backdrop action-type-wizard-backdrop" role="presentation">
      <section aria-label={i18n.t("actionTypeWizard.title")} className="object-wizard-dialog action-type-wizard-dialog" role="dialog">
        <header className="object-wizard-header">
          <h2>{i18n.t("actionTypeWizard.title")}</h2>
          <Button aria-label={i18n.t("common.close")} disabled={submitting} icon="cross" minimal onClick={onClose} />
        </header>
        <div className="object-wizard-body">
          <nav aria-label={i18n.t("actionTypeWizard.steps")} className="object-wizard-steps">
            {steps.map((step, index) => (
              <button
                aria-current={index === activeStep ? "step" : undefined}
                className={actionTypeWizardStepClassName(index, activeStep)}
                key={step}
                disabled={submitting}
                onClick={() => setActiveStep(index)}
                type="button"
              >
                <span>{index + 1}</span>
                <strong>{step}</strong>
              </button>
            ))}
          </nav>
          <main className="object-wizard-content action-type-wizard-content">
            <fieldset disabled={submitting} style={{ border: 0, margin: 0, minInlineSize: 0, padding: 0 }}>
            {activeStep === 0 ? (
              <ActionTypeStep
                activeTab={activeTab}
                functionError={functionError}
                functionLoading={functionLoading}
                functionOptions={functionOptions}
                interfaces={interfaces}
                interfaceRuleKind={interfaceRuleKind}
                links={links}
                linkRuleKind={linkRuleKind}
                objectRuleKind={objectRuleKind}
                objectTypes={objectTypes}
                request={request}
                autoUpgrade={autoUpgrade}
                batchExecution={batchExecution}
                selectedFunction={selectedFunction}
                selectedFunctionId={selectedFunctionId}
                selectedLinkTypeId={selectedLinkTypeId}
                selectedInterfaceId={selectedInterfaceId}
                selectedInterfaceLinkConstraintId={selectedInterfaceLinkConstraintId}
                selectedInterfacePropertyIds={selectedInterfacePropertyIds}
                selectedObjectTypeId={selectedObjectTypeId}
                selectedPropertyIds={selectedPropertyIds}
                onAutoUpgradeChange={setAutoUpgrade}
                onBatchExecutionChange={setBatchExecution}
                onFunctionChange={(functionId) => {
                  setSelectedFunctionId(functionId);
                  setBatchExecution(false);
                }}
                onLinkRuleKindChange={setLinkRuleKind}
                onLinkTypeChange={setSelectedLinkTypeId}
                onInterfaceRuleKindChange={setInterfaceRuleKind}
                onInterfaceChange={(interfaceId) => {
                  setSelectedInterfaceId(interfaceId);
                  setSelectedInterfacePropertyIds([]);
                  setSelectedInterfaceLinkConstraintId("");
                }}
                onInterfaceLinkConstraintChange={setSelectedInterfaceLinkConstraintId}
                onInterfacePropertyIdsChange={setSelectedInterfacePropertyIds}
                onObjectRuleKindChange={setObjectRuleKind}
                onObjectTypeChange={(objectTypeId) => {
                  setSelectedObjectTypeId(objectTypeId);
                  setSelectedPropertyIds([]);
                }}
                onSelectedPropertyIdsChange={setSelectedPropertyIds}
                onTabChange={setActiveTab}
              />
            ) : activeStep === 1 ? (
              <MetadataStep
                actionName={actionName}
                description={description}
                onActionNameChange={onActionNameChange}
                onDescriptionChange={setDescription}
              />
            ) : (
              <SubmissionCriteriaStep
                request={request}
                selectedFunction={selectedFunction}
                submittingActionsOpen={submittingActionsOpen}
                submissionScope={submissionScope}
                submitError={submitError}
                submitterMode={submitterMode}
                onSubmittingActionsOpenChange={setSubmittingActionsOpen}
                onSubmissionScopeChange={setSubmissionScope}
                onSubmitterModeChange={setSubmitterMode}
              />
            )}
            </fieldset>
          </main>
        </div>
        <footer className="object-wizard-footer action-type-wizard-footer">
          <Button disabled={submitting} onClick={onClose}>{i18n.t("common.cancel")}</Button>
          <div>
            <Button disabled={submitting || activeStep === 0} onClick={back}>{i18n.t("objectWizard.back")}</Button>
            {activeStep < 2 ? (
              <Button disabled={submitting || (activeStep === 0 && !sourceConfigured)} intent="primary" onClick={() => void next()}>{i18n.t("objectWizard.next")}</Button>
            ) : (
              <Button disabled={submitting || !actionName.trim()} intent="success" loading={submitting} onClick={() => void next()}>{i18n.t("ontology.auxEditor.createDraft")}</Button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}

function ActionTypeStep({
  activeTab,
  functionError,
  functionLoading,
  functionOptions,
  interfaces,
  interfaceRuleKind,
  links,
  linkRuleKind,
  objectRuleKind,
  objectTypes,
  request,
  autoUpgrade,
  batchExecution,
  selectedFunction,
  selectedFunctionId,
  selectedLinkTypeId,
  selectedInterfaceId,
  selectedInterfaceLinkConstraintId,
  selectedInterfacePropertyIds,
  selectedObjectTypeId,
  selectedPropertyIds,
  onAutoUpgradeChange,
  onBatchExecutionChange,
  onFunctionChange,
  onLinkRuleKindChange,
  onLinkTypeChange,
  onInterfaceRuleKindChange,
  onInterfaceChange,
  onInterfaceLinkConstraintChange,
  onInterfacePropertyIdsChange,
  onObjectRuleKindChange,
  onObjectTypeChange,
  onSelectedPropertyIdsChange,
  onTabChange
}: {
  activeTab: ActionTypeWizardTab;
  functionError: string | null;
  functionLoading: boolean;
  functionOptions: ActionTypeFunctionOption[];
  interfaces: OntologyInterface[];
  interfaceRuleKind: InterfaceActionRuleKind;
  links: LinkType[];
  linkRuleKind: LinkActionRuleKind;
  objectRuleKind: ObjectActionRuleKind;
  objectTypes: ObjectType[];
  request: OntologyActionTypeCreateRequest;
  autoUpgrade: boolean;
  batchExecution: boolean;
  selectedFunction: ActionTypeFunctionOption | null;
  selectedFunctionId: string;
  selectedLinkTypeId: string;
  selectedInterfaceId: string;
  selectedInterfaceLinkConstraintId: string;
  selectedInterfacePropertyIds: string[];
  selectedObjectTypeId: string;
  selectedPropertyIds: string[];
  onAutoUpgradeChange: (value: boolean) => void;
  onBatchExecutionChange: (value: boolean) => void;
  onFunctionChange: (functionId: string) => void;
  onLinkRuleKindChange: (kind: LinkActionRuleKind) => void;
  onLinkTypeChange: (linkTypeId: string) => void;
  onInterfaceRuleKindChange: (kind: InterfaceActionRuleKind) => void;
  onInterfaceChange: (interfaceId: string) => void;
  onInterfaceLinkConstraintChange: (constraintId: string) => void;
  onInterfacePropertyIdsChange: (propertyIds: string[]) => void;
  onObjectRuleKindChange: (kind: ObjectActionRuleKind) => void;
  onObjectTypeChange: (objectTypeId: string) => void;
  onSelectedPropertyIdsChange: (propertyIds: string[]) => void;
  onTabChange: (tab: ActionTypeWizardTab) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="action-type-wizard-step-content">
      <div className="object-wizard-step-title">
        <small>{i18n.t("objectWizard.stepLabel", { count: 1 })}</small>
        <h3>{i18n.t("actionTypeWizard.actionTypeHeading")}</h3>
      </div>
      <p className="action-type-wizard-description">{i18n.t("actionTypeWizard.actionTypeDescription")}</p>
      <div className="action-type-wizard-tabs" role="tablist">
        {actionTypeWizardTabs.map((tab) => (
          <Button
            aria-selected={activeTab === tab}
            className={activeTab === tab ? "active" : undefined}
            key={tab}
            minimal
            onClick={() => onTabChange(tab)}
            role="tab"
          >
            {i18n.t(actionTypeWizardTabLabels[tab])}
          </Button>
        ))}
      </div>
      {activeTab === "object" ? (
        <ObjectActionTypeFields
          kind={objectRuleKind}
          objectTypes={objectTypes}
          selectedObjectTypeId={selectedObjectTypeId}
          selectedPropertyIds={selectedPropertyIds}
          onKindChange={onObjectRuleKindChange}
          onObjectTypeChange={onObjectTypeChange}
          onSelectedPropertyIdsChange={onSelectedPropertyIdsChange}
        />
      ) : activeTab === "link" ? (
        <LinkActionTypeFields
          kind={linkRuleKind}
          links={links}
          selectedLinkTypeId={selectedLinkTypeId}
          onKindChange={onLinkRuleKindChange}
          onLinkTypeChange={onLinkTypeChange}
        />
      ) : activeTab === "function" ? (
        <FunctionActionTypeFields
          error={functionError}
          functions={functionOptions}
          loading={functionLoading}
          request={request}
          autoUpgrade={autoUpgrade}
          batchExecution={batchExecution}
          selectedFunction={selectedFunction}
          selectedFunctionId={selectedFunctionId}
          onAutoUpgradeChange={onAutoUpgradeChange}
          onBatchExecutionChange={onBatchExecutionChange}
          onFunctionChange={onFunctionChange}
        />
      ) : activeTab === "interface" ? (
        <InterfaceActionTypeFields
          interfaces={interfaces}
          kind={interfaceRuleKind}
          selectedInterfaceId={selectedInterfaceId}
          selectedLinkConstraintId={selectedInterfaceLinkConstraintId}
          selectedPropertyIds={selectedInterfacePropertyIds}
          onInterfaceChange={onInterfaceChange}
          onLinkConstraintChange={onInterfaceLinkConstraintChange}
          onKindChange={onInterfaceRuleKindChange}
          onPropertyIdsChange={onInterfacePropertyIdsChange}
        />
      ) : (
        <div className="action-type-wizard-empty-source">
          <Icon icon="cube" />
          <span>{i18n.t("actionTypeWizard.sourceNotSelected", { source: i18n.t(actionTypeWizardTabLabels[activeTab]) })}</span>
        </div>
      )}
    </div>
  );
}

function InterfaceActionTypeFields({
  interfaces,
  kind,
  selectedInterfaceId,
  selectedLinkConstraintId,
  selectedPropertyIds,
  onInterfaceChange,
  onLinkConstraintChange,
  onKindChange,
  onPropertyIdsChange
}: {
  interfaces: OntologyInterface[];
  kind: InterfaceActionRuleKind;
  selectedInterfaceId: string;
  selectedLinkConstraintId: string;
  selectedPropertyIds: string[];
  onInterfaceChange: (interfaceId: string) => void;
  onLinkConstraintChange: (constraintId: string) => void;
  onKindChange: (kind: InterfaceActionRuleKind) => void;
  onPropertyIdsChange: (propertyIds: string[]) => void;
}) {
  const i18n = useI18n();
  const ontologyInterface = interfaces.find((candidate) => candidate.id === selectedInterfaceId);
  const contract = ontologyInterface ? ontologyInterfaceContract(ontologyInterface, interfaces) : undefined;
  return (
    <div className="action-type-wizard-object-fields">
      <label>
        <span>{i18n.t("actionTypeWizard.objectOperation")}</span>
        <HTMLSelect aria-label={i18n.t("actionTypeWizard.objectOperation")} fill value={kind} onChange={(event) => onKindChange(event.currentTarget.value as InterfaceActionRuleKind)}>
          <option value="create_interface">{i18n.t("actionTypeWizard.interfaceOperationCreate")}</option>
          <option value="update_interface">{i18n.t("actionTypeWizard.interfaceOperationUpdate")}</option>
          <option value="delete_interface">{i18n.t("actionTypeWizard.interfaceOperationDelete")}</option>
          <option value="create_interface_link">{i18n.t("actionTypeWizard.interfaceOperationCreateLink")}</option>
          <option value="delete_interface_link">{i18n.t("actionTypeWizard.interfaceOperationDeleteLink")}</option>
        </HTMLSelect>
      </label>
      <label>
        <span>{i18n.t("actionTypeWizard.interfaceLabel")}</span>
        <HTMLSelect aria-label={i18n.t("actionTypeWizard.interfaceLabel")} fill value={selectedInterfaceId} onChange={(event) => onInterfaceChange(event.currentTarget.value)}>
          <option value="">{i18n.t("actionTypeWizard.selectInterface")}</option>
          {interfaces.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.id}</option>)}
        </HTMLSelect>
      </label>
      {ontologyInterface ? (
        <Callout icon="diagram-tree">
          {i18n.t("actionTypeWizard.interfaceImplementations", { count: ontologyInterface.implementedBy.length })}
        </Callout>
      ) : null}
      {ontologyInterface && (kind === "create_interface_link" || kind === "delete_interface_link") ? (
        <label>
          <span>{i18n.t("actionTypeWizard.interfaceLinkConstraint")}</span>
          <HTMLSelect aria-label={i18n.t("actionTypeWizard.interfaceLinkConstraint")} fill value={selectedLinkConstraintId} onChange={(event) => onLinkConstraintChange(event.currentTarget.value)}>
            <option value="">{i18n.t("actionTypeWizard.selectInterfaceLinkConstraint")}</option>
            {(contract?.linkTypeConstraints ?? []).map((constraint) => (
              <option key={constraint.id} value={constraint.id}>
                {constraint.id} → {constraint.targetId}
              </option>
            ))}
          </HTMLSelect>
        </label>
      ) : null}
      {ontologyInterface && !["delete_interface", "create_interface_link", "delete_interface_link"].includes(kind) ? (
        <fieldset className="action-type-wizard-object-properties">
          <legend>{i18n.t("actionTypeWizard.objectProperties")}</legend>
          <p>{i18n.t("actionTypeWizard.interfacePropertiesDescription")}</p>
          {(contract?.propertyIds ?? []).map((propertyId) => (
            <Checkbox
              checked={selectedPropertyIds.includes(propertyId)}
              key={propertyId}
              label={propertyId}
              onChange={(event) => onPropertyIdsChange(event.currentTarget.checked
                ? [...selectedPropertyIds, propertyId]
                : selectedPropertyIds.filter((candidate) => candidate !== propertyId)
              )}
            />
          ))}
        </fieldset>
      ) : null}
      {!interfaces.length ? (
        <div className="action-type-wizard-load-state">
          <Icon icon="warning-sign" />
          <span>{i18n.t("actionTypeWizard.interfacesEmpty")}</span>
        </div>
      ) : null}
    </div>
  );
}

function LinkActionTypeFields({
  kind,
  links,
  selectedLinkTypeId,
  onKindChange,
  onLinkTypeChange
}: {
  kind: LinkActionRuleKind;
  links: LinkType[];
  selectedLinkTypeId: string;
  onKindChange: (kind: LinkActionRuleKind) => void;
  onLinkTypeChange: (linkTypeId: string) => void;
}) {
  const i18n = useI18n();
  const selectedLink = links.find((link) => link.id === selectedLinkTypeId);
  return (
    <div className="action-type-wizard-object-fields">
      <label>
        <span>{i18n.t("actionTypeWizard.objectOperation")}</span>
        <HTMLSelect fill value={kind} onChange={(event) => onKindChange(event.currentTarget.value as LinkActionRuleKind)}>
          <option value="create_link">{i18n.t("actionTypeWizard.linkOperationCreate")}</option>
          <option value="delete_link">{i18n.t("actionTypeWizard.linkOperationDelete")}</option>
        </HTMLSelect>
      </label>
      <label>
        <span>{i18n.t("actionTypeWizard.linkTypeLabel")}</span>
        <HTMLSelect fill value={selectedLinkTypeId} onChange={(event) => onLinkTypeChange(event.currentTarget.value)}>
          <option value="">{i18n.t("actionTypeWizard.selectLinkType")}</option>
          {links.map((link) => (
            <option key={link.id} value={link.id}>{typeof link.label === "string" ? link.label : link.id}</option>
          ))}
        </HTMLSelect>
      </label>
      {selectedLink ? (
        <Callout icon="link">
          {i18n.t("actionTypeWizard.linkEndpoints", { source: selectedLink.from, target: selectedLink.to })}
        </Callout>
      ) : null}
      {!links.length ? (
        <div className="action-type-wizard-load-state">
          <Icon icon="warning-sign" />
          <span>{i18n.t("actionTypeWizard.linkTypesEmpty")}</span>
        </div>
      ) : null}
    </div>
  );
}

function ObjectActionTypeFields({
  kind,
  objectTypes,
  selectedObjectTypeId,
  selectedPropertyIds,
  onKindChange,
  onObjectTypeChange,
  onSelectedPropertyIdsChange
}: {
  kind: ObjectActionRuleKind;
  objectTypes: ObjectType[];
  selectedObjectTypeId: string;
  selectedPropertyIds: string[];
  onKindChange: (kind: ObjectActionRuleKind) => void;
  onObjectTypeChange: (objectTypeId: string) => void;
  onSelectedPropertyIdsChange: (propertyIds: string[]) => void;
}) {
  const i18n = useI18n();
  const objectType = objectTypes.find((candidate) => candidate.id === selectedObjectTypeId) ?? null;
  const toggleProperty = (propertyId: string, checked: boolean) => {
    onSelectedPropertyIdsChange(checked
      ? [...selectedPropertyIds, propertyId]
      : selectedPropertyIds.filter((candidate) => candidate !== propertyId)
    );
  };
  return (
    <div className="action-type-wizard-object-fields">
      <label>
        <span>{i18n.t("actionTypeWizard.objectOperation")}</span>
        <HTMLSelect
          fill
          value={kind}
          onChange={(event) => onKindChange(event.currentTarget.value as ObjectActionRuleKind)}
        >
          <option value="create">{i18n.t("actionTypeWizard.objectOperationCreate")}</option>
          <option value="update">{i18n.t("actionTypeWizard.objectOperationUpdate")}</option>
          <option value="delete">{i18n.t("actionTypeWizard.objectOperationDelete")}</option>
        </HTMLSelect>
      </label>
      <label>
        <span>{i18n.t("actionTypeWizard.objectTypeLabel")}</span>
        <HTMLSelect
          fill
          value={selectedObjectTypeId}
          onChange={(event) => onObjectTypeChange(event.currentTarget.value)}
        >
          <option value="">{i18n.t("actionTypeWizard.selectObjectType")}</option>
          {objectTypes.map((candidate) => (
            <option key={candidate.id} value={candidate.id}>
              {objectTypeDisplayName(candidate, i18n)}
            </option>
          ))}
        </HTMLSelect>
      </label>
      {objectType && kind !== "delete" ? (
        <fieldset className="action-type-wizard-object-properties">
          <legend>{i18n.t("actionTypeWizard.objectProperties")}</legend>
          <p>{i18n.t("actionTypeWizard.objectPropertiesDescription")}</p>
          {objectType.properties.map((property) => (
            <Checkbox
              checked={selectedPropertyIds.includes(property.id)}
              key={property.id}
              label={`${propertyDisplayName(property, i18n)} (${property.id})`}
              onChange={(event) => toggleProperty(property.id, event.currentTarget.checked)}
            />
          ))}
        </fieldset>
      ) : null}
      {!objectTypes.length ? (
        <div className="action-type-wizard-load-state">
          <Icon icon="warning-sign" />
          <span>{i18n.t("actionTypeWizard.objectTypesEmpty")}</span>
        </div>
      ) : null}
    </div>
  );
}

function FunctionActionTypeFields({
  error,
  functions,
  loading,
  request,
  autoUpgrade,
  batchExecution,
  selectedFunction,
  selectedFunctionId,
  onAutoUpgradeChange,
  onBatchExecutionChange,
  onFunctionChange
}: {
  error: string | null;
  functions: ActionTypeFunctionOption[];
  loading: boolean;
  request: OntologyActionTypeCreateRequest;
  autoUpgrade: boolean;
  batchExecution: boolean;
  selectedFunction: ActionTypeFunctionOption | null;
  selectedFunctionId: string;
  onAutoUpgradeChange: (value: boolean) => void;
  onBatchExecutionChange: (value: boolean) => void;
  onFunctionChange: (functionId: string) => void;
}) {
  const i18n = useI18n();
  const selectedVersion = selectedFunction?.version ?? request.publishedFunction?.version ?? "";
  const autoUpgradeAvailable = Boolean(selectedVersion);
  const inputRows = selectedFunction?.inputs ?? request.publishedFunction?.inputs ?? [];
  const batchInput = actionTypeBatchInput(selectedFunction);
  return (
    <div className="action-type-wizard-function-fields">
      <label>
        <span>{i18n.t("actionTypeWizard.functionLabel")}</span>
        <HTMLSelect fill value={selectedFunctionId} onChange={(event) => onFunctionChange(event.currentTarget.value)}>
          <option value="">{i18n.t("actionTypeWizard.selectFunction")}</option>
          {functions.map((option) => (
            <option key={option.functionId} value={option.functionId}>{option.title}</option>
          ))}
        </HTMLSelect>
      </label>
      <label>
        <span>{i18n.t("actionTypeWizard.versionLabel")}</span>
        <HTMLSelect disabled={!selectedFunction} fill value={selectedVersion} onChange={() => undefined}>
          <option value="">{i18n.t("actionTypeWizard.selectVersion")}</option>
          {selectedVersion ? (
            <option value={selectedVersion}>{selectedVersion}</option>
          ) : null}
        </HTMLSelect>
      </label>
      <Checkbox
        checked={autoUpgrade && autoUpgradeAvailable}
        className="action-type-wizard-auto-upgrade"
        disabled={!autoUpgradeAvailable}
        label={i18n.t("actionTypeWizard.autoUpgrade")}
        onChange={(event) => onAutoUpgradeChange(event.currentTarget.checked)}
      />
      <Checkbox
        checked={batchExecution && Boolean(batchInput)}
        className="action-type-wizard-auto-upgrade"
        disabled={!batchInput}
        label={i18n.t("actionTypeWizard.batchExecution")}
        onChange={(event) => onBatchExecutionChange(event.currentTarget.checked)}
      />
      <Callout icon={batchInput ? "multi-select" : "info-sign"}>
        {i18n.t(batchInput
          ? "actionTypeWizard.batchExecutionAvailable"
          : "actionTypeWizard.batchExecutionUnavailable")}
      </Callout>
      {selectedFunction ? (
        <div className="action-type-wizard-function-note">
          <Icon icon="function" />
          <span>
            <strong>{selectedFunction.title}</strong>
            <small>{i18n.t("actionTypeWizard.functionMeta", {
              functionId: selectedFunction.functionId,
              version: selectedFunction.version
            })}</small>
          </span>
        </div>
      ) : (
        <div className="action-type-wizard-load-state">
          <Icon icon={loading ? "refresh" : "info-sign"} />
          <span>{loading ? i18n.t("actionTypeWizard.functionLoading") : error ?? i18n.t("actionTypeWizard.functionEmpty")}</span>
        </div>
      )}
      {(batchExecution && batchInput?.structFields?.length) ? (
        <div className="action-type-wizard-input-map">
          <strong>{i18n.t("actionTypeWizard.batchItemFields")}</strong>
          {batchInput.structFields.map((field) => (
            <div className="action-type-wizard-input-row" key={field.id}>
              <code>{field.id}</code>
              <Icon icon="arrow-right" />
              <HTMLSelect value={field.id} onChange={() => undefined}>
                <option value={field.id}>{field.name}</option>
              </HTMLSelect>
            </div>
          ))}
        </div>
      ) : inputRows.length ? (
        <div className="action-type-wizard-input-map">
          <strong>{i18n.t("actionTypeWizard.requiredInputs")}</strong>
          {inputRows.map((input) => (
            <div className="action-type-wizard-input-row" key={input.id}>
              <code>{input.id}</code>
              <Icon icon="arrow-right" />
              <HTMLSelect value={input.id} onChange={() => undefined}>
                <option value={input.id}>{input.label}</option>
              </HTMLSelect>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function interfacePropertyTypes(
  ontologyInterface: OntologyInterface | null,
  objectTypes: ObjectType[]
): Record<string, string> {
  if (!ontologyInterface) return {};
  const propertyIds = ontologyInterface.propertyRequirements?.map((property) => property.propertyId)
    ?? ontologyInterface.propertyIds;
  return Object.fromEntries(propertyIds.map((propertyId) => {
    const property = objectTypes
      .filter((objectType) => ontologyInterface.implementedBy.includes(objectType.id))
      .flatMap((objectType) => objectType.properties)
      .find((candidate) => candidate.id === propertyId);
    return [propertyId, property?.type ?? "string"];
  }));
}

function MetadataStep({
  actionName,
  description,
  onActionNameChange,
  onDescriptionChange
}: {
  actionName: string;
  description: string;
  onActionNameChange: (name: string) => void;
  onDescriptionChange: (description: string) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="action-type-wizard-step-content">
      <div className="object-wizard-step-title">
        <small>{i18n.t("objectWizard.stepLabel", { count: 2 })}</small>
        <h3>{i18n.t("actionTypeWizard.metadataHeading")}</h3>
      </div>
      <p className="action-type-wizard-description">{i18n.t("actionTypeWizard.metadataDescription")}</p>
      <div className="object-wizard-metadata action-type-wizard-metadata-form">
        <div className="object-wizard-icon-field">
          <span>{i18n.t("actionTypeWizard.iconLabel")}</span>
          <span aria-label={i18n.t("actionTypeWizard.iconLabel")} className="object-wizard-icon-button" role="img">
            <Icon icon="clean" />
          </span>
        </div>
        <label className="object-wizard-field object-wizard-field--name">
          <span>{i18n.t("actionTypeWizard.nameLabel")}</span>
          <span className="object-wizard-clearable action-type-wizard-name-control">
            <input value={actionName} onChange={(event) => onActionNameChange(event.currentTarget.value)} />
            {actionName ? (
              <Button aria-label={i18n.t("common.clearSearch")} icon="cross" minimal onClick={() => onActionNameChange("")} />
            ) : null}
          </span>
        </label>
        <label className="object-wizard-field object-wizard-field--api-name">
          <span>{i18n.t("actionTypeWizard.descriptionLabel")}</span>
          <input
            placeholder={i18n.t("actionTypeWizard.descriptionPlaceholder")}
            value={description}
            onChange={(event) => onDescriptionChange(event.currentTarget.value)}
          />
        </label>
      </div>
    </div>
  );
}

function SubmissionCriteriaStep({
  request,
  selectedFunction,
  submittingActionsOpen,
  submissionScope,
  submitError,
  submitterMode,
  onSubmittingActionsOpenChange,
  onSubmissionScopeChange,
  onSubmitterModeChange
}: {
  request: OntologyActionTypeCreateRequest;
  selectedFunction: ActionTypeFunctionOption | null;
  submittingActionsOpen: boolean;
  submissionScope: ActionTypeSubmissionScope;
  submitError: string | null;
  submitterMode: ActionTypeSubmitterMode;
  onSubmittingActionsOpenChange: (open: boolean) => void;
  onSubmissionScopeChange: (scope: ActionTypeSubmissionScope) => void;
  onSubmitterModeChange: (mode: ActionTypeSubmitterMode) => void;
}) {
  const i18n = useI18n();
  const scopeOptions: Array<{ icon: string; labelKey: MessageKey; scope: ActionTypeSubmissionScope }> = [
    { icon: "office", labelKey: "actionTypeWizard.submitterScopeOrganization", scope: "organization" },
    { icon: "people", labelKey: "actionTypeWizard.submitterScopeGroup", scope: "group" },
    { icon: "user", labelKey: "actionTypeWizard.submitterScopeUser", scope: "user" }
  ];
  return (
    <div className="action-type-wizard-step-content">
      <div className="object-wizard-step-title">
        <small>{i18n.t("objectWizard.stepLabel", { count: 3 })}</small>
        <h3>{i18n.t("actionTypeWizard.submissionHeading")}</h3>
      </div>
      <p className="action-type-wizard-description">{i18n.t("actionTypeWizard.submissionDescription")}</p>
      <div className="action-type-wizard-criteria">
        {scopeOptions.map((option) => (
          <button
            className={submissionScope === option.scope ? "is-selected" : undefined}
            key={option.scope}
            type="button"
            onClick={() => onSubmissionScopeChange(option.scope)}
          >
            <Icon icon={option.icon as never} />
            <span>{i18n.t(option.labelKey)}</span>
          </button>
        ))}
      </div>
      <div className="action-type-wizard-submitter-row">
        <span>{i18n.t(submitterScopeDescriptionKey(submissionScope))}</span>
        <select value={submitterMode} onChange={(event) => onSubmitterModeChange(event.currentTarget.value as ActionTypeSubmitterMode)}>
          <option value="everyone_in_scope">{i18n.t("actionTypeWizard.submitterModeEveryone")}</option>
          <option value="specific_submitters">{i18n.t("actionTypeWizard.submitterModeSpecific")}</option>
          <option value="object_collaborators">{i18n.t("actionTypeWizard.submitterModeCollaborators")}</option>
        </select>
      </div>
      <button
        className={`action-type-wizard-submitting-actions${submittingActionsOpen ? " is-open" : ""}`}
        type="button"
        onClick={() => onSubmittingActionsOpenChange(!submittingActionsOpen)}
      >
        <span>
          <Icon icon="info-sign" />
          {i18n.t("actionTypeWizard.submittingActions")}
        </span>
        <Icon icon={submittingActionsOpen ? "chevron-up" : "chevron-down"} />
      </button>
      {submittingActionsOpen ? (
        <div className="action-type-wizard-submitting-detail">
          <Tag minimal icon="tick-circle">{selectedFunction || request.publishedFunction ? i18n.t("actionTypeWizard.functionBound") : i18n.t("actionTypeWizard.functionPending")}</Tag>
          <Tag minimal icon="shield">{i18n.t("actionTypeWizard.submissionApprovalRequired")}</Tag>
        </div>
      ) : null}
      <div className="action-type-wizard-criteria-summary">
        <Tag minimal icon="shield">{i18n.t(`actionTypeWizard.submitterScope.${submissionScope}` as MessageKey)}</Tag>
        <Tag minimal icon="tick-circle">{i18n.t(`actionTypeWizard.submitterMode.${submitterMode}` as MessageKey)}</Tag>
      </div>
      {submitError ? (
        <div className="action-type-wizard-submit-error">
          <Icon icon="error" />
          <span>{submitError}</span>
        </div>
      ) : null}
    </div>
  );
}

function submitterScopeDescriptionKey(scope: ActionTypeSubmissionScope): MessageKey {
  if (scope === "group") return "actionTypeWizard.submitterScopeGroupDescription";
  if (scope === "user") return "actionTypeWizard.submitterScopeUserDescription";
  return "actionTypeWizard.submitterScopeOrganizationDescription";
}
