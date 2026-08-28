import {
  Button,
  Callout,
  Checkbox,
  HTMLSelect,
  Icon,
  InputGroup,
  Tag,
  TextArea
} from "@blueprintjs/core";
import { useMemo, useState, type ReactNode } from "react";
import type {
  MarketplaceProductAuthoringOptionsResponse,
  MarketplaceProductAuthoringPreviewResponse,
  MarketplaceProductAuthoringRequest,
  MarketplaceProductInstallationMode,
  MarketplaceProductResource
} from "../../shared/types";
import { useI18n } from "../../i18n/context";
import { MarketplaceWorkshopApplicationSelector } from "./MarketplaceWorkshopApplicationSelector";
import {
  marketplaceProductBuilderStepCanContinue,
  marketplaceProductBuilderSteps,
  marketplaceIgnoredSourceFolderOptions,
  marketplaceProductIdFromTitle,
  marketplaceProductTagsFromInput,
  type MarketplaceProductBuilderStep
} from "./product-builder/MarketplaceProductBuilderModel";
import {
  MarketplaceProductResourceSelector
} from "./product-builder/MarketplaceProductResourceSelector";
import {
  MarketplaceProductDependencyDisposition
} from "./product-builder/MarketplaceProductDependencyDisposition";
import { MarketplaceInputPresetEditor } from "./product-builder/MarketplaceInputPresetEditor";

interface MarketplaceAuthoringDialogProps {
  request: MarketplaceProductAuthoringRequest;
  options: MarketplaceProductAuthoringOptionsResponse | null;
  preview: MarketplaceProductAuthoringPreviewResponse | null;
  saving: boolean;
  selectedActionTypeIds: string[];
  onRequestChange(request: MarketplaceProductAuthoringRequest): void;
  onToggleApplication(appId: string, checked: boolean): void;
  onClose(): void;
  onSubmit(): void;
}

export function MarketplaceAuthoringDialog({
  request,
  options,
  preview,
  saving,
  selectedActionTypeIds,
  onRequestChange,
  onToggleApplication,
  onClose,
  onSubmit
}: MarketplaceAuthoringDialogProps) {
  const i18n = useI18n();
  const [step, setStep] = useState<MarketplaceProductBuilderStep>("details");
  const [tagsInput, setTagsInput] = useState(() => request.tags.join(", "));
  const stepIndex = marketplaceProductBuilderSteps.indexOf(step);
  const canContinue = marketplaceProductBuilderStepCanContinue(step, request);
  const selectedStore = useMemo(
    () => (options?.stores ?? []).find((store) => store.storeId === request.storeId),
    [options?.stores, request.storeId]
  );
  const folderTracking = request.sourceFolderTracking?.mode === "tracked"
    || request.sourceFolderTracking?.mode === "strict";
  const strictFolderTracking = request.sourceFolderTracking?.mode === "strict";
  const ignoredFolderOptions = useMemo(() => marketplaceIgnoredSourceFolderOptions(
    options?.sourceFolders ?? [],
    request.sourceFolderTracking?.folderId,
  ), [options?.sourceFolders, request.sourceFolderTracking?.folderId]);
  const governedTagCategories = selectedStore?.tagCategories ?? [];
  const authoringInputs = useMemo(() => {
    const authoredById = new Map((request.inputs ?? []).map((input) => [input.id, input]));
    return (preview?.product.inputs ?? request.inputs ?? []).map((input) => {
      const authored = authoredById.get(input.id);
      if (!authored) return input;
      return {
        ...input,
        ...(Object.prototype.hasOwnProperty.call(authored, "defaultValue")
          ? { defaultValue: authored.defaultValue }
          : {}),
        ...(Object.prototype.hasOwnProperty.call(authored, "presetPolicy")
          ? { presetPolicy: authored.presetPolicy }
          : {})
      };
    });
  }, [preview?.product.inputs, request.inputs]);
  const actionOutputIds = useMemo(() => new Set([
    ...(request.actionTypeIds ?? []),
    ...(request.manualActionTypeIds ?? [])
  ]), [request.actionTypeIds, request.manualActionTypeIds]);
  const actionOntologyObjectTypeIds = useMemo(() => [...new Set(
    (options?.actionTypes ?? [])
      .filter((action) => actionOutputIds.has(action.id))
      .flatMap((action) => action.ontologyObjectTypeIds ?? [])
  )].sort(), [actionOutputIds, options?.actionTypes]);
  const actionOntologyObjectTypes = useMemo(() => {
    const required = new Set(actionOntologyObjectTypeIds);
    return (options?.ontologyObjectTypes ?? []).filter((objectType) =>
      required.has(objectType.id)
    );
  }, [actionOntologyObjectTypeIds, options?.ontologyObjectTypes]);
  const selectedModelIds = useMemo(() => new Set(
    (request.resourceManifest?.resources ?? [])
      .filter((resource) => resource.kind === "model")
      .map((resource) => resource.resourceId)
  ), [request.resourceManifest]);
  const selectedAgentIds = useMemo(() => new Set(
    (request.resourceManifest?.resources ?? [])
      .filter((resource) => resource.kind === "agent" || resource.kind === "chatbot")
      .map((resource) => resource.resourceId)
  ), [request.resourceManifest]);
  const selectedSourceRepositories = useMemo(() =>
    (options?.codeTemplates ?? []).filter((option) =>
      option.sourceCode && (request.codeTemplates ?? []).includes(option.id)
    ), [options?.codeTemplates, request.codeTemplates]);
  const reviewCounts = useMemo(() => ({
    applications: request.workshopAppIds.length,
    actions: preview?.product.content.actionTypes.length ?? new Set([
      ...selectedActionTypeIds,
      ...(request.manualActionTypeIds ?? [])
    ]).size,
    objectTypes: preview?.product.content.ontologyObjects.length ?? new Set([
      ...actionOntologyObjectTypeIds.filter((id) =>
        !(request.externalOntologyObjectTypeIds ?? []).includes(id)
      ),
      ...(request.ontologyObjectTypeIds ?? [])
    ]).size,
    inputs: preview?.product.inputs.length
      ?? request.externalOntologyObjectTypeIds?.length
      ?? 0,
    dataSources: request.dataSources?.length ?? 0,
    scenarios: request.scenarios?.length ?? 0,
    vertexGraphs: request.vertexGraphs?.length ?? 0,
    codeTemplates: request.codeTemplates?.length ?? 0,
    media: request.media?.length ?? 0,
    documents: request.documents?.length ?? 0,
    developerApplications: request.developerApplicationIds?.length ?? 0,
    models: selectedModelIds.size,
    agents: selectedAgentIds.size
  }), [
    actionOntologyObjectTypeIds,
    preview,
    request.externalOntologyObjectTypeIds,
    request.manualActionTypeIds,
    request.ontologyObjectTypeIds,
    request.dataSources,
    request.scenarios,
    request.vertexGraphs,
    request.codeTemplates,
    request.media,
    request.documents,
    request.developerApplicationIds,
    request.workshopAppIds.length,
    selectedAgentIds,
    selectedModelIds,
    selectedActionTypeIds
  ]);

  const updateRequest = (next: Partial<MarketplaceProductAuthoringRequest>) => {
    onRequestChange({ ...request, ...next });
  };

  const updateModelResources = (selectedIds: string[]) => {
    const retained = (request.resourceManifest?.resources ?? [])
      .filter((resource) => resource.kind !== "model");
    const selectedModels: MarketplaceProductResource[] = (options?.models ?? [])
      .filter((option) => selectedIds.includes(option.id) && option.model)
      .map((option) => ({
        kind: "model",
        resourceId: option.id,
        label: option.label,
        required: true,
        strategy: "model_resource_registry",
        dependencies: [],
        model: option.model!
      }));
    const resources = [...retained, ...selectedModels];
    updateRequest({
      resourceManifest: resources.length
        ? { schemaVersion: 1, resources }
        : undefined
    });
  };

  const updateAgentResources = (
    kind: "agent" | "chatbot",
    selectedIds: string[]
  ) => {
    const retained = (request.resourceManifest?.resources ?? [])
      .filter((resource) => resource.kind !== "agent" && resource.kind !== "chatbot");
    const optionsForKind = kind === "agent" ? options?.agents ?? [] : options?.chatbots ?? [];
    const selectedAgents: MarketplaceProductResource[] = optionsForKind
      .filter((option) => selectedIds.includes(option.id) && option.agent)
      .map((option) => ({
        kind,
        resourceId: option.id,
        label: option.label,
        required: true,
        strategy: "agent_draft_registry",
        dependencies: [],
        agent: option.agent!
      }));
    const retainedAgents = (request.resourceManifest?.resources ?? [])
      .filter((resource) =>
        (resource.kind === "agent" || resource.kind === "chatbot")
        && resource.kind !== kind
      );
    const resources = [
      ...retained,
      ...retainedAgents,
      ...selectedAgents
    ];
    updateRequest({
      resourceManifest: resources.length
        ? { schemaVersion: 1, resources }
        : undefined
    });
  };

  function goNext() {
    if (!canContinue || stepIndex >= marketplaceProductBuilderSteps.length - 1) return;
    setStep(marketplaceProductBuilderSteps[stepIndex + 1]!);
  }

  function goBack() {
    if (stepIndex <= 0) return;
    setStep(marketplaceProductBuilderSteps[stepIndex - 1]!);
  }

  return (
    <div className="marketplace-dialog-backdrop" role="presentation">
      <form
        className="marketplace-product-builder"
        onSubmit={(event) => {
          event.preventDefault();
          if (step === "review") onSubmit();
          else goNext();
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="marketplace-product-builder-title"
      >
        <header className="marketplace-product-builder__header">
          <div>
            <span>{i18n.t("marketplace.builder.eyebrow")}</span>
            <h2 id="marketplace-product-builder-title">
              {request.name || i18n.t("marketplace.builder.untitled")}
            </h2>
          </div>
          <div className="marketplace-product-builder__header-actions">
            <Tag minimal>{request.version || "1.0.0"}</Tag>
            <Button
              aria-label={i18n.t("common.close")}
              icon="cross"
              minimal
              onClick={onClose}
              type="button"
            />
          </div>
        </header>

        <aside className="marketplace-product-builder__rail" aria-label={i18n.t("marketplace.builder.steps")}>
          {marketplaceProductBuilderSteps.map((candidate, index) => (
            <button
              aria-current={candidate === step ? "step" : undefined}
              className={candidate === step ? "is-active" : undefined}
              key={candidate}
              onClick={() => setStep(candidate)}
              type="button"
            >
              <span>{index + 1}</span>
              <strong>{i18n.t(`marketplace.builder.step.${candidate}`)}</strong>
              {index < stepIndex ? <Icon icon="tick" /> : null}
            </button>
          ))}
        </aside>

        <main className="marketplace-product-builder__main">
          {step === "details" ? (
            <BuilderSection
              title={i18n.t("marketplace.builder.detailsTitle")}
              description={i18n.t("marketplace.builder.detailsDescription")}
            >
              <div className="marketplace-product-builder__field-grid">
                <BuilderField label={i18n.t("marketplace.authoringStore")} wide>
                  <HTMLSelect
                    fill
                    disabled={!options?.stores?.length}
                    onChange={(event) => {
                      setTagsInput("");
                      updateRequest({ storeId: event.currentTarget.value, tags: [] });
                    }}
                    value={request.storeId}
                  >
                    <option value="">{i18n.t("marketplace.selectStore")}</option>
                    {(options?.stores ?? []).map((store) => (
                      <option key={store.storeId} value={store.storeId}>{store.name}</option>
                    ))}
                  </HTMLSelect>
                  {!options?.stores?.length ? <small>{i18n.t("marketplace.noWritableStores")}</small> : null}
                </BuilderField>
                <BuilderField label={i18n.t("marketplace.builder.productName")} wide>
                  <InputGroup
                    large
                    onChange={(event) => {
                      const name = event.currentTarget.value;
                      updateRequest({
                        name,
                        productId: request.productId || marketplaceProductIdFromTitle(name)
                      });
                    }}
                    placeholder={i18n.t("marketplace.builder.productNamePlaceholder")}
                    value={request.name}
                  />
                </BuilderField>
                <BuilderField label={i18n.t("marketplace.builder.productId")}>
                  <InputGroup
                    onChange={(event) => updateRequest({ productId: event.currentTarget.value })}
                    value={request.productId}
                  />
                </BuilderField>
                <BuilderField label={i18n.t("marketplace.builder.version")}>
                  <InputGroup
                    onChange={(event) => updateRequest({ version: event.currentTarget.value })}
                    value={request.version}
                  />
                </BuilderField>
              </div>
              <Callout icon="folder-close" intent="primary">
                {i18n.t("marketplace.builder.storeInheritance")}
              </Callout>
            </BuilderSection>
          ) : null}

          {step === "outputs" ? (
            <BuilderSection
              title={i18n.t("marketplace.builder.outputsTitle")}
              description={i18n.t("marketplace.builder.outputsDescription")}
            >
              <div className="marketplace-product-builder__folder-tracking">
                <Checkbox
                  checked={folderTracking}
                  label={i18n.t("marketplace.builder.trackSourceFolder")}
                  onChange={(event) => updateRequest({
                    sourceFolderTracking: event.currentTarget.checked
                      ? { mode: "tracked", ignoredFolderIds: [] }
                      : { mode: "manual" },
                    ...(!event.currentTarget.checked
                      ? {
                          productSettings: {
                            preserveFolderStructure: false,
                            buildDatasets: request.productSettings?.buildDatasets === true,
                            buildModels: request.productSettings?.buildModels === true,
                          },
                        }
                      : {}),
                  })}
                />
                <small>{i18n.t("marketplace.builder.trackSourceFolderHint")}</small>
                {folderTracking ? (
                  <>
                    <Checkbox
                      checked={strictFolderTracking}
                      label={i18n.t("marketplace.builder.strictFolderTracking")}
                      onChange={(event) => updateRequest({
                        sourceFolderTracking: {
                          mode: event.currentTarget.checked ? "strict" : "tracked",
                          ...(request.sourceFolderTracking?.folderId
                            ? { folderId: request.sourceFolderTracking.folderId }
                            : {}),
                          ignoredFolderIds: request.sourceFolderTracking?.ignoredFolderIds ?? [],
                        },
                      })}
                    />
                    <small>{i18n.t("marketplace.builder.strictFolderTrackingHint")}</small>
                    <BuilderField label={i18n.t("marketplace.builder.sourceFolder")} wide>
                      <HTMLSelect
                        fill
                        onChange={(event) => updateRequest({
                          sourceFolderTracking: {
                            mode: request.sourceFolderTracking?.mode === "strict" ? "strict" : "tracked",
                            ...(event.currentTarget.value !== "__project__"
                              ? { folderId: event.currentTarget.value }
                              : {}),
                            ignoredFolderIds: [],
                          },
                        })}
                        value={request.sourceFolderTracking?.folderId ?? "__project__"}
                      >
                        {(options?.sourceFolders ?? []).map((folder) => (
                          <option key={folder.folderId ?? "__project__"} value={folder.folderId ?? "__project__"}>
                            {folder.path}
                          </option>
                        ))}
                      </HTMLSelect>
                    </BuilderField>
                    {ignoredFolderOptions.length ? (
                      <fieldset className="marketplace-authoring-applications">
                        <legend>{i18n.t("marketplace.builder.ignoredFolders")}</legend>
                        {ignoredFolderOptions.map((folder) => (
                          <Checkbox
                            checked={(request.sourceFolderTracking?.ignoredFolderIds ?? []).includes(folder.folderId!)}
                            key={folder.folderId}
                            label={folder.path}
                            onChange={(event) => updateRequest({
                              sourceFolderTracking: {
                                mode: request.sourceFolderTracking?.mode === "strict" ? "strict" : "tracked",
                                ...(request.sourceFolderTracking?.folderId
                                  ? { folderId: request.sourceFolderTracking.folderId }
                                  : {}),
                                ignoredFolderIds: event.currentTarget.checked
                                  ? [...new Set([
                                      ...(request.sourceFolderTracking?.ignoredFolderIds ?? []),
                                      folder.folderId!,
                                    ])]
                                  : (request.sourceFolderTracking?.ignoredFolderIds ?? []).filter((id) => id !== folder.folderId),
                              },
                            })}
                          />
                        ))}
                      </fieldset>
                    ) : null}
                    <Callout icon="refresh" intent="primary">
                      {preview?.product.devops?.sourceFolder
                        ? i18n.t("marketplace.builder.folderSnapshot", {
                            count: preview.product.devops.sourceFolder.discoveredResourceIds.length,
                          })
                        : i18n.t("marketplace.builder.folderRefreshBoundary")}
                    </Callout>
                  </>
                ) : null}
              </div>
              <div className="marketplace-product-builder__product-settings">
                <strong>{i18n.t("marketplace.builder.productSettings")}</strong>
                <Checkbox
                  checked={request.productSettings?.preserveFolderStructure === true}
                  disabled={!folderTracking}
                  label={i18n.t("marketplace.builder.preserveFolderStructure")}
                  onChange={(event) => updateRequest({
                    productSettings: {
                      preserveFolderStructure: event.currentTarget.checked,
                      buildDatasets: request.productSettings?.buildDatasets === true,
                      buildModels: request.productSettings?.buildModels === true,
                    },
                  })}
                />
                <small>{i18n.t("marketplace.builder.preserveFolderStructureHint")}</small>
                <Checkbox
                  checked={request.productSettings?.buildDatasets === true}
                  label={i18n.t("marketplace.builder.buildDatasets")}
                  onChange={(event) => updateRequest({
                    productSettings: {
                      preserveFolderStructure: request.productSettings?.preserveFolderStructure === true,
                      buildDatasets: event.currentTarget.checked,
                      buildModels: request.productSettings?.buildModels === true,
                    },
                  })}
                />
                <Checkbox
                  checked={request.productSettings?.buildModels === true}
                  label={i18n.t("marketplace.builder.buildModels")}
                  onChange={(event) => updateRequest({
                    productSettings: {
                      preserveFolderStructure: request.productSettings?.preserveFolderStructure === true,
                      buildDatasets: request.productSettings?.buildDatasets === true,
                      buildModels: event.currentTarget.checked,
                    },
                  })}
                />
                <small>{i18n.t("marketplace.builder.buildSettingsHint")}</small>
              </div>
              {!strictFolderTracking ? <div className="marketplace-product-builder__output-grid">
                <div className="marketplace-product-builder__output-selectors">
                  <MarketplaceWorkshopApplicationSelector
                    applications={options?.applications ?? []}
                    selectedApplicationIds={request.workshopAppIds}
                    onToggle={onToggleApplication}
                  />
                  <MarketplaceProductResourceSelector
                    emptyText={i18n.t("marketplace.builder.noDeveloperApplications")}
                    onChange={(developerApplicationIds) => updateRequest({ developerApplicationIds })}
                    options={options?.developerApplications ?? []}
                    selectedIds={request.developerApplicationIds ?? []}
                    title={i18n.t("marketplace.builder.developerApplications")}
                  />
                  <MarketplaceProductResourceSelector
                    emptyText={i18n.t("marketplace.builder.noActionTypes")}
                    onChange={(manualActionTypeIds) => updateRequest({ manualActionTypeIds })}
                    options={options?.actionTypes ?? []}
                    selectedIds={request.manualActionTypeIds ?? []}
                    title={i18n.t("marketplace.builder.manualActions")}
                  />
                  <MarketplaceProductResourceSelector
                    emptyText={i18n.t("marketplace.builder.noObjectTypes")}
                    onChange={(ontologyObjectTypeIds) => updateRequest({ ontologyObjectTypeIds })}
                    options={options?.ontologyObjectTypes ?? []}
                    selectedIds={request.ontologyObjectTypeIds ?? []}
                    title={i18n.t("marketplace.builder.manualObjectTypes")}
                  />
                  <MarketplaceProductResourceSelector
                    emptyText={i18n.t("marketplace.builder.noDataSources")}
                    onChange={(dataSources) => updateRequest({ dataSources })}
                    options={options?.dataSources ?? []}
                    selectedIds={request.dataSources ?? []}
                    title={i18n.t("marketplace.builder.dataSources")}
                  />
                  <MarketplaceProductResourceSelector
                    emptyText={i18n.t("marketplace.builder.noScenarios")}
                    onChange={(scenarios) => updateRequest({ scenarios })}
                    options={options?.scenarios ?? []}
                    selectedIds={request.scenarios ?? []}
                    title={i18n.t("marketplace.builder.scenarios")}
                  />
                  <MarketplaceProductResourceSelector
                    emptyText={i18n.t("marketplace.builder.noVertexGraphs")}
                    onChange={(vertexGraphs) => updateRequest({ vertexGraphs })}
                    options={options?.vertexGraphs ?? []}
                    selectedIds={request.vertexGraphs ?? []}
                    title={i18n.t("marketplace.builder.vertexGraphs")}
                  />
                  <MarketplaceProductResourceSelector
                    emptyText={i18n.t("marketplace.builder.noCodeTemplates")}
                    onChange={(codeTemplates) => updateRequest({ codeTemplates })}
                    options={options?.codeTemplates ?? []}
                    selectedIds={request.codeTemplates ?? []}
                    title={i18n.t("marketplace.builder.codeTemplates")}
                  />
                  {selectedSourceRepositories.length > 0 ? (
                    <div className="marketplace-authoring-source-code">
                      <Checkbox
                        checked={request.codeSourceTemplating?.enabled ?? false}
                        label={i18n.t("marketplace.builder.sourceTemplating")}
                        onChange={(event) => updateRequest({
                          installationMode: event.currentTarget.checked ? "bootstrap" : request.installationMode,
                          codeSourceTemplating: {
                            enabled: event.currentTarget.checked,
                            parameters: request.codeSourceTemplating?.parameters ?? {}
                          }
                        })}
                      />
                      {request.codeSourceTemplating?.enabled ? (
                        <>
                          <Callout intent="warning">
                            {i18n.t("marketplace.builder.sourceTemplatingWarning")}
                          </Callout>
                          <TextArea
                            fill
                            value={Object.entries(request.codeSourceTemplating.parameters)
                              .map(([parameter, inputId]) => `${parameter}=${inputId}`)
                              .join("\n")}
                            placeholder={i18n.t("marketplace.builder.sourceTemplatingPlaceholder")}
                            onChange={(event) => updateRequest({
                              codeSourceTemplating: {
                                enabled: true,
                                parameters: Object.fromEntries(event.currentTarget.value
                                  .split(/\r?\n/gu)
                                  .map((line) => line.split("=", 2).map((part) => part.trim()))
                                  .filter(([parameter, inputId]) => Boolean(parameter && inputId)))
                              }
                            })}
                          />
                        </>
                      ) : null}
                    </div>
                  ) : null}
                  <MarketplaceProductResourceSelector
                    emptyText={i18n.t("marketplace.builder.noMedia")}
                    onChange={(media) => updateRequest({ media })}
                    options={options?.media ?? []}
                    selectedIds={request.media ?? []}
                    title={i18n.t("marketplace.builder.media")}
                  />
                  <MarketplaceProductResourceSelector
                    emptyText={i18n.t("marketplace.builder.noDocuments")}
                    onChange={(documents) => updateRequest({ documents })}
                    options={options?.documents ?? []}
                    selectedIds={request.documents ?? []}
                    title={i18n.t("marketplace.builder.documents")}
                  />
                  <MarketplaceProductResourceSelector
                    emptyText={i18n.t("marketplace.builder.noModels")}
                    onChange={updateModelResources}
                    options={options?.models ?? []}
                    selectedIds={[...selectedModelIds].sort()}
                    title={i18n.t("marketplace.builder.models")}
                  />
                  <MarketplaceProductResourceSelector
                    emptyText={i18n.t("marketplace.builder.noAgents")}
                    onChange={(selectedIds) => updateAgentResources("agent", selectedIds)}
                    options={options?.agents ?? []}
                    selectedIds={[...selectedAgentIds].filter((id) =>
                      (options?.agents ?? []).some((option) => option.id === id)
                    ).sort()}
                    title={i18n.t("marketplace.builder.agents")}
                  />
                  <MarketplaceProductResourceSelector
                    emptyText={i18n.t("marketplace.builder.noChatbots")}
                    onChange={(selectedIds) => updateAgentResources("chatbot", selectedIds)}
                    options={options?.chatbots ?? []}
                    selectedIds={[...selectedAgentIds].filter((id) =>
                      (options?.chatbots ?? []).some((option) => option.id === id)
                    ).sort()}
                    title={i18n.t("marketplace.builder.chatbots")}
                  />
                </div>
                <aside className="marketplace-product-builder__dependency-panel">
                  <div>
                    <h3>{i18n.t("marketplace.builder.dependencies")}</h3>
                    <p>{i18n.t("marketplace.builder.dependenciesDescription")}</p>
                  </div>
                  <div className="marketplace-preview-list">
                    {selectedActionTypeIds.map((actionTypeId) => (
                      <Checkbox
                        checked={request.actionTypeIds?.includes(actionTypeId) ?? false}
                        key={actionTypeId}
                        label={actionTypeId}
                        onChange={(event) => updateRequest({
                          actionTypeIds: event.currentTarget.checked
                            ? [...new Set([...(request.actionTypeIds ?? []), actionTypeId])].sort()
                            : (request.actionTypeIds ?? []).filter((id) => id !== actionTypeId)
                        })}
                      />
                    ))}
                    {!selectedActionTypeIds.length ? (
                      <p>{i18n.t("marketplace.builder.noDependencies")}</p>
                    ) : null}
                  </div>
                  {actionOntologyObjectTypes.length ? (
                    <>
                      <div>
                        <h3>{i18n.t("marketplace.builder.ontologyDisposition")}</h3>
                        <p>{i18n.t("marketplace.builder.ontologyDispositionDescription")}</p>
                      </div>
                      <MarketplaceProductDependencyDisposition
                        externalIds={request.externalOntologyObjectTypeIds ?? []}
                        inputLabel={i18n.t("marketplace.builder.useAsInput")}
                        objectTypes={actionOntologyObjectTypes}
                        onChange={(externalOntologyObjectTypeIds) =>
                          updateRequest({ externalOntologyObjectTypeIds })
                        }
                      />
                    </>
                  ) : null}
                  <Callout icon="diagram-tree">
                    {i18n.t("marketplace.builder.downstreamFirst")}
                  </Callout>
                </aside>
              </div> : (
                <Callout icon="folder-open" intent="success">
                  {i18n.t("marketplace.builder.strictManualOutputsDisabled")}
                </Callout>
              )}
            </BuilderSection>
          ) : null}

          {step === "documentation" ? (
            <BuilderSection
              title={i18n.t("marketplace.builder.documentationTitle")}
              description={i18n.t("marketplace.builder.documentationDescription")}
            >
              <BuilderField label={i18n.t("marketplace.builder.summary")} wide>
                <InputGroup
                  onChange={(event) => updateRequest({ summary: event.currentTarget.value })}
                  placeholder={i18n.t("marketplace.builder.summaryPlaceholder")}
                  value={request.summary}
                />
              </BuilderField>
              <BuilderField label={i18n.t("marketplace.builder.longDescription")} wide>
                <TextArea
                  fill
                  onChange={(event) => updateRequest({ description: event.currentTarget.value })}
                  placeholder={i18n.t("marketplace.builder.markdownPlaceholder")}
                  rows={8}
                  value={request.description}
                />
              </BuilderField>
              <div className="marketplace-product-builder__field-grid">
                <BuilderField label={i18n.t("marketplace.builder.category")}>
                  <InputGroup
                    onChange={(event) => updateRequest({ category: event.currentTarget.value })}
                    value={request.category}
                  />
                </BuilderField>
                <BuilderField label={i18n.t("marketplace.builder.icon")}>
                  <InputGroup
                    leftIcon={request.icon as never}
                    onChange={(event) => updateRequest({ icon: event.currentTarget.value })}
                    value={request.icon}
                  />
                </BuilderField>
                <BuilderField label={i18n.t("marketplace.builder.tags")} wide>
                  {governedTagCategories.length ? (
                    <div className="marketplace-product-builder__governed-tags">
                      {governedTagCategories.map((category) => (
                        <fieldset key={category.categoryId}>
                          <legend>{category.name}</legend>
                          <div>
                            {category.tags.map((tag) => (
                              <Checkbox
                                checked={request.tags.includes(tag.tagId)}
                                key={tag.tagId}
                                label={tag.name}
                                onChange={(event) => updateRequest({
                                  tags: event.currentTarget.checked
                                    ? [...new Set([...request.tags, tag.tagId])]
                                    : request.tags.filter((candidate) => candidate !== tag.tagId)
                                })}
                              />
                            ))}
                          </div>
                        </fieldset>
                      ))}
                      <small>{i18n.t("marketplace.builder.governedTagsHint")}</small>
                    </div>
                  ) : (
                    <InputGroup
                      onChange={(event) => {
                        setTagsInput(event.currentTarget.value);
                        updateRequest({ tags: marketplaceProductTagsFromInput(event.currentTarget.value) });
                      }}
                      placeholder={i18n.t("marketplace.builder.tagsPlaceholder")}
                      value={tagsInput}
                    />
                  )}
                </BuilderField>
              </div>
              <Callout icon="media" intent="warning">
                {i18n.t("marketplace.builder.mediaDeferred")}
              </Callout>
            </BuilderSection>
          ) : null}

          {step === "settings" ? (
            <BuilderSection
              title={i18n.t("marketplace.builder.settingsTitle")}
              description={i18n.t("marketplace.builder.settingsDescription")}
            >
              <div className="marketplace-product-builder__mode-grid">
                {(["production", "singleton", "bootstrap"] as MarketplaceProductInstallationMode[]).map((mode) => (
                  <button
                    aria-pressed={(request.installationMode ?? "production") === mode}
                    className={(request.installationMode ?? "production") === mode ? "is-selected" : undefined}
                    key={mode}
                    onClick={() => updateRequest({ installationMode: mode })}
                    type="button"
                  >
                    <Icon icon={mode === "bootstrap" ? "fork" : mode === "singleton" ? "lock" : "automatic-updates"} />
                    <strong>{i18n.t(`marketplace.builder.mode.${mode}`)}</strong>
                    <span>{i18n.t(`marketplace.builder.mode.${mode}Description`)}</span>
                  </button>
                ))}
              </div>
              <div className="marketplace-product-builder__field-grid">
                <BuilderField label={i18n.t("marketplace.builder.releaseChannel")}>
                  <HTMLSelect
                    fill
                    onChange={(event) => updateRequest({ releaseChannel: event.currentTarget.value })}
                    value={request.releaseChannel}
                  >
                    <option value="release">{i18n.t("marketplace.builder.channel.release")}</option>
                    <option value="pre-stable">{i18n.t("marketplace.builder.channel.preStable")}</option>
                    <option value="stable">{i18n.t("marketplace.builder.channel.stable")}</option>
                  </HTMLSelect>
                </BuilderField>
                <BuilderField label={i18n.t("marketplace.builder.changelog")}>
                  <InputGroup
                    onChange={(event) => updateRequest({
                      changelog: event.currentTarget.value ? [event.currentTarget.value] : []
                    })}
                    placeholder={i18n.t("marketplace.builder.changelogPlaceholder")}
                    value={request.changelog?.[0] ?? ""}
                  />
                </BuilderField>
              </div>
              {selectedStore?.mavenGroup ? (
                <Callout icon="git-repo" intent="success" title={i18n.t("marketplace.builder.mavenCoordinate") }>
                  <code>{selectedStore.mavenGroup}:{request.productId || i18n.t("marketplace.builder.productId")}</code>
                  <div>{i18n.t("marketplace.builder.mavenCoordinateDerived")}</div>
                </Callout>
              ) : (
                <Callout icon="warning-sign" intent="warning" title={i18n.t("marketplace.builder.mavenCoordinateMissing") }>
                  {i18n.t("marketplace.builder.mavenCoordinateMissingHint")}
                </Callout>
              )}
              <MarketplaceInputPresetEditor
                inputs={authoringInputs}
                onChange={(changedInput) => updateRequest({
                  inputs: authoringInputs.map((input) =>
                    input.id === changedInput.id ? changedInput : input
                  )
                })}
              />
              {(request.installationMode ?? "production") === "singleton" ? (
                <Callout icon="lock" intent="warning">
                  {i18n.t("marketplace.builder.singletonEnforced")}
                </Callout>
              ) : null}
            </BuilderSection>
          ) : null}

          {step === "review" ? (
            <BuilderSection
              title={i18n.t("marketplace.builder.reviewTitle")}
              description={i18n.t("marketplace.builder.reviewDescription")}
            >
              <div className="marketplace-product-builder__review-header">
                <div className="marketplace-product-builder__review-icon">
                  <Icon icon={request.icon as never} size={24} />
                </div>
                <div>
                  <h3>{request.name}</h3>
                  <p>{request.summary}</p>
                  <div>
                    <Tag minimal>{request.version}</Tag>
                    <Tag minimal>{request.releaseChannel}</Tag>
                    <Tag minimal>{i18n.t(`marketplace.builder.mode.${request.installationMode ?? "production"}`)}</Tag>
                  </div>
                </div>
              </div>
              <div className="marketplace-product-builder__review-metrics">
                <div><strong>{reviewCounts.applications}</strong><span>{i18n.t("marketplace.builder.applications")}</span></div>
                <div><strong>{reviewCounts.actions}</strong><span>{i18n.t("marketplace.builder.actions")}</span></div>
                <div><strong>{reviewCounts.objectTypes}</strong><span>{i18n.t("marketplace.builder.objectTypes")}</span></div>
                <div><strong>{reviewCounts.dataSources}</strong><span>{i18n.t("marketplace.builder.dataSources")}</span></div>
                <div><strong>{reviewCounts.scenarios}</strong><span>{i18n.t("marketplace.builder.scenarios")}</span></div>
                <div><strong>{reviewCounts.vertexGraphs}</strong><span>{i18n.t("marketplace.builder.vertexGraphs")}</span></div>
                <div><strong>{reviewCounts.codeTemplates}</strong><span>{i18n.t("marketplace.builder.codeTemplates")}</span></div>
                <div><strong>{reviewCounts.media}</strong><span>{i18n.t("marketplace.builder.media")}</span></div>
                <div><strong>{reviewCounts.documents}</strong><span>{i18n.t("marketplace.builder.documents")}</span></div>
                <div><strong>{reviewCounts.developerApplications}</strong><span>{i18n.t("marketplace.builder.developerApplications")}</span></div>
                <div><strong>{reviewCounts.models}</strong><span>{i18n.t("marketplace.builder.models")}</span></div>
                <div><strong>{reviewCounts.agents}</strong><span>{i18n.t("marketplace.builder.agents")}</span></div>
                <div><strong>{reviewCounts.inputs}</strong><span>{i18n.t("marketplace.builder.inputs")}</span></div>
              </div>
              {preview ? (
                <Callout
                  icon={preview.validation.ok ? "tick-circle" : "error"}
                  intent={preview.validation.ok ? "success" : "danger"}
                  title={preview.validation.ok
                    ? i18n.t("marketplace.builder.validationPassed")
                    : i18n.t("marketplace.builder.validationFailed")}
                >
                  {preview.validation.ok
                    ? i18n.t("marketplace.builder.readyForReview")
                    : preview.validation.issues.join(" ")}
                </Callout>
              ) : (
                <Callout icon="endorsed" intent="primary">
                  {i18n.t("marketplace.builder.validationRequired")}
                </Callout>
              )}
              <Callout icon="git-new-branch">
                {i18n.t("marketplace.builder.reviewDraftBoundary")}
              </Callout>
            </BuilderSection>
          ) : null}
        </main>

        <footer className="marketplace-product-builder__footer">
          <div>
            <Button disabled={stepIndex === 0 || saving} icon="arrow-left" onClick={goBack} type="button">
              {i18n.t("common.back")}
            </Button>
          </div>
          <span>{i18n.t("marketplace.builder.stepProgress", { current: stepIndex + 1, total: marketplaceProductBuilderSteps.length })}</span>
          <div>
            <Button disabled={saving} onClick={onClose} type="button">
              {i18n.t("common.cancel")}
            </Button>
            {step === "review" ? (
              <Button
                disabled={saving || (Boolean(preview) && !preview?.validation.ok)}
                icon={preview?.validation.ok ? "git-new-branch" : "endorsed"}
                intent="primary"
                loading={saving}
                type="submit"
              >
                {preview?.validation.ok
                  ? i18n.t("marketplace.builder.createReviewDraft")
                  : i18n.t("marketplace.builder.validatePackage")}
              </Button>
            ) : (
              <Button disabled={!canContinue} intent="primary" rightIcon="arrow-right" type="submit">
                {i18n.t("common.next")}
              </Button>
            )}
          </div>
        </footer>
      </form>
    </div>
  );
}

function BuilderSection({
  children,
  description,
  title
}: {
  children: ReactNode;
  description: string;
  title: string;
}) {
  return (
    <section className="marketplace-product-builder__section">
      <header>
        <h2>{title}</h2>
        <p>{description}</p>
      </header>
      {children}
    </section>
  );
}

function BuilderField({
  children,
  label,
  wide = false
}: {
  children: ReactNode;
  label: string;
  wide?: boolean;
}) {
  return (
    <label className={wide ? "marketplace-product-builder__field is-wide" : "marketplace-product-builder__field"}>
      <span>{label}</span>
      {children}
    </label>
  );
}
