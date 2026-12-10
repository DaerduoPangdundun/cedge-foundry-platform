import {
  Button,
  Callout,
  Checkbox,
  Classes,
  Dialog,
  FormGroup,
  HTMLSelect,
  Icon,
  InputGroup,
  Menu,
  MenuItem,
  Popover,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import { ontologyInterfaceContract } from "#shared/ontology";
import { LocalizedDialog } from "../../../components/LocalizedDialog";
import type { MessageKey } from "../../../i18n";
import { useI18n } from "../../../i18n/context";
import type { ActionType, LinkType, LogicFunctionDefinition, OntologyInterface } from "../../../shared/types";
import { ApiError, apiGet } from "../../../shared/api";
import { actionName } from "../../../shared/action-type-model";
import { interfaceActionPropertyMetadata } from "../../../shared/ontology-action-type-model";
import { statusIntent } from "../../../shared/utils";
import {
  actionTypeFunctionRuleRevisionPayload,
  actionTypeFunctionLabel,
  actionParameterSupportsFunctionInput,
  actionTypeInterfaceRuleRevisionPayload,
  actionTypeLinkRuleRevisionPayload,
  actionTypeScheduleRuleRevisionPayload,
  actionTypeSelectableFunctions,
  actionTypeRuleRevisionPayload,
  moveActionTypeRuleRevisionPayload,
  removeActionTypeRuleRevisionPayload,
  type ActionTypeRuleMappingInput,
  type ActionTypeRuleMappingSource,
  type EditableOntologyRuleKind
} from "./ActionTypeRuleModel";
import "./ActionTypeRulesTab.css";

const RULE_KINDS: EditableOntologyRuleKind[] = ["create", "update", "delete"];
const MAPPING_SOURCES: ActionTypeRuleMappingSource[] = [
  "parameter",
  "static",
  "current_user",
  "current_time",
  "object_parameter_property",
  "writeback_response",
  "schedule_run_rid"
];
const RULE_KIND_MESSAGE_KEYS: Record<string, MessageKey> = {
  create: "actionDetail.rules.kind.create",
  update: "actionDetail.rules.kind.update",
  delete: "actionDetail.rules.kind.delete",
  validate: "actionDetail.rules.kind.validate",
  blocked: "actionDetail.rules.kind.blocked",
  function: "actionDetail.rules.kind.function",
  schedule: "actionDetail.rules.kind.schedule",
  link: "actionDetail.rules.kind.link",
  create_link: "actionDetail.rules.kind.createLink",
  delete_link: "actionDetail.rules.kind.deleteLink",
  create_interface: "actionDetail.rules.kind.createInterface",
  update_interface: "actionDetail.rules.kind.updateInterface",
  delete_interface: "actionDetail.rules.kind.deleteInterface",
  create_interface_link: "actionDetail.rules.kind.createInterfaceLink",
  delete_interface_link: "actionDetail.rules.kind.deleteInterfaceLink",
  upload: "actionDetail.rules.kind.upload",
  notify: "actionDetail.rules.kind.notify",
  webhook: "actionDetail.rules.kind.webhook",
  audit: "actionDetail.rules.kind.audit"
};
const MAPPING_SOURCE_MESSAGE_KEYS: Record<ActionTypeRuleMappingSource, MessageKey> = {
  parameter: "actionDetail.rules.mappingSource.parameter",
  static: "actionDetail.rules.mappingSource.static",
  current_user: "actionDetail.rules.mappingSource.currentUser",
  current_time: "actionDetail.rules.mappingSource.currentTime",
  object_parameter_property: "actionDetail.rules.mappingSource.objectParameterProperty",
  writeback_response: "actionDetail.rules.mappingSource.writebackResponse",
  schedule_run_rid: "actionDetail.rules.mappingSource.scheduleRunRid"
};

export function ActionTypeRulesTab({
  actionType,
  canEdit = true,
  effects,
  functions,
  interfaces,
  linkTypes,
  projectId,
  onCreateActionTypeDraft
}: {
  actionType: ActionType;
  canEdit?: boolean;
  effects: NonNullable<ActionType["effects"]>;
  functions: LogicFunctionDefinition[];
  interfaces: OntologyInterface[];
  linkTypes: LinkType[];
  projectId?: string | null;
  validationRules: NonNullable<ActionType["validationRules"]>;
  onCreateActionTypeDraft: (payload: Record<string, unknown>) => Promise<void>;
}) {
  const i18n = useI18n();
  const parameters = actionType.parameters ?? [];
  const entries = useMemo(() => effects
    .filter((effect) => effect.kind !== "webhook" && effect.kind !== "notify")
    .map((effect) => ({
    id: effect.id,
    title: effect.description || effect.id,
    detail: effect.target,
    status: effect.kind === "blocked" ? "blocked" : "ready",
    kindLabel: RULE_KIND_MESSAGE_KEYS[effect.kind]
      ? i18n.t(RULE_KIND_MESSAGE_KEYS[effect.kind])
      : humanize(effect.kind),
      effect
    })), [effects, i18n]);
  const selectableFunctions = useMemo(() => actionTypeSelectableFunctions(functions), [functions]);
  const [selectedId, setSelectedId] = useState(entries[0]?.id ?? "");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>();
  const [kind, setKind] = useState<EditableOntologyRuleKind>("update");
  const [target, setTarget] = useState(actionType.ontology.primaryObjectType ?? "");
  const [description, setDescription] = useState("");
  const [mappings, setMappings] = useState<ActionTypeRuleMappingInput[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [functionDialogOpen, setFunctionDialogOpen] = useState(false);
  const [functionEffectId, setFunctionEffectId] = useState("");
  const [functionId, setFunctionId] = useState("");
  const [functionVersion, setFunctionVersion] = useState("");
  const [functionVersionRange, setFunctionVersionRange] = useState("");
  const [functionAutoUpgrade, setFunctionAutoUpgrade] = useState(false);
  const [functionDescription, setFunctionDescription] = useState("");
  const [functionMappings, setFunctionMappings] = useState<Array<{
    functionInputId: string;
    parameterId: string;
  }>>([]);
  const [functionProvenanceObjectTypeIds, setFunctionProvenanceObjectTypeIds] = useState<string[]>([]);
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkEffectId, setLinkEffectId] = useState<string | undefined>();
  const [linkKind, setLinkKind] = useState<"create_link" | "delete_link">("create_link");
  const [linkTypeId, setLinkTypeId] = useState("");
  const [linkDescription, setLinkDescription] = useState("");
  const [interfaceDialogOpen, setInterfaceDialogOpen] = useState(false);
  const [interfaceEffectId, setInterfaceEffectId] = useState<string | undefined>();
  const [interfaceKind, setInterfaceKind] = useState<
    "create_interface" | "update_interface" | "delete_interface" | "create_interface_link" | "delete_interface_link"
  >("update_interface");
  const [interfaceId, setInterfaceId] = useState("");
  const [interfaceLinkConstraintId, setInterfaceLinkConstraintId] = useState("");
  const [interfaceDescription, setInterfaceDescription] = useState("");
  const [interfacePropertyIds, setInterfacePropertyIds] = useState<string[]>([]);
  const selectedInterface = interfaces.find((candidate) => candidate.id === interfaceId);
  const interfaceContract = selectedInterface ? ontologyInterfaceContract(selectedInterface, interfaces) : undefined;
  const interfaceLinkConstraints = interfaceContract?.linkTypeConstraints ?? [];
  const selectedInterfaceLinkConstraint = interfaceLinkConstraints.find((constraint) => constraint.id === interfaceLinkConstraintId);
  const interfaceLinkRule = interfaceKind === "create_interface_link" || interfaceKind === "delete_interface_link";
  const [scheduleDialogOpen, setScheduleDialogOpen] = useState(false);
  const [scheduleEffectId, setScheduleEffectId] = useState<string | undefined>();
  const [scheduleRid, setScheduleRid] = useState("");
  const [scheduleDescription, setScheduleDescription] = useState("");
  const [scheduleMappings, setScheduleMappings] = useState<Array<{
    scheduleParameterId: string;
    parameterId: string;
  }>>([]);
  const [scheduleCatalog, setScheduleCatalog] = useState<Array<{
    scheduleRid: string;
    name?: string;
    parameters: Array<{ id: string; required: boolean }>;
  }>>([]);
  const [scheduleCatalogStatus, setScheduleCatalogStatus] = useState<
    "idle" | "loading" | "ready" | "unavailable" | "error"
  >("idle");

  useEffect(() => {
    setSelectedId((current) => entries.some((entry) => entry.id === current) ? current : entries[0]?.id ?? "");
  }, [actionType.id, entries]);

  useEffect(() => {
    if (!scheduleDialogOpen || !projectId) {
      setScheduleCatalogStatus("idle");
      return;
    }
    const controller = new AbortController();
    setScheduleCatalogStatus("loading");
    void (async () => {
      try {
        const payload = await apiGet<{
          schedules?: Array<{
            scheduleRid: string;
            name?: string;
            parameters?: Array<{ id: string; required: boolean }>;
          }>;
        }>(`/api/action-schedules?scope=project&projectId=${encodeURIComponent(projectId)}`, {
          signal: controller.signal
        });
        setScheduleCatalog((payload.schedules ?? []).map((schedule) => ({
          scheduleRid: schedule.scheduleRid,
          ...(schedule.name ? { name: schedule.name } : {}),
          parameters: schedule.parameters ?? []
        })));
        setScheduleCatalogStatus("ready");
      } catch (cause) {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 503) {
          setScheduleCatalog([]);
          setScheduleCatalogStatus("unavailable");
          return;
        }
        setScheduleCatalog([]);
        setScheduleCatalogStatus("error");
        setError(cause instanceof Error
          ? cause.message
          : i18n.t("actionDetail.rules.schedule.catalogFailed", { status: "unknown" }));
      }
    })();
    return () => controller.abort();
  }, [i18n, projectId, scheduleDialogOpen]);

  const selectedEntry = entries.find((entry) => entry.id === selectedId);
  const selectedEntryIndex = entries.findIndex((entry) => entry.id === selectedId);
  const selectedFunctionDefinition = selectableFunctions.find((definition) => definition.id === functionId);
  const functionInputsComplete = selectedFunctionDefinition
    ? selectedFunctionDefinition.inputs.every((input) =>
        !input.required
        || functionMappings.some((mapping) =>
          mapping.functionInputId === input.id && Boolean(mapping.parameterId.trim())
        )
      )
    : Boolean(functionEffectId);

  function openEditor(effectId?: string) {
    const effect = effects.find((candidate) => candidate.id === effectId);
    setEditingId(effect?.id);
    setKind(isEditableKind(effect?.kind) ? effect.kind : "update");
    setTarget(effect?.target ?? actionType.ontology.primaryObjectType ?? actionType.objectTypes?.[0] ?? "");
    setDescription(effect?.description ?? "");
    setMappings((effect?.propertyMappings ?? []).map((mapping) => {
      const parameter = parameters.find((candidate) =>
        candidate.id === mapping.value.parameterId && candidate.type === "struct"
      );
      return {
        propertyId: mapping.propertyId,
        source: mapping.value.source,
        parameterId: mapping.value.parameterId,
        objectPropertyId: mapping.value.objectPropertyId,
        webhookEffectId: mapping.value.webhookEffectId,
        outputPath: mapping.value.outputPath,
        scheduleEffectId: mapping.value.scheduleEffectId,
        value: mapping.value.value,
        structFieldMappings: mapping.structFieldMappings
          ?? parameter?.structFields?.map((field) => ({
            propertyFieldId: field.id,
            parameterFieldId: field.id
          }))
      };
    }));
    setError(null);
    setDialogOpen(true);
  }

  function openSelectedEditor(effectId: string) {
    const effect = effects.find((candidate) => candidate.id === effectId);
    if (effect?.kind === "schedule" && effect.schedule) {
      setScheduleEffectId(effect.id);
      setScheduleRid(effect.schedule.scheduleRid);
      setScheduleDescription(effect.description);
      setScheduleMappings(effect.schedule.parameterMappings.map((mapping) => ({
        scheduleParameterId: mapping.scheduleParameterId,
        parameterId: mapping.value.source === "parameter"
          ? mapping.value.parameterId ?? ""
          : ""
      })));
      setError(null);
      setScheduleDialogOpen(true);
      return;
    }
    if (effect?.kind === "function" && effect.function) {
      setFunctionEffectId(effect.id);
      setFunctionId(effect.function.functionId);
      setFunctionVersion(effect.function.version);
      setFunctionVersionRange(effect.function.versionRange ?? `^${effect.function.version}`);
      setFunctionAutoUpgrade(effect.function.autoUpgrade);
      setFunctionDescription(effect.description);
      setFunctionMappings(effect.function.inputMappings.map((mapping) => ({ ...mapping })));
      setFunctionProvenanceObjectTypeIds([...effect.function.provenanceObjectTypeIds]);
      setError(null);
      setFunctionDialogOpen(true);
      return;
    }
    if ((effect?.kind === "create_link" || effect?.kind === "delete_link") && effect.link) {
      setLinkEffectId(effect.id);
      setLinkKind(effect.kind);
      setLinkTypeId(effect.link.linkTypeId);
      setLinkDescription(effect.description);
      setError(null);
      setLinkDialogOpen(true);
      return;
    }
    if (
      (effect?.kind === "create_interface"
        || effect?.kind === "update_interface"
        || effect?.kind === "delete_interface"
        || effect?.kind === "create_interface_link"
        || effect?.kind === "delete_interface_link")
      && effect.interface
    ) {
      setInterfaceEffectId(effect.id);
      setInterfaceKind(effect.kind);
      setInterfaceId(effect.interface.interfaceId);
      setInterfaceLinkConstraintId(effect.interface.linkConstraintId ?? "");
      setInterfaceDescription(effect.description);
      setInterfacePropertyIds((effect.propertyMappings ?? []).map((mapping) => mapping.propertyId));
      setError(null);
      setInterfaceDialogOpen(true);
      return;
    }
    openEditor(effectId);
  }

  function openLinkEditor() {
    setLinkEffectId(undefined);
    setLinkKind("create_link");
    setLinkTypeId(linkTypes[0]?.id ?? "");
    setLinkDescription("");
    setError(null);
    setLinkDialogOpen(true);
  }

  function openInterfaceEditor() {
    setInterfaceEffectId(undefined);
    setInterfaceKind("update_interface");
    setInterfaceId(interfaces[0]?.id ?? "");
    setInterfaceLinkConstraintId("");
    setInterfaceDescription("");
    setInterfacePropertyIds([]);
    setError(null);
    setInterfaceDialogOpen(true);
  }

  function openScheduleEditor() {
    setScheduleEffectId(undefined);
    setScheduleRid("");
    setScheduleDescription("");
    setScheduleMappings([]);
    setError(null);
    setScheduleDialogOpen(true);
  }

  function openFunctionEditor() {
    setFunctionEffectId("");
    setFunctionId("");
    setFunctionVersion("");
    setFunctionVersionRange("");
    setFunctionAutoUpgrade(false);
    setFunctionDescription("");
    setFunctionMappings([]);
    setFunctionProvenanceObjectTypeIds([]);
    setError(null);
    setFunctionDialogOpen(true);
  }

  async function saveRule() {
    if (!target.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await onCreateActionTypeDraft(actionTypeRuleRevisionPayload(actionType, {
        id: editingId,
        kind,
        target,
        description,
        mappings
      }));
      setDialogOpen(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function saveFunctionRule() {
    setSaving(true);
    setError(null);
    try {
      await onCreateActionTypeDraft(actionTypeFunctionRuleRevisionPayload(actionType, functionEffectId, {
        functionId,
        version: functionVersion,
        versionRange: functionVersionRange,
        autoUpgrade: functionAutoUpgrade,
        description: functionDescription,
        inputMappings: functionMappings,
        functionInputs: selectedFunctionDefinition?.inputs,
        provenanceObjectTypeIds: functionProvenanceObjectTypeIds
      }));
      setFunctionDialogOpen(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function saveLinkRule() {
    const linkType = linkTypes.find((candidate) => candidate.id === linkTypeId);
    if (!linkType) return;
    setSaving(true);
    setError(null);
    try {
      await onCreateActionTypeDraft(actionTypeLinkRuleRevisionPayload(actionType, {
        id: linkEffectId,
        kind: linkKind,
        linkTypeId: linkType.id,
        sourceObjectTypeId: linkType.from,
        targetObjectTypeId: linkType.to,
        description: linkDescription
      }));
      setLinkDialogOpen(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function saveInterfaceRule() {
    if (!selectedInterface || (interfaceLinkRule && !selectedInterfaceLinkConstraint)) return;
    const linkConstraint = selectedInterfaceLinkConstraint;
    const targetObjectTypeIds = linkConstraint?.targetKind === "interface"
      ? interfaces.find((candidate) => candidate.id === linkConstraint.targetId)?.implementedBy ?? []
      : linkConstraint?.targetId
        ? [linkConstraint.targetId]
        : [];
    setSaving(true);
    setError(null);
    try {
      await onCreateActionTypeDraft(actionTypeInterfaceRuleRevisionPayload(actionType, {
        id: interfaceEffectId,
        kind: interfaceKind,
        interfaceId: selectedInterface.id,
        implementingObjectTypeIds: selectedInterface.implementedBy,
        description: interfaceDescription,
        propertyIds: interfacePropertyIds,
        ...interfaceActionPropertyMetadata(interfaceContract),
        linkConstraintId: linkConstraint?.id,
        targetKind: linkConstraint?.targetKind,
        targetId: linkConstraint?.targetId,
        targetObjectTypeIds
      }));
      setInterfaceDialogOpen(false);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function saveScheduleRule() {
    setSaving(true);
    setError(null);
    try {
      await onCreateActionTypeDraft(actionTypeScheduleRuleRevisionPayload(actionType, {
        id: scheduleEffectId,
        scheduleRid,
        description: scheduleDescription,
        parameterMappings: scheduleMappings.map((mapping) => ({
          scheduleParameterId: mapping.scheduleParameterId,
          value: {
            source: "parameter",
            parameterId: mapping.parameterId
          }
        }))
      }));
      setScheduleDialogOpen(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  }

  async function removeSelectedRule() {
    if (!selectedEntry) return;
    setSaving(true);
    setError(null);
    try {
      await onCreateActionTypeDraft(removeActionTypeRuleRevisionPayload(actionType, selectedEntry.id));
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : String(removeError));
    } finally {
      setSaving(false);
    }
  }

  async function moveSelectedRule(direction: "up" | "down") {
    if (!selectedEntry) return;
    setSaving(true);
    setError(null);
    try {
      await onCreateActionTypeDraft(moveActionTypeRuleRevisionPayload(actionType, selectedEntry.id, direction));
    } catch (moveError) {
      setError(moveError instanceof Error ? moveError.message : String(moveError));
    } finally {
      setSaving(false);
    }
  }

  function updateMapping(index: number, patch: Partial<ActionTypeRuleMappingInput>) {
    setMappings((items) => items.map((mapping, itemIndex) =>
      itemIndex === index ? { ...mapping, ...patch } : mapping
    ));
  }

  function updateFunctionMapping(functionInputId: string, parameterId: string) {
    setFunctionMappings((current) => [
      ...current.filter((mapping) => mapping.functionInputId !== functionInputId),
      ...(parameterId ? [{ functionInputId, parameterId }] : [])
    ]);
  }

  function addRuleMenu(minimal: boolean) {
    if (!canEdit) return null;
    const hasFunctionRule = effects.some((effect) => effect.kind === "function");
    return (
      <Popover
        content={(
          <Menu>
            <MenuItem disabled={hasFunctionRule} icon="exchange" text={i18n.t("actionDetail.rules.addOntologyRule")} onClick={() => openEditor()} />
            <MenuItem
              disabled={effects.some((effect) => effect.kind !== "webhook" && effect.kind !== "notify")}
              icon="function"
              text={i18n.t("actionDetail.rules.kind.function")}
              onClick={openFunctionEditor}
            />
            <MenuItem disabled={hasFunctionRule} icon="link" text={i18n.t("actionTypeWizard.tab.link")} onClick={openLinkEditor} />
            <MenuItem disabled={hasFunctionRule} icon="diagram-tree" text={i18n.t("actionTypeWizard.tab.interface")} onClick={openInterfaceEditor} />
            <MenuItem disabled={hasFunctionRule} icon="time" text={i18n.t("actionDetail.rules.schedule.label")} onClick={openScheduleEditor} />
          </Menu>
        )}
        placement="bottom-end"
      >
        <Button
          disabled={saving}
          icon="add"
          intent={minimal ? "none" : "primary"}
          minimal={minimal}
          rightIcon="caret-down"
          small={minimal}
          text={i18n.t("actionDetail.rules.add")}
        />
      </Popover>
    );
  }

  return (
    <>
      <div className={`detail-body action-type-builder-body${entries.length ? "" : " is-empty"}`}>
        <section className="datasource-config-card action-type-builder-list">
          <header>
            <span>
              <Icon icon="git-branch" />
              <strong>{i18n.t("actionDetail.rules.title")}</strong>
              <Tag minimal>{i18n.number(entries.length)}</Tag>
            </span>
            {addRuleMenu(true)}
          </header>
          <Callout className="action-type-builder-callout" icon="info-sign">
            {i18n.t("actionDetail.rules.help")}
          </Callout>
          <div className="action-type-builder-list__items">
            {entries.map((entry) => (
              <Button
                alignText="left"
                className={entry.id === selectedId ? "action-type-builder-row is-selected" : "action-type-builder-row"}
                fill
                key={entry.id}
                minimal
                disabled={saving}
                onClick={() => setSelectedId(entry.id)}
              >
                <span className="action-type-builder-row__icon">
                  <Icon icon="exchange" />
                </span>
                <span className="action-type-builder-row__copy">
                  <strong>{entry.title}</strong>
                  <small>{i18n.number(entries.indexOf(entry) + 1)} · {entry.kindLabel}</small>
                </span>
                <Tag minimal intent={statusIntent(entry.status)}>{i18n.status(entry.status)}</Tag>
              </Button>
            ))}
            {!entries.length ? (
              <div className="action-type-builder-empty">
                <span className="action-type-builder-empty__icon"><Icon icon="flow-review" size={34} /></span>
                <h4>{i18n.t("actionDetail.noRulesTitle")}</h4>
                <p>{i18n.t("actionDetail.noRulesDescription")}</p>
                {addRuleMenu(false)}
              </div>
            ) : null}
          </div>
        </section>

        {entries.length ? <aside className="datasource-config-card action-type-builder-inspector">
          <header>
            <span>
              <Icon icon="function" />
              <strong>{selectedEntry?.title ?? actionName(actionType)}</strong>
            </span>
            {canEdit && selectedEntry ? <span>
              <Button
                aria-label={i18n.t("actionDetail.rules.moveUp")}
                disabled={saving || selectedEntryIndex <= 0}
                icon="arrow-up"
                minimal
                small
                title={i18n.t("actionDetail.rules.moveUp")}
                onClick={() => void moveSelectedRule("up")}
              />
              <Button
                aria-label={i18n.t("actionDetail.rules.moveDown")}
                disabled={saving || selectedEntryIndex < 0 || selectedEntryIndex >= entries.length - 1}
                icon="arrow-down"
                minimal
                small
                title={i18n.t("actionDetail.rules.moveDown")}
                onClick={() => void moveSelectedRule("down")}
              />
              {(isEditableKind(selectedEntry.effect.kind)
                || selectedEntry.effect.kind === "function"
                || selectedEntry.effect.kind === "schedule"
                || selectedEntry.effect.kind === "create_link"
                || selectedEntry.effect.kind === "delete_link"
                || selectedEntry.effect.kind === "create_interface"
                || selectedEntry.effect.kind === "update_interface"
                || selectedEntry.effect.kind === "delete_interface"
                || selectedEntry.effect.kind === "create_interface_link"
                || selectedEntry.effect.kind === "delete_interface_link") ? (
                <Button aria-label={i18n.t("table.operations")} disabled={saving} icon="edit" minimal small onClick={() => openSelectedEditor(selectedEntry.id)} />
              ) : null}
            </span> : null}
          </header>
          {selectedEntry ? (
            <div className="action-type-builder-inspector__body">
              <Callout icon="git-branch" intent="primary">
                {i18n.t("actionDetail.rules.publishedHelp")}
              </Callout>
              <FormGroup label={i18n.t("table.name")} labelFor="action-rule-name">
                <InputGroup id="action-rule-name" disabled value={selectedEntry.title} />
              </FormGroup>
              <FormGroup label={i18n.t("table.kind")} labelFor="action-rule-kind">
                <InputGroup id="action-rule-kind" disabled value={selectedEntry.kindLabel} />
              </FormGroup>
              <FormGroup label={i18n.t("actionDetail.rules.target")} labelFor="action-rule-target">
                <InputGroup id="action-rule-target" disabled value={selectedEntry.detail} />
              </FormGroup>
              <FormGroup label={i18n.t("actionDetail.parameters")} labelFor="action-rule-properties">
                <TextArea
                  id="action-rule-properties"
                  disabled
                  fill
                  rows={4}
                  value={selectedEntry.effect.function
                    ? selectedEntry.effect.function.batchExecution
                      ? selectedEntry.effect.function.batchExecution.itemMappings.map((mapping) =>
                          `${selectedEntry.effect.function!.batchExecution!.listInputId}.${mapping.fieldId} ← ${mapping.parameterId}`
                        ).join("\n")
                      : selectedEntry.effect.function.inputMappings.map((mapping) =>
                          `${mapping.functionInputId} ← ${mapping.parameterId}`
                        ).join("\n")
                    : (selectedEntry.effect.propertyMappings ?? []).map((mapping) =>
                      `${mapping.propertyId} ← ${mapping.value.parameterId ?? mapping.value.source}`
                    ).join("\n")}
                />
              </FormGroup>
              {selectedEntry.effect.function ? (
                <Callout icon="function">
                  {selectedEntry.effect.function.functionId}@{selectedEntry.effect.function.version}
                  {selectedEntry.effect.function.autoUpgrade
                    ? ` · ${selectedEntry.effect.function.versionRange ?? `^${selectedEntry.effect.function.version}`}`
                    : ` · ${i18n.t("actionDetail.rules.pinnedVersion")}`}
                  {selectedEntry.effect.function.batchExecution
                    ? ` · ${i18n.t("actionDetail.rules.batched")}`
                    : ""}
                </Callout>
              ) : null}
              {selectedEntry.effect.link ? (
                <Callout icon="link">
                  {selectedEntry.effect.link.sourceObjectTypeId} → {selectedEntry.effect.link.targetObjectTypeId}
                </Callout>
              ) : null}
              {selectedEntry.effect.interface ? (
                <Callout icon="diagram-tree">
                  {selectedEntry.effect.interface.interfaceId}
                  {" · "}
                  {selectedEntry.effect.interface.implementingObjectTypeIds.join(", ")}
                </Callout>
              ) : null}
              {error && !dialogOpen && !functionDialogOpen && !scheduleDialogOpen && !linkDialogOpen && !interfaceDialogOpen ? (
                <Callout intent="danger">{error}</Callout>
              ) : null}
              {canEdit ? <Button
                disabled={saving}
                icon="trash"
                intent="danger"
                loading={saving}
                outlined
                text={i18n.t("actionDetail.rules.delete")}
                onClick={() => void removeSelectedRule()}
              /> : null}
            </div>
          ) : null}
        </aside> : null}
      </div>

      <LocalizedDialog
        isOpen={canEdit && dialogOpen}
        title={i18n.t(editingId ? "actionDetail.rules.editOntologyRule" : "actionDetail.rules.addOntologyRule")}
        onClose={() => !saving && setDialogOpen(false)}
      >
        <div className={Classes.DIALOG_BODY}>
          <FormGroup label={i18n.t("table.kind")} labelFor="action-rule-editor-kind">
            <HTMLSelect
              disabled={saving}
              fill
              id="action-rule-editor-kind"
              value={kind}
              onChange={(event) => setKind(event.currentTarget.value as EditableOntologyRuleKind)}
            >
              {RULE_KINDS.map((ruleKind) => (
                <option key={ruleKind} value={ruleKind}>
                  {i18n.t(RULE_KIND_MESSAGE_KEYS[ruleKind])}
                </option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("actionDetail.rules.target")} labelFor="action-rule-editor-target">
            <HTMLSelect disabled={saving} fill id="action-rule-editor-target" value={target} onChange={(event) => setTarget(event.currentTarget.value)}>
              <option value="">{i18n.t("actionDetail.rules.selectObjectType")}</option>
              {[...new Set([actionType.ontology.primaryObjectType, ...(actionType.objectTypes ?? [])].filter(Boolean))].map((objectTypeId) =>
                <option key={objectTypeId} value={objectTypeId}>{objectTypeId}</option>
              )}
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("table.name")} labelFor="action-rule-editor-description">
            <InputGroup disabled={saving} id="action-rule-editor-description" value={description} onChange={(event) => setDescription(event.currentTarget.value)} />
          </FormGroup>
          <FormGroup
            label={i18n.t("actionDetail.rules.propertyMappings")}
            helperText={i18n.t("actionDetail.rules.propertyMappingsHelp")}
          >
            <div className="action-rule-mapping-editor">
              {mappings.map((mapping, index) => (
                <div className="action-rule-mapping-row" key={`${index}-${mapping.propertyId}`}>
                  <InputGroup
                    disabled={saving}
                    aria-label={i18n.t("actionDetail.rules.targetPropertyApiName")}
                    placeholder={i18n.t("actionDetail.rules.targetProperty")}
                    value={mapping.propertyId}
                    onChange={(event) => updateMapping(index, { propertyId: event.currentTarget.value })}
                  />
                  <HTMLSelect
                    disabled={saving}
                    aria-label={i18n.t("actionDetail.rules.valueSource")}
                    value={mapping.source}
                    onChange={(event) => updateMapping(index, { source: event.currentTarget.value as ActionTypeRuleMappingSource })}
                  >
                    {MAPPING_SOURCES
                      .filter((source) => source !== "object_parameter_property" || kind !== "create")
                      .map((source) => (
                        <option key={source} value={source}>
                          {i18n.t(MAPPING_SOURCE_MESSAGE_KEYS[source])}
                        </option>
                      ))}
                  </HTMLSelect>
                  {mapping.source === "parameter" ? (
                    <>
                      <InputGroup
                        disabled={saving}
                        aria-label={i18n.t("actionDetail.rules.parameterApiName")}
                        placeholder={i18n.t("actionDetail.rules.parameterName")}
                        value={mapping.parameterId ?? ""}
                        onChange={(event) => {
                          const parameterId = event.currentTarget.value;
                          const parameter = parameters.find((candidate) =>
                            candidate.id === parameterId && candidate.type === "struct"
                          );
                          updateMapping(index, {
                            parameterId,
                            structFieldMappings: parameter?.structFields?.map((field) => ({
                              propertyFieldId: field.id,
                              parameterFieldId: field.id
                            }))
                          });
                        }}
                      />
                      {parameters.find((parameter) =>
                        parameter.id === mapping.parameterId && parameter.type === "struct"
                      )?.structFields?.map((field) => {
                        const fieldMapping = mapping.structFieldMappings?.find((candidate) =>
                          candidate.parameterFieldId === field.id
                        );
                        return (
                          <InputGroup
                            disabled={saving}
                            key={field.id}
                            aria-label={i18n.t("actionDetail.rules.targetStructField", { field: field.id })}
                            placeholder={field.id}
                            value={fieldMapping?.propertyFieldId ?? field.id}
                            onChange={(event) => updateMapping(index, {
                              structFieldMappings: [
                                ...(mapping.structFieldMappings ?? [])
                                  .filter((candidate) => candidate.parameterFieldId !== field.id),
                                {
                                  propertyFieldId: event.currentTarget.value,
                                  parameterFieldId: field.id
                                }
                              ]
                            })}
                          />
                        );
                      })}
                    </>
                  ) : mapping.source === "static" ? (
                    <InputGroup
                      disabled={saving}
                      aria-label={i18n.t("actionDetail.rules.staticValue")}
                      placeholder={i18n.t("actionDetail.rules.staticValue")}
                      value={typeof mapping.value === "string" ? mapping.value : ""}
                      onChange={(event) => updateMapping(index, { value: event.currentTarget.value })}
                    />
                  ) : mapping.source === "object_parameter_property" ? (
                    <InputGroup
                      disabled={saving}
                      aria-label={i18n.t("actionDetail.rules.sourceObjectPropertyApiName")}
                      placeholder={i18n.t("actionDetail.rules.sourceObjectProperty")}
                      value={mapping.objectPropertyId ?? ""}
                      onChange={(event) => updateMapping(index, { objectPropertyId: event.currentTarget.value })}
                    />
                  ) : mapping.source === "writeback_response" ? (
                    <>
                      <HTMLSelect
                        disabled={saving}
                        aria-label={i18n.t("actionDetail.rules.writeback.rule")}
                        value={mapping.webhookEffectId ?? ""}
                        onChange={(event) => updateMapping(index, { webhookEffectId: event.currentTarget.value })}
                      >
                        <option value="">{i18n.t("actionDetail.rules.writeback.selectEarlier")}</option>
                        {effects
                          .filter((effect) => effect.kind === "webhook" && effect.webhook?.mode === "writeback")
                          .map((effect) => <option key={effect.id} value={effect.id}>{effect.id}</option>)}
                      </HTMLSelect>
                      <HTMLSelect
                        disabled={saving}
                        aria-label={i18n.t("actionDetail.rules.writeback.outputPath")}
                        value={mapping.outputPath?.join(".") ?? ""}
                        onChange={(event) => updateMapping(index, {
                          outputPath: event.currentTarget.value.split(".").map((segment) => segment.trim()).filter(Boolean)
                        })}
                      >
                        <option value="">{i18n.t("actionDetail.rules.writeback.selectOutput")}</option>
                        {(effects.find((effect) => effect.id === mapping.webhookEffectId)?.webhook?.outputSchema ?? [])
                          .map((output) => (
                            <option key={output.id} value={output.path.join(".")}>
                              {output.id} · {output.type} · {output.path.join(".")}
                            </option>
                          ))}
                      </HTMLSelect>
                    </>
                  ) : mapping.source === "schedule_run_rid" ? (
                    <HTMLSelect
                      disabled={saving}
                      aria-label={i18n.t("actionDetail.rules.schedule.rule")}
                      value={mapping.scheduleEffectId ?? ""}
                      onChange={(event) => updateMapping(index, { scheduleEffectId: event.currentTarget.value })}
                    >
                      <option value="">{i18n.t("actionDetail.rules.schedule.selectEarlier")}</option>
                      {effects
                        .filter((effect) => effect.kind === "schedule")
                        .map((effect) => <option key={effect.id} value={effect.id}>{effect.id}</option>)}
                    </HTMLSelect>
                  ) : (
                    <span className="action-rule-mapping-row__automatic">
                      {i18n.t("actionDetail.rules.resolvedAtSubmission")}
                    </span>
                  )}
                  <Button
                    disabled={saving}
                    aria-label={i18n.t("actionDetail.rules.removePropertyMapping")}
                    icon="cross"
                    minimal
                    onClick={() => setMappings((items) => items.filter((_, itemIndex) => itemIndex !== index))}
                  />
                </div>
              ))}
              <Button
                disabled={saving}
                icon="add"
                minimal
                text={i18n.t("actionDetail.rules.addPropertyMapping")}
                onClick={() => setMappings((items) => [...items, {
                  propertyId: "",
                  source: "parameter",
                  parameterId: ""
                }])}
              />
            </div>
          </FormGroup>
          {error ? <Callout intent="danger">{error}</Callout> : null}
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button disabled={saving} text={i18n.t("common.cancel")} onClick={() => setDialogOpen(false)} />
            <Button
              disabled={saving || !target.trim()}
              intent="primary"
              loading={saving}
              text={i18n.t("actionDetail.metadata.createDraft")}
              onClick={() => void saveRule()}
            />
          </div>
        </div>
      </LocalizedDialog>

      <LocalizedDialog
        className="action-type-function-dialog"
        isOpen={canEdit && functionDialogOpen}
        title={i18n.t("actionTypeWizard.tab.function")}
        onClose={() => !saving && setFunctionDialogOpen(false)}
      >
        <div className={Classes.DIALOG_BODY}>
          <Callout icon="info-sign">{i18n.t("actionDetail.rules.functionVersionHelp")}</Callout>
          <FormGroup label={i18n.t("actionTypeWizard.functionLabel")} labelFor="action-function-id">
            <HTMLSelect
              disabled={saving || !selectableFunctions.length}
              fill
              id="action-function-id"
              value={functionId}
              onChange={(event) => {
                const nextFunctionId = event.currentTarget.value;
                const nextFunction = selectableFunctions.find((candidate) => candidate.id === nextFunctionId);
                setFunctionId(nextFunctionId);
                setFunctionVersion(nextFunction?.version ?? "");
                setFunctionDescription(nextFunction ? actionTypeFunctionLabel(nextFunction) : "");
                setFunctionMappings((nextFunction?.inputs ?? []).map((input) => ({
                  functionInputId: input.id,
                  parameterId: parameters.find((parameter) =>
                    parameter.id === input.id && actionParameterSupportsFunctionInput(parameter, input)
                  )?.id ?? ""
                })));
                if (functionAutoUpgrade) {
                  setFunctionVersionRange(nextFunction?.version ? `^${nextFunction.version}` : "");
                }
              }}
            >
              <option value="">{i18n.t("actionTypeWizard.selectFunction")}</option>
              {functionId && !selectableFunctions.some((candidate) => candidate.id === functionId) ? (
                <option value={functionId}>{functionId}</option>
              ) : null}
              {selectableFunctions.map((definition) => (
                <option key={definition.id} value={definition.id}>
                  {actionTypeFunctionLabel(definition)} ({definition.version})
                </option>
              ))}
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("actionTypeWizard.versionLabel")} labelFor="action-function-version">
            <InputGroup id="action-function-version" readOnly value={functionVersion} />
          </FormGroup>
          <FormGroup label={i18n.t("detail.description")} labelFor="action-function-description">
            <InputGroup
              disabled={saving}
              id="action-function-description"
              value={functionDescription}
              onChange={(event) => setFunctionDescription(event.currentTarget.value)}
            />
          </FormGroup>
          {functionId ? (
            <FormGroup
              label={i18n.t("actionDetail.rules.functionInputs")}
              helperText={i18n.t("actionDetail.rules.functionInputsHelp")}
            >
              <div className="action-type-function-dialog__mappings">
                {(selectedFunctionDefinition?.inputs
                  ?? functionMappings.map((mapping) => ({
                    id: mapping.functionInputId,
                    type: "unknown" as const,
                    required: true
                  }))).map((input) => (
                    <label key={input.id}>
                      <span>
                        <strong>{input.id}</strong>
                        <Tag minimal>{input.type}</Tag>
                        {input.required ? <Tag minimal intent="warning">{i18n.t("actionDetail.forms.required")}</Tag> : null}
                      </span>
                      <HTMLSelect
                        aria-label={`${i18n.t("actionDetail.rules.functionInputParameter")} ${input.id}`}
                        disabled={saving}
                        fill
                        value={functionMappings.find((mapping) => mapping.functionInputId === input.id)?.parameterId ?? ""}
                        onChange={(event) => updateFunctionMapping(input.id, event.currentTarget.value)}
                      >
                        <option value="">{i18n.t("actionDetail.rules.selectActionParameter")}</option>
                        {parameters.filter((parameter) => actionParameterSupportsFunctionInput(parameter, input)).map((parameter) => (
                          <option key={parameter.id} value={parameter.id}>
                            {parameter.label ?? parameter.id} · {parameter.type}
                          </option>
                        ))}
                      </HTMLSelect>
                    </label>
                  ))}
              </div>
            </FormGroup>
          ) : null}
          {actionType.ontology.effectObjectTypes.length ? (
            <FormGroup
              label={i18n.t("actionDetail.rules.functionProvenance")}
              helperText={i18n.t("actionDetail.rules.functionProvenanceHelp")}
            >
              <div className="action-type-function-dialog__provenance">
                {actionType.ontology.effectObjectTypes.map((objectTypeId) => (
                  <Checkbox
                    checked={functionProvenanceObjectTypeIds.includes(objectTypeId)}
                    disabled={saving}
                    key={objectTypeId}
                    label={objectTypeId}
                    onChange={(event) => setFunctionProvenanceObjectTypeIds((current) =>
                      event.currentTarget.checked
                        ? [...new Set([...current, objectTypeId])]
                        : current.filter((candidate) => candidate !== objectTypeId)
                    )}
                  />
                ))}
              </div>
            </FormGroup>
          ) : null}
          {!selectableFunctions.length ? (
            <Callout intent="warning" icon="warning-sign">
              {i18n.t("actionTypeWizard.functionEmpty")}
            </Callout>
          ) : null}
          <Checkbox
            disabled={saving}
            checked={functionAutoUpgrade}
            label={i18n.t("actionTypeWizard.autoUpgrade")}
            onChange={(event) => {
              const checked = event.currentTarget.checked;
              setFunctionAutoUpgrade(checked);
              if (checked && !functionVersionRange.trim()) {
                setFunctionVersionRange(`^${functionVersion.trim()}`);
              }
            }}
          />
          {functionAutoUpgrade ? (
            <FormGroup
              helperText={i18n.t("actionDetail.rules.functionVersionRangeHelp")}
              label={i18n.t("actionDetail.rules.functionVersionRange")}
              labelFor="action-function-version-range"
            >
              <InputGroup
                disabled={saving}
                id="action-function-version-range"
                placeholder="^1.2.0"
                value={functionVersionRange}
                onChange={(event) => setFunctionVersionRange(event.currentTarget.value)}
              />
            </FormGroup>
          ) : null}
          {effects.find((effect) => effect.id === functionEffectId)?.function?.batchExecution ? (
            <Callout icon="multi-select">
              {i18n.t("actionTypeWizard.batchExecutionAvailable")}
            </Callout>
          ) : null}
          {error ? <Callout intent="danger">{error}</Callout> : null}
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button disabled={saving} text={i18n.t("common.cancel")} onClick={() => setFunctionDialogOpen(false)} />
            <Button
              disabled={
                saving
                || !functionId.trim()
                || !functionVersion.trim()
                || !functionInputsComplete
                || (functionAutoUpgrade && !functionVersionRange.trim())
              }
              intent="primary"
              loading={saving}
              text={i18n.t("actionDetail.metadata.createDraft")}
              onClick={() => void saveFunctionRule()}
            />
          </div>
        </div>
      </LocalizedDialog>

      <LocalizedDialog
        isOpen={canEdit && scheduleDialogOpen}
        title={i18n.t(scheduleEffectId
          ? "actionDetail.rules.schedule.edit"
          : "actionDetail.rules.schedule.add")}
        onClose={() => !saving && setScheduleDialogOpen(false)}
      >
        <div className={Classes.DIALOG_BODY}>
          <Callout icon="info-sign">
            {i18n.t("actionDetail.rules.schedule.help")}
          </Callout>
          {scheduleCatalogStatus === "unavailable" ? (
            <Callout icon="offline" intent="warning">
              {i18n.t("actionDetail.rules.schedule.unavailable")}
            </Callout>
          ) : null}
          <FormGroup label={i18n.t("actionDetail.rules.schedule.projectSchedule")} labelFor="action-schedule-rid">
            <HTMLSelect
              disabled={saving || !projectId || scheduleCatalogStatus !== "ready"}
              fill
              id="action-schedule-rid"
              value={scheduleRid}
              onChange={(event) => {
                const nextRid = event.currentTarget.value;
                setScheduleRid(nextRid);
                const selected = scheduleCatalog.find((schedule) => schedule.scheduleRid === nextRid);
                setScheduleMappings(selected?.parameters.map((parameter) => ({
                  scheduleParameterId: parameter.id,
                  parameterId: ""
                })) ?? []);
              }}
            >
              <option value="">
                {!projectId
                  ? i18n.t("actionDetail.rules.schedule.selectProjectFirst")
                  : scheduleCatalogStatus === "loading"
                    ? i18n.t("actionDetail.rules.schedule.loading")
                    : scheduleCatalogStatus === "unavailable"
                      ? i18n.t("actionDetail.rules.schedule.unavailableOption")
                      : i18n.t("actionDetail.rules.schedule.select")}
              </option>
              {scheduleRid && !scheduleCatalog.some((schedule) => schedule.scheduleRid === scheduleRid)
                ? <option value={scheduleRid}>{scheduleRid} ({i18n.t("common.notAvailable")})</option>
                : null}
              {scheduleCatalog.map((schedule) =>
                <option key={schedule.scheduleRid} value={schedule.scheduleRid}>
                  {schedule.name ?? schedule.scheduleRid}
                </option>
              )}
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("table.name")} labelFor="action-schedule-description">
            <InputGroup
              disabled={saving}
              id="action-schedule-description"
              value={scheduleDescription}
              onChange={(event) => setScheduleDescription(event.currentTarget.value)}
            />
          </FormGroup>
          <FormGroup label={i18n.t("actionDetail.rules.schedule.parameters")}>
            <div className="action-rule-mapping-editor">
              {scheduleMappings.map((mapping, index) => (
                <div className="action-rule-mapping-row" key={`${index}-${mapping.scheduleParameterId}`}>
                  <InputGroup
                    disabled={saving}
                    aria-label={i18n.t("actionDetail.rules.schedule.parameterId")}
                    placeholder={i18n.t("actionDetail.rules.schedule.parameter")}
                    value={mapping.scheduleParameterId}
                    onChange={(event) => setScheduleMappings((current) =>
                      current.map((candidate, itemIndex) =>
                        itemIndex === index
                          ? { ...candidate, scheduleParameterId: event.currentTarget.value }
                          : candidate
                      )
                    )}
                  />
                  <HTMLSelect
                    disabled={saving}
                    aria-label={i18n.t("actionDetail.rules.schedule.actionParameter")}
                    value={mapping.parameterId}
                    onChange={(event) => setScheduleMappings((current) =>
                      current.map((candidate, itemIndex) =>
                        itemIndex === index
                          ? { ...candidate, parameterId: event.currentTarget.value }
                          : candidate
                      )
                    )}
                  >
                    <option value="">{i18n.t("actionDetail.rules.schedule.selectActionParameter")}</option>
                    {parameters.map((parameter) =>
                      <option key={parameter.id} value={parameter.id}>{parameter.label}</option>
                    )}
                  </HTMLSelect>
                  <Button
                    disabled={saving}
                    aria-label={i18n.t("actionDetail.rules.schedule.removeParameter")}
                    icon="cross"
                    minimal
                    onClick={() => setScheduleMappings((current) =>
                      current.filter((_, itemIndex) => itemIndex !== index)
                    )}
                  />
                </div>
              ))}
              <Button
                disabled={saving}
                icon="add"
                minimal
                text={i18n.t("actionDetail.rules.schedule.addParameter")}
                onClick={() => setScheduleMappings((current) => [
                  ...current,
                  { scheduleParameterId: "", parameterId: "" }
                ])}
              />
            </div>
          </FormGroup>
          {error ? <Callout intent="danger">{error}</Callout> : null}
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button disabled={saving} text={i18n.t("common.cancel")} onClick={() => setScheduleDialogOpen(false)} />
            <Button
              intent="primary"
              loading={saving}
              disabled={
                saving
                || scheduleCatalogStatus !== "ready"
                || !scheduleCatalog.some((schedule) => schedule.scheduleRid === scheduleRid)
                || scheduleMappings.some((mapping) =>
                !mapping.scheduleParameterId.trim() || !mapping.parameterId
                )
              }
              text={i18n.t("common.save")}
              onClick={() => void saveScheduleRule()}
            />
          </div>
        </div>
      </LocalizedDialog>

      <LocalizedDialog isOpen={canEdit && linkDialogOpen} title={i18n.t("actionTypeWizard.tab.link")} onClose={() => !saving && setLinkDialogOpen(false)}>
        <div className={Classes.DIALOG_BODY}>
          <FormGroup label={i18n.t("actionTypeWizard.objectOperation")} labelFor="action-link-kind">
            <HTMLSelect
              disabled={saving}
              fill
              id="action-link-kind"
              value={linkKind}
              onChange={(event) => setLinkKind(event.currentTarget.value as "create_link" | "delete_link")}
            >
              <option value="create_link">{i18n.t("actionTypeWizard.linkOperationCreate")}</option>
              <option value="delete_link">{i18n.t("actionTypeWizard.linkOperationDelete")}</option>
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("actionTypeWizard.linkTypeLabel")} labelFor="action-link-type">
            <HTMLSelect disabled={saving} fill id="action-link-type" value={linkTypeId} onChange={(event) => setLinkTypeId(event.currentTarget.value)}>
              <option value="">{i18n.t("actionTypeWizard.selectLinkType")}</option>
              {linkTypes.map((linkType) => <option key={linkType.id} value={linkType.id}>{linkType.id}</option>)}
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("table.name")} labelFor="action-link-description">
            <InputGroup disabled={saving} id="action-link-description" value={linkDescription} onChange={(event) => setLinkDescription(event.currentTarget.value)} />
          </FormGroup>
          {error ? <Callout intent="danger">{error}</Callout> : null}
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button disabled={saving} text={i18n.t("common.cancel")} onClick={() => setLinkDialogOpen(false)} />
            <Button
              disabled={saving || !linkTypes.some((candidate) => candidate.id === linkTypeId)}
              intent="primary"
              loading={saving}
              text={i18n.t("actionDetail.metadata.createDraft")}
              onClick={() => void saveLinkRule()}
            />
          </div>
        </div>
      </LocalizedDialog>

      <LocalizedDialog
        isOpen={canEdit && interfaceDialogOpen}
        title={i18n.t("actionTypeWizard.tab.interface")}
        onClose={() => !saving && setInterfaceDialogOpen(false)}
      >
        <div className={Classes.DIALOG_BODY}>
          <FormGroup label={i18n.t("actionTypeWizard.objectOperation")} labelFor="action-interface-kind">
            <HTMLSelect
              disabled={saving}
              fill
              id="action-interface-kind"
              value={interfaceKind}
              onChange={(event) => setInterfaceKind(event.currentTarget.value as typeof interfaceKind)}
            >
              <option value="create_interface">{i18n.t("actionTypeWizard.interfaceOperationCreate")}</option>
              <option value="update_interface">{i18n.t("actionTypeWizard.interfaceOperationUpdate")}</option>
              <option value="delete_interface">{i18n.t("actionTypeWizard.interfaceOperationDelete")}</option>
              <option value="create_interface_link">{i18n.t("actionTypeWizard.interfaceOperationCreateLink")}</option>
              <option value="delete_interface_link">{i18n.t("actionTypeWizard.interfaceOperationDeleteLink")}</option>
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("actionTypeWizard.interfaceLabel")} labelFor="action-interface-id">
            <HTMLSelect
              disabled={saving}
              fill
              id="action-interface-id"
              value={interfaceId}
              onChange={(event) => {
                setInterfaceId(event.currentTarget.value);
                setInterfacePropertyIds([]);
                setInterfaceLinkConstraintId("");
              }}
            >
              <option value="">{i18n.t("actionTypeWizard.selectInterface")}</option>
              {interfaces.map((ontologyInterface) =>
                <option key={ontologyInterface.id} value={ontologyInterface.id}>{ontologyInterface.id}</option>
              )}
            </HTMLSelect>
          </FormGroup>
          <FormGroup label={i18n.t("table.name")} labelFor="action-interface-description">
            <InputGroup
              disabled={saving}
              id="action-interface-description"
              value={interfaceDescription}
              onChange={(event) => setInterfaceDescription(event.currentTarget.value)}
            />
          </FormGroup>
          {interfaceLinkRule ? (
            <FormGroup label={i18n.t("actionTypeWizard.interfaceLinkConstraint")} labelFor="action-interface-link-constraint">
              <HTMLSelect
                disabled={saving}
                fill
                id="action-interface-link-constraint"
                value={interfaceLinkConstraintId}
                onChange={(event) => setInterfaceLinkConstraintId(event.currentTarget.value)}
              >
                <option value="">{i18n.t("actionTypeWizard.selectInterfaceLinkConstraint")}</option>
                {interfaceLinkConstraints.map((constraint) => (
                  <option key={constraint.id} value={constraint.id}>{constraint.id} → {constraint.targetId}</option>
                ))}
              </HTMLSelect>
            </FormGroup>
          ) : null}
          {!["delete_interface", "create_interface_link", "delete_interface_link"].includes(interfaceKind) ? (
            <FormGroup label={i18n.t("actionTypeWizard.objectProperties")}>
              {(interfaceContract?.propertyIds ?? []).map((propertyId) => (
                  <Checkbox
                    disabled={saving}
                    checked={interfacePropertyIds.includes(propertyId)}
                    key={propertyId}
                    label={propertyId}
                    onChange={(event) => setInterfacePropertyIds((current) => event.currentTarget.checked
                      ? [...current, propertyId]
                      : current.filter((candidate) => candidate !== propertyId)
                    )}
                  />
                ))}
            </FormGroup>
          ) : null}
          {error ? <Callout intent="danger">{error}</Callout> : null}
        </div>
        <div className={Classes.DIALOG_FOOTER}>
          <div className={Classes.DIALOG_FOOTER_ACTIONS}>
            <Button disabled={saving} text={i18n.t("common.cancel")} onClick={() => setInterfaceDialogOpen(false)} />
            <Button
              disabled={
                saving
                || !selectedInterface
                || (interfaceLinkRule
                  ? !selectedInterfaceLinkConstraint
                  : interfaceKind !== "delete_interface" && !interfacePropertyIds.length)
              }
              intent="primary"
              loading={saving}
              text={i18n.t("actionDetail.metadata.createDraft")}
              onClick={() => void saveInterfaceRule()}
            />
          </div>
        </div>
      </LocalizedDialog>
    </>
  );
}

function isEditableKind(kind: ActionType["effects"][number]["kind"] | undefined): kind is EditableOntologyRuleKind {
  return Boolean(kind && RULE_KINDS.includes(kind as EditableOntologyRuleKind));
}

function humanize(value: string): string {
  return value.replace(/[_-]+/g, " ").replace(/\b\w/g, (character) => character.toUpperCase());
}
