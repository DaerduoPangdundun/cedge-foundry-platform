import { Button, Callout, Classes, Dialog, FormGroup, HTMLTable, Icon, InputGroup, Popover, Tag, TextArea } from "@blueprintjs/core";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { PlatformApplicationSummary, PlatformApplicationsResponse } from "#shared/applications";
import { businessCapabilitiesForActionType } from "../../../shared/business-capabilities";
import { BusinessCapabilityList } from "../../../components/BusinessCapabilityList";
import { EmptyState, MiniStat, SecurityControl } from "../../../components/common";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import { useI18n } from "../../../i18n/context";
import type { MessageKey } from "../../../i18n";
import { actionOntologyObjectTypes } from "../../../shared/ontology-relations";
import type {
  ActionDetailTab,
  ActionParameter,
  ActionType,
  LinkType,
  LogicFunctionDefinition,
  ObjectType,
  OntologyInterface,
  PlatformRuntimeResponse,
  Selection,
  ValueType
} from "../../../shared/types";
import { boolText, count, statusIntent } from "../../../shared/utils";
import {
  actionDryRunSupported,
  actionName,
  actionRequiredContext,
  actionToolboxes,
  actionTypeSourcePresentation,
  actionTypeDependentApplications,
  actionWriteCapable
} from "../../../shared/action-type-model";
import { PipelineNode } from "../object-detail/ObjectDetailPrimitives";
import { ProjectOntologyResourceAccessManager } from "../../files/project/ProjectOntologyResourceAccessManager";
import { OntologyResourceIconDialog } from "../resource-icon/OntologyResourceIconDialog";
import type { ActionPreflightTarget } from "./actionPreflightClient";
import { ActionTypePreflightCard } from "./ActionTypePreflightCard";
import { ActionTypeFormsTab } from "./ActionTypeFormsTab";
import { ActionTypeRulesTab } from "./ActionTypeRulesTab";
import { ActionTypeSubmissionCriteriaEditor } from "./ActionTypeSubmissionCriteriaEditor";
import { ActionTypeSideEffectsTab } from "./ActionTypeSideEffectsTab";
import { ActionTypeActionLog, ActionTypeExecutionMetrics } from "./ActionTypeActivity";
import { ActionTypeExecutionBindingCard } from "./ActionTypeExecutionBindingCard";
import { ActionTypeMonitoringPanel } from "./ActionTypeMonitoringPanel";
import { actionTypeLifecycle, actionTypeReleaseStatus } from "./ActionTypeLifecycleModel";
import { ActionTypeAuthorizationEditor } from "./ActionTypeAuthorizationEditor";
import { ActionTypeBranchingEditor } from "./ActionTypeBranchingEditor";
import {ActionTypeAgentConfigurationEditor} from "./ActionTypeAgentConfigurationEditor";
import { ActionTypeTestRunDialog } from "./ActionTypeTestRunDialog";
import { ActionTypeDeleteDialog } from "./ActionTypeDeleteDialog";
import { actionTypeDetailCapabilities } from "./ActionTypeDetailCapabilities";
import "./ActionTypeActionsMenu.css";
import {
  actionTypeOverviewRevisionPayload,
  actionTypeVisualRevisionPayload,
  governedExternalTaskRevisionPayload
} from "./ActionTypeRevisionModel";
import "../object-detail/ObjectTypeDetail.css";
import "./ActionTypeDetail.css";

export function ActionTypeDetail({
  actionType,
  activeTab,
  branchId,
  applicationRegistry,
  canEdit = false,
  canManageDefinitionAccess = false,
  functions,
  interfaces,
  linkTypes,
  objectTypes,
  valueTypes,
  projectId,
  preflightTarget,
  runtime,
  onCreateActionTypeDraft,
  onOpenReviewDraft,
  onRefresh,
  onTabChange,
  onSelect
}: {
  actionType: ActionType;
  activeTab: ActionDetailTab;
  branchId: string;
  applicationRegistry: PlatformApplicationsResponse | null;
  canEdit?: boolean;
  canManageDefinitionAccess?: boolean;
  functions: LogicFunctionDefinition[];
  interfaces: OntologyInterface[];
  linkTypes: LinkType[];
  objectTypes: ObjectType[];
  valueTypes: ValueType[];
  projectId: string | null;
  preflightTarget: ActionPreflightTarget | null;
  runtime: PlatformRuntimeResponse | null;
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
  onOpenReviewDraft: (draftId: string) => void;
  onRefresh: () => void | Promise<void>;
  onTabChange: (tab: ActionDetailTab) => void;
  onSelect: (selection: Selection) => void;
}) {
  const i18n = useI18n();
  const displayName = actionName(actionType);
  const parameters: ActionParameter[] = actionType.parameters?.length
    ? actionType.parameters
    : actionRequiredContext(actionType).map((context) => ({ id: context, required: true }));
  const validationRules = actionType.validationRules ?? [];
  const effects = actionType.effects ?? [];
  const toolboxes = actionToolboxes(actionType);
  const requiredContext = actionRequiredContext(actionType);
  const ontologyObjectTypes = actionOntologyObjectTypes(actionType);
  const businessCapabilities = businessCapabilitiesForActionType(runtime, actionType.id);
  const dependentApplications = actionTypeDependentApplications(actionType, applicationRegistry);
  const status = actionType.draftStatus ?? (actionType.localDraft ? "draft" : "ready");
  const source = actionTypeSourcePresentation(actionType);
  const capabilities = actionTypeDetailCapabilities(actionType, canEdit, projectId);
  const actionDescription = actionType.description || i18n.t("detail.noDescription");
  const [governedTaskDialogOpen, setGovernedTaskDialogOpen] = useState(false);
  const [governedTaskId, setGovernedTaskId] = useState(actionType.executor?.governedTaskId ?? "");
  const [governedTaskSaving, setGovernedTaskSaving] = useState(false);
  const [governedTaskError, setGovernedTaskError] = useState<string | null>(null);
  const [iconDialogOpen, setIconDialogOpen] = useState(false);
  const [metadataDialogOpen, setMetadataDialogOpen] = useState(false);
  const [metadataName, setMetadataName] = useState(displayName);
  const [metadataDescription, setMetadataDescription] = useState(actionType.description ?? "");
  const [metadataSaving, setMetadataSaving] = useState(false);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [testRunOpen, setTestRunOpen] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const previousActionTypeId = useRef(actionType.id);

  function openMetadataEditor() {
    setMetadataName(displayName);
    setMetadataDescription(actionType.description ?? "");
    setMetadataError(null);
    setMetadataDialogOpen(true);
  }

  useEffect(() => {
    if (previousActionTypeId.current === actionType.id) return;
    previousActionTypeId.current = actionType.id;
    onTabChange("overview");
  }, [actionType.id]);

  return (
    <section className="object-detail-main action-type-detail-main">
      <header className="object-detail-main__header">
        <div className="object-detail-title">
          <Button
            aria-label={i18n.t("objectWizard.icon")}
            className="object-detail-title__icon action-type-detail-title__icon"
            disabled={!capabilities.canEditDefinition}
            icon={(actionType.icon?.trim() || "flash") as never}
            minimal
            onClick={() => setIconDialogOpen(true)}
            style={{
              "--action-type-icon-color": actionType.iconColor?.trim() || "#6f5fba"
            } as CSSProperties}
          />
          <div>
            <div className="object-detail-title__heading">
              <h2>{displayName}</h2>
            </div>
            <p>{i18n.t("actionTypeDraft.typeLabel")} - {i18n.t(source.labelKey)}</p>
          </div>
        </div>
        <div className="object-detail-main__actions">
          <span className={`object-detail-validation-badge intent-${statusIntent(status).toString().toLowerCase()}`}>
            {i18n.status(status)}
          </span>
          <Button
            className="object-detail-menu-button object-detail-open-button"
            icon="lab-test"
            outlined
            text={i18n.t("actionDetail.testRun.title")}
            onClick={() => setTestRunOpen(true)}
          />
          <Popover
            content={(
              <div className="object-detail-actions-menu action-type-actions-menu" role="menu">
              <Button
                className="object-detail-actions-menu__item"
                disabled={!capabilities.canEditDefinition}
                icon="edit"
                onClick={() => {
                  setActionsMenuOpen(false);
                  openMetadataEditor();
                }}
                role="menuitem"
                text={i18n.t("actionDetail.metadata.edit")}
              />
              <Button
                className="object-detail-actions-menu__item"
                disabled={!capabilities.canEditDefinition}
                icon="style"
                onClick={() => {
                  setActionsMenuOpen(false);
                  setIconDialogOpen(true);
                }}
                role="menuitem"
                text={i18n.t("objectWizard.icon")}
              />
              <Button
                className="object-detail-actions-menu__item"
                disabled={!capabilities.canEditDefinition}
                icon="flows"
                onClick={() => {
                  setActionsMenuOpen(false);
                  setGovernedTaskId(actionType.executor?.governedTaskId ?? "");
                  setGovernedTaskError(null);
                  setGovernedTaskDialogOpen(true);
                }}
                role="menuitem"
                text={i18n.t("actionDetail.governedTask.configure")}
              />
              <Button
                className="object-detail-actions-menu__item"
                icon="history"
                onClick={() => {
                  setActionsMenuOpen(false);
                  onTabChange("history");
                }}
                role="menuitem"
                text={i18n.t("actionTypeDraft.nav.history")}
              />
              <span className="object-detail-actions-menu__divider" />
              <Button
                className="object-detail-actions-menu__item intent-danger"
                disabled={!capabilities.canCreateDeleteProposal}
                icon="trash"
                onClick={() => {
                  setActionsMenuOpen(false);
                  setDeleteDialogOpen(true);
                }}
                role="menuitem"
                text={i18n.t("actionDetail.delete.action")}
                title={capabilities.deleteDisabledReasonKey
                  ? i18n.t(capabilities.deleteDisabledReasonKey)
                  : undefined}
              />
              </div>
            )}
            isOpen={actionsMenuOpen}
            minimal
            onInteraction={setActionsMenuOpen}
            placement="bottom-end"
            popoverClassName="action-type-actions-popover"
            usePortal={false}
          >
            <Button
              active={actionsMenuOpen}
              aria-expanded={actionsMenuOpen}
              aria-haspopup="menu"
              className="object-detail-menu-button"
              outlined
              rightIcon="caret-down"
              text={i18n.t("detail.actionsMenu")}
            />
          </Popover>
        </div>
      </header>

      {activeTab === "overview" ? (
        <ActionOverviewTab
          actionType={actionType}
          actionDescription={actionDescription}
          branchId={branchId}
          canEdit={capabilities.canEditDefinition}
          dependentApplications={dependentApplications}
          displayName={displayName}
          effects={effects}
          i18n={i18n}
          ontologyObjectTypes={ontologyObjectTypes}
          parameters={parameters}
          preflightTarget={preflightTarget}
          requiredContext={requiredContext}
          sourceHelpKey={source.helpKey}
          sourceLabelKey={source.labelKey}
          sourceStatus={source.status}
          status={status}
          toolboxes={toolboxes}
          validationRules={validationRules}
          projectId={projectId}
          onCreateActionTypeDraft={onCreateActionTypeDraft}
          onEditMetadata={capabilities.canEditDefinition ? openMetadataEditor : undefined}
          onSelect={onSelect}
        />
      ) : null}

      {activeTab === "rules" ? (
        <ActionTypeRulesTab
          actionType={actionType}
          canEdit={capabilities.canEditDefinition}
          effects={effects}
          functions={functions}
          interfaces={interfaces}
          linkTypes={linkTypes}
          projectId={projectId}
          validationRules={validationRules}
          onCreateActionTypeDraft={onCreateActionTypeDraft}
        />
      ) : null}

      {activeTab === "parameters" || activeTab === "userInterface" ? (
        <ActionTypeFormsTab
          actionType={actionType}
          canEdit={capabilities.canEditDefinition}
          displayName={displayName}
          interfaces={interfaces}
          objectTypes={objectTypes}
          valueTypes={valueTypes}
          parameters={parameters}
          onCreateActionTypeDraft={onCreateActionTypeDraft}
        />
      ) : null}

      {activeTab === "capabilities" ? (
        <div className="detail-body action-type-capabilities-body">
          {businessCapabilities.length ? (
            <BusinessCapabilityList capabilities={businessCapabilities} validation={runtime?.businessCapabilityValidation} onSelect={onSelect} />
          ) : (
            <EmptyState title={i18n.t("capabilities.noCapabilities")} description={i18n.t("capabilities.noCapabilitiesDescription")} />
          )}
        </div>
      ) : null}

      {activeTab === "security" ? (
        <ActionSecurityTab
          actionType={actionType}
          canEdit={capabilities.canEditDefinition}
          definitionAccess={canManageDefinitionAccess && projectId ? (
            <ProjectOntologyResourceAccessManager
              projectId={projectId}
              resourceId={actionType.id}
              resourceKind="action_type"
              resourceLabel={displayName}
            />
          ) : undefined}
          objectTypes={objectTypes}
          onCreateActionTypeDraft={onCreateActionTypeDraft}
        />
      ) : null}

      {activeTab === "automations" ? (
        <>
          <ActionTypeAgentConfigurationEditor
            actionType={actionType}
            canEdit={capabilities.canEditDefinition}
            key={`${projectId}:${actionType.id}:${actionType.version}:${actionType.draftId ?? ""}`}
            onCreateActionTypeDraft={onCreateActionTypeDraft}
          />
          <ActionTypeSideEffectsTab
            actionType={actionType}
            canEdit={capabilities.canEditDefinition}
            functions={functions}
            projectId={projectId}
            onCreateActionTypeDraft={onCreateActionTypeDraft}
          />
        </>
      ) : null}

      {activeTab === "history" ? (
        <ActionHistoryTab actionType={actionType} />
      ) : null}

      {activeTab === "observability" ? (
        <ActionObservabilityTab
          actionType={actionType}
          canEdit={capabilities.canEditDefinition}
          effects={effects}
          parameters={parameters}
          toolboxes={toolboxes}
          validationRules={validationRules}
          onCreateActionTypeDraft={onCreateActionTypeDraft}
        />
      ) : null}

      <OntologyResourceIconDialog
        defaultIcon="flash"
        defaultIconColor="#6f5fba"
        icon={actionType.icon}
        iconColor={actionType.iconColor}
        isOpen={capabilities.canEditDefinition && iconDialogOpen}
        onClose={() => setIconDialogOpen(false)}
        onSave={(icon, iconColor) =>
          onCreateActionTypeDraft(actionTypeVisualRevisionPayload(actionType, icon, iconColor))}
      />

      <ActionTypeTestRunDialog
        actionType={actionType}
        branchId={branchId}
        projectId={projectId}
        isOpen={testRunOpen}
        onClose={() => setTestRunOpen(false)}
      />

      <ActionTypeDeleteDialog
        actionTypeId={actionType.id}
        displayName={displayName}
        isOpen={capabilities.canCreateDeleteProposal && deleteDialogOpen}
        projectId={projectId}
        onClose={() => setDeleteDialogOpen(false)}
        onCreated={async (draft) => {
          setDeleteDialogOpen(false);
          await onRefresh();
          onSelect({ type: "foundryConfigDraft", id: draft.draftId, payload: draft });
          onOpenReviewDraft(draft.draftId);
        }}
      />

      <LocalizedDialog
        className="action-type-metadata-dialog"
        isOpen={capabilities.canEditDefinition && metadataDialogOpen}
        title={i18n.t("actionDetail.metadata.title")}
        onClose={() => !metadataSaving && setMetadataDialogOpen(false)}
      >
        <div className={Classes.DIALOG_BODY}>
          <Callout icon="git-branch" intent="primary">
            {i18n.t("actionDetail.metadata.help")}
          </Callout>
          <FormGroup
            label={i18n.t("actionDetail.metadata.name")}
            labelFor="action-type-display-name"
          >
            <InputGroup
              id="action-type-display-name"
              autoFocus
              value={metadataName}
              onChange={(event) => setMetadataName(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup
            label={i18n.t("detail.description")}
            labelFor="action-type-description"
          >
            <TextArea
              id="action-type-description"
              fill
              rows={4}
              value={metadataDescription}
              onChange={(event) => setMetadataDescription(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup
            label={i18n.t("detail.apiName")}
            labelFor="action-type-api-name"
            helperText={i18n.t("actionDetail.metadata.apiNameHelp")}
          >
            <InputGroup id="action-type-api-name" disabled value={actionType.id} />
          </FormGroup>
          {metadataError ? <Callout intent="danger">{metadataError}</Callout> : null}
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button
              disabled={metadataSaving}
              text={i18n.t("common.cancel")}
              onClick={() => setMetadataDialogOpen(false)}
            />
            <Button
              intent="primary"
              loading={metadataSaving}
              disabled={!metadataName.trim()}
              text={i18n.t("actionDetail.metadata.createDraft")}
              onClick={async () => {
                setMetadataSaving(true);
                setMetadataError(null);
                try {
                  await onCreateActionTypeDraft(
                    actionTypeOverviewRevisionPayload(actionType, metadataName, metadataDescription)
                  );
                  setMetadataDialogOpen(false);
                } catch (error) {
                  setMetadataError(
                    error instanceof Error ? error.message : i18n.t("actionDetail.metadata.failed")
                  );
                } finally {
                  setMetadataSaving(false);
                }
              }}
            />
          </div>
        </div>
      </LocalizedDialog>

      <LocalizedDialog
        isOpen={capabilities.canEditDefinition && governedTaskDialogOpen}
        title={i18n.t("actionDetail.governedTask.title")}
        onClose={() => !governedTaskSaving && setGovernedTaskDialogOpen(false)}
      >
        <div className={Classes.DIALOG_BODY}>
          <Callout intent="primary">{i18n.t("actionDetail.governedTask.help")}</Callout>
          <FormGroup
            label={i18n.t("actionDetail.governedTask.taskId")}
            labelFor="governed-task-id"
            helperText={i18n.t("actionDetail.governedTask.taskIdHelp")}
          >
            <InputGroup
              id="governed-task-id"
              autoFocus
              value={governedTaskId}
              onChange={(event) => setGovernedTaskId(event.currentTarget.value)}
              placeholder="platform.example.task"
            />
          </FormGroup>
          {governedTaskError ? <Callout intent="danger">{governedTaskError}</Callout> : null}
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button disabled={governedTaskSaving} text={i18n.t("common.cancel")} onClick={() => setGovernedTaskDialogOpen(false)} />
            <Button
              intent="primary"
              loading={governedTaskSaving}
              disabled={!governedTaskId.trim()}
              text={i18n.t("actionDetail.governedTask.createDraft")}
              onClick={async () => {
                setGovernedTaskSaving(true);
                setGovernedTaskError(null);
                try {
                  await onCreateActionTypeDraft(governedExternalTaskRevisionPayload(actionType, governedTaskId));
                  setGovernedTaskDialogOpen(false);
                } catch (error) {
                  setGovernedTaskError(error instanceof Error ? error.message : i18n.t("actionDetail.governedTask.failed"));
                } finally {
                  setGovernedTaskSaving(false);
                }
              }}
            />
          </div>
        </div>
      </LocalizedDialog>
    </section>
  );
}

function ActionOverviewTab({
  actionType,
  actionDescription,
  branchId,
  canEdit,
  dependentApplications,
  displayName,
  effects,
  i18n,
  ontologyObjectTypes,
  parameters,
  preflightTarget,
  requiredContext,
  sourceHelpKey,
  sourceLabelKey,
  sourceStatus,
  status,
  toolboxes,
  validationRules,
  projectId,
  onCreateActionTypeDraft,
  onEditMetadata,
  onSelect
}: {
  actionType: ActionType;
  actionDescription: string;
  branchId?: string;
  canEdit: boolean;
  dependentApplications: PlatformApplicationSummary[];
  displayName: string;
  effects: NonNullable<ActionType["effects"]>;
  i18n: ReturnType<typeof useI18n>;
  ontologyObjectTypes: string[];
  parameters: ActionParameter[];
  preflightTarget: ActionPreflightTarget | null;
  requiredContext: string[];
  sourceHelpKey: MessageKey;
  sourceLabelKey: MessageKey;
  sourceStatus: string;
  status: string;
  toolboxes: string[];
  validationRules: NonNullable<ActionType["validationRules"]>;
  projectId: string | null;
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
  onEditMetadata?: () => void;
  onSelect: (selection: Selection) => void;
}) {
  const inputParameters: ActionParameter[] = parameters.length
    ? parameters
    : requiredContext.map((context) => ({ id: context, required: true }));
  const [flowZoom, setFlowZoom] = useState(1);

  return (
    <div className="object-resource-overview action-type-resource-overview">
      <div className="object-resource-summary action-type-summary">
        <dl className="object-resource-meta">
          <div>
            <dt>{i18n.t("detail.description")}</dt>
            <dd className={actionType.description ? undefined : "placeholder"}>{actionDescription}</dd>
          </div>
          <div>
            <dt>{i18n.t("actionTypeDraft.toolDescription")}</dt>
            <dd className={toolboxes.length ? undefined : "placeholder"}>{toolboxes[0] ?? i18n.t("actionTypeDraft.noToolDescription")}</dd>
          </div>
          <div>
            <dt>{i18n.t("detail.contributors")}</dt>
            <dd>{i18n.t("detail.defaultContributor")}</dd>
          </div>
          <div>
            <dt>{i18n.t("detail.ontology")}</dt>
            <dd>{actionType.resourceName ?? actionType.projectBinding?.resourceName ?? i18n.t("detail.defaultOntology")}</dd>
          </div>
          <div>
            <dt>{i18n.t("detail.apiName")}</dt>
            <dd>{actionType.id}</dd>
          </div>
          <div>
            <dt>{i18n.t("actionDetail.source")}</dt>
            <dd className="action-type-source-detail">
              <Tag minimal intent={statusIntent(sourceStatus)}>{i18n.t(sourceLabelKey)}</Tag>
              <span>{i18n.t(sourceHelpKey)}</span>
            </dd>
          </div>
        </dl>
        <aside className="object-resource-status">
          <header className="object-resource-status__header">
            <span>
              <Icon icon="pulse" />
              <strong>{i18n.t("table.status")}</strong>
            </span>
            {onEditMetadata ? <Button
              small
              minimal
              icon="edit"
              aria-label={i18n.t("actionDetail.metadata.edit")}
              onClick={onEditMetadata}
            /> : null}
          </header>
          <dl>
            <div>
              <dt>{i18n.t("table.status")}</dt>
              <dd><Tag minimal intent={statusIntent(status)} rightIcon="caret-down">{i18n.status(status)}</Tag></dd>
            </div>
            <div>
              <dt>{i18n.t("actionDetail.source")}</dt>
              <dd><Tag minimal intent={statusIntent(sourceStatus)}>{i18n.t(sourceLabelKey)}</Tag></dd>
            </div>
            <div>
              <dt>{i18n.t("actionDetail.execution")}</dt>
              <dd><Tag minimal>{i18n.status(actionType.executionMode ?? "unknown")}</Tag></dd>
            </div>
            <div>
              <dt>{i18n.t("table.risk")}</dt>
              <dd><Tag minimal intent={statusIntent(actionType.riskLevel)}>{i18n.status(actionType.riskLevel ?? "unknown")}</Tag></dd>
            </div>
          </dl>
          <dl>
            <div>
              <dt>{i18n.t("actionTypeDraft.rid")}</dt>
              <dd>{actionType.draftId ?? actionType.id}</dd>
            </div>
            <div>
              <dt>{i18n.t("common.version", { value: "" }).trim()}</dt>
              <dd>{actionType.version ?? i18n.t("common.notAvailable")}</dd>
            </div>
          </dl>
        </aside>
      </div>

      <div className="object-scan-strip">
        <MiniStat label={i18n.t("actionDetail.parameters")} value={i18n.number(parameters.length)} />
        <MiniStat label={i18n.t("actionDetail.guardrailCount")} value={i18n.number(validationRules.length + (actionType.guardrails?.length ?? 0))} />
        <MiniStat label={i18n.t("actionDetail.boundToolboxes")} value={i18n.number(toolboxes.length)} />
        <MiniStat label={i18n.t("actionDetail.requiredContext")} value={i18n.number(requiredContext.length)} />
      </div>

      <section className="object-resource-card action-type-flow-card">
        <header>
          <h4>{i18n.t("actionTypeDraft.nav.overview")}</h4>
          <Tag minimal>{i18n.t("actionTypeDraft.typeLabel")}</Tag>
        </header>
        <div className="action-type-flow-canvas" data-zoom={flowZoom.toFixed(1)}>
          <div className="ontology-pipeline-zoom-tools">
            <Button
              disabled={flowZoom >= 1.4}
              small
              minimal
              icon="zoom-in"
              aria-label={i18n.t("detail.zoomIn")}
              onClick={() => setFlowZoom(Math.min(1.4, Number((flowZoom + 0.1).toFixed(1))))}
            />
            <Button
              disabled={flowZoom <= 0.7}
              small
              minimal
              icon="zoom-out"
              aria-label={i18n.t("detail.zoomOut")}
              onClick={() => setFlowZoom(Math.max(0.7, Number((flowZoom - 0.1).toFixed(1))))}
            />
            <Button
              small
              minimal
              icon="fullscreen"
              aria-label={i18n.t("detail.fitView")}
              onClick={() => setFlowZoom(1)}
            />
          </div>
          <div className="action-type-flow-columns" style={{ transform: `scale(${flowZoom})` }}>
            <div className="action-type-flow-column">
              <header>{i18n.t("actionTypeDraft.nav.parameters")}</header>
              {inputParameters.slice(0, 5).map((parameter) => (
                <div className="action-type-flow-row" key={parameter.id}>
                  <Icon icon="citation" />
                  <span>{parameter.label ?? parameter.id}</span>
                </div>
              ))}
              {!inputParameters.length ? (
                <div className="action-type-flow-row">
                  <Icon icon="citation" />
                  <span>{i18n.t("actionDetail.noParameters")}</span>
                </div>
              ) : null}
            </div>
            <div className="action-type-flow-column action-type-flow-column--rules">
              <header>{i18n.t("actionTypeDraft.nav.rules")}</header>
              <div className="action-type-flow-row">
                <Icon icon="function" />
                <span>{displayName}</span>
              </div>
              {effects.slice(0, 3).map((effect) => (
                <div className="action-type-flow-row" key={effect.id}>
                  <Icon icon="exchange" />
                  <span>{effect.description || effect.target}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <ActionTypePreflightCard
        actionType={actionType}
        branchId={branchId}
        projectId={projectId}
        target={preflightTarget}
      />

      <ActionTypeExecutionBindingCard
        actionType={actionType}
        canEdit={canEdit}
        projectId={projectId}
        onCreateActionTypeDraft={onCreateActionTypeDraft}
      />

      <ActionDependentsCard applications={dependentApplications} />

      <section className="object-resource-card action-type-ontology-card">
        <header>
          <h4>{i18n.t("actionDetail.ontologyContext")}</h4>
          <Tag minimal>{i18n.number(ontologyObjectTypes.length)}</Tag>
        </header>
        <div className="object-resource-list">
          {ontologyObjectTypes.map((objectTypeId) => (
            <button
              className="object-resource-row"
              key={objectTypeId}
              onClick={() => onSelect({ type: "objectType", id: objectTypeId, payload: { id: objectTypeId } })}
              type="button"
            >
              <Icon icon="cube" />
              <span>
                <strong>{objectTypeId}</strong>
                <small>{i18n.t("actionDetail.requiredContext")}</small>
              </span>
              <Icon className="object-resource-row__ops" icon="chevron-right" />
            </button>
          ))}
          {!ontologyObjectTypes.length ? <EmptyState title={i18n.t("actionDetail.noContextTitle")} description={i18n.t("actionDetail.noContextDescription")} /> : null}
        </div>
      </section>
    </div>
  );
}

function ActionSecurityTab({
  actionType,
  canEdit,
  definitionAccess,
  objectTypes,
  onCreateActionTypeDraft
}: {
  actionType: ActionType;
  canEdit: boolean;
  definitionAccess?: ReactNode;
  objectTypes: ObjectType[];
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const i18n = useI18n();
  const projectId = actionType.projectBinding?.projectId ?? actionType.projectId;
  return (
    <div className="detail-body action-type-security-body">
      <section className="action-type-security-boundary action-type-security-boundary--definition">
        <Callout icon="folder-shared" intent="primary" title={i18n.t("actionDetail.projectDefinitionPermissions")}>
          {projectId
            ? i18n.t("actionDetail.projectDefinitionPermissionsDescription", { projectId })
            : i18n.t("actionDetail.projectDefinitionPermissionsUnbound")}
        </Callout>
        {definitionAccess ? <div className="ontology-definition-access-panel">{definitionAccess}</div> : null}
      </section>
      <section className="action-type-security-boundary action-type-security-boundary--execution">
        <Callout icon="endorsed" title={i18n.t("actionDetail.executionAuthorizationBoundary")}>
          {i18n.t("actionDetail.executionAuthorizationBoundaryDescription")}
        </Callout>
        <div className="security-grid">
          <SecurityControl icon="warning-sign" label={i18n.t("table.risk")} value={i18n.status(actionType.riskLevel ?? "unknown")} status={actionType.riskLevel ?? "partial"} />
          <SecurityControl icon="endorsed" label={i18n.t("table.approval")} value={boolText(actionType.approvalRequired, i18n)} status={actionType.approvalRequired ? "ready" : "partial"} />
          <SecurityControl icon="play" label={i18n.t("table.dryRun")} value={boolText(actionDryRunSupported(actionType), i18n)} status={actionDryRunSupported(actionType) ? "ready" : "partial"} />
          <SecurityControl icon="edit" label={i18n.t("table.write")} value={boolText(actionWriteCapable(actionType), i18n)} status={actionWriteCapable(actionType) ? "warning" : "ready"} />
        </div>
        <ActionTypeAuthorizationEditor
          actionType={actionType}
          canEdit={canEdit}
          onCreateActionTypeDraft={onCreateActionTypeDraft}
        />
        <ActionTypeBranchingEditor
          actionType={actionType}
          canEdit={canEdit}
          onCreateActionTypeDraft={onCreateActionTypeDraft}
        />
        <ActionTypeSubmissionCriteriaEditor
          actionType={actionType}
          canEdit={canEdit}
          objectTypes={objectTypes}
          onCreateActionTypeDraft={onCreateActionTypeDraft}
        />
      </section>
    </div>
  );
}

function ActionDependentsCard({ applications }: { applications: PlatformApplicationSummary[] }) {
  const i18n = useI18n();
  return (
    <section className="object-resource-card action-type-dependents-card">
      <header>
        <h4>{i18n.t("detail.dependents")}</h4>
        <Tag minimal>{i18n.number(applications.length)}</Tag>
      </header>
      <div className="action-type-dependents-layout">
        <div className="action-type-dependents-list">
          <div className="action-type-dependent-row">
            <Icon icon="application" />
            <span>{i18n.t("actionDetail.dependent.platformApplication")}</span>
            <Tag minimal>{i18n.number(applications.length)}</Tag>
          </div>
        </div>
        {applications.length ? (
          <div className="action-type-dependent-applications">
            {applications.map((application) => (
              <article className="action-type-dependent-application" key={application.applicationId}>
                <Icon icon="application" />
                <span>
                  <strong>{application.title}</strong>
                  <small>{application.applicationId}</small>
                </span>
                <span className="tag-row">
                  <Tag minimal>{application.producer}</Tag>
                  <Tag intent={statusIntent(application.status)} minimal>{i18n.status(application.status)}</Tag>
                </span>
              </article>
            ))}
          </div>
        ) : <EmptyState title={i18n.t("actionDetail.noDependentsTitle")} description={i18n.t("actionDetail.noDependentsDescription")} />}
      </div>
    </section>
  );
}

function ActionHistoryTab({ actionType }: { actionType: ActionType }) {
  return (
    <div className="detail-body">
      <ActionTypeActionLog actionType={actionType} />
    </div>
  );
}

function ActionObservabilityTab({
  actionType,
  canEdit,
  effects,
  parameters,
  toolboxes,
  validationRules,
  onCreateActionTypeDraft
}: {
  actionType: ActionType;
  canEdit: boolean;
  effects: NonNullable<ActionType["effects"]>;
  parameters: ActionParameter[];
  toolboxes: string[];
  validationRules: NonNullable<ActionType["validationRules"]>;
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const i18n = useI18n();
  const lifecycle = actionTypeLifecycle(actionType);
  const lifecyclePresentation = {
    propose: { label: i18n.t("lifecycle.propose"), icon: "document" },
    validate: { label: i18n.t("lifecycle.validate"), icon: "tick-circle" },
    review: { label: i18n.t("lifecycle.review"), icon: "endorsed" },
    dry_run: { label: i18n.t("lifecycle.dryRun"), icon: "play" },
    publish: { label: i18n.t("lifecycle.publish"), icon: "cloud-upload" }
  } as const;
  return (
    <div className="detail-body action-type-observability-body">
      <div className="definition-grid">
        <MiniStat label={i18n.t("actionDetail.parameters")} value={i18n.number(parameters.length)} />
        <MiniStat label={i18n.t("actionDetail.boundToolboxes")} value={i18n.number(count(toolboxes))} />
        <MiniStat label={i18n.t("actionDetail.guardrailCount")} value={i18n.number(count(validationRules) + count(actionType.guardrails))} />
        <MiniStat label={i18n.t("actionDetail.releaseState")} value={i18n.status(actionTypeReleaseStatus(actionType))} />
      </div>
      <ActionTypeExecutionMetrics actionType={actionType} />
      <ActionTypeMonitoringPanel
        actionType={actionType}
        canEdit={canEdit}
        onCreateActionTypeDraft={onCreateActionTypeDraft}
      />
      <div className="action-type-execution-flow">
        {lifecycle.map((node) => (
          <PipelineNode
            icon={lifecyclePresentation[node.stage].icon}
            key={node.stage}
            label={lifecyclePresentation[node.stage].label}
            progress={i18n.status(node.status)}
            status={node.status}
          />
        ))}
      </div>
      {effects.length ? (
        <div className="stacked-list">
          {effects.map((effect) => (
            <div className="control-row" key={effect.id}>
              <Icon icon="data-lineage" />
              <span>{effect.description || effect.target}</span>
              <Tag minimal>{actionEffectKindLabel(effect.kind, i18n)}</Tag>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function actionRulePhaseLabel(value: string | undefined, i18n: ReturnType<typeof useI18n>): string {
  const keyByPhase: Record<string, MessageKey> = {
    pre_submit: "actionDetail.rulePhase.preSubmit",
    submit: "actionDetail.rulePhase.submit",
    submission: "actionDetail.rulePhase.submission",
    validation: "actionDetail.rulePhase.validation",
    authorization: "actionDetail.rulePhase.authorization",
    execution: "actionDetail.rulePhase.execution",
    pre_execution: "actionDetail.rulePhase.preExecution",
    post_execution: "actionDetail.rulePhase.postExecution"
  };
  return enumLabel(value, keyByPhase, i18n);
}

function actionEffectKindLabel(value: string | undefined, i18n: ReturnType<typeof useI18n>): string {
  const keyByKind: Record<string, MessageKey> = {
    create: "actionDetail.effectKind.create",
    modify: "actionDetail.effectKind.modify",
    update: "actionDetail.effectKind.update",
    delete: "actionDetail.effectKind.delete",
    link: "actionDetail.effectKind.link",
    unlink: "actionDetail.effectKind.unlink",
    function: "actionDetail.effectKind.function",
    write_proposal: "actionDetail.effectKind.writeProposal",
    object_write: "actionDetail.effectKind.objectWrite"
  };
  return enumLabel(value, keyByKind, i18n);
}

function enumLabel(value: string | undefined, keyByValue: Record<string, MessageKey>, i18n: ReturnType<typeof useI18n>): string {
  const normalized = value?.trim();
  if (!normalized) return i18n.status("unknown");
  const key = keyByValue[normalized.toLowerCase()];
  return key ? i18n.t(key) : humanizeEnumValue(normalized);
}

function humanizeEnumValue(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (character) => character.toUpperCase());
}
