import {
  Button,
  ButtonGroup,
  Checkbox,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  NumericInput,
  Switch,
  Tag,
  type IconName,
} from "@blueprintjs/core";
import type {
  MachineryAutomationEffect,
  MachineryGraphSelection,
  MachineryMetricColorRule,
  MachineryProcessDefinition,
  MachineryTransition,
} from "#shared/machinery";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { I18nApi } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import {
  isLogFieldProperty,
  isStateProperty,
  machineryLinkDirection,
  type MachineryCatalogActionType,
  type MachineryCatalogProperty,
  type MachineryProjectMetadata,
} from "../services/machineryProjectClient";
import { MachineryProjectStatus } from "./MachineryProjectStatus";
import { isContainerDescendant } from "./MachineryInspectorModel";
import { MACHINERY_ELEMENT_ICONS } from "./machineryIconography";
import { machineryMetricViewLabel } from "./machineryMetricViewLabel";
import "../../../styles/vendor/blueprint-deferred-forms.scss";
export function MachineryInspector({
  definition,
  mode,
  selection,
  issueCount,
  projectMetadata,
  onChange,
  onClose,
  onDelete,
  onOpenDataSetup,
}: {
  definition: MachineryProcessDefinition;
  mode: "design" | "mine" | "analyze" | "monitor";
  selection: MachineryGraphSelection;
  issueCount: number;
  projectMetadata: MachineryProjectMetadata | null;
  onChange: (definition: MachineryProcessDefinition) => void;
  onClose?: () => void;
  onDelete: () => void;
  onOpenDataSetup: (containerId: string) => void;
}) {
  const i18n = useI18n();
  const inspectorRef = useRef<HTMLElement>(null);
  const [excludedElementDraft, setExcludedElementDraft] = useState("");
  const [automationEffectKind, setAutomationEffectKind] = useState<MachineryAutomationEffect["kind"]>("notification");
  const state =
    selection?.kind === "state"
      ? definition.states.find((item) => item.id === selection.id)
      : undefined;
  const transition =
    selection?.kind === "transition"
      ? definition.transitions.find((item) => item.id === selection.id)
      : undefined;
  const container =
    selection?.kind === "container"
      ? definition.containers.find((item) => item.id === selection.id)
      : undefined;
  const processObject = container
    ? definition.processObjects.find((item) => item.id === container.processObjectId)
    : undefined;
  const logBinding = processObject
    ? definition.logBindings.find(
        (binding) => binding.processObjectId === processObject.id,
      )
    : undefined;
  const catalog = projectMetadata?.catalog;
  const actionType = transition?.kind === "action" && transition.actionTypeRid
    ? catalog?.actionTypes.find(
        (candidate) => candidate.id === transition.actionTypeRid,
      )
    : undefined;
  const processObjectType = catalog?.objectTypes.find(
    (objectType) => objectType.id === processObject?.objectTypeId,
  );
  const logObjectType = catalog?.objectTypes.find(
    (objectType) => objectType.id === logBinding?.logObjectTypeId,
  );
  const transitionContainer = transition
    ? definition.containers.find((item) => item.id === transition.containerId)
    : undefined;
  const transitionProcessObject = transitionContainer
    ? definition.processObjects.find((item) => item.id === transitionContainer.processObjectId)
    : undefined;
  const stateContainer = state
    ? definition.containers.find((item) => item.id === state.containerId)
    : undefined;
  const stateProcessObject = stateContainer
    ? definition.processObjects.find((item) => item.id === stateContainer.processObjectId)
    : undefined;
  const stateProperty = catalog?.objectTypes
    .find((objectType) => objectType.id === stateProcessObject?.objectTypeId)
    ?.properties.find((property) => property.id === stateProcessObject?.statePropertyId);
  const activeMetricView = definition.analysis.metricViews.find(
    (view) => view.id === definition.analysis.activeMetricViewId,
  );
  const inspectorTitle = mode === "mine"
    ? i18n.t("machinery.inspector.settingsFilters")
    : state?.label ?? transition?.label ?? container?.label ?? definition.name;
  const inspectorElementKind = mode === "mine"
    ? "mining"
    : state
      ? "state"
      : transition?.kind === "automation"
        ? "automation"
        : transition
          ? "action"
          : container?.parentContainerId
            ? "subprocess"
            : "root-process";
  const inspectorIcon = mode === "mine"
    ? "heat-grid"
    : state
      ? MACHINERY_ELEMENT_ICONS.state
      : transition?.kind === "automation"
        ? MACHINERY_ELEMENT_ICONS.automation
        : transition
          ? MACHINERY_ELEMENT_ICONS.action
          : container?.parentContainerId
            ? MACHINERY_ELEMENT_ICONS.subprocess
            : MACHINERY_ELEMENT_ICONS.rootProcess;
  useEffect(() => {
    if (inspectorRef.current) inspectorRef.current.scrollTop = 0;
  }, [mode, selection?.id, selection?.kind]);
  return (
    <aside className="machinery-inspector" ref={inspectorRef}>
      <div className="machinery-inspector-heading">
        <div className="machinery-inspector-heading-main">
          <span
            aria-hidden="true"
            className={`machinery-inspector-entity-icon is-${inspectorElementKind}`}
          >
            <Icon icon={inspectorIcon} size={16} />
          </span>
          <div className="machinery-inspector-heading-copy">
            <span>{mode === "mine" ? i18n.t("machinery.inspector.processMining") : i18n.t("machinery.inspector.details")}</span>
            <strong title={inspectorTitle}>{inspectorTitle}</strong>
          </div>
        </div>
        <div className="machinery-inspector-heading-actions">
          <Tag
            className="machinery-inspector-validation"
            icon={issueCount ? "warning-sign" : "tick-circle"}
            intent={issueCount ? "warning" : "success"}
            minimal
          >
            {issueCount
              ? i18n.t("machinery.validation.issues", { count: issueCount })
              : i18n.t("machinery.validation.shortValid")}
          </Tag>
          {onClose ? (
            <Button
              aria-label={i18n.t("machinery.mobile.closeDetails")}
              className="machinery-inspector-close"
              icon="cross"
              minimal
              onClick={onClose}
              small
              title={i18n.t("machinery.mobile.closeDetails")}
            />
          ) : null}
        </div>
      </div>
      {mode !== "mine" && !selection ? (
        <>
          <FormGroup label={i18n.t("machinery.inspector.processName")}>
            <InputGroup
              value={definition.name}
              onChange={(event) =>
                onChange({ ...definition, name: event.target.value })
              }
            />
          </FormGroup>
          <FormGroup label={i18n.t("machinery.inspector.description")}>
            <textarea
              className="bp6-input machinery-textarea"
              value={definition.description}
              onChange={(event) =>
                onChange({ ...definition, description: event.target.value })
              }
            />
          </FormGroup>
          <p className="machinery-inspector-help">
            {i18n.t("machinery.inspector.selectContainerHelp")}
          </p>
          <MachineryProjectStatus status={projectMetadata?.bindings ?? null} />
        </>
      ) : null}
      {mode !== "mine" && container ? (
        <>
          <FormGroup label={i18n.t("machinery.inspector.processLabel")}>
            <InputGroup
              value={container.label}
              onChange={(event) =>
                onChange({
                  ...definition,
                  containers: definition.containers.map((item) =>
                    item.id === container.id
                      ? { ...item, label: event.target.value }
                      : item,
                  ),
                  processObjects: definition.processObjects.map((item) =>
                    item.id === container.processObjectId
                      ? { ...item, label: event.target.value }
                      : item,
                  ),
                })
              }
            />
          </FormGroup>
          <FormGroup
            helperText={i18n.t("machinery.inspector.objectTypeHelp")}
            label={i18n.t("machinery.inspector.objectType")}
          >
            <CatalogSelect
              ariaLabel={i18n.t("machinery.inspector.objectType")}
              loading={!projectMetadata}
              options={(catalog?.objectTypes ?? []).map((objectType) => ({
                id: objectType.id,
                label: objectType.label,
              }))}
              placeholder={i18n.t("machinery.inspector.selectObjectType")}
              value={processObject?.objectTypeId ?? ""}
              onChange={(objectTypeId) => updateProcessObject({
                objectTypeId,
                statePropertyId: "",
              })}
            />
          </FormGroup>
          <FormGroup label={i18n.t("machinery.inspector.stateProperty")}>
            <CatalogSelect
              ariaLabel={i18n.t("machinery.inspector.stateProperty")}
              disabled={!processObject?.objectTypeId}
              loading={!projectMetadata}
              options={(processObjectType?.properties ?? [])
                .filter(isStateProperty)
                .map(propertyOption)}
              placeholder={i18n.t("machinery.inspector.selectStateProperty")}
              value={processObject?.statePropertyId ?? ""}
              onChange={(statePropertyId) => updateProcessObject({ statePropertyId })}
            />
          </FormGroup>
          <div className="machinery-inspector-section">
            <div className="machinery-inspector-section-heading">
              <InspectorSectionTitle icon="database" section="process-log" tone="primary">
                {i18n.t("machinery.inspector.processLog")}
              </InspectorSectionTitle>
              <Button
                icon="cog"
                minimal
                onClick={() => onOpenDataSetup(container.id)}
                small
              >
                {i18n.t("machinery.inspector.setup")}
              </Button>
            </div>
            {logBinding ? (
              <>
                <FormGroup
                  helperText={i18n.t("machinery.inspector.logObjectTypeHelp")}
                  label={i18n.t("machinery.inspector.logObjectType")}
                >
                  <CatalogSelect
                    ariaLabel={i18n.t("machinery.inspector.logObjectType")}
                    loading={!projectMetadata}
                    options={(catalog?.objectTypes ?? []).map((objectType) => ({
                      id: objectType.id,
                      label: objectType.label,
                    }))}
                    placeholder={i18n.t("machinery.inspector.selectLogObjectType")}
                    value={logBinding.logObjectTypeId}
                    onChange={updateLogObjectType}
                  />
                </FormGroup>
                <div className="machinery-log-field-group machinery-log-field-group--required">
                  <div className="machinery-log-field-group-heading">
                    <h5>{i18n.t("machinery.inspector.requiredFields")}</h5>
                    <Tag minimal round>{i18n.t("machinery.inspector.fieldCount", { count: 5 })}</Tag>
                  </div>
                  <div className="machinery-log-field-list">
                    <LogField label={i18n.t("machinery.dataSetup.logId")} properties={logProperties("string")} value={logBinding.fields.logId} onChange={(value) => updateLogField("logId", value)} />
                    <LogField label={i18n.t("machinery.dataSetup.processId")} properties={logProperties("string")} value={logBinding.fields.processId} onChange={(value) => updateLogField("processId", value)} />
                    <LogField label={i18n.t("machinery.dataSetup.oldState")} properties={logProperties("string")} value={logBinding.fields.oldState} onChange={(value) => updateLogField("oldState", value)} />
                    <LogField label={i18n.t("machinery.dataSetup.newState")} properties={logProperties("string")} value={logBinding.fields.newState} onChange={(value) => updateLogField("newState", value)} />
                    <LogField label={i18n.t("machinery.dataSetup.timestamp")} properties={logProperties("timestamp")} value={logBinding.fields.timestamp} onChange={(value) => updateLogField("timestamp", value)} />
                  </div>
                </div>
                <details className="machinery-log-field-group machinery-log-field-group--optional">
                  <summary>
                    <Icon icon="chevron-right" size={12} />
                    <strong>{i18n.t("machinery.inspector.optionalFields")}</strong>
                    <Tag minimal round>{i18n.t("machinery.inspector.fieldCount", { count: 5 })}</Tag>
                  </summary>
                  <div className="machinery-log-field-list">
                    <LogField optional label={i18n.t("machinery.dataSetup.isLatest")} properties={logProperties("boolean")} value={logBinding.fields.latest ?? ""} onChange={(value) => updateLogField("latest", value)} />
                    <LogField optional label={i18n.t("machinery.dataSetup.durationMs")} properties={logProperties("number")} value={logBinding.fields.durationMillis ?? ""} onChange={(value) => updateLogField("durationMillis", value)} />
                    <LogField optional label={i18n.t("machinery.dataSetup.path")} properties={logProperties("string")} value={logBinding.fields.path ?? ""} onChange={(value) => updateLogField("path", value)} />
                    <LogField optional label={i18n.t("machinery.dataSetup.actionTypeRid")} properties={logProperties("string")} value={logBinding.fields.actionTypeRid ?? ""} onChange={(value) => updateLogField("actionTypeRid", value)} />
                    <LogField optional label={i18n.t("machinery.dataSetup.owningRid")} properties={logProperties("string")} value={logBinding.fields.owningRid ?? ""} onChange={(value) => updateLogField("owningRid", value)} />
                  </div>
                </details>
                <div className="machinery-log-mapping-actions">
                  <Button icon="trash" intent="danger" minimal onClick={removeLogBinding} small>
                    {i18n.t("machinery.inspector.removeLogMapping")}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="machinery-inspector-help">
                  {i18n.t("machinery.inspector.logHelp")}
                </p>
                <Button icon="plus" onClick={addLogBinding}>
                  {i18n.t("machinery.inspector.configureLogObject")}
                </Button>
              </>
            )}
          </div>
          {container.parentContainerId && container.parentLink ? (
            <div className="machinery-inspector-section">
              <InspectorSectionTitle icon="link" section="parent-link">
                {i18n.t("machinery.inspector.parentProcessLink")}
              </InspectorSectionTitle>
              <FormGroup label={i18n.t("machinery.inspector.parentProcess")}>
                <HTMLSelect
                  fill
                  value={container.parentContainerId}
                  onChange={(event) => updateContainerParent({
                    parentContainerId: event.target.value,
                    linkTypeId: "",
                  })}
                >
                  {definition.containers
                    .filter((candidate) =>
                      candidate.id !== container.id
                      && !isContainerDescendant(definition, candidate.id, container.id),
                    )
                    .map((candidate) => (
                      <option key={candidate.id} value={candidate.id}>
                        {candidate.label}
                      </option>
                    ))}
                </HTMLSelect>
              </FormGroup>
              <FormGroup
                helperText={i18n.t("machinery.inspector.parentLinkTypeHelp")}
                label={i18n.t("machinery.inspector.parentLinkType")}
              >
                <CatalogSelect
                  ariaLabel={i18n.t("machinery.inspector.parentLinkType")}
                  loading={!projectMetadata}
                  options={compatibleParentLinks().map(({ link }) => ({
                    id: link.id,
                    label: `${link.label} · ${link.fromObjectTypeId} → ${link.toObjectTypeId}`,
                  }))}
                  placeholder={i18n.t("machinery.inspector.selectParentLinkType")}
                  value={container.parentLink.linkTypeId}
                  onChange={(linkTypeId) => {
                    const match = compatibleParentLinks().find(({ link }) => link.id === linkTypeId);
                    updateContainerParent({
                      linkTypeId,
                      direction: match?.direction,
                    });
                  }}
                />
              </FormGroup>
              <FormGroup label={i18n.t("machinery.inspector.directionFromParent")}>
                <InputGroup
                  readOnly
                  value={i18n.t(container.parentLink.direction === "outgoing"
                    ? "machinery.inspector.parentToSubprocess"
                    : "machinery.inspector.subprocessToParent")}
                />
              </FormGroup>
              <FormGroup
                helperText={i18n.t("machinery.inspector.parentInputStatesHelp")}
                label={i18n.t("machinery.inspector.parentInputStates")}
              >
                <div className="machinery-boundary-states">
                  {parentStates().map((state) => (
                    <Checkbox
                      checked={container.implicitTransition?.inputStateIds.includes(state.id) ?? false}
                      key={state.id}
                      label={state.label}
                      onChange={(event) => toggleBoundaryState(
                        "inputStateIds",
                        state.id,
                        event.currentTarget.checked,
                      )}
                    />
                  ))}
                </div>
              </FormGroup>
              <FormGroup
                helperText={i18n.t("machinery.inspector.parentOutputStatesHelp")}
                label={i18n.t("machinery.inspector.parentOutputStates")}
              >
                <div className="machinery-boundary-states">
                  {parentStates().map((state) => (
                    <Checkbox
                      checked={container.implicitTransition?.outputStateIds.includes(state.id) ?? false}
                      key={state.id}
                      label={state.label}
                      onChange={(event) => toggleBoundaryState(
                        "outputStateIds",
                        state.id,
                        event.currentTarget.checked,
                      )}
                    />
                  ))}
                </div>
              </FormGroup>
            </div>
          ) : (
            <div className="machinery-root-process-note">
              <span className="machinery-root-process-note-icon" aria-hidden="true">
                <Icon icon="filter-list" size={12} />
              </span>
              <span>{i18n.t("machinery.rootInputs.title")}</span>
            </div>
          )}
        </>
      ) : null}
      {mode !== "mine" && state ? (
        <>
          <FormGroup label={i18n.t("machinery.inspector.stateLabel")}>
            <InputGroup
              value={state.label}
              onChange={(event) => updateState("label", event.target.value)}
            />
          </FormGroup>
          <FormGroup
            helperText={i18n.t("machinery.inspector.ontologyValueHelp")}
            label={i18n.t("machinery.inspector.ontologyValue")}
          >
            {stateProperty?.enumValues.length ? (
              <CatalogSelect
                ariaLabel={i18n.t("machinery.inspector.ontologyValue")}
                options={stateProperty.enumValues.map((value) => ({ id: value, label: value }))}
                placeholder={i18n.t("machinery.inspector.selectOntologyValue")}
                value={state.value}
                onChange={(value) => updateState("value", value)}
              />
            ) : (
              <InputGroup
                value={state.value}
                onChange={(event) =>
                  updateState(
                    "value",
                    event.target.value.toUpperCase().replace(/\s+/g, "_"),
                  )
                }
              />
            )}
          </FormGroup>
          <div className="machinery-state-flags">
            <Checkbox
              checked={Boolean(state.initial)}
              label={i18n.t("machinery.inspector.initialState")}
              onChange={(event) => updateState("initial", event.target.checked)}
            />
            <Checkbox
              checked={Boolean(state.terminal)}
              label={i18n.t("machinery.inspector.terminalState")}
              onChange={(event) =>
                updateState("terminal", event.target.checked)
              }
            />
          </div>
        </>
      ) : null}
      {mode !== "mine" && transition ? (
        <>
          <FormGroup label={i18n.t("machinery.inspector.transitionLabel")}>
            <InputGroup
              value={transition.label}
              onChange={(event) =>
                updateTransition({ label: event.target.value })
              }
            />
          </FormGroup>
          <FormGroup label={i18n.t("machinery.inspector.kind")}>
            <HTMLSelect
              fill
              value={transition.kind}
              onChange={(event) =>
                updateTransition({
                  kind: event.target.value as "action" | "automation",
                })
              }
            >
              <option value="action">{i18n.t("machinery.action")}</option>
              <option value="automation">{i18n.t("machinery.automation")}</option>
            </HTMLSelect>
          </FormGroup>
          {transition.kind === "action" ? (
            <>
              <FormGroup label={i18n.t("machinery.dataSetup.actionTypeRid")}>
                <CatalogSelect
                  ariaLabel={i18n.t("machinery.dataSetup.actionTypeRid")}
                  loading={!projectMetadata}
                  options={(catalog?.actionTypes ?? [])
                    .filter((candidate) =>
                      !candidate.objectTypeIds.length
                      || !transitionProcessObject?.objectTypeId
                      || candidate.objectTypeIds.includes(transitionProcessObject.objectTypeId),
                    )
                    .map((candidate) => ({
                      id: candidate.id,
                      label: candidate.label,
                    }))}
                  placeholder={i18n.t("machinery.inspector.selectActionType")}
                  value={transition.actionTypeRid ?? ""}
                  onChange={(actionTypeRid) => updateTransition({
                    actionTypeRid: actionTypeRid || undefined,
                  })}
                />
              </FormGroup>
              <MachineryActionDetails
                actionType={actionType}
                actionTypeRid={transition.actionTypeRid}
              />
            </>
          ) : null}
          {transition.kind === "automation" ? (
            <>
              <FormGroup label={i18n.t("machinery.inspector.trigger")}>
                <HTMLSelect
                  fill
                  value={transition.automation?.trigger ?? "object-change"}
                  onChange={(event) =>
                    updateAutomation({
                      trigger: event.target.value as
                        "object-change" | "schedule" | "webhook",
                    })
                  }
                >
                  <option value="object-change">{i18n.t("machinery.inspector.triggerObjectChange")}</option>
                  <option value="schedule">{i18n.t("machinery.inspector.triggerSchedule")}</option>
                  <option value="webhook">{i18n.t("machinery.inspector.triggerWebhook")}</option>
                </HTMLSelect>
              </FormGroup>
              <div className="machinery-inspector-section machinery-automation-effects">
                <div className="machinery-inspector-section-heading">
                  <InspectorSectionTitle icon={MACHINERY_ELEMENT_ICONS.automation} section="automation-effects" tone="automation">
                    {i18n.t("machinery.inspector.automationEffects")}
                  </InspectorSectionTitle>
                  <div className="machinery-automation-add-effect">
                    <HTMLSelect
                      aria-label={i18n.t("machinery.inspector.automationEffectKind")}
                      fill
                      value={automationEffectKind}
                      onChange={(event) => setAutomationEffectKind(event.currentTarget.value as MachineryAutomationEffect["kind"])}
                    >
                      <option value="action">{i18n.t("machinery.inspector.actionEffect")}</option>
                      <option value="logic">{i18n.t("machinery.inspector.logicEffect")}</option>
                      <option value="function">{i18n.t("machinery.inspector.functionEffect")}</option>
                      <option value="notification">{i18n.t("machinery.inspector.notificationEffect")}</option>
                    </HTMLSelect>
                    <Button
                      className="machinery-automation-add-button"
                      icon="plus"
                      onClick={() => addAutomationEffect(automationEffectKind)}
                      small
                    >
                      {i18n.t("machinery.inspector.add")}
                    </Button>
                  </div>
                </div>
                <div className="machinery-automation-effect-settings">
                  <FormGroup label={i18n.t("machinery.inspector.effectExecution")}>
                    <HTMLSelect
                      fill
                      value={transition.automation?.effectExecution ?? "parallel"}
                      onChange={(event) => updateAutomation({
                        effectExecution: event.currentTarget.value as "parallel" | "sequential",
                      })}
                    >
                      <option value="parallel">{i18n.t("machinery.inspector.parallel")}</option>
                      <option value="sequential">{i18n.t("machinery.inspector.sequential")}</option>
                    </HTMLSelect>
                  </FormGroup>
                  <Switch
                    checked={transition.automation?.queueEvents === true}
                    label={i18n.t("machinery.inspector.queueAutomationEvents")}
                    onChange={(event) => updateAutomation({
                      queueEvents: event.currentTarget.checked,
                    })}
                  />
                </div>
                {transition.automation?.effects?.length ? (
                  <div className="machinery-automation-effect-list">
                    {transition.automation.effects.map((effect) => (
                      <div className="machinery-automation-effect-card" key={effect.id}>
                        <div className="machinery-automation-effect-heading">
                          <div className="machinery-automation-effect-title">
                            <span aria-hidden="true" className="machinery-automation-effect-icon">
                              <Icon icon={automationEffectIcon(effect.kind)} size={12} />
                            </span>
                            <strong>{i18n.t(effect.kind === "action"
                              ? "machinery.inspector.actionEffect"
                              : effect.kind === "logic"
                                ? "machinery.inspector.logicEffect"
                                : effect.kind === "function"
                                  ? "machinery.inspector.functionEffect"
                                  : "machinery.inspector.notificationEffect")}</strong>
                          </div>
                          <Button
                            aria-label={i18n.t("machinery.inspector.removeAutomationEffect", { id: effect.id })}
                            icon="trash"
                            intent="danger"
                            minimal
                            onClick={() => removeAutomationEffect(effect.id)}
                            small
                            title={i18n.t("machinery.inspector.removeAutomationEffect", { id: effect.id })}
                          />
                        </div>
                        {effect.kind === "action" ? (
                          <CatalogSelect
                            ariaLabel={i18n.t("machinery.inspector.actionEffectAria", { id: effect.id })}
                            loading={!projectMetadata}
                            options={(catalog?.actionTypes ?? []).map((candidate) => ({
                              id: candidate.id,
                              label: candidate.label,
                            }))}
                            placeholder={i18n.t("machinery.inspector.actionEffectPlaceholder")}
                            value={effect.actionTypeRid}
                            onChange={(actionTypeRid) => updateAutomationEffect(effect.id, {
                              actionTypeRid,
                            })}
                          />
                        ) : null}
                        {effect.kind === "logic" || effect.kind === "function" ? (
                          <div className="machinery-automation-effect-grid">
                            <FormGroup label={effect.kind === "logic"
                              ? i18n.t("machinery.inspector.logicId")
                              : i18n.t("machinery.inspector.functionId")}>
                              <InputGroup
                                value={effect.kind === "logic" ? effect.logicId : effect.functionId}
                                onChange={(event) => updateAutomationEffect(
                                  effect.id,
                                  effect.kind === "logic"
                                    ? { logicId: event.currentTarget.value }
                                    : { functionId: event.currentTarget.value },
                                )}
                              />
                            </FormGroup>
                            <FormGroup label={i18n.t("machinery.inspector.version")}>
                              <InputGroup
                                value={effect.version ?? ""}
                                onChange={(event) => updateAutomationEffect(effect.id, {
                                  version: event.currentTarget.value || undefined,
                                })}
                              />
                            </FormGroup>
                          </div>
                        ) : null}
                        {effect.kind === "notification" ? (
                          <div className="machinery-automation-effect-grid">
                            <FormGroup label={i18n.t("machinery.inspector.recipient")}>
                              <InputGroup
                                value={effect.target}
                                onChange={(event) => updateAutomationEffect(effect.id, {
                                  target: event.currentTarget.value,
                                })}
                              />
                            </FormGroup>
                            <FormGroup label={i18n.t("machinery.inspector.subject")}>
                              <InputGroup
                                value={effect.subject ?? ""}
                                onChange={(event) => updateAutomationEffect(effect.id, {
                                  subject: event.currentTarget.value || undefined,
                                })}
                              />
                            </FormGroup>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <span className="machinery-action-details-muted">
                    {i18n.t("machinery.inspector.automationEffectsHelp")}
                  </span>
                )}
              </div>
            </>
          ) : null}
          <div className="machinery-inspector-section machinery-transition-state-bindings">
            <div className="machinery-inspector-section-heading">
              <h4 className="machinery-transition-state-section-title is-input">
                <span aria-hidden="true" className="machinery-transition-state-section-icon">
                  <Icon icon="log-in" size={14} />
                </span>
                <span>{i18n.t("machinery.inspector.inputStates")}</span>
              </h4>
              <Tag minimal round>{i18n.t("machinery.inspector.selectedCount", { count: transition.inputStateIds.length })}</Tag>
            </div>
            <p>{i18n.t("machinery.inspector.inputStatesHelp", {
              kind: i18n.t(transition.kind === "action" ? "machinery.action" : "machinery.automation"),
            })}</p>
            <TransitionStateChoices
              definition={definition}
              selectedStateIds={transition.inputStateIds}
              onToggle={(stateId, checked) =>
                toggleTransitionState("inputStateIds", stateId, checked)
              }
            />
          </div>
          <div className="machinery-inspector-section machinery-transition-state-bindings">
            <div className="machinery-inspector-section-heading">
              <h4 className="machinery-transition-state-section-title is-output">
                <span aria-hidden="true" className="machinery-transition-state-section-icon">
                  <Icon icon="log-out" size={14} />
                </span>
                <span>{i18n.t("machinery.inspector.outputStates")}</span>
              </h4>
              <Tag minimal round>{i18n.t("machinery.inspector.selectedCount", { count: transition.outputStateIds.length })}</Tag>
            </div>
            <p>{i18n.t("machinery.inspector.outputStatesHelp")}</p>
            <TransitionStateChoices
              definition={definition}
              selectedStateIds={transition.outputStateIds}
              onToggle={(stateId, checked) =>
                toggleTransitionState("outputStateIds", stateId, checked)
              }
            />
          </div>
        </>
      ) : null}
      {mode === "mine" || !selection ? (
        <div className="machinery-mining-settings">
          <InspectorSectionTitle icon="heat-grid" section="process-mining" tone="primary">
            {i18n.t("machinery.inspector.processMining")}
          </InspectorSectionTitle>
          <FormGroup
            helperText={i18n.t("machinery.inspector.miningSourceHelp")}
            label={i18n.t("machinery.inspector.dataSource")}
          >
            <HTMLSelect
              fill
              value={definition.mining.source}
              onChange={(event) => {
                const source = event.target.value as
                  | "process"
                  | "log"
                  | "both";
                onChange({
                  ...definition,
                  mining: {
                    ...definition.mining,
                    source,
                    include:
                      source === "process" ? "states" : definition.mining.include,
                    thresholdMode: "cumulative",
                  },
                });
              }}
            >
              <option value="process">{i18n.t("machinery.mining.source.process")}</option>
              <option value="log">{i18n.t("machinery.mining.source.log")}</option>
              <option value="both">{i18n.t("machinery.mining.source.both")}</option>
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("machinery.inspector.elementsToMine")}>
            <HTMLSelect
              fill
              value={definition.mining.include}
              onChange={(event) =>
                onChange({
                  ...definition,
                  mining: {
                    ...definition.mining,
                    include: event.target.value as
                      "states" | "transitions" | "both",
                  },
                })
              }
            >
              <option disabled={definition.mining.source === "process"} value="both">
                {i18n.t("machinery.inspector.statesTransitions")}
              </option>
              <option value="states">{i18n.t("machinery.inspector.states")}</option>
              <option disabled={definition.mining.source === "process"} value="transitions">
                {i18n.t("machinery.inspector.transitions")}
              </option>
            </HTMLSelect>
          </FormGroup>
          {definition.mining.source !== "process" &&
          definition.mining.include !== "states" ? (
            <FormGroup
              helperText={i18n.t("machinery.inspector.transitionCoverageHelp")}
              label={i18n.t("machinery.inspector.transitionCoverage")}
            >
              <input
                aria-label={i18n.t("machinery.inspector.transitionCoverage")}
                className="machinery-mining-coverage-slider"
                max={100}
                min={0}
                onChange={(event) =>
                  onChange({
                    ...definition,
                    mining: {
                      ...definition.mining,
                      thresholdMode: "cumulative",
                      threshold: Number(event.currentTarget.value),
                    },
                  })
                }
                step={1}
                type="range"
                value={definition.mining.threshold}
              />
              <NumericInput
                fill
                majorStepSize={10}
                max={100}
                min={0}
                minorStepSize={1}
                onValueChange={(value) =>
                  onChange({
                    ...definition,
                    mining: {
                      ...definition.mining,
                      thresholdMode: "cumulative",
                      threshold: value,
                    },
                  })
                }
                rightElement={<span className="machinery-input-unit">%</span>}
                value={definition.mining.threshold}
              />
            </FormGroup>
          ) : null}
          <FormGroup
            helperText={i18n.t("machinery.inspector.excludedHelp")}
            label={i18n.t("machinery.inspector.excludedElements")}
          >
            <InputGroup
              onChange={(event) => setExcludedElementDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addExcludedElement();
                }
              }}
              placeholder={i18n.t("machinery.inspector.excludedPlaceholder")}
              rightElement={
                <Button
                  aria-label={i18n.t("machinery.inspector.addExcludedElement")}
                  disabled={!excludedElementDraft.trim()}
                  icon="plus"
                  minimal
                  onClick={addExcludedElement}
                  small
                  title={i18n.t("machinery.inspector.addExcludedElement")}
                />
              }
              value={excludedElementDraft}
            />
            <div className="machinery-exclusion-list">
              {definition.mining.excludedElementIds.map((elementId) => (
                <Tag
                  key={elementId}
                  minimal
                  onRemove={() =>
                    onChange({
                      ...definition,
                      mining: {
                        ...definition.mining,
                        excludedElementIds:
                          definition.mining.excludedElementIds.filter(
                            (candidate) => candidate !== elementId,
                          ),
                      },
                    })
                  }
                >
                  {elementId}
                </Tag>
              ))}
              {!definition.mining.excludedElementIds.length ? (
                <span>{i18n.t("machinery.inspector.noExclusions")}</span>
              ) : null}
            </div>
          </FormGroup>
          {mode !== "mine" ? <>
          <InspectorSectionTitle icon="pulse" section="analysis-monitor" tone="primary">
            {i18n.t("machinery.inspector.analysisMonitor")}
          </InspectorSectionTitle>
          <FormGroup label={i18n.t("machinery.inspector.metricView")}>
            <HTMLSelect
              fill
              value={definition.analysis.activeMetricViewId}
              onChange={(event) =>
                onChange({
                  ...definition,
                  analysis: {
                    ...definition.analysis,
                    activeMetricViewId: event.target.value,
                  },
                })
              }
            >
              {definition.analysis.metricViews.map((view) => (
                <option key={view.id} value={view.id}>
                  {machineryMetricViewLabel(view, i18n)}
                </option>
              ))}
            </HTMLSelect>
          </FormGroup>
          {activeMetricView ? (
            <div className="machinery-metric-view-editor">
              <FormGroup label={i18n.t("machinery.inspector.viewLabel")}>
                <InputGroup
                  value={activeMetricView.label}
                  onChange={(event) =>
                    updateMetricView({ label: event.target.value })
                  }
                />
              </FormGroup>
              <FormGroup label={i18n.t("machinery.inspector.nodeMetric")}>
                <HTMLSelect
                  fill
                  value={activeMetricView.nodeMetric}
                  onChange={(event) =>
                    updateMetricView({
                      nodeMetric: event.target.value as
                        | "historical-count"
                        | "current-count"
                        | "historical-duration"
                        | "current-duration",
                    })
                  }
                >
                  <option value="historical-count">{i18n.t("machinery.inspector.historicalCount")}</option>
                  <option value="current-count">{i18n.t("machinery.inspector.currentCount")}</option>
                  <option value="historical-duration">{i18n.t("machinery.inspector.historicalDuration")}</option>
                  <option value="current-duration">{i18n.t("machinery.inspector.currentDuration")}</option>
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("machinery.inspector.edgeMetric")}>
                <HTMLSelect
                  fill
                  value={activeMetricView.edgeMetric ?? "none"}
                  onChange={(event) =>
                    updateMetricView({
                      edgeMetric: event.target.value === "none"
                        ? undefined
                        : event.target.value as
                            | "transition-count"
                            | "median-duration",
                    })
                  }
                >
                  <option value="none">{i18n.t("machinery.inspector.noEdgeMetric")}</option>
                  <option value="transition-count">{i18n.t("machinery.inspector.transitionCount")}</option>
                  <option value="median-duration">{i18n.t("machinery.inspector.medianDuration")}</option>
                </HTMLSelect>
              </FormGroup>
              <Switch
                checked={Boolean(activeMetricView.sankeyEdges)}
                label={i18n.t("machinery.inspector.sankeyThickness")}
                onChange={(event) =>
                  updateMetricView({ sankeyEdges: event.currentTarget.checked })
                }
              />
              <FormGroup label={i18n.t("machinery.inspector.numberFormat")}>
                <HTMLSelect
                  fill
                  value={activeMetricView.format?.style ?? "automatic"}
                  onChange={(event) =>
                    updateMetricView({
                      format: {
                        compact: activeMetricView.format?.compact,
                        decimals: activeMetricView.format?.decimals ?? 0,
                        style: event.target.value as
                          | "automatic"
                          | "number"
                          | "duration",
                      },
                    })
                  }
                >
                  <option value="automatic">{i18n.t("machinery.inspector.automatic")}</option>
                  <option value="number">{i18n.t("machinery.inspector.number")}</option>
                  <option value="duration">{i18n.t("machinery.inspector.duration")}</option>
                </HTMLSelect>
              </FormGroup>
              <FormGroup label={i18n.t("machinery.inspector.decimalPlaces")}>
                <NumericInput
                  fill
                  max={2}
                  min={0}
                  onValueChange={(value) =>
                    updateMetricView({
                      format: {
                        compact: activeMetricView.format?.compact,
                        decimals: Math.max(0, Math.min(2, Math.round(value))) as 0 | 1 | 2,
                        style: activeMetricView.format?.style ?? "automatic",
                      },
                    })
                  }
                  value={activeMetricView.format?.decimals ?? 0}
                />
              </FormGroup>
              <Switch
                checked={Boolean(activeMetricView.format?.compact)}
                label={i18n.t("machinery.inspector.compactNumbers")}
                onChange={(event) =>
                  updateMetricView({
                    format: {
                      compact: event.currentTarget.checked,
                      decimals: activeMetricView.format?.decimals ?? 0,
                      style: activeMetricView.format?.style ?? "automatic",
                    },
                  })
                }
              />
              <div className="machinery-color-rules">
                <div className="machinery-color-rules-heading">
                  <strong>{i18n.t("machinery.inspector.conditionalColoring")}</strong>
                  <Button icon="plus" minimal small onClick={addColorRule}>{i18n.t("machinery.inspector.addRule")}</Button>
                </div>
                {(activeMetricView.conditionalColoring ?? []).map((rule) => (
                  <div className="machinery-color-rule" key={rule.id}>
                    <HTMLSelect
                      aria-label={i18n.t("machinery.inspector.conditionalOperator")}
                      value={rule.operator}
                      onChange={(event) =>
                        updateColorRule(rule.id, {
                          operator: event.target.value as MachineryMetricColorRule["operator"],
                        })
                      }
                    >
                      <option value="gt">&gt;</option>
                      <option value="gte">≥</option>
                      <option value="lt">&lt;</option>
                      <option value="lte">≤</option>
                      <option value="eq">=</option>
                    </HTMLSelect>
                    <NumericInput
                      aria-label={i18n.t("machinery.inspector.conditionalThreshold")}
                      fill
                      onValueChange={(value) =>
                        updateColorRule(rule.id, { threshold: value })
                      }
                      value={rule.threshold}
                    />
                    <HTMLSelect
                      aria-label={i18n.t("machinery.inspector.conditionalColor")}
                      value={rule.color}
                      onChange={(event) =>
                        updateColorRule(rule.id, {
                          color: event.target.value as MachineryMetricColorRule["color"],
                        })
                      }
                    >
                      <option value="blue">{i18n.t("machinery.inspector.colorBlue")}</option>
                      <option value="green">{i18n.t("machinery.inspector.colorGreen")}</option>
                      <option value="orange">{i18n.t("machinery.inspector.colorOrange")}</option>
                      <option value="red">{i18n.t("machinery.inspector.colorRed")}</option>
                      <option value="violet">{i18n.t("machinery.inspector.colorViolet")}</option>
                    </HTMLSelect>
                    <ButtonGroup className="machinery-color-rule-actions" minimal>
                      <Button
                        aria-label={i18n.t("machinery.inspector.moveRuleUp")}
                        disabled={activeMetricView.conditionalColoring?.[0]?.id === rule.id}
                        icon="arrow-up"
                        onClick={() => moveColorRule(rule.id, -1)}
                        small
                        title={i18n.t("machinery.inspector.moveRuleUp")}
                      />
                      <Button
                        aria-label={i18n.t("machinery.inspector.moveRuleDown")}
                        disabled={activeMetricView.conditionalColoring?.at(-1)?.id === rule.id}
                        icon="arrow-down"
                        onClick={() => moveColorRule(rule.id, 1)}
                        small
                        title={i18n.t("machinery.inspector.moveRuleDown")}
                      />
                      <Button
                        aria-label={i18n.t("machinery.inspector.deleteRule")}
                        icon="trash"
                        intent="danger"
                        onClick={() => deleteColorRule(rule.id)}
                        small
                        title={i18n.t("machinery.inspector.deleteRule")}
                      />
                    </ButtonGroup>
                  </div>
                ))}
                {!activeMetricView.conditionalColoring?.length ? (
                  <span>{i18n.t("machinery.inspector.noColorRules")}</span>
                ) : null}
              </div>
              <div className="machinery-metric-view-actions">
                <ButtonGroup className="machinery-metric-view-icon-actions">
                  <Button
                    aria-label={i18n.t("machinery.inspector.moveViewUp")}
                    disabled={definition.analysis.metricViews[0]?.id === activeMetricView.id}
                    icon="arrow-up"
                    minimal
                    onClick={() => moveMetricView(-1)}
                    small
                    title={i18n.t("machinery.inspector.moveViewUp")}
                  />
                  <Button
                    aria-label={i18n.t("machinery.inspector.moveViewDown")}
                    disabled={definition.analysis.metricViews.at(-1)?.id === activeMetricView.id}
                    icon="arrow-down"
                    minimal
                    onClick={() => moveMetricView(1)}
                    small
                    title={i18n.t("machinery.inspector.moveViewDown")}
                  />
                  <Button
                    aria-label={i18n.t("machinery.inspector.deleteView")}
                    disabled={definition.analysis.metricViews.length === 1}
                    icon="trash"
                    intent="danger"
                    minimal
                    onClick={deleteMetricView}
                    small
                    title={i18n.t("machinery.inspector.deleteView")}
                  />
                </ButtonGroup>
                <Button icon="plus" minimal onClick={addMetricView}>{i18n.t("machinery.inspector.addView")}</Button>
              </div>
            </div>
          ) : null}
          <Switch
            checked={definition.analysis.conformanceFiltering}
            label={i18n.t("machinery.inspector.conformanceFiltering")}
            onChange={(event) =>
              patchAnalysis("conformanceFiltering", event.currentTarget.checked)
            }
          />
          <Switch
            checked={definition.analysis.showTransitionNodes}
            label={i18n.t("machinery.inspector.showTransitionNodes")}
            onChange={(event) =>
              patchAnalysis("showTransitionNodes", event.currentTarget.checked)
            }
          />
          <Switch
            checked={definition.analysis.showSubprocesses}
            label={i18n.t("machinery.inspector.showSubprocesses")}
            onChange={(event) =>
              patchAnalysis("showSubprocesses", event.currentTarget.checked)
            }
          />
          <Switch
            checked={definition.analysis.showDeviations}
            label={i18n.t("machinery.inspector.showDeviations")}
            onChange={(event) =>
              patchAnalysis("showDeviations", event.currentTarget.checked)
            }
          />
          <Switch
            checked={definition.analysis.includeDeviationsInOutput}
            label={i18n.t("machinery.inspector.includeDeviations")}
            onChange={(event) =>
              patchAnalysis(
                "includeDeviationsInOutput",
                event.currentTarget.checked,
              )
            }
          />
          <FormGroup
            helperText={i18n.t("machinery.inspector.nodeSelectionHelp")}
            label={i18n.t("machinery.inspector.nodeSelectionOutput")}
          >
            <HTMLSelect
              fill
              value={definition.analysis.nodeSelection}
              onChange={(event) =>
                patchAnalysis(
                  "nodeSelection",
                  event.target.value as "current" | "ever",
                )
              }
            >
              <option value="current">{i18n.t("machinery.inspector.currentlySelectedStates")}</option>
              <option value="ever">{i18n.t("machinery.inspector.everSelectedStates")}</option>
            </HTMLSelect>
          </FormGroup>
          <FormGroup
            helperText={i18n.t("machinery.inspector.edgeSelectionHelp")}
            label={i18n.t("machinery.inspector.edgeSelectionOutput")}
          >
            <HTMLSelect
              fill
              value={definition.analysis.edgeSelection}
              onChange={(event) =>
                patchAnalysis(
                  "edgeSelection",
                  event.target.value as "last" | "ever",
                )
              }
            >
              <option value="last">{i18n.t("machinery.inspector.lastTransition")}</option>
              <option value="ever">{i18n.t("machinery.inspector.everThroughTransition")}</option>
            </HTMLSelect>
          </FormGroup>
          </> : null}
        </div>
      ) : null}
      {mode !== "mine" && selection ? (
        <div className="machinery-selection-actions">
          <Button
            icon="trash"
            intent="danger"
            minimal
            onClick={onDelete}
            small
            title={i18n.t("machinery.inspector.deleteSelected")}
          >
            {i18n.t("machinery.inspector.deleteSelected")}
          </Button>
        </div>
      ) : null}
    </aside>
  );

  function logProperties(kind: "string" | "timestamp" | "boolean" | "number") {
    if (!projectMetadata) return null;
    return (logObjectType?.properties ?? []).filter((property) =>
      isLogFieldProperty(property, kind),
    );
  }

  function compatibleParentLinks() {
    if (!container?.parentContainerId || !processObject?.objectTypeId) return [];
    const parentContainer = definition.containers.find(
      (candidate) => candidate.id === container.parentContainerId,
    );
    const parentProcessObject = definition.processObjects.find(
      (candidate) => candidate.id === parentContainer?.processObjectId,
    );
    if (!parentProcessObject?.objectTypeId) return [];
    return (catalog?.links ?? []).flatMap((link) => {
      const direction = machineryLinkDirection(
        link,
        parentProcessObject.objectTypeId,
        processObject.objectTypeId,
      );
      return direction ? [{ link, direction }] : [];
    });
  }

  function updateState(
    field: "label" | "value" | "initial" | "terminal",
    value: string | boolean,
  ) {
    if (!state) return;
    onChange({
      ...definition,
      states: definition.states.map((item) =>
        item.id === state.id ? { ...item, [field]: value } : item,
      ),
    });
  }

  function updateProcessObject(
    patch: Partial<Pick<NonNullable<typeof processObject>, "objectTypeId" | "statePropertyId">>,
  ) {
    if (!processObject) return;
    onChange({
      ...definition,
      processObjects: definition.processObjects.map((item) =>
        item.id === processObject.id ? { ...item, ...patch } : item,
      ),
    });
  }

  function addLogBinding() {
    if (!processObject || logBinding) return;
    let suffix = 1;
    let id = `log-${processObject.id}`;
    while (definition.logBindings.some((binding) => binding.id === id)) {
      suffix += 1;
      id = `log-${processObject.id}-${suffix}`;
    }
    onChange({
      ...definition,
      logBindings: [
        ...definition.logBindings,
        {
          id,
          processObjectId: processObject.id,
          logObjectTypeId: "",
          fields: {
            logId: "",
            processId: "",
            oldState: "",
            newState: "",
            timestamp: "",
          },
        },
      ],
    });
  }

  function removeLogBinding() {
    if (!logBinding) return;
    onChange({
      ...definition,
      logBindings: definition.logBindings.filter(
        (binding) => binding.id !== logBinding.id,
      ),
    });
  }

  function updateLogObjectType(logObjectTypeId: string) {
    if (!logBinding) return;
    onChange({
      ...definition,
      logBindings: definition.logBindings.map((binding) =>
        binding.id === logBinding.id
          ? {
              ...binding,
              logObjectTypeId,
              fields: {
                logId: "",
                processId: "",
                oldState: "",
                newState: "",
                timestamp: "",
              },
            }
          : binding,
      ),
    });
  }

  function updateLogField(
    field: keyof (typeof definition.logBindings)[number]["fields"],
    value: string,
  ) {
    if (!logBinding) return;
    const fields = { ...logBinding.fields, [field]: value };
    if (!value.trim() && [
      "latest",
      "durationMillis",
      "path",
      "actionTypeRid",
      "owningRid",
    ].includes(field)) delete fields[field];
    onChange({
      ...definition,
      logBindings: definition.logBindings.map((binding) =>
        binding.id === logBinding.id ? { ...binding, fields } : binding,
      ),
    });
  }

  function updateContainerParent(patch: {
    parentContainerId?: string;
    linkTypeId?: string;
    direction?: "outgoing" | "incoming";
    inputStateIds?: string[];
    outputStateIds?: string[];
  }) {
    if (!container?.parentContainerId || !container.parentLink) return;
    onChange({
      ...definition,
      containers: definition.containers.map((item) =>
        item.id === container.id
          ? {
              ...item,
              parentContainerId: patch.parentContainerId ?? container.parentContainerId,
              parentLink: {
                linkTypeId: patch.linkTypeId ?? container.parentLink.linkTypeId,
                direction: patch.direction ?? container.parentLink.direction,
              },
              implicitTransition: {
                inputStateIds: patch.inputStateIds
                  ?? (patch.parentContainerId
                    ? []
                    : container.implicitTransition?.inputStateIds)
                  ?? [],
                outputStateIds: patch.outputStateIds
                  ?? (patch.parentContainerId
                    ? []
                    : container.implicitTransition?.outputStateIds)
                  ?? [],
              },
            }
          : item,
      ),
    });
  }

  function parentStates() {
    if (!container?.parentContainerId) return [];
    return definition.states.filter(
      (state) => state.containerId === container.parentContainerId,
    );
  }

  function toggleBoundaryState(
    field: "inputStateIds" | "outputStateIds",
    stateId: string,
    checked: boolean,
  ) {
    if (!container?.parentContainerId || !container.implicitTransition) return;
    const current = container.implicitTransition[field];
    updateContainerParent({
      [field]: checked
        ? [...new Set([...current, stateId])]
        : current.filter((candidate) => candidate !== stateId),
    });
  }

  function updateTransition(
    patch: Partial<(typeof definition.transitions)[number]>,
  ) {
    if (!transition) return;
    const normalizedPatch = { ...patch };
    if (patch.kind === "action") {
      // Action and automation transitions have disjoint governed contracts.
      // Clear stale automation configuration when a user changes the kind so
      // the saved definition cannot accidentally execute two semantics.
      delete normalizedPatch.automation;
    } else if (patch.kind === "automation") {
      // An automation never owns an Action Type RID. Start it with the
      // canonical object-change trigger when switching from an Action.
      delete normalizedPatch.actionTypeRid;
      if (!transition.automation) {
        normalizedPatch.automation = { trigger: "object-change" };
      }
    }
    onChange({
      ...definition,
      transitions: definition.transitions.map((item) => {
        if (item.id !== transition.id) return item;
        const next = { ...item, ...normalizedPatch };
        if (patch.kind === "action") delete next.automation;
        if (patch.kind === "automation") delete next.actionTypeRid;
        return next;
      }),
    });
  }

  function updateAutomation(
    patch: Partial<NonNullable<MachineryTransition["automation"]>>,
  ) {
    if (!transition || transition.kind !== "automation") return;
    const automation: NonNullable<MachineryTransition["automation"]> = {
      trigger: transition.automation?.trigger ?? "object-change",
      ...(transition.automation?.effects ? { effects: transition.automation.effects } : {}),
      ...(transition.automation?.effectExecution
        ? { effectExecution: transition.automation.effectExecution }
        : {}),
      ...(transition.automation?.queueEvents !== undefined
        ? { queueEvents: transition.automation.queueEvents }
        : {}),
      ...patch,
    };
    updateTransition({ automation });
  }

  function addAutomationEffect(kind: MachineryAutomationEffect["kind"]) {
    if (!transition || transition.kind !== "automation") return;
    const effects = transition.automation?.effects ?? [];
    const baseId = `automation-effect-${effects.length + 1}`;
    const existingIds = new Set(effects.map((effect) => effect.id));
    let id = baseId;
    let suffix = 2;
    while (existingIds.has(id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }
    const effect: MachineryAutomationEffect = kind === "action"
      ? { id, kind, actionTypeRid: "" }
      : kind === "logic"
        ? { id, kind, logicId: "" }
        : kind === "function"
          ? { id, kind, functionId: "" }
          : { id, kind, target: "" };
    updateAutomation({ effects: [...effects, effect] });
  }

  function updateAutomationEffect(
    effectId: string,
    patch: Partial<MachineryAutomationEffect>,
  ) {
    if (!transition || transition.kind !== "automation") return;
    const effects = (transition.automation?.effects ?? []).map((effect) =>
      effect.id === effectId
        ? ({ ...effect, ...patch } as MachineryAutomationEffect)
        : effect,
    );
    updateAutomation({ effects });
  }

  function removeAutomationEffect(effectId: string) {
    if (!transition || transition.kind !== "automation") return;
    updateAutomation({
      effects: (transition.automation?.effects ?? []).filter(
        (effect) => effect.id !== effectId,
      ),
    });
  }

  function toggleTransitionState(
    field: "inputStateIds" | "outputStateIds",
    stateId: string,
    checked: boolean,
  ) {
    if (!transition) return;
    const current = transition[field];
    updateTransition({
      [field]: checked
        ? [...new Set([...current, stateId])]
        : current.filter((candidate) => candidate !== stateId),
    });
  }

  function patchAnalysis<
    Key extends keyof MachineryProcessDefinition["analysis"],
  >(key: Key, value: MachineryProcessDefinition["analysis"][Key]) {
    onChange({
      ...definition,
      analysis: { ...definition.analysis, [key]: value },
    });
  }

  function updateMetricView(
    patch: Partial<MachineryProcessDefinition["analysis"]["metricViews"][number]>,
  ) {
    if (!activeMetricView) return;
    patchAnalysis(
      "metricViews",
      definition.analysis.metricViews.map((view) =>
        view.id === activeMetricView.id ? { ...view, ...patch } : view,
      ),
    );
  }

  function addMetricView() {
    let suffix = definition.analysis.metricViews.length + 1;
    while (definition.analysis.metricViews.some((view) => view.id === `metric-${suffix}`)) suffix += 1;
    const id = `metric-${suffix}`;
    onChange({
      ...definition,
      analysis: {
        ...definition.analysis,
        activeMetricViewId: id,
        metricViews: [
          ...definition.analysis.metricViews,
          {
            id,
            label: `Metric view ${suffix}`,
            nodeMetric: "historical-count",
          },
        ],
      },
    });
  }

  function addColorRule() {
    if (!activeMetricView) return;
    const current = activeMetricView.conditionalColoring ?? [];
    let suffix = current.length + 1;
    while (current.some((rule) => rule.id === `color-${suffix}`)) suffix += 1;
    updateMetricView({
      conditionalColoring: [
        ...current,
        {
          id: `color-${suffix}`,
          operator: "gte",
          threshold: 0,
          color: "red",
        },
      ],
    });
  }

  function updateColorRule(
    ruleId: string,
    patch: Partial<MachineryMetricColorRule>,
  ) {
    if (!activeMetricView) return;
    updateMetricView({
      conditionalColoring: (activeMetricView.conditionalColoring ?? []).map(
        (rule) => rule.id === ruleId ? { ...rule, ...patch } : rule,
      ),
    });
  }

  function deleteColorRule(ruleId: string) {
    if (!activeMetricView) return;
    updateMetricView({
      conditionalColoring: (activeMetricView.conditionalColoring ?? []).filter(
        (rule) => rule.id !== ruleId,
      ),
    });
  }

  function moveColorRule(ruleId: string, offset: -1 | 1) {
    if (!activeMetricView) return;
    const rules = [...(activeMetricView.conditionalColoring ?? [])];
    const currentIndex = rules.findIndex((rule) => rule.id === ruleId);
    const nextIndex = currentIndex + offset;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= rules.length) return;
    [rules[currentIndex], rules[nextIndex]] = [rules[nextIndex]!, rules[currentIndex]!];
    updateMetricView({ conditionalColoring: rules });
  }

  function moveMetricView(offset: -1 | 1) {
    if (!activeMetricView) return;
    const currentIndex = definition.analysis.metricViews.findIndex(
      (view) => view.id === activeMetricView.id,
    );
    const nextIndex = currentIndex + offset;
    if (currentIndex < 0 || nextIndex < 0 || nextIndex >= definition.analysis.metricViews.length) return;
    const metricViews = [...definition.analysis.metricViews];
    [metricViews[currentIndex], metricViews[nextIndex]] = [
      metricViews[nextIndex]!,
      metricViews[currentIndex]!,
    ];
    patchAnalysis("metricViews", metricViews);
  }

  function deleteMetricView() {
    if (!activeMetricView || definition.analysis.metricViews.length === 1) return;
    const metricViews = definition.analysis.metricViews.filter(
      (view) => view.id !== activeMetricView.id,
    );
    onChange({
      ...definition,
      analysis: {
        ...definition.analysis,
        activeMetricViewId: metricViews[0]!.id,
        metricViews,
      },
    });
  }

  function addExcludedElement() {
    const elementId = excludedElementDraft.trim();
    if (!elementId) return;
    onChange({
      ...definition,
      mining: {
        ...definition.mining,
        excludedElementIds: [
          ...new Set([...definition.mining.excludedElementIds, elementId]),
        ],
      },
    });
    setExcludedElementDraft("");
  }
}

function TransitionStateChoices({
  definition,
  onToggle,
  selectedStateIds,
}: {
  definition: MachineryProcessDefinition;
  onToggle: (stateId: string, checked: boolean) => void;
  selectedStateIds: readonly string[];
}) {
  const i18n = useI18n();
  return (
    <div className="machinery-transition-state-groups">
      {definition.containers.map((container) => {
        const states = definition.states.filter(
          (state) => state.containerId === container.id,
        );
        if (!states.length) return null;
        return (
          <fieldset key={container.id}>
            <legend title={container.label}>{container.label}</legend>
            {states.map((state) => (
              <Checkbox
                checked={selectedStateIds.includes(state.id)}
                key={state.id}
                label={state.label}
                onChange={(event) => onToggle(state.id, event.currentTarget.checked)}
                title={state.label}
              />
            ))}
          </fieldset>
        );
      })}
      {!definition.states.length ? (
        <span className="machinery-transition-state-empty">
          {i18n.t("machinery.inspector.addStatesHelp")}
        </span>
      ) : null}
    </div>
  );
}

function MachineryActionDetails({
  actionType,
  actionTypeRid,
}: {
  actionType?: MachineryCatalogActionType;
  actionTypeRid?: string;
}) {
  const i18n = useI18n();
  if (!actionType) {
    return (
      <div className="machinery-action-details machinery-action-details--missing">
        <strong>{i18n.t(actionTypeRid
          ? "machinery.inspector.actionTypeUnavailable"
          : "machinery.inspector.noActionTypeLinked")}</strong>
        <span>
          {i18n.t(actionTypeRid
            ? "machinery.inspector.actionTypeUnavailableHelp"
            : "machinery.inspector.noActionTypeHelp")}
        </span>
      </div>
    );
  }
  const criteria = actionType.submissionCriteria;
  const effects = actionType.effects ?? [];
  return (
    <section className="machinery-action-details" aria-label={i18n.t("machinery.inspector.actionTypeDetails")}>
      <div className="machinery-action-details-heading">
        <div>
          <strong>{actionType.label}</strong>
          <code>{actionType.id}</code>
        </div>
        <span className={`machinery-action-badge machinery-action-badge--${actionType.riskLevel}`}>
          {i18n.t(actionType.riskLevel === "high"
            ? "machinery.inspector.riskHigh"
            : actionType.riskLevel === "medium"
              ? "machinery.inspector.riskMedium"
              : "machinery.inspector.riskLow")}
        </span>
      </div>
      {actionType.description.trim() ? (
        <p className="machinery-action-details-description">{actionType.description}</p>
      ) : null}
      <div className="machinery-action-facts">
        <span className="machinery-action-fact">
          <span aria-hidden="true" className="machinery-action-fact-icon">
            <Icon icon={MACHINERY_ELEMENT_ICONS.action} size={12} />
          </span>
          <span className="machinery-action-fact-copy">
            <span>{i18n.t("machinery.inspector.execution")}</span>
            <strong>{i18n.t(
              actionType.executionMode === "proposal_only"
                ? "machinery.inspector.executionProposalOnly"
                : actionType.executionMode === "dry_run_only"
                  ? "machinery.inspector.executionDryRunOnly"
                  : actionType.executionMode === "executor_v0"
                    ? "machinery.inspector.executionExecutor"
                    : "machinery.inspector.executionBlocked",
            )}</strong>
          </span>
        </span>
        <span className="machinery-action-fact">
          <span aria-hidden="true" className="machinery-action-fact-icon">
            <Icon icon="endorsed" size={12} />
          </span>
          <span className="machinery-action-fact-copy">
            <strong>{i18n.t(actionType.approvalRequired
              ? "machinery.inspector.approvalRequired"
              : "machinery.inspector.approvalNotRequired")}</strong>
          </span>
        </span>
        <span className="machinery-action-fact">
          <span aria-hidden="true" className="machinery-action-fact-icon">
            <Icon icon="properties" size={12} />
          </span>
          <span className="machinery-action-fact-copy">
            <span>{i18n.t("machinery.inspector.effects")}</span>
            <strong>{effects.length}</strong>
          </span>
        </span>
      </div>
      <div className="machinery-action-details-section">
        <h5 className="machinery-action-details-section-heading">
          <Icon aria-hidden="true" icon="properties" size={12} />
          <span>{i18n.t("machinery.inspector.effects")}</span>
        </h5>
        {effects.length ? (
          <ul className="machinery-action-effects-list">
            {effects.map((effect) => (
              <li key={effect.id} className="machinery-action-effect">
                <div className="machinery-action-effect-heading">
                  <strong>{effect.kind.replaceAll("_", " ")}</strong>
                  <code>{effect.id}</code>
                </div>
                <span className="machinery-action-effect-target">{effect.target}</span>
                {effect.description.trim() ? (
                  <p>{effect.description}</p>
                ) : null}
                <div className="machinery-action-effect-meta">
                  {effect.functionId ? (
                    <span>{i18n.t("machinery.inspector.functionEffect")}: <code>{effect.functionId}@{effect.functionVersion}</code></span>
                  ) : null}
                  {effect.scheduleRid ? (
                    <span>{i18n.t("machinery.inspector.triggerSchedule")}: <code>{effect.scheduleRid}</code></span>
                  ) : null}
                  {effect.webhookId ? (
                    <span>{i18n.t("machinery.inspector.triggerWebhook")}: <code>{effect.webhookId}</code></span>
                  ) : null}
                  {effect.notificationRecipientCount !== undefined ? (
                    <span>{i18n.t("machinery.inspector.recipient")}: <strong>{effect.notificationRecipientCount}</strong></span>
                  ) : null}
                  {effect.notificationContentFunctionId ? (
                    <span>{i18n.t("machinery.inspector.contentFunction")}: <code>{effect.notificationContentFunctionId}</code></span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <span className="machinery-action-details-muted">{i18n.t("machinery.inspector.noEffects")}</span>
        )}
      </div>
      <div className="machinery-action-details-section">
        <h5 className="machinery-action-details-section-heading">
          <Icon aria-hidden="true" icon="filter-list" size={12} />
          <span>{i18n.t("machinery.inspector.submissionCriteria")}</span>
        </h5>
        {criteria ? (
          <>
            <p className="machinery-action-criteria-logic">
              {i18n.t(criteria.logic === "all"
                ? "machinery.inspector.allConditions"
                : "machinery.inspector.anyCondition")}
            </p>
            {criteria.conditions.length ? (
              <ul className="machinery-action-criteria-list">
                {criteria.conditions.map((condition) => (
                  <li key={condition.id}>
                    <code>{submissionValueLabel(condition.left, actionType, i18n)}</code>{" "}
                    <span>{submissionOperatorLabel(condition.operator, i18n)}</span>{" "}
                    <code>{submissionValueLabel(condition.right, actionType, i18n)}</code>
                  </li>
                ))}
              </ul>
            ) : (
              <span className="machinery-action-details-muted">{i18n.t("machinery.inspector.noConditions")}</span>
            )}
            {criteria.failureMessage.trim() ? (
              <p className="machinery-action-failure-message">
                {i18n.t("machinery.inspector.onFailure")}: {criteria.failureMessage}
              </p>
            ) : null}
          </>
        ) : (
          <span className="machinery-action-details-muted">{i18n.t("machinery.inspector.noSubmissionCriteria")}</span>
        )}
      </div>
    </section>
  );
}

function submissionValueLabel(
  value: {
    source: "parameter" | "current_user" | "execution_context" | "static";
    parameterId?: string;
    propertyId?: string;
    userAttribute?: string;
    executionContextAttribute?: string;
    value?: unknown;
  },
  actionType: MachineryCatalogActionType,
  i18n: I18nApi,
): string {
  const source = value.source === "parameter"
    ? actionType.parameters.find((parameter) => parameter.id === value.parameterId)?.label
      ?? value.parameterId
      ?? i18n.t("machinery.inspector.parameter")
    : value.source === "current_user"
      ? `${i18n.t("machinery.inspector.currentUser")}${value.userAttribute ? `.${value.userAttribute}` : ""}`
      : value.source === "execution_context"
        ? `Execution context.${value.executionContextAttribute ?? "unknown"}`
        : formatSubmissionStaticValue(value.value, i18n);
  return value.propertyId ? `${source}.${value.propertyId}` : source;
}

function automationEffectIcon(kind: MachineryAutomationEffect["kind"]): IconName {
  return kind === "action"
    ? MACHINERY_ELEMENT_ICONS.action
    : kind === "logic"
      ? "code"
      : kind === "function"
        ? "function"
        : "notifications";
}

function InspectorSectionTitle({
  children,
  icon,
  section,
  tone = "neutral",
}: {
  children: ReactNode;
  icon: IconName;
  section: string;
  tone?: "automation" | "neutral" | "primary";
}) {
  return (
    <h4
      className={`machinery-inspector-section-title is-${tone}`}
      data-machinery-inspector-section={section}
    >
      <span aria-hidden="true" className="machinery-inspector-section-icon">
        <Icon icon={icon} size={14} />
      </span>
      <span>{children}</span>
    </h4>
  );
}

function formatSubmissionStaticValue(value: unknown, i18n: I18nApi): string {
  if (typeof value === "string") return value;
  if (value === undefined) return i18n.t("machinery.inspector.empty");
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function submissionOperatorLabel(operator: string, i18n: I18nApi): string {
  return {
    is: i18n.t("machinery.inspector.operatorIs"),
    is_not: i18n.t("machinery.inspector.operatorIsNot"),
    includes: i18n.t("machinery.inspector.operatorIncludes"),
    includes_any: i18n.t("machinery.inspector.operatorIncludesAny"),
    less_than: "<",
    less_than_or_equal: "≤",
    greater_than: ">",
    greater_than_or_equal: "≥",
    matches: i18n.t("machinery.inspector.operatorMatches"),
  }[operator] ?? operator;
}

function LogField({
  label,
  onChange,
  optional = false,
  properties,
  value,
}: {
  label: string;
  onChange: (value: string) => void;
  optional?: boolean;
  properties: MachineryCatalogProperty[] | null;
  value: string;
}) {
  const i18n = useI18n();
  return (
    <FormGroup label={label}>
      <CatalogSelect
        ariaLabel={label}
        loading={properties === null}
        options={(properties ?? []).map(propertyOption)}
        placeholder={i18n.t(optional
          ? "machinery.inspector.notConfigured"
          : "machinery.inspector.selectCompatibleProperty")}
        value={value}
        onChange={onChange}
      />
    </FormGroup>
  );
}

type CatalogOption = { id: string; label: string; detail?: string };

function CatalogSelect({
  ariaLabel,
  disabled = false,
  loading = false,
  onChange,
  options,
  placeholder,
  value,
}: {
  ariaLabel: string;
  disabled?: boolean;
  loading?: boolean;
  onChange: (value: string) => void;
  options: CatalogOption[];
  placeholder: string;
  value: string;
}) {
  const i18n = useI18n();
  const selectedPublished = options.some((option) => option.id === value);
  return (
    <HTMLSelect
      aria-label={ariaLabel}
      disabled={disabled || loading}
      fill
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{loading ? i18n.t("machinery.inspector.loadingCatalog") : placeholder}</option>
      {value && !selectedPublished ? (
        <option value={value}>{i18n.t("machinery.inspector.missingCatalogItem", { id: value })}</option>
      ) : null}
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}{option.label === option.id ? "" : ` · ${option.id}`}{option.detail ? ` · ${option.detail}` : ""}
        </option>
      ))}
    </HTMLSelect>
  );
}

function propertyOption(property: MachineryCatalogProperty): CatalogOption {
  return {
    id: property.id,
    label: property.label,
    detail: property.type,
  };
}
