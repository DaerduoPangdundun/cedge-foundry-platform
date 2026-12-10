import { Button, Icon, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState } from "react";
import type { MessageKey } from "../../../../../i18n";
import { useI18n } from "../../../../../i18n/context";
import type { LogicBlockDefinition, LogicParameterDefinition, OntologyRegistryResponse, RegistryObjectType } from "../../../../../shared/types";
import { logicDisplayText } from "../../../shared/logic-format";
import {
  applyLogicBlockTool,
  buildFormattedSearchOutputFields,
  buildFormattedSearchOutputSummary,
  buildLogicBlockToolSpecs,
  buildSemanticSearchFields,
  buildSemanticSearchSummary,
  initialBlockToolState,
  logicBlockStateClassName,
  restoreLogicBlock,
  type CanvasFieldModel,
  type LogicBlockToolId,
  type LogicBlockToolState
} from "../shared/BlockToolModel";
import { EditableBlockTitle } from "../shared/EditableBlockTitle";
import type { LogicInputPatch } from "../shared/InputInterfaceCard";
import { LogicInputInterfaceCard } from "../shared/InputInterfaceCard";

const SEMANTIC_OBJECT_SET_FIELD_KEY = "logic.objectSet";
const SEMANTIC_PROPERTY_TO_SEARCH_FIELD_KEY = "logic.propertyToSearch";
const SEMANTIC_RETURNED_OBJECTS_FIELD_KEY = "logic.numberReturnedObjects";
const SEMANTIC_QUERY_FIELD_KEY = "logic.query";

type SemanticObjectSetPropertyOption = {
  id: string;
  label: string;
  type: string;
};

export function useLogicBlockTools(summary: string, actions: { onCopy?: () => void; onRun?: () => void; onTest?: () => void } = {}) {
  const [state, setState] = useState<LogicBlockToolState>(initialBlockToolState);
  const [noticeKey, setNoticeKey] = useState<MessageKey | null>(null);

  useEffect(() => {
    if (!noticeKey) return;
    const timeout = window.setTimeout(() => setNoticeKey(null), noticeKey === "logic.blockToolCopied" ? 1800 : 2400);
    return () => window.clearTimeout(timeout);
  }, [noticeKey]);

  const handleTool = (tool: LogicBlockToolId) => {
    const result = applyLogicBlockTool(state, tool);
    if (result.testBlock) {
      actions.onTest?.();
    }
    if (result.runPreview) {
      actions.onRun?.();
    }
    if (result.copySummary) {
      actions.onCopy?.();
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        void navigator.clipboard.writeText(summary).catch(() => undefined);
      }
    }
    setState(result.state);
    setNoticeKey(result.noticeKey);
  };

  const restore = () => {
    const result = restoreLogicBlock(state);
    setState(result.state);
    setNoticeKey(result.noticeKey);
  };

  return {
    handleTool,
    noticeKey,
    restore,
    state,
    statusNoticeKey: noticeKey === "logic.blockToolCopied" ? null : noticeKey
  };
}

export function BlockToolButtonRow({
  blockLabel,
  includeCollapse = false,
  noticeKey,
  state,
  onTool
}: {
  blockLabel: string;
  includeCollapse?: boolean;
  noticeKey?: MessageKey | null;
  state: LogicBlockToolState;
  onTool: (tool: LogicBlockToolId) => void;
}) {
  const i18n = useI18n();
  const tools = buildLogicBlockToolSpecs(state, includeCollapse);
  const showCopyToast = noticeKey === "logic.blockToolCopied";

  return (
    <div className="logic-builder-block-tools">
      {tools.map((tool) => {
        const label = i18n.t(tool.labelKey);
        return (
          <Button
            active={tool.pressed}
            aria-label={`${blockLabel}: ${label}`}
            aria-pressed={tool.toggle ? Boolean(tool.pressed) : undefined}
            data-tool={tool.id}
            icon={tool.icon as never}
            key={tool.id}
            minimal
            small
            title={label}
            onClick={(event) => {
              event.stopPropagation();
              onTool(tool.id);
            }}
          />
        );
      })}
      {showCopyToast ? (
        <span className="logic-builder-block-toast" role="status">
          <Icon icon="tick-circle" />
          {i18n.t(noticeKey)}
        </span>
      ) : null}
    </div>
  );
}

export function LogicBlockRemovedPlaceholder({
  blockLabel,
  onRestore
}: {
  blockLabel: string;
  onRestore: () => void;
}) {
  const i18n = useI18n();
  return (
    <article className="logic-builder-block-removed">
      <Icon icon="disable" />
      <div>
        <strong>{i18n.t("logic.blockRemovedTitle")}</strong>
        <span>{blockLabel}</span>
        <small>{i18n.t("logic.blockRemovedDescription")}</small>
      </div>
      <Button data-tool="restore" icon="undo" minimal small onClick={onRestore}>
        {i18n.t("logic.blockToolRestore")}
      </Button>
    </article>
  );
}

export function SemanticSearchInputCard({
  inputs,
  ontology,
  onAddInput,
  onRemoveInput,
  onReorderInput,
  onUpdateInput
}: {
  inputs: LogicParameterDefinition[];
  ontology?: OntologyRegistryResponse | null;
  onAddInput: () => void;
  onRemoveInput: (index: number) => void;
  onReorderInput: (fromIndex: number, toIndex: number) => void;
  onUpdateInput: (index: number, patch: LogicInputPatch) => void;
}) {
  return (
    <LogicInputInterfaceCard
      inputs={inputs}
      ontology={ontology}
      variant="semantic"
      onAddInput={onAddInput}
      onRemoveInput={onRemoveInput}
      onReorderInput={onReorderInput}
      onUpdateInput={onUpdateInput}
    />
  );
}

export function SemanticSearchBlock({
  blockLabel,
  configured = false,
  inputs = [],
  ontology,
  semanticSearch,
  onBlockLabelChange,
  onConfigurationChange,
  onCopyBlock
}: {
  blockLabel?: string;
  configured?: boolean;
  inputs?: LogicParameterDefinition[];
  ontology?: OntologyRegistryResponse | null;
  semanticSearch?: LogicBlockDefinition["semanticSearch"];
  onBlockLabelChange?: (label: string) => void;
  onConfigurationChange?: (configuration: NonNullable<LogicBlockDefinition["semanticSearch"]>) => void;
  onCopyBlock?: () => void;
}) {
  const i18n = useI18n();
  const displayLabel = blockLabel ?? i18n.t("logic.semanticSearch");
  const objectSetOptions = useMemo(() => buildSemanticObjectSetOptions(ontology, i18n), [ontology, i18n]);
  const configuredObjectSet = configured ? semanticConfiguredObjectSetOption(objectSetOptions, semanticSearch) : null;
  const initialObjectSetId = configured ? configuredObjectSet?.id ?? objectSetOptions[0]?.id ?? "" : "";
  const [selectedObjectSetId, setSelectedObjectSetId] = useState(initialObjectSetId);
  const [objectMenuOpen, setObjectMenuOpen] = useState(false);
  const [objectQuery, setObjectQuery] = useState("");
  const [propertyMenuOpen, setPropertyMenuOpen] = useState(false);
  const [selectedPropertyId, setSelectedPropertyId] = useState(configured ? configuredObjectSet?.property ?? objectSetOptions[0]?.property ?? "" : "");
  const [returnedObjectsMenuOpen, setReturnedObjectsMenuOpen] = useState(false);
  const [returnedObjectsValue, setReturnedObjectsValue] = useState(configured ? semanticReturnedObjectCountValue(semanticSearch) : "");
  const [queryValue, setQueryValue] = useState(configured ? semanticSearch?.queryRef ?? firstInputQueryRef(inputs) : "");
  const selectedObjectSet = selectedObjectSetId
    ? objectSetOptions.find((option) => option.id === selectedObjectSetId) ?? null
    : configured ? objectSetOptions[0] ?? null : null;
  const fields = buildSemanticSearchFields(configured, i18n.t, selectedObjectSet?.label);
  const detailFields = fields.filter((field) =>
    field.labelKey === SEMANTIC_PROPERTY_TO_SEARCH_FIELD_KEY || field.labelKey !== SEMANTIC_OBJECT_SET_FIELD_KEY
  );
  const blockTools = useLogicBlockTools(
    buildSemanticSearchSummary(configured, i18n.t, selectedObjectSet?.label),
    { onCopy: onCopyBlock }
  );
  const incompatibleVariables = inputs.filter((input) => input.type !== "object_set");
  const compatibleVariables = inputs.filter((input) => input.type === "object_set");
  const filteredObjectSetOptions = useMemo(() => {
    const normalized = objectQuery.trim().toLowerCase();
    if (!normalized) return objectSetOptions;
    return objectSetOptions.filter((option) =>
      `${option.label} ${option.description} ${option.source}`.toLowerCase().includes(normalized)
    );
  }, [objectQuery, objectSetOptions]);
  const propertyField = detailFields.find((field) => field.labelKey === SEMANTIC_PROPERTY_TO_SEARCH_FIELD_KEY);
  const returnedObjectsField = detailFields.find((field) => field.labelKey === SEMANTIC_RETURNED_OBJECTS_FIELD_KEY);
  const queryField = detailFields.find((field) => field.labelKey === SEMANTIC_QUERY_FIELD_KEY);
  const selectedProperty = selectedObjectSet?.properties.find((property) => property.id === selectedPropertyId) ?? null;
  const selectedObjectSetDisplayLabel = configured && configuredObjectSet && selectedObjectSet?.id === configuredObjectSet.id
    ? semanticSearch?.objectSetDisplayLabel ?? selectedObjectSet.label
    : selectedObjectSet?.label ?? null;
  const remainingDetailFields = detailFields.filter((field) => field.labelKey !== SEMANTIC_PROPERTY_TO_SEARCH_FIELD_KEY);
  const fieldsAfterCustomControls = remainingDetailFields.filter((field) =>
    field.labelKey !== SEMANTIC_RETURNED_OBJECTS_FIELD_KEY && field.labelKey !== SEMANTIC_QUERY_FIELD_KEY
  );
  const publishConfiguration = (patch: Partial<NonNullable<LogicBlockDefinition["semanticSearch"]>>) => {
    onConfigurationChange?.({ ...(semanticSearch ?? {}), ...patch });
  };

  useEffect(() => {
    if (!configured) return;
    const configuredOption = semanticConfiguredObjectSetOption(objectSetOptions, semanticSearch);
    if (configuredOption) {
      if (selectedObjectSetId !== configuredOption.id) setSelectedObjectSetId(configuredOption.id);
      if (!selectedPropertyId || selectedPropertyId !== configuredOption.property) setSelectedPropertyId(configuredOption.property);
      const returnedCount = semanticReturnedObjectCountValue(semanticSearch);
      if (returnedCount && returnedObjectsValue !== returnedCount) setReturnedObjectsValue(returnedCount);
      if (semanticSearch?.queryRef && queryValue !== semanticSearch.queryRef) setQueryValue(semanticSearch.queryRef);
      return;
    }
    if (!selectedObjectSetId && objectSetOptions[0]) setSelectedObjectSetId(objectSetOptions[0].id);
    if (!selectedPropertyId && selectedObjectSet?.property) setSelectedPropertyId(selectedObjectSet.property);
    if (!returnedObjectsValue) setReturnedObjectsValue(semanticReturnedObjectCountValue(semanticSearch));
    if (!queryValue) setQueryValue(firstInputQueryRef(inputs));
  }, [
    configured,
    inputs,
    objectSetOptions,
    queryValue,
    returnedObjectsValue,
    selectedObjectSet,
    selectedObjectSetId,
    selectedPropertyId,
    semanticSearch
  ]);

  if (blockTools.state.removed) {
    return <LogicBlockRemovedPlaceholder blockLabel={displayLabel} onRestore={blockTools.restore} />;
  }
  const stateClassName = logicBlockStateClassName(blockTools.state);
  return (
    <article
      className={[
        "logic-builder-semantic-block",
        configured ? "is-configured" : null,
        stateClassName
      ].filter(Boolean).join(" ")}
    >
      <span className="logic-builder-block-description">{i18n.t("logic.addDescription")}</span>
      <span className="logic-builder-block-handle" aria-hidden="true">
        ::
      </span>
      <header>
        <div className="logic-builder-semantic-title">
          <Icon icon="search" />
          <EditableBlockTitle
            disabled={blockTools.state.disabled || !onBlockLabelChange}
            fallback={i18n.t("logic.semanticSearch")}
            value={displayLabel}
            onChange={(label) => onBlockLabelChange?.(label)}
          />
          <Tag minimal>{i18n.t("logic.object")}</Tag>
        </div>
        {configured ? null : (
          <Tag className="logic-builder-output-badge" minimal>
            {i18n.t("logic.output")}
          </Tag>
        )}
        <BlockToolButtonRow blockLabel={displayLabel} noticeKey={blockTools.noticeKey} state={blockTools.state} onTool={blockTools.handleTool} />
      </header>
      {blockTools.statusNoticeKey ? <p className="logic-builder-block-status" role="status">{i18n.t(blockTools.statusNoticeKey)}</p> : null}

      <div className="logic-builder-semantic-body">
        <SemanticObjectSetField
          compatibleVariables={compatibleVariables}
          disabled={blockTools.state.disabled}
          filteredOptions={filteredObjectSetOptions}
          incompatibleVariables={incompatibleVariables}
          objectMenuOpen={objectMenuOpen}
          objectQuery={objectQuery}
          placeholder={fields.find((field) => field.labelKey === SEMANTIC_OBJECT_SET_FIELD_KEY)?.placeholder ?? i18n.t("logic.selectVariable")}
          selectedObjectSet={selectedObjectSet}
          selectedObjectSetLabel={selectedObjectSetDisplayLabel}
          onClose={() => setObjectMenuOpen(false)}
          onObjectQueryChange={setObjectQuery}
          onOpen={() => setObjectMenuOpen((current) => !current)}
          onSelect={(objectSetId) => {
            const nextObjectSet = objectSetOptions.find((option) => option.id === objectSetId);
            setSelectedObjectSetId(objectSetId);
            setSelectedPropertyId("");
            setObjectMenuOpen(false);
            setObjectQuery("");
            publishConfiguration({
              objectSetId,
              objectSetDisplayLabel: nextObjectSet?.label,
              propertyId: nextObjectSet?.property,
              queryRef: queryValue || firstInputQueryRef(inputs)
            });
          }}
        />
        {propertyField ? (
          <SemanticPropertyField
            field={propertyField}
            menuOpen={propertyMenuOpen}
            objectSet={selectedObjectSet}
            selectedProperty={selectedProperty}
            onOpen={() => setPropertyMenuOpen((current) => !current)}
            onClose={() => setPropertyMenuOpen(false)}
            onSelect={(propertyId) => {
              setSelectedPropertyId(propertyId);
              setPropertyMenuOpen(false);
              publishConfiguration({ propertyId });
            }}
          />
        ) : null}
        {returnedObjectsField ? (
          <SemanticReturnedObjectsField
            field={returnedObjectsField}
            incompatibleVariables={incompatibleVariables}
            menuOpen={returnedObjectsMenuOpen}
            value={returnedObjectsValue}
            onOpen={() => setReturnedObjectsMenuOpen((current) => !current)}
            onSelectManualValue={() => {
              setReturnedObjectsValue("2");
              setReturnedObjectsMenuOpen(false);
              publishConfiguration({ returnedObjectCount: 2 });
            }}
          />
        ) : null}
        {queryField ? (
          <SemanticQueryField
            field={queryField}
            value={queryValue}
            onSelectQueryRef={() => {
              const queryRef = semanticSearch?.queryRef ?? firstInputQueryRef(inputs);
              setQueryValue(queryRef);
              publishConfiguration({ queryRef });
            }}
          />
        ) : null}
        {configured ? (
          <GovernedCitationContractEditor
            configuration={semanticSearch?.citations}
            disabled={blockTools.state.disabled}
            properties={selectedObjectSet?.properties ?? []}
            onChange={(citations) => publishConfiguration({ citations })}
          />
        ) : null}
        {fieldsAfterCustomControls.map((field) => (
          <SemanticBlockField
            icon={field.icon}
            key={field.labelKey}
            label={i18n.t(field.labelKey)}
            placeholder={field.placeholder}
            prefix={field.prefix}
            stepped={field.stepped}
          />
        ))}
      </div>
    </article>
  );
}

function GovernedCitationContractEditor({
  configuration,
  disabled,
  properties,
  onChange
}: {
  configuration: NonNullable<LogicBlockDefinition["semanticSearch"]>["citations"];
  disabled: boolean;
  properties: SemanticObjectSetPropertyOption[];
  onChange: (configuration: NonNullable<NonNullable<LogicBlockDefinition["semanticSearch"]>["citations"]> | undefined) => void;
}) {
  const i18n = useI18n();
  const enabled = Boolean(configuration);
  const publishMapping = (
    key: keyof NonNullable<typeof configuration>,
    value: string | string[]
  ) => {
    if (!configuration) return;
    onChange({ ...configuration, [key]: value });
  };
  return (
    <section className="logic-builder-citation-contract">
      <label className="logic-builder-toggle-row">
        <input
          checked={enabled}
          disabled={disabled}
          type="checkbox"
          onChange={(event) => onChange(event.currentTarget.checked ? emptyCitationContract() : undefined)}
        />
        <span>{i18n.t("logic.citations.requireGoverned")}</span>
      </label>
      {!configuration ? null : (
        <div className="logic-builder-citation-contract-fields">
          <p>{i18n.t("logic.citations.governanceHelp")}</p>
          {citationPropertyMappings().map(({ key, labelKey, required }) => (
            <label className="logic-builder-citation-property" key={key}>
              <span>{i18n.t(labelKey)} <small>{required ? i18n.t("logic.citations.required") : i18n.t("logic.citations.optional")}</small></span>
              <select disabled={disabled} value={String(configuration[key] ?? "")} onChange={(event) => publishMapping(key, event.currentTarget.value)}>
                <option value="">{i18n.t("logic.citations.selectProperty")}</option>
                {properties.map((property) => <option key={property.id} value={property.id}>{property.label}</option>)}
              </select>
            </label>
          ))}
          {configuration.statusPropertyId ? (
            <label className="logic-builder-citation-property">
              <span>{i18n.t("logic.citations.allowedStatusValues")} <small>{i18n.t("logic.citations.commaSeparatedRequired")}</small></span>
              <input disabled={disabled} value={(configuration.allowedStatusValues ?? []).join(", ")} onChange={(event) => publishMapping("allowedStatusValues", csvValues(event.currentTarget.value))} />
            </label>
          ) : null}
          {configuration.sensitivityPropertyId ? (
            <label className="logic-builder-citation-property">
              <span>{i18n.t("logic.citations.allowedSensitivityValues")} <small>{i18n.t("logic.citations.commaSeparatedRequired")}</small></span>
              <input disabled={disabled} value={(configuration.allowedSensitivityValues ?? []).join(", ")} onChange={(event) => publishMapping("allowedSensitivityValues", csvValues(event.currentTarget.value))} />
            </label>
          ) : null}
        </div>
      )}
    </section>
  );
}

function emptyCitationContract(): NonNullable<NonNullable<LogicBlockDefinition["semanticSearch"]>["citations"]> {
  return {
    documentIdPropertyId: "",
    chunkIdPropertyId: "",
    titlePropertyId: "",
    versionPropertyId: "",
    sourceUriPropertyId: "",
    citationLabelPropertyId: "",
    allowedSourceUriSchemes: ["https"]
  };
}

function citationPropertyMappings(): Array<{
  key: "documentIdPropertyId" | "chunkIdPropertyId" | "titlePropertyId" | "versionPropertyId" | "sourceUriPropertyId" | "citationLabelPropertyId" | "effectiveDatePropertyId" | "checksumPropertyId" | "statusPropertyId" | "sensitivityPropertyId";
  labelKey: MessageKey;
  required: boolean;
}> {
  return [
    { key: "documentIdPropertyId", labelKey: "logic.citations.documentId", required: true },
    { key: "chunkIdPropertyId", labelKey: "logic.citations.chunkId", required: true },
    { key: "titlePropertyId", labelKey: "logic.citations.documentTitle", required: true },
    { key: "versionPropertyId", labelKey: "logic.citations.version", required: true },
    { key: "sourceUriPropertyId", labelKey: "logic.citations.sourceUri", required: true },
    { key: "citationLabelPropertyId", labelKey: "logic.citations.citationLabel", required: true },
    { key: "effectiveDatePropertyId", labelKey: "logic.citations.effectiveDate", required: false },
    { key: "checksumPropertyId", labelKey: "logic.citations.checksum", required: false },
    { key: "statusPropertyId", labelKey: "logic.citations.approvalStatus", required: false },
    { key: "sensitivityPropertyId", labelKey: "logic.citations.sensitivity", required: false }
  ];
}

function csvValues(value: string): string[] {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

export function FormattedSearchOutputBlock({
  blockLabel,
  onBlockLabelChange,
  onCopyBlock
}: {
  blockLabel?: string;
  onBlockLabelChange?: (label: string) => void;
  onCopyBlock?: () => void;
}) {
  const i18n = useI18n();
  const displayLabel = blockLabel ?? i18n.t("logic.findRelevantPartsFormatted");
  const fields = buildFormattedSearchOutputFields(i18n.t);
  const blockTools = useLogicBlockTools(buildFormattedSearchOutputSummary(i18n.t), { onCopy: onCopyBlock });
  if (blockTools.state.removed) {
    return <LogicBlockRemovedPlaceholder blockLabel={displayLabel} onRestore={blockTools.restore} />;
  }
  const stateClassName = logicBlockStateClassName(blockTools.state);
  return (
    <article
      className={[
        "logic-builder-semantic-block",
        "logic-builder-formatted-block",
        "is-configured",
        stateClassName
      ].filter(Boolean).join(" ")}
    >
      <span className="logic-builder-block-handle" aria-hidden="true">
        ::
      </span>
      <header>
        <div className="logic-builder-semantic-title">
          <Icon icon="citation" />
          <EditableBlockTitle
            disabled={blockTools.state.disabled || !onBlockLabelChange}
            fallback={i18n.t("logic.findRelevantPartsFormatted")}
            value={displayLabel}
            onChange={(label) => onBlockLabelChange?.(label)}
          />
          <Tag minimal>
            <Icon icon="citation" /> {i18n.t("logic.string")}
          </Tag>
        </div>
        <BlockToolButtonRow blockLabel={displayLabel} includeCollapse noticeKey={blockTools.noticeKey} state={blockTools.state} onTool={blockTools.handleTool} />
      </header>
      {blockTools.statusNoticeKey ? <p className="logic-builder-block-status" role="status">{i18n.t(blockTools.statusNoticeKey)}</p> : null}

      <div className="logic-builder-semantic-body">
        <label className="logic-builder-toggle-row">
          <span>{i18n.t("logic.includeObjectSetRid")}</span>
          <input disabled={blockTools.state.disabled} readOnly type="checkbox" />
        </label>
        {fields.map((field) => (
          <SemanticBlockField
            icon={field.icon}
            key={field.labelKey}
            label={i18n.t(field.labelKey)}
            placeholder={field.placeholder}
            prefix={field.prefix}
            stepped={field.stepped}
          />
        ))}
        <div className="logic-builder-formatted-add">
          <Button disabled={blockTools.state.disabled} icon="plus" outlined small>{i18n.t("logic.add")}</Button>
        </div>
      </div>
    </article>
  );
}

function SemanticBlockField({
  icon,
  label,
  placeholder,
  prefix,
  stepped
}: {
  icon?: string;
  label: string;
  placeholder: string;
  prefix?: string;
  stepped?: boolean;
}) {
  return (
    <label className="logic-builder-semantic-field">
      <span>{label}</span>
      <div>
        <span className="logic-builder-field-icon">{icon ? <Icon icon={icon as never} /> : null}</span>
        {prefix ? <strong>{prefix}</strong> : <span className="logic-builder-field-prefix" />}
        <select disabled value="">
          <option value="">{placeholder}</option>
        </select>
        {stepped ? (
          <span className="logic-builder-stepper">
            <Icon icon="chevron-up" />
            <Icon icon="chevron-down" />
          </span>
        ) : (
          <Icon icon="caret-down" />
        )}
        {stepped ? <Button icon="cross" minimal small /> : null}
      </div>
    </label>
  );
}

export type SemanticObjectSetOption = {
  description: string;
  icon: string;
  id: string;
  label: string;
  properties: SemanticObjectSetPropertyOption[];
  property: string;
  source: string;
};

export function buildSemanticObjectSetOptions(
  ontology: OntologyRegistryResponse | null | undefined,
  i18n: ReturnType<typeof useI18n>
): SemanticObjectSetOption[] {
  return (ontology?.objectTypes ?? [])
    .filter((objectType) => objectType.id)
    .map((objectType) => semanticObjectSetOptionFromObjectType(objectType, i18n));
}

function semanticConfiguredObjectSetOption(
  options: readonly SemanticObjectSetOption[],
  semanticSearch: LogicBlockDefinition["semanticSearch"] | undefined
): SemanticObjectSetOption | null {
  if (!semanticSearch) return null;
  const configuredObjectSet = semanticSearch.objectSetId
    ? options.find((option) => option.id === semanticSearch.objectSetId) ?? null
    : null;
  if (!configuredObjectSet) return null;
  const configuredProperty = semanticSearch.propertyId
    ? configuredObjectSet.properties.find((property) =>
      property.id === semanticSearch.propertyId || property.label === semanticSearch.propertyId
    ) ?? null
    : null;
  return configuredProperty
    ? { ...configuredObjectSet, property: configuredProperty.id }
    : configuredObjectSet;
}

function semanticReturnedObjectCountValue(semanticSearch: LogicBlockDefinition["semanticSearch"] | undefined): string {
  return semanticSearch?.returnedObjectCount === undefined ? "" : String(semanticSearch.returnedObjectCount);
}

function firstInputQueryRef(inputs: readonly LogicParameterDefinition[]): string {
  return inputs[0]?.id ?? "";
}

function semanticObjectSetOptionFromObjectType(
  objectType: RegistryObjectType,
  i18n: ReturnType<typeof useI18n>
): SemanticObjectSetOption {
  const label = logicDisplayText(objectType.label, i18n, objectType.name ?? objectType.id);
  const objectSetLabel = objectType.pluralName || label;
  const description = logicDisplayText(objectType.description, i18n, objectType.resourceName ?? objectType.id);
  const embeddingProperty = objectType.properties.find((property) => property.id.toLowerCase().includes("embedding"))?.id
    ?? objectType.properties.find((property) => property.type === "vector")?.id
    ?? "embedding";
  return {
    description: description || `${label} object set`,
    icon: objectType.icon ?? "cube",
    id: objectType.id,
    label: objectSetLabel,
    properties: objectType.properties.map((property) => ({
      id: property.id,
      label: logicDisplayText(property.label, i18n, property.id),
      type: property.type
    })),
    property: embeddingProperty,
    source: objectType.projectId ? "project" : "ontology"
  };
}

function SemanticObjectSetField({
  compatibleVariables,
  disabled,
  filteredOptions,
  incompatibleVariables,
  objectMenuOpen,
  objectQuery,
  placeholder,
  selectedObjectSet,
  selectedObjectSetLabel,
  onClose,
  onObjectQueryChange,
  onOpen,
  onSelect
}: {
  compatibleVariables: LogicParameterDefinition[];
  disabled?: boolean;
  filteredOptions: SemanticObjectSetOption[];
  incompatibleVariables: LogicParameterDefinition[];
  objectMenuOpen: boolean;
  objectQuery: string;
  placeholder: string;
  selectedObjectSet: SemanticObjectSetOption | null;
  selectedObjectSetLabel: string | null;
  onClose: () => void;
  onObjectQueryChange: (query: string) => void;
  onOpen: () => void;
  onSelect: (objectSetId: string) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="logic-builder-semantic-object-field">
      <span>{i18n.t("logic.objectSet")}</span>
      <button
        aria-expanded={objectMenuOpen}
        className="logic-builder-semantic-object-trigger"
        disabled={disabled}
        type="button"
        onClick={onOpen}
      >
        <Icon icon={(selectedObjectSet?.icon ?? "cube") as never} />
        <strong>{selectedObjectSetLabel ?? placeholder}</strong>
        {selectedObjectSet ? <small>{selectedObjectSet.source}</small> : null}
        <Icon icon="caret-down" />
      </button>
      {objectMenuOpen ? (
        <div className="logic-builder-semantic-object-menu">
          <header>
            <label>
              <Icon icon="search" />
              <input
                autoFocus
                placeholder={i18n.t("logic.searchBlocks")}
                value={objectQuery}
                onChange={(event) => onObjectQueryChange(event.currentTarget.value)}
              />
            </label>
            <button aria-label={i18n.t("common.close")} type="button" onClick={onClose}>
              <Icon icon="cross" />
            </button>
          </header>
          <div className="logic-builder-semantic-object-menu__body">
            <section>
              <strong>{i18n.t("logic.availableObjectSets")}</strong>
              <button type="button">
                <Icon icon="plus" />
                <span>{i18n.t("logic.createNewObjectSet")}</span>
                <small>{i18n.t("logic.objectSet")}</small>
              </button>
              {compatibleVariables.concat(incompatibleVariables).map((input) => (
                <button key={`input:${input.id}`} type="button">
                  <Icon icon={input.type === "object_set" ? "data-lineage" : "cube"} />
                  <span>{logicDisplayText(input.label, i18n, input.id)}</span>
                  <small>{input.type === "object_set" ? i18n.t("logic.objectSet") : i18n.t("logic.object")}</small>
                </button>
              ))}
            </section>
            <section>
              <label>
                <Icon icon="search" />
                <input
                  placeholder={i18n.t("logic.searchObjectTypes")}
                  value={objectQuery}
                  onChange={(event) => onObjectQueryChange(event.currentTarget.value)}
                />
              </label>
              {filteredOptions.map((option) => (
                <button key={option.id} type="button" onMouseDown={() => onSelect(option.id)}>
                  <Icon icon={option.icon as never} />
                  <span>{option.label}</span>
                  <small>{option.description}</small>
                </button>
              ))}
            </section>
          </div>
        </div>
      ) : null}
      {selectedObjectSet ? (
        <small className="logic-builder-semantic-object-hint">
          {selectedObjectSetLabel ?? selectedObjectSet.label} / {selectedObjectSet.property}
        </small>
      ) : null}
    </div>
  );
}

function SemanticPropertyField({
  field,
  menuOpen,
  objectSet,
  selectedProperty,
  onClose,
  onOpen,
  onSelect
}: {
  field: CanvasFieldModel;
  menuOpen: boolean;
  objectSet: SemanticObjectSetOption | null;
  selectedProperty: SemanticObjectSetPropertyOption | null;
  onClose: () => void;
  onOpen: () => void;
  onSelect: (propertyId: string) => void;
}) {
  const i18n = useI18n();
  const properties = objectSet?.properties ?? [];
  const placeholder = selectedProperty?.label ?? (objectSet ? i18n.t("logic.selectObjectProperty") : field.placeholder);
  return (
    <div className="logic-builder-semantic-property-field">
      <span>{i18n.t(field.labelKey)}</span>
      <button aria-expanded={menuOpen} type="button" onClick={onOpen}>
        <span className="logic-builder-field-icon">{field.icon ? <Icon icon={field.icon as never} /> : null}</span>
        <strong>{field.prefix ?? ""}</strong>
        <span>{placeholder}</span>
        <Icon icon="caret-down" />
      </button>
      {menuOpen ? (
        <div className="logic-builder-semantic-property-menu">
          <label>
            <Icon icon="search" />
            <input autoFocus placeholder={i18n.t("logic.filter")} onBlur={onClose} />
          </label>
          <div>
            {properties.length ? properties.map((property) => (
              <button
                className={selectedProperty?.id === property.id ? "is-selected" : undefined}
                key={property.id}
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault();
                  onSelect(property.id);
                }}
              >
                <span className="logic-builder-property-type">{propertyTypeGlyph(property.type)}</span>
                <span>{property.label}</span>
                {property.type === "vector" ? <Icon icon="search" /> : null}
              </button>
            )) : <small>{i18n.t("logic.selectObjectSet")}</small>}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SemanticReturnedObjectsField({
  field,
  incompatibleVariables,
  menuOpen,
  value,
  onOpen,
  onSelectManualValue
}: {
  field: CanvasFieldModel;
  incompatibleVariables: LogicParameterDefinition[];
  menuOpen: boolean;
  value: string;
  onOpen: () => void;
  onSelectManualValue: () => void;
}) {
  const i18n = useI18n();
  if (value) {
    return (
      <label className="logic-builder-semantic-number-field">
        <span>{i18n.t(field.labelKey)}</span>
        <div>
          <select disabled value={i18n.t("logic.integer")}>
            <option>{i18n.t("logic.integer")}</option>
          </select>
          <input aria-label={i18n.t(field.labelKey)} readOnly value={value} />
          <span className="logic-builder-stepper">
            <Icon icon="chevron-up" />
            <Icon icon="chevron-down" />
          </span>
          <Button icon="cross" minimal small />
        </div>
      </label>
    );
  }
  return (
    <div className="logic-builder-semantic-returned-field">
      <span>{i18n.t(field.labelKey)}</span>
      <button aria-expanded={menuOpen} type="button" onClick={onOpen}>
        <span className="logic-builder-field-icon">{field.icon ? <Icon icon={field.icon as never} /> : null}</span>
        <span>{field.placeholder}</span>
        <Icon icon="caret-down" />
      </button>
      {menuOpen ? (
        <div className="logic-builder-semantic-value-menu">
          <label>
            <Icon icon="search" />
            <input autoFocus placeholder={field.placeholder} />
          </label>
          <button type="button" onMouseDown={(event) => {
            event.preventDefault();
            onSelectManualValue();
          }}>
            <span className="logic-builder-property-type">123</span>
            <span>{i18n.t("logic.manuallyEnterValue")}</span>
            <small>{i18n.t("logic.enterValue")}</small>
          </button>
          <strong>{i18n.t("logic.incompatibleVariables")}</strong>
          {incompatibleVariables.map((input) => (
            <button key={input.id} type="button">
              <Icon icon="cube" />
              <span>{logicDisplayText(input.label, i18n, input.id)}</span>
              <Icon icon="caret-right" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function SemanticQueryField({
  field,
  value,
  onSelectQueryRef
}: {
  field: CanvasFieldModel;
  value: string;
  onSelectQueryRef: () => void;
}) {
  const i18n = useI18n();
  if (value) {
    return (
      <label className="logic-builder-semantic-query-field is-filled">
        <span>{i18n.t(field.labelKey)}</span>
        <button type="button" onClick={onSelectQueryRef}>
          <span className="logic-builder-field-icon">{field.icon ? <Icon icon={field.icon as never} /> : null}</span>
          <strong>{value}</strong>
          <Icon icon="caret-down" />
        </button>
      </label>
    );
  }
  return (
    <label className="logic-builder-semantic-query-field">
      <span>{i18n.t(field.labelKey)}</span>
      <button type="button" onClick={onSelectQueryRef}>
        <span className="logic-builder-field-icon">{field.icon ? <Icon icon={field.icon as never} /> : null}</span>
        <span>{field.placeholder}</span>
        <Icon icon="caret-down" />
      </button>
    </label>
  );
}

function propertyTypeGlyph(type: string): string {
  if (type === "number") return "123";
  if (type === "vector") return "[ ]";
  return "\"\"";
}
