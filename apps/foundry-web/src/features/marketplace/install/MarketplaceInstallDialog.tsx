import { Button, Callout, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useI18n } from "../../../i18n/context";
import { projectEffectiveRole } from "../../../shared/project-records";
import type {
  MarketplaceDependencyGraph,
  MarketplaceInstallationPreflightResponse,
  MarketplaceInstallation,
  MarketplaceLinkedProductInstallationReference,
  MarketplaceLinkedProductAvailability,
  MarketplaceLinkedInstallationCandidate,
  MarketplaceInstallationOperation,
  MarketplaceInstallationBatchPreflightResponse,
  MarketplaceProduct,
  MarketplaceProductInstallationMode,
  MarketplaceInstallationTarget,
  MarketplaceInputPresetSelection,
  MarketplaceStore,
  PlatformProjectResourceRecord,
  PlatformProjectRecord,
} from "../../../shared/types";
import {
  contentOrder,
  findMarketplaceStore,
  generatedDraftCount,
  marketplaceAutoSelectDatasetInputs,
  marketplaceContentLabels,
  marketplaceDatasetInputCandidates,
  marketplaceDatasetInputSchema,
  marketplaceInputDownstreamResources,
  marketplaceProductContentCount,
  marketplaceVersionTransitionOperation,
} from "../model/MarketplaceModel";
import { MarketplaceInstallOutputsReview } from "./MarketplaceInstallOutputsReview";

export interface MarketplaceLinkedProductConfigurationDraft {
  availability: MarketplaceLinkedProductAvailability;
  candidate?: MarketplaceLinkedInstallationCandidate;
  product: MarketplaceProduct;
  sourceInstallation?: MarketplaceInstallation;
  projectId: string;
  projectName: string;
  installationMode: MarketplaceProductInstallationMode;
  target: MarketplaceInstallationTarget;
  inputValues: Record<string, string>;
  inputPresetSelections: Record<string, MarketplaceInputPresetSelection>;
}

interface MarketplaceInstallDialogProps {
  product: MarketplaceProduct;
  stores: MarketplaceStore[];
  projects: PlatformProjectRecord[];
  targetProjectId: string;
  installationPosition: number;
  installationTotal: number;
  inputValues: Record<string, string>;
  inputPresetSelections?: Record<string, MarketplaceInputPresetSelection>;
  installationMode: MarketplaceProductInstallationMode;
  target?: MarketplaceInstallationTarget;
  targetFolders?: PlatformProjectResourceRecord[];
  targetResources?: PlatformProjectResourceRecord[];
  availableSecurityMarkingIds?: string[];
  preflight: MarketplaceInstallationPreflightResponse | null;
  dependencyGraph?: MarketplaceDependencyGraph | null;
  batchPreflight?: MarketplaceInstallationBatchPreflightResponse | null;
  linkedProductAvailability?: MarketplaceLinkedProductAvailability[];
  linkedProductReferences?: MarketplaceLinkedProductInstallationReference[];
  batchProductIds?: string[];
  stagedBatchProductIds?: string[];
  linkedCandidatesLoading?: boolean;
  linkedProductConfiguration?: MarketplaceLinkedProductConfigurationDraft | null;
  sourceInstallation?: MarketplaceInstallation;
  installationOperation?: MarketplaceInstallationOperation;
  busy: boolean;
  placeholderBusy?: boolean;
  draftSaving?: boolean;
  onGeneratePlaceholderInputs?(inputIds: string[], folderId: string): void;
  onTargetProjectChange(projectId: string): void;
  onInstallationModeChange(
    installationMode: MarketplaceProductInstallationMode,
  ): void;
  onInputValuesChange(values: Record<string, string>): void;
  onInputPresetSelectionsChange?(
    selections: Record<string, MarketplaceInputPresetSelection>,
  ): void;
  onLinkedProductReferencesChange?(
    references: MarketplaceLinkedProductInstallationReference[],
  ): void;
  onIncludeLinkedProduct?(
    availability: MarketplaceLinkedProductAvailability,
    candidate?: MarketplaceLinkedInstallationCandidate,
  ): void;
  onConfigureIncludedLinkedProduct?(availability: MarketplaceLinkedProductAvailability): void;
  onLinkedProductConfigurationChange?(configuration: MarketplaceLinkedProductConfigurationDraft): void;
  onApplyLinkedProductConfiguration?(): void;
  onCancelLinkedProductConfiguration?(): void;
  onSaveDraft?(): void;
  onTargetChange?(target: MarketplaceInstallationTarget): void;
  onClose(): void;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
}

export function MarketplaceInstallDialog({
  product,
  stores,
  projects,
  targetProjectId,
  installationPosition,
  installationTotal,
  inputValues,
  inputPresetSelections = {},
  installationMode,
  target = {},
  targetFolders = [],
  targetResources = [],
  availableSecurityMarkingIds = [],
  preflight,
  dependencyGraph,
  batchPreflight,
  linkedProductAvailability = [],
  linkedProductReferences = [],
  batchProductIds = [],
  stagedBatchProductIds = [],
  linkedCandidatesLoading = false,
  linkedProductConfiguration = null,
  sourceInstallation,
  installationOperation,
  busy,
  placeholderBusy = false,
  draftSaving = false,
  onGeneratePlaceholderInputs = () => undefined,
  onTargetProjectChange,
  onInstallationModeChange,
  onInputValuesChange,
  onInputPresetSelectionsChange = () => undefined,
  onLinkedProductReferencesChange = () => undefined,
  onIncludeLinkedProduct = () => undefined,
  onConfigureIncludedLinkedProduct = () => undefined,
  onLinkedProductConfigurationChange = () => undefined,
  onApplyLinkedProductConfiguration = () => undefined,
  onCancelLinkedProductConfiguration = () => undefined,
  onSaveDraft = () => undefined,
  onTargetChange = () => undefined,
  onClose,
  onSubmit,
}: MarketplaceInstallDialogProps) {
  const i18n = useI18n();
  const [activeStep, setActiveStep] = useState<
    "general" | "inputs" | "outputs"
  >("general");
  const [inputQuery, setInputQuery] = useState("");
  const [inputStatus, setInputStatus] = useState<
    "all" | "missing" | "fulfilled" | "optional" | "error"
  >("all");
  const [inputType, setInputType] = useState("all");
  const [inputGroupBy, setInputGroupBy] = useState<"type" | "product">("type");
  const [selectedInputIds, setSelectedInputIds] = useState<string[]>([]);
  const [bulkInputValue, setBulkInputValue] = useState("");
  const [inspectedInputId, setInspectedInputId] = useState<string | null>(null);
  const [inputActionFolderId, setInputActionFolderId] = useState(
    target.folderId ?? "",
  );
  const [autoSelectSummary, setAutoSelectSummary] = useState<{
    matched: number;
    ambiguous: number;
    missing: number;
  } | null>(null);
  const missingRequiredInput = product.inputs.some(
    (input) =>
      input.type !== "data_source" &&
      input.required &&
      !(inputValues[input.id] || input.defaultValue || "").trim(),
  );
  const ready = preflight?.status === "ready";
  const operation =
    installationOperation ??
    marketplaceVersionTransitionOperation(product, sourceInstallation);
  const editingInstallation = operation === "edit";
  const dependencyGraphNodes = new Map(
    (dependencyGraph?.nodes ?? []).map((node) => [node.productId, node]),
  );
  const updateInput = (id: string, value: string) => {
    onInputValuesChange({ ...inputValues, [id]: value });
  };
  const updateInputPreset = (
    id: string,
    selection: MarketplaceInputPresetSelection | undefined,
  ) => {
    const selections = { ...inputPresetSelections };
    if (selection) selections[id] = selection;
    else delete selections[id];
    onInputPresetSelectionsChange(selections);
  };
  const linkedConfigurationMissingInputIds = linkedProductConfiguration
    ? linkedProductConfiguration.product.inputs
        .filter((input) => input.required && !(
          linkedProductConfiguration.inputValues[input.id]
          || input.defaultValue
          || ""
        ).trim())
        .map((input) => input.id)
    : [];
  const updateLinkedInput = (id: string, value: string) => {
    if (!linkedProductConfiguration) return;
    onLinkedProductConfigurationChange({
      ...linkedProductConfiguration,
      inputValues: { ...linkedProductConfiguration.inputValues, [id]: value },
    });
  };
  const updateLinkedInputPreset = (
    inputId: string,
    presetId: string,
    value: string,
  ) => {
    if (!linkedProductConfiguration) return;
    const selections = { ...linkedProductConfiguration.inputPresetSelections };
    if (presetId) selections[inputId] = { presetId };
    else delete selections[inputId];
    onLinkedProductConfigurationChange({
      ...linkedProductConfiguration,
      inputValues: { ...linkedProductConfiguration.inputValues, [inputId]: value },
      inputPresetSelections: selections,
    });
  };
  const installInputs = useMemo(
    () => product.inputs.filter((input) => input.id !== "targetProject"),
    [product.inputs],
  );
  const inputIssueIds = new Set(
    (preflight?.issues ?? []).flatMap((issue) =>
      issue.inputId ? [issue.inputId] : [],
    ),
  );
  const visibleInputs = installInputs.filter((input) => {
    const value = (inputValues[input.id] || input.defaultValue || "").trim();
    const matchesStatus =
      inputStatus === "all" ||
      (inputStatus === "missing" && input.required && !value) ||
      (inputStatus === "fulfilled" &&
        Boolean(value) &&
        !inputIssueIds.has(input.id)) ||
      (inputStatus === "optional" && !input.required) ||
      (inputStatus === "error" && inputIssueIds.has(input.id));
    const query = inputQuery.trim().toLocaleLowerCase();
    return (
      matchesStatus &&
      (inputType === "all" || input.type === inputType) &&
      (!query ||
        [input.id, input.label, input.description ?? "", input.type].some(
          (valuePart) => valuePart.toLocaleLowerCase().includes(query),
        ))
    );
  });
  const inputGroups = [
    ...new Map(
      visibleInputs.map((input) => {
        const key = inputGroupBy === "type" ? input.type : product.productId;
        return [key, key] as const;
      }),
    ).keys(),
  ].map((key) => ({
    key,
    inputs: visibleInputs.filter(
      (input) =>
        (inputGroupBy === "type" ? input.type : product.productId) === key,
    ),
  }));
  const selectedInputs = installInputs.filter((input) =>
    selectedInputIds.includes(input.id),
  );
  const selectedInputType = selectedInputs[0]?.type;
  const bulkSelectionCompatible =
    Boolean(selectedInputs.length) &&
    selectedInputs.every((input) => input.type === selectedInputType);
  const placeholderInputIds = installInputs
    .filter(
      (input) =>
        input.type === "project_dataset" &&
        marketplaceDatasetInputSchema(product, input.id).length > 0,
    )
    .filter(
      (input) =>
        !selectedInputIds.length || selectedInputIds.includes(input.id),
    )
    .filter(
      (input) => !(inputValues[input.id] ?? input.defaultValue ?? "").trim(),
    )
    .map((input) => input.id);
  const inspectedInput = installInputs.find(
    (input) => input.id === inspectedInputId,
  );
  const inspectedDownstream = inspectedInput
    ? marketplaceInputDownstreamResources(product, inspectedInput.id)
    : [];

  useEffect(() => {
    setActiveStep("general");
    setInputQuery("");
    setInputStatus("all");
    setInputType("all");
    setInputGroupBy("type");
    setSelectedInputIds([]);
    setBulkInputValue("");
    setInspectedInputId(null);
    setInputActionFolderId(target.folderId ?? "");
    setAutoSelectSummary(null);
  }, [product.productId, product.version, targetProjectId]);

  useEffect(() => {
    if (target.folderId) setInputActionFolderId(target.folderId);
  }, [target.folderId]);

  useEffect(() => {
    if (ready && activeStep === "inputs" && installInputs.length === 0) {
      setActiveStep("outputs");
    }
  }, [activeStep, installInputs.length, ready]);

  return (
    <div className="marketplace-dialog-backdrop" role="presentation">
      <form
        className="marketplace-dialog marketplace-dialog--wide"
        onSubmit={(event) => {
          if (activeStep === "general") {
            event.preventDefault();
            setActiveStep("inputs");
            return;
          }
          onSubmit(event);
        }}
        role="dialog"
        aria-modal="true"
      >
        <div className="marketplace-dialog__heading">
          <div>
            <h2>
              {i18n.t(
                operation === "upgrade"
                  ? "marketplace.upgradeProduct"
                  : operation === "downgrade"
                    ? "marketplace.downgradeProduct"
                    : operation === "edit"
                      ? "marketplace.editProduct"
                      : "marketplace.installProduct",
              )}
            </h2>
            <p>{product.name}</p>
          </div>
          {installationTotal > 1 ? (
            <Tag minimal intent="primary">
              {i18n.t("marketplace.installationProgress", {
                position: installationPosition,
                total: installationTotal,
              })}
            </Tag>
          ) : null}
          <Button icon="cross" minimal onClick={onClose} type="button" />
        </div>
        <div
          className="marketplace-install-steps"
          aria-label={i18n.t("marketplace.installFlow")}
        >
          <button
            className={activeStep === "general" ? "active" : "complete"}
            onClick={() => setActiveStep("general")}
            type="button"
          >
            <strong>1</strong>
            {i18n.t("marketplace.installationGeneral")}
          </button>
          <button
            className={activeStep === "inputs" ? "active" : "complete"}
            onClick={() => setActiveStep("inputs")}
            type="button"
          >
            <strong>2</strong>
            {i18n.t("marketplace.installationInputs")}
          </button>
          <button
            className={activeStep === "outputs" ? "active" : ""}
            disabled={!ready}
            onClick={() => setActiveStep("outputs")}
            type="button"
          >
            <strong>3</strong>
            {i18n.t("marketplace.installationOutputs")}
          </button>
        </div>
        {activeStep === "general" ? (
          <div className="marketplace-dialog__body marketplace-dialog__body--install">
            <div className="marketplace-install-fields">
              {sourceInstallation && operation !== "install" ? (
                <Callout
                  icon="exchange"
                  intent={operation === "upgrade" ? "primary" : "warning"}
                >
                  {operation === "edit"
                    ? i18n.t("marketplace.editTransition", {
                        version: product.version,
                      })
                    : i18n.t(
                        operation === "upgrade"
                          ? "marketplace.upgradeTransition"
                          : "marketplace.downgradeTransition",
                        {
                          from: sourceInstallation.version,
                          to: product.version,
                        },
                      )}
                </Callout>
              ) : null}
              <label>
                <span>{i18n.t("marketplace.targetProject")}</span>
                <select
                  disabled={editingInstallation}
                  onChange={(event) =>
                    onTargetProjectChange(event.currentTarget.value)
                  }
                  value={targetProjectId}
                >
                  {projects.map((project) => (
                    <option key={project.projectId} value={project.projectId}>
                      {project.name} · {projectEffectiveRole(project)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{i18n.t("marketplace.installationMode")}</span>
                <select
                  disabled={editingInstallation}
                  onChange={(event) =>
                    onInstallationModeChange(
                      event.currentTarget
                        .value as MarketplaceProductInstallationMode,
                    )
                  }
                  value={installationMode}
                >
                  {(
                    [
                      "production",
                      "singleton",
                      "bootstrap",
                    ] as MarketplaceProductInstallationMode[]
                  ).map((mode) => (
                    <option key={mode} value={mode}>
                      {i18n.t(`marketplace.builder.mode.${mode}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{i18n.t("marketplace.targetFolder")}</span>
                <select
                  disabled={editingInstallation}
                  onChange={(event) =>
                    onTargetChange({
                      ...target,
                      folderId: event.currentTarget.value || undefined,
                    })
                  }
                  value={target.folderId ?? ""}
                >
                  <option value="">
                    {i18n.t("marketplace.targetProjectRoot")}
                  </option>
                  {targetFolders.map((folder) => (
                    <option key={folder.resourceId} value={folder.resourceId}>
                      {folder.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{i18n.t("marketplace.targetOntology")}</span>
                <InputGroup
                  placeholder={`ri.ontology.main.ontology.${targetProjectId}`}
                  readOnly
                  value={target.ontologyId ?? ""}
                />
              </label>
              <label>
                <span>{i18n.t("marketplace.installationSuffix")}</span>
                <InputGroup
                  disabled={editingInstallation}
                  maxLength={40}
                  onChange={(event) =>
                    onTargetChange({
                      ...target,
                      installationSuffix:
                        event.currentTarget.value || undefined,
                    })
                  }
                  placeholder={i18n.t(
                    "marketplace.installationSuffixPlaceholder",
                  )}
                  value={target.installationSuffix ?? ""}
                />
                <small>{i18n.t("marketplace.installationSuffixHint")}</small>
              </label>
              <label>
                <span>{i18n.t("marketplace.ontologyInstallPrefix")}</span>
                <InputGroup
                  disabled={editingInstallation}
                  maxLength={40}
                  onChange={(event) =>
                    onTargetChange({
                      ...target,
                      ontologyInstallPrefix:
                        event.currentTarget.value || undefined,
                    })
                  }
                  placeholder={i18n.t(
                    "marketplace.ontologyInstallPrefixPlaceholder",
                  )}
                  value={target.ontologyInstallPrefix ?? ""}
                />
                <select
                  disabled={
                    editingInstallation || !target.ontologyInstallPrefix
                  }
                  onChange={(event) =>
                    onTargetChange({
                      ...target,
                      ontologyInstallPrefixMode: event.currentTarget.value as
                        "display_name" | "display_and_api_name",
                      preserveSourceOntologyApiNames:
                        event.currentTarget.value === "display_name",
                    })
                  }
                  value={target.ontologyInstallPrefixMode ?? "display_name"}
                >
                  <option value="display_name">
                    {i18n.t("marketplace.ontologyPrefixDisplayOnly")}
                  </option>
                  <option value="display_and_api_name">
                    {i18n.t("marketplace.ontologyPrefixDisplayAndApi")}
                  </option>
                </select>
              </label>
              {installationMode === "production" || installationMode === "singleton" ? (
                <label className="marketplace-checkbox-row">
                  <input
                    checked={target.lockProject === true}
                    disabled={editingInstallation}
                    onChange={(event) =>
                      onTargetChange({
                        ...target,
                        lockProject: event.currentTarget.checked,
                      })
                    }
                    type="checkbox"
                  />
                  <span>{i18n.t("marketplace.lockProject")}</span>
                  <small>{i18n.t("marketplace.lockProjectHint")}</small>
                </label>
              ) : null}
              <label>
                <span>{i18n.t("marketplace.securityMarkings")}</span>
                <InputGroup
                  disabled={
                    editingInstallation || !availableSecurityMarkingIds.length
                  }
                  onChange={(event) =>
                    onTargetChange({
                      ...target,
                      securityMarkingIds: event.currentTarget.value
                        .split(",")
                        .map((value) => value.trim())
                        .filter(Boolean),
                    })
                  }
                  placeholder={
                    availableSecurityMarkingIds.join(", ") ||
                    i18n.t("marketplace.noSecurityMarkings")
                  }
                  value={(target.securityMarkingIds ?? []).join(", ")}
                />
                <small>{i18n.t("marketplace.securityMarkingsHint")}</small>
              </label>
              <Callout
                icon={installationMode === "singleton" ? "lock" : "info-sign"}
                intent={
                  installationMode === "singleton" ? "warning" : "primary"
                }
              >
                <strong>
                  {i18n.t(`marketplace.builder.mode.${installationMode}`)}
                </strong>
                {" · "}
                {i18n.t(
                  `marketplace.builder.mode.${installationMode}Description`,
                )}
              </Callout>
              {product.linkedProducts?.length ? (
                <section className="marketplace-impact-list">
                  <strong>{i18n.t("marketplace.availableLinkedProducts")}</strong>
                  <small>{i18n.t("marketplace.externalReferenceDescription")}</small>
                  {product.linkedProducts.map((link) => {
                    const selectedInBatch = batchProductIds.includes(link.upstreamProductId);
                    const stagedInBatch = stagedBatchProductIds.includes(link.upstreamProductId);
                    const selectedReference = linkedProductReferences.find((reference) =>
                      reference.upstreamProductId === link.upstreamProductId
                      && reference.upstreamStoreId === link.upstreamStoreId
                    );
                    const availability = linkedProductAvailability.find((candidate) =>
                      candidate.upstreamProductId === link.upstreamProductId
                      && candidate.upstreamStoreId === link.upstreamStoreId
                    );
                    const candidates = availability?.candidates ?? [];
                    return (
                      <label key={`${link.upstreamStoreId}:${link.upstreamProductId}`}>
                        <span>{link.upstreamProductName}</span>
                        {selectedInBatch ? (
                          <div className="marketplace-linked-product-selected">
                            <Tag intent="primary" minimal>
                              {i18n.t("marketplace.dependencyResolvedByBatch")}
                            </Tag>
                            {stagedInBatch ? (
                              <Button
                                disabled={editingInstallation || !availability}
                                minimal
                                onClick={() => onConfigureIncludedLinkedProduct(availability!)}
                                text={i18n.t("marketplace.linkedEditInputs")}
                                type="button"
                              />
                            ) : null}
                          </div>
                        ) : linkedCandidatesLoading ? (
                          <small>{i18n.t("common.loading")}</small>
                        ) : (
                          <div className="marketplace-linked-product-choices">
                            {candidates.map((candidate) => {
                              const installation = candidate.installation;
                              const referenced = selectedReference?.installationId
                                === installation.installationId;
                              const upgradeProjectWritable = projects.some((project) =>
                                project.projectId === installation.projectId
                              );
                              return (
                                <div key={installation.installationId}>
                                  <span>
                                    {installation.projectName} · {installation.version} · {installation.installationId.slice(0, 12)}
                                  </span>
                                  {candidate.status === "upgrade_available" ? (
                                    <Tag intent="primary" minimal>
                                      {i18n.t("marketplace.linkedUpgradeAvailable", { version: candidate.upgradeVersion ?? "" })}
                                    </Tag>
                                  ) : candidate.status === "upgrade_required" ? (
                                    <Tag intent="warning" minimal>
                                      {i18n.t("marketplace.linkedUpgradeRequired", { version: candidate.upgradeVersion ?? "" })}
                                    </Tag>
                                  ) : candidate.status === "unavailable" ? (
                                    <Tag intent="danger" minimal>
                                      {i18n.t("marketplace.linkedVersionUnavailable")}
                                    </Tag>
                                  ) : null}
                                  <Button
                                    disabled={editingInstallation || !candidate.referenceAllowed}
                                    intent={referenced ? "primary" : "none"}
                                    minimal
                                    onClick={() => {
                                      const next = linkedProductReferences.filter((reference) =>
                                        reference.upstreamProductId !== link.upstreamProductId
                                        || reference.upstreamStoreId !== link.upstreamStoreId
                                      );
                                      onLinkedProductReferencesChange(referenced ? next : [...next, {
                                        upstreamProductId: link.upstreamProductId,
                                        upstreamStoreId: link.upstreamStoreId,
                                        installationId: installation.installationId,
                                        projectId: installation.projectId,
                                      }]);
                                    }}
                                    type="button"
                                  >
                                    {referenced
                                      ? i18n.t("marketplace.linkedRemoveReference")
                                      : i18n.t("marketplace.linkedReferenceExisting")}
                                  </Button>
                                  {candidate.upgradeAllowed ? (
                                    <Button
                                      disabled={
                                        editingInstallation
                                        || !upgradeProjectWritable
                                      }
                                      minimal
                                      onClick={() => onIncludeLinkedProduct(availability!, candidate)}
                                      type="button"
                                    >
                                      {candidate.upgradeMissingInputIds.length
                                        ? i18n.t("marketplace.linkedConfigureUpgrade", {
                                            count: candidate.upgradeMissingInputIds.length,
                                          })
                                        : i18n.t("marketplace.linkedIncludeUpgrade")}
                                    </Button>
                                  ) : null}
                                </div>
                              );
                            })}
                            {availability?.newInstallationAllowed ? (
                              <Button
                                disabled={
                                  editingInstallation
                                }
                                minimal
                                onClick={() => onIncludeLinkedProduct(availability)}
                                type="button"
                              >
                                {availability.newInstallationMissingInputIds.length
                                  ? i18n.t("marketplace.linkedConfigureNewInstallation", {
                                      count: availability.newInstallationMissingInputIds.length,
                                    })
                                  : i18n.t("marketplace.linkedIncludeNewInstallation")}
                              </Button>
                            ) : null}
                            {!candidates.length && !availability?.newInstallationAllowed ? (
                              <small>{i18n.t("marketplace.noExternalReference")}</small>
                            ) : null}
                          </div>
                        )}
                        {linkedProductConfiguration
                          && linkedProductConfiguration.availability.upstreamProductId === link.upstreamProductId
                          && linkedProductConfiguration.availability.upstreamStoreId === link.upstreamStoreId ? (
                          <section className="marketplace-linked-product-configuration">
                            <div>
                              <strong>{i18n.t("marketplace.linkedConfigureInputs", {
                                name: linkedProductConfiguration.product.name,
                              })}</strong>
                              <small>
                                {linkedProductConfiguration.sourceInstallation
                                  ? i18n.t("marketplace.linkedUpgradeConfiguration", {
                                      from: linkedProductConfiguration.sourceInstallation.version,
                                      to: linkedProductConfiguration.product.version,
                                      project: linkedProductConfiguration.projectName,
                                    })
                                  : i18n.t("marketplace.linkedNewInstallationConfiguration", {
                                      version: linkedProductConfiguration.product.version,
                                      project: linkedProductConfiguration.projectName,
                                    })}
                              </small>
                            </div>
                            {linkedProductConfiguration.product.inputs
                              .filter((input) => input.id !== "targetProject")
                              .map((input) => {
                                const presetPolicy = input.presetPolicy;
                                const selectedPreset = linkedProductConfiguration.inputPresetSelections[input.id]?.presetId ?? "";
                                const allowCustom = presetPolicy?.allowCustomValues !== false;
                                return (
                                  <label key={input.id}>
                                    <span>
                                      {input.label}
                                      {input.required ? " *" : ""}
                                    </span>
                                    {presetPolicy?.presets.length ? (
                                      <select
                                        aria-label={i18n.t("marketplace.linkedInputPreset", { label: input.label })}
                                        onChange={(event) => {
                                          const presetId = event.currentTarget.value;
                                          const preset = presetPolicy.presets.find((item) => item.id === presetId);
                                          updateLinkedInputPreset(input.id, presetId, preset?.value ?? "");
                                        }}
                                        value={selectedPreset}
                                      >
                                        {allowCustom ? <option value="">{i18n.t("marketplace.inputPresetCustom")}</option> : null}
                                        {presetPolicy.presets.map((preset) => (
                                          <option key={preset.id} value={preset.id}>{preset.label}</option>
                                        ))}
                                      </select>
                                    ) : null}
                                    {allowCustom ? (
                                      <InputGroup
                                        aria-label={input.label}
                                        onChange={(event) => updateLinkedInput(input.id, event.currentTarget.value)}
                                        placeholder={input.defaultValue ?? input.id}
                                        value={linkedProductConfiguration.inputValues[input.id] ?? ""}
                                      />
                                    ) : null}
                                    {input.description ? <small>{input.description}</small> : null}
                                  </label>
                                );
                              })}
                            {linkedConfigurationMissingInputIds.length ? (
                              <Callout intent="warning" icon="warning-sign">
                                {i18n.t("marketplace.linkedMissingRequiredInputs", {
                                  inputs: linkedConfigurationMissingInputIds.join(", "),
                                })}
                              </Callout>
                            ) : null}
                            <div className="marketplace-linked-product-configuration-actions">
                              <Button
                                minimal
                                onClick={onCancelLinkedProductConfiguration}
                                text={i18n.t("common.cancel")}
                                type="button"
                              />
                              <Button
                                disabled={linkedConfigurationMissingInputIds.length > 0}
                                intent="primary"
                                onClick={onApplyLinkedProductConfiguration}
                                text={i18n.t("marketplace.linkedApplyConfiguration")}
                                type="button"
                              />
                            </div>
                          </section>
                        ) : null}
                        <small>
                          {link.versionRange}
                          {availability?.newInstallationAllowed
                            ? ` · ${i18n.t("marketplace.linkedNewInstallationAvailable", { version: availability.newInstallationVersion ?? "" })}`
                            : ""}
                        </small>
                      </label>
                    );
                  })}
                </section>
              ) : null}
              {dependencyGraph?.edges.length ? (
                <section className="marketplace-impact-list">
                  <strong>{i18n.t("marketplace.dependencyGraph")}</strong>
                  {dependencyGraph.edges.map((edge) => (
                    <div
                      key={`${edge.downstreamProductId}:${edge.upstreamProductId}`}
                    >
                      <span>
                        {dependencyGraphNodes.get(edge.downstreamProductId)
                          ?.productName ?? edge.downstreamProductId}{" "}
                        →{" "}
                        {dependencyGraphNodes.get(edge.upstreamProductId)
                          ?.productName ?? edge.upstreamProductId}
                      </span>
                      <small>{edge.versionRange}</small>
                    </div>
                  ))}
                </section>
              ) : null}
            </div>
            <aside className="marketplace-install-preview">
              <h3>{i18n.t("marketplace.installPreview")}</h3>
              <p>{i18n.t("marketplace.installPreviewDescription")}</p>
              <dl className="marketplace-preview-facts">
                <div>
                  <dt>{i18n.t("marketplace.store")}</dt>
                  <dd>
                    {findMarketplaceStore(stores, product)?.name ??
                      product.storeId}
                  </dd>
                </div>
                <div>
                  <dt>{i18n.t("marketplace.installationMode")}</dt>
                  <dd>
                    {i18n.t(`marketplace.builder.mode.${installationMode}`)}
                  </dd>
                </div>
                <div>
                  <dt>{i18n.t("marketplace.requiredInputs")}</dt>
                  <dd>
                    {product.inputs.filter((input) => input.required).length}
                  </dd>
                </div>
              </dl>
            </aside>
          </div>
        ) : activeStep === "outputs" ? (
          <div className="marketplace-dialog__body marketplace-dialog__body--outputs">
            <MarketplaceInstallOutputsReview product={product} />
          </div>
        ) : (
          <div className="marketplace-dialog__body marketplace-dialog__body--install">
            <div className="marketplace-install-fields">
              <section className="marketplace-install-inputs__toolbar">
                <div>
                  <strong>{i18n.t("marketplace.inputsWorkbench")}</strong>
                  <small>
                    {i18n.t("marketplace.inputsWorkbenchCount", {
                      count: installInputs.length,
                    })}
                  </small>
                </div>
                <InputGroup
                  leftIcon="search"
                  onChange={(event) => setInputQuery(event.currentTarget.value)}
                  placeholder={i18n.t("marketplace.searchInputs")}
                  value={inputQuery}
                />
                <label>
                  <span>{i18n.t("marketplace.inputStatusFilter")}</span>
                  <select
                    value={inputStatus}
                    onChange={(event) =>
                      setInputStatus(
                        event.currentTarget.value as typeof inputStatus,
                      )
                    }
                  >
                    <option value="all">
                      {i18n.t("marketplace.inputStatusAll")}
                    </option>
                    <option value="missing">
                      {i18n.t("marketplace.inputStatusMissing")}
                    </option>
                    <option value="fulfilled">
                      {i18n.t("marketplace.inputStatusFulfilled")}
                    </option>
                    <option value="optional">
                      {i18n.t("marketplace.inputStatusOptional")}
                    </option>
                    <option value="error">
                      {i18n.t("marketplace.inputStatusError")}
                    </option>
                  </select>
                </label>
                <label>
                  <span>{i18n.t("marketplace.inputTypeFilter")}</span>
                  <select
                    value={inputType}
                    onChange={(event) =>
                      setInputType(event.currentTarget.value)
                    }
                  >
                    <option value="all">
                      {i18n.t("marketplace.inputTypeAll")}
                    </option>
                    {[...new Set(installInputs.map((input) => input.type))]
                      .sort()
                      .map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  <span>{i18n.t("marketplace.groupBy")}</span>
                  <select
                    value={inputGroupBy}
                    onChange={(event) =>
                      setInputGroupBy(
                        event.currentTarget.value as "type" | "product",
                      )
                    }
                  >
                    <option value="type">
                      {i18n.t("marketplace.groupByType")}
                    </option>
                    <option value="product">
                      {i18n.t("marketplace.groupByProduct")}
                    </option>
                  </select>
                </label>
              </section>
              <section className="marketplace-install-inputs__actions">
                <div>
                  <strong>{i18n.t("marketplace.inputActions")}</strong>
                  <small>{i18n.t("marketplace.inputActionsFolderHint")}</small>
                </div>
                <label>
                  <span>{i18n.t("marketplace.inputActionFolder")}</span>
                  <select
                    value={inputActionFolderId}
                    onChange={(event) =>
                      setInputActionFolderId(event.currentTarget.value)
                    }
                  >
                    <option value="">
                      {i18n.t("marketplace.selectFolder")}
                    </option>
                    {targetFolders.map((folder) => (
                      <option key={folder.resourceId} value={folder.resourceId}>
                        {folder.name}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  disabled={!inputActionFolderId || placeholderBusy}
                  icon="automatic-updates"
                  onClick={() => {
                    if (!inputActionFolderId) return;
                    const result = marketplaceAutoSelectDatasetInputs(
                      product,
                      targetResources,
                      inputActionFolderId,
                    );
                    onInputValuesChange({ ...inputValues, ...result.values });
                    setAutoSelectSummary({
                      matched: result.matchedInputIds.length,
                      ambiguous: result.ambiguousInputIds.length,
                      missing: result.missingInputIds.length,
                    });
                  }}
                  text={i18n.t("marketplace.autoSelectFromFolder")}
                  type="button"
                />
                <Button
                  disabled={
                    !inputActionFolderId ||
                    !placeholderInputIds.length ||
                    placeholderBusy
                  }
                  icon="add-to-folder"
                  loading={placeholderBusy}
                  onClick={() =>
                    inputActionFolderId &&
                    onGeneratePlaceholderInputs(
                      placeholderInputIds,
                      inputActionFolderId,
                    )
                  }
                  text={i18n.t("marketplace.generatePlaceholderInputs", {
                    count: placeholderInputIds.length,
                  })}
                  type="button"
                />
                {autoSelectSummary ? (
                  <small className="marketplace-install-inputs__action-result">
                    {i18n.t("marketplace.autoSelectResult", autoSelectSummary)}
                  </small>
                ) : null}
              </section>
              {selectedInputs.length ? (
                <section className="marketplace-install-inputs__bulk">
                  <strong>
                    {i18n.t("marketplace.bulkSetInputs", {
                      count: selectedInputs.length,
                    })}
                  </strong>
                  <InputGroup
                    value={bulkInputValue}
                    onChange={(event) =>
                      setBulkInputValue(event.currentTarget.value)
                    }
                    placeholder={i18n.t("marketplace.bulkInputValue")}
                  />
                  <Button
                    disabled={
                      !bulkSelectionCompatible || !bulkInputValue.trim()
                    }
                    onClick={() => {
                      onInputValuesChange(
                        Object.fromEntries([
                          ...Object.entries(inputValues),
                          ...selectedInputs.map(
                            (input) => [input.id, bulkInputValue] as const,
                          ),
                        ]),
                      );
                      setSelectedInputIds([]);
                      setBulkInputValue("");
                    }}
                    type="button"
                  >
                    {i18n.t("marketplace.applyBulkInput")}
                  </Button>
                  {!bulkSelectionCompatible ? (
                    <small>{i18n.t("marketplace.bulkInputSameType")}</small>
                  ) : null}
                </section>
              ) : null}
              {inputGroups.map((group) => (
                <section
                  className="marketplace-install-inputs__group"
                  key={group.key}
                >
                  <header>
                    <strong>
                      {inputGroupBy === "product" ? product.name : group.key}
                    </strong>
                    <Tag minimal>{group.inputs.length}</Tag>
                  </header>
                  {group.inputs.map((input) => {
                    const options =
                      preflight?.dataSourceOptions.find(
                        (item) => item.inputId === input.id,
                      )?.candidates ?? [];
                    const objectOptions =
                      preflight?.ontologyObjectOptions.find(
                        (item) => item.inputId === input.id,
                      )?.candidates ?? [];
                    const datasetOptions =
                      input.type === "project_dataset"
                        ? marketplaceDatasetInputCandidates(
                            product,
                            targetResources,
                            input.id,
                          )
                        : [];
                    return (
                      <div
                        className="marketplace-install-inputs__row"
                        key={input.id}
                      >
                        <input
                          aria-label={i18n.t("marketplace.selectInput", {
                            name: input.label,
                          })}
                          checked={selectedInputIds.includes(input.id)}
                          onChange={(event) =>
                            setSelectedInputIds(
                              event.currentTarget.checked
                                ? [...new Set([...selectedInputIds, input.id])]
                                : selectedInputIds.filter(
                                    (id) => id !== input.id,
                                  ),
                            )
                          }
                          type="checkbox"
                        />
                        <label>
                          <span>
                            {input.label}
                            {input.required ? (
                              <Tag minimal intent="warning">
                                {i18n.t("marketplace.inputRequired")}
                              </Tag>
                            ) : null}
                          </span>
                          {input.presetPolicy ? (
                            <>
                              <select
                                aria-label={i18n.t("marketplace.inputPreset", {
                                  name: input.label,
                                })}
                                onChange={(event) => {
                                  const presetId = event.currentTarget.value;
                                  if (presetId === "__custom") {
                                    updateInputPreset(input.id, undefined);
                                    updateInput(input.id, "");
                                    return;
                                  }
                                  const preset = input.presetPolicy?.presets.find(
                                    (candidate) => candidate.id === presetId,
                                  );
                                  if (!preset) return;
                                  updateInputPreset(input.id, {
                                    presetId,
                                    ...(inputPresetSelections[input.id]?.trackDefault
                                      ? { trackDefault: true }
                                      : {}),
                                  });
                                  updateInput(input.id, preset.value);
                                }}
                                value={
                                  inputPresetSelections[input.id]?.presetId ??
                                  input.presetPolicy.defaultPresetId ??
                                  "__custom"
                                }
                              >
                                {input.presetPolicy.allowCustomValues ? (
                                  <option value="__custom">
                                    {i18n.t("marketplace.inputPresetCustom")}
                                  </option>
                                ) : null}
                                {input.presetPolicy.presets.map((preset) => (
                                  <option key={preset.id} value={preset.id}>
                                    {preset.label}
                                  </option>
                                ))}
                              </select>
                              {input.presetPolicy.allowCustomValues &&
                              !inputPresetSelections[input.id]?.presetId ? (
                                <InputGroup
                                  onChange={(event) =>
                                    updateInput(input.id, event.currentTarget.value)
                                  }
                                  placeholder={input.description}
                                  value={inputValues[input.id] ?? ""}
                                />
                              ) : null}
                              {input.presetPolicy.defaultPresetId ? (
                                <label className="marketplace-install-inputs__track-default">
                                  <input
                                    checked={
                                      inputPresetSelections[input.id]?.trackDefault === true
                                    }
                                    onChange={(event) => {
                                      const presetId = input.presetPolicy?.defaultPresetId;
                                      const preset = input.presetPolicy?.presets.find(
                                        (candidate) => candidate.id === presetId,
                                      );
                                      if (!presetId || !preset) return;
                                      updateInputPreset(input.id, {
                                        presetId:
                                          inputPresetSelections[input.id]?.presetId ?? presetId,
                                        ...(event.currentTarget.checked
                                          ? { trackDefault: true }
                                          : {}),
                                      });
                                      if (!inputPresetSelections[input.id]?.presetId) {
                                        updateInput(input.id, preset.value);
                                      }
                                    }}
                                    type="checkbox"
                                  />
                                  {i18n.t("marketplace.inputPresetTrackDefault")}
                                </label>
                              ) : null}
                            </>
                          ) : input.type === "ontology_object" &&
                          objectOptions.length ? (
                            <select
                              onChange={(event) =>
                                updateInput(input.id, event.target.value)
                              }
                              value={
                                inputValues[input.id] ??
                                input.defaultValue ??
                                ""
                              }
                            >
                              <option value="">
                                {i18n.t("marketplace.selectTargetObjectType")}
                              </option>
                              {objectOptions.map((option) => (
                                <option
                                  disabled={option.status !== "ready"}
                                  key={option.objectTypeId}
                                  value={option.objectTypeId}
                                >
                                  {option.label} ({option.objectTypeId}) ·{" "}
                                  {option.status}
                                </option>
                              ))}
                            </select>
                          ) : input.type === "project_dataset" ? (
                            <select
                              onChange={(event) =>
                                updateInput(input.id, event.target.value)
                              }
                              value={
                                inputValues[input.id] ??
                                input.defaultValue ??
                                ""
                              }
                            >
                              <option value="">
                                {i18n.t("marketplace.selectTargetDataset")}
                              </option>
                              {datasetOptions.map((resource) => (
                                <option
                                  key={resource.resourceId}
                                  value={resource.resourceId}
                                >
                                  {resource.name} ({resource.resourceId})
                                </option>
                              ))}
                            </select>
                          ) : input.type === "data_source" && options.length ? (
                            <select
                              onChange={(event) =>
                                updateInput(input.id, event.target.value)
                              }
                              value={
                                inputValues[input.id] ??
                                input.defaultValue ??
                                ""
                              }
                            >
                              <option value="">
                                {i18n.t("marketplace.selectTargetDatasource")}
                              </option>
                              {options.map((option) => (
                                <option
                                  disabled={option.status !== "ready"}
                                  key={option.dataSourceId}
                                  value={option.dataSourceId}
                                >
                                  {option.label} ({option.dataSourceId}) ·{" "}
                                  {option.status}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <InputGroup
                              leftIcon={
                                input.type === "data_source"
                                  ? "database"
                                  : undefined
                              }
                              onChange={(event) =>
                                updateInput(input.id, event.target.value)
                              }
                              placeholder={input.description}
                              value={
                                inputValues[input.id] ??
                                input.defaultValue ??
                                ""
                              }
                            />
                          )}
                          {input.type === "data_source" ? (
                            <small>
                              {i18n.t("marketplace.datasourceInputHint")}
                            </small>
                          ) : null}
                        </label>
                        {inputIssueIds.has(input.id) ? (
                          <Tag intent="danger" minimal>
                            {i18n.t("marketplace.inputStatusError")}
                          </Tag>
                        ) : null}
                        <Button
                          aria-label={i18n.t("marketplace.inspectInput", {
                            name: input.label,
                          })}
                          icon="diagram-tree"
                          minimal
                          onClick={() => setInspectedInputId(input.id)}
                          type="button"
                        />
                      </div>
                    );
                  })}
                </section>
              ))}
              {!visibleInputs.length ? (
                <Callout icon="search">
                  {i18n.t("marketplace.noMatchingInputs")}
                </Callout>
              ) : null}
              {preflight ? (
                <Callout intent={ready ? "success" : "danger"}>
                  {ready
                    ? i18n.t(
                        installationTotal > 1
                          ? "marketplace.preflightReadyBatch"
                          : "marketplace.preflightReady",
                      )
                    : preflight.issues.map((issue) => issue.message).join(" ")}
                </Callout>
              ) : null}
              {batchPreflight?.status === "blocked" ? (
                <Callout intent="danger" icon="error">
                  <strong>{i18n.t("marketplace.batchPreflightBlocked")}</strong>
                  <ul>
                    {(batchPreflight.issues ?? []).map((issue) => (
                      <li key={`${issue.code}:${issue.entityKind ?? issue.message}`}>
                        {issue.message}
                      </li>
                    ))}
                    {batchPreflight.items
                      .filter((item) => item.status === "blocked")
                      .map((item) => (
                        <li key={`${item.productId}:${item.projectId}`}>
                          <strong>{item.productId}</strong>: {item.issues.map((issue) => issue.message).join(" ")}
                        </li>
                      ))}
                  </ul>
                </Callout>
              ) : null}
              {dependencyGraph?.edges.length ? (
                <section
                  className="marketplace-impact-list"
                  aria-label={i18n.t("marketplace.dependencyGraph")}
                >
                  <strong>{i18n.t("marketplace.dependencyGraph")}</strong>
                  {dependencyGraph.edges.map((edge) => (
                    <div
                      key={
                        edge.downstreamProductId +
                        ":" +
                        edge.source +
                        ":" +
                        edge.upstreamProductId
                      }
                    >
                      <span>
                        {dependencyGraphNodes.get(edge.downstreamProductId)
                          ?.productName ?? edge.downstreamProductId}
                        {" ← "}
                        {dependencyGraphNodes.get(edge.upstreamProductId)
                          ?.productName ?? edge.upstreamProductId}
                      </span>
                      <small>
                        {edge.versionRange} · {edge.objectMappingCount}{" "}
                        {i18n.t("marketplace.automaticMappings")}
                        {" · "}
                        {edge.resourceMappingCount}{" "}
                        {i18n.t("marketplace.resourceMappings")}
                        {" · "}
                        {i18n.t(
                          edge.resolution === "batch"
                            ? "marketplace.dependencyResolvedByBatch"
                            : "marketplace.dependencyResolvedByInstallation",
                        )}
                      </small>
                    </div>
                  ))}
                </section>
              ) : null}
              {preflight?.dataSourceResolutions.map((resolution) => (
                <section
                  className="marketplace-impact-list"
                  key={resolution.inputId}
                >
                  <strong>
                    {resolution.sourceDataSourceId} →{" "}
                    {resolution.targetDataSourceId}
                  </strong>
                  {resolution.objectMappings.flatMap((mapping) =>
                    mapping.columns.map((column) => (
                      <div key={`${mapping.objectTypeId}:${column.propertyId}`}>
                        <span>
                          {mapping.objectTypeId}.{column.propertyId}
                        </span>
                        <small>
                          {column.packagedSourceField} →{" "}
                          {column.targetSourceField}
                          {" · "}
                          {column.targetSourceType}
                        </small>
                      </div>
                    )),
                  )}
                </section>
              ))}
            </div>
            <aside className="marketplace-install-preview">
              {inspectedInput ? (
                <section className="marketplace-input-inspector">
                  <header>
                    <div>
                      <small>{i18n.t("marketplace.inputConfiguration")}</small>
                      <h3>{inspectedInput.label}</h3>
                    </div>
                    <Button
                      icon="cross"
                      minimal
                      onClick={() => setInspectedInputId(null)}
                      type="button"
                    />
                  </header>
                  <dl className="marketplace-preview-facts">
                    <div>
                      <dt>{i18n.t("marketplace.inputTypeFilter")}</dt>
                      <dd>{inspectedInput.type}</dd>
                    </div>
                    <div>
                      <dt>{i18n.t("marketplace.inputStatusFilter")}</dt>
                      <dd>
                        {(
                          inputValues[inspectedInput.id] ??
                          inspectedInput.defaultValue ??
                          ""
                        ).trim()
                          ? i18n.t("marketplace.inputStatusFulfilled")
                          : i18n.t("marketplace.inputStatusMissing")}
                      </dd>
                    </div>
                  </dl>
                  {marketplaceDatasetInputSchema(product, inspectedInput.id)
                    .length ? (
                    <div className="marketplace-input-inspector__schema">
                      <strong>
                        {i18n.t("marketplace.requiredDatasetSchema")}
                      </strong>
                      {marketplaceDatasetInputSchema(
                        product,
                        inspectedInput.id,
                      ).map((column) => (
                        <div key={column.key}>
                          <span>{column.label}</span>
                          <small>
                            {column.key} · {column.type}
                          </small>
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <div className="marketplace-input-inspector__downstream">
                    <strong>{i18n.t("marketplace.inputDownstream")}</strong>
                    {inspectedDownstream.length ? (
                      inspectedDownstream.map((resource) => (
                        <div key={resource.resourceKey}>
                          <Icon icon="data-lineage" />
                          <span>{resource.label}</span>
                          <Tag minimal>{resource.kind}</Tag>
                        </div>
                      ))
                    ) : (
                      <small>{i18n.t("marketplace.noInputDownstream")}</small>
                    )}
                  </div>
                </section>
              ) : null}
              <h3>{i18n.t("marketplace.installPreview")}</h3>
              <p>{i18n.t("marketplace.installPreviewDescription")}</p>
              <dl className="marketplace-preview-facts">
                <div>
                  <dt>{i18n.t("marketplace.store")}</dt>
                  <dd>
                    {findMarketplaceStore(stores, product)?.name ??
                      product.storeId}
                  </dd>
                </div>
                <div>
                  <dt>{i18n.t("marketplace.installationMode")}</dt>
                  <dd>
                    {i18n.t(`marketplace.builder.mode.${installationMode}`)}
                  </dd>
                </div>
                <div>
                  <dt>{i18n.t("marketplace.generatedDrafts")}</dt>
                  <dd>
                    {i18n.t("marketplace.draftsCount", {
                      count: generatedDraftCount(product),
                    })}
                  </dd>
                </div>
                <div>
                  <dt>{i18n.t("marketplace.requiredInputs")}</dt>
                  <dd>
                    {product.inputs.filter((input) => input.required).length}
                  </dd>
                </div>
              </dl>
              <div className="marketplace-preview-list">
                {contentOrder
                  .filter(
                    (item) =>
                      marketplaceProductContentCount(product, item.key) > 0,
                  )
                  .map((item) => (
                    <div key={item.key}>
                      <Icon icon={item.icon as never} />
                      <span>{i18n.t(item.labelKey)}</span>
                      <strong>
                        {marketplaceProductContentCount(product, item.key)}
                      </strong>
                    </div>
                  ))}
              </div>
              <div className="marketplace-impact-list">
                <strong>{i18n.t("marketplace.resourceImpact")}</strong>
                {contentOrder
                  .filter(
                    (item) =>
                      marketplaceProductContentCount(product, item.key) > 0,
                  )
                  .map((item) => (
                    <div key={item.key}>
                      <span>{i18n.t(item.labelKey)}</span>
                      <small>
                        {marketplaceContentLabels(product, item.key)
                          .slice(0, 4)
                          .join(", ")}
                        {marketplaceProductContentCount(product, item.key) > 4
                          ? "..."
                          : ""}
                      </small>
                    </div>
                  ))}
              </div>
              <Callout icon="info-sign" intent="primary">
                {i18n.t("marketplace.installCreates")}
              </Callout>
            </aside>
          </div>
        )}
        <div className="marketplace-dialog__footer">
          <div className="marketplace-dialog__footer-secondary">
            <Button
              onClick={
                activeStep === "outputs"
                  ? () => setActiveStep("inputs")
                  : activeStep === "inputs"
                    ? () => setActiveStep("general")
                    : onClose
              }
              text={i18n.t(
                activeStep === "general" ? "common.cancel" : "common.back",
              )}
              type="button"
            />
            <Button
              disabled={busy || draftSaving || !targetProjectId || Boolean(linkedProductConfiguration)}
              icon="floppy-disk"
              loading={draftSaving}
              minimal
              onClick={onSaveDraft}
              text={i18n.t("marketplace.saveInstallationDraft")}
              type="button"
            />
          </div>
          <Button
            disabled={
              busy
              || !targetProjectId
              || Boolean(linkedProductConfiguration)
              || (ready && missingRequiredInput)
            }
            icon={
              activeStep === "outputs"
                ? "download"
                : activeStep === "general"
                  ? "arrow-right"
                  : "endorsed"
            }
            intent={activeStep === "outputs" ? "success" : "primary"}
            loading={busy}
            text={
              busy
                ? i18n.t("marketplace.installing")
                : activeStep === "outputs"
                  ? i18n.t(
                      installationTotal > 1
                        ? installationPosition < installationTotal
                          ? "marketplace.continueInstallationBatch"
                          : "marketplace.installBatchNow"
                        : operation === "edit"
                          ? "marketplace.editNow"
                          : "marketplace.installNow",
                    )
                  : activeStep === "general"
                    ? i18n.t("common.next")
                    : i18n.t("marketplace.reviewInstallation")
            }
            type="submit"
          />
        </div>
      </form>
    </div>
  );
}
