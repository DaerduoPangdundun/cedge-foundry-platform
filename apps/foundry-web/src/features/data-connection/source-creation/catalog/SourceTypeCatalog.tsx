import { useState } from "react";
import { Button, HTMLTable, Icon, InputGroup, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { DataConnectionRegistryResponse } from "../../../../shared/types";
import {
  formatConnectionDate,
  sourceIcon,
  sourceTypeStatusIntent,
  sourceTypeStatusLabel,
  statusTag
} from "../../domain/dataConnectionModel";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  defaultConnectionMode,
  externalStackCardModels,
  externalStackSummaryModel,
  filterSourceProjectPickerItems,
  homeSetupCardActionModel,
  sourceDisplaySystem,
  sourceProjectPickerCategories,
  sourceProjectPickerDraftProject,
  sourceProjectPickerTypeFilters,
  sourceMoreWayCardModels,
  sourceSetupEgressPolicySuggestion,
  sourceTypeCardModels,
  sourceTypeDisplayCapabilities,
  sourceTypeSupportsWizardPersistence,
  sourceTypeIcon,
  sourceWizardLocationState,
  sourceWizardStepStateForSteps,
  sourceWizardSteps,
  type ConnectionTypeCardModel,
  type HomeSetupCardId,
  type Source,
  type SourceProjectMode,
  type SourceProjectPickerCategory,
  type SourceProjectPickerItem,
  type SourceSetupCredentialModeId,
  type SourceType,
  type SourceWizardStepId
} from "../domain/sourceCreationModel";
import { useSourceTypeCatalogController } from "../../shared/controllers/useSourceTypeCatalogController";


import { ConnectorLogo } from './ConnectorLogo';
import { SourceCreationWizard } from '../wizard/SourceCreationWizard';
export function SourceTypeCatalog({
  projectId,
  projectLocationItems,
  sources,
  sourceTypes,
  onBack,
  onCancel,
  onOpenLiveSource,
  onSavedSource
}: {
  projectId: string | null;
  projectLocationItems?: SourceProjectPickerItem[];
  sources?: Source[];
  sourceTypes: SourceType[];
  onBack: () => void;
  onCancel: () => void;
  onOpenLiveSource: (source: Source, tab?: "overview" | "exploreSource") => void;
  onSavedSource?: () => void;
}) {
  const i18n = useI18n();
  const [savedWizardSource, setSavedWizardSource] = useState<Source | undefined>(undefined);
  const catalog = useSourceTypeCatalogController({
    i18n,
    sourceTypes
  });
  const {
    selectedSourceType,
    selectedSourceTypeId,
    sourceTypeQuery,
    sourceWizardStep,
    visibleProtocolSourceTypeCards,
    visibleSourceTypeCards,
    closeWizard,
    hasMoreWayTarget,
    openMoreWaySourceType,
    selectSourceType,
    setSourceTypeQuery,
    setSourceWizardStep
  } = catalog;

  function selectSourceTypeAndResetSavedSource(sourceTypeId: string) {
    setSavedWizardSource(undefined);
    selectSourceType(sourceTypeId);
  }

  function handleSavedSource(source?: Source) {
    if (source) setSavedWizardSource(source);
    onSavedSource?.();
  }

  function openMoreWaySourceTypeAndResetSavedSource(cardId: Parameters<typeof openMoreWaySourceType>[0]) {
    setSavedWizardSource(undefined);
    openMoreWaySourceType(cardId);
  }

  function renderSourceTypeCard(card: ReturnType<typeof sourceTypeCardModels>[number]) {
    const { sourceType } = card;
    const isSelected = selectedSourceTypeId === sourceType.id;
    const effectiveCapabilities = sourceTypeDisplayCapabilities(sourceType);
    const runtimeSummary = sourceType.runtimeAvailability === "executable"
      ? i18n.t(
          sourceType.creationAvailability === "preconfigured"
            ? "dataConnection.runtimeSummaryPreconfigured"
            : "dataConnection.runtimeSummaryExecutable",
          { capabilities: effectiveCapabilities.map((capability) => dataConnectionText(i18n, capability)).join(", ") }
        )
      : i18n.t(
          sourceType.runtimeAvailability === "configuration_only"
            ? "dataConnection.runtimeSummaryConfigurationOnly"
            : "dataConnection.runtimeSummaryUnavailable"
        );
    return (
      <button
        className={`dc-source-type-card ${card.cssClass} ${isSelected ? "selected" : ""}`}
        key={sourceType.id}
        disabled={!sourceTypeSupportsWizardPersistence(sourceType)}
        onClick={() => selectSourceTypeAndResetSavedSource(sourceType.id)}
        type="button"
      >
        <div className="dc-source-type-card-heading">
          <span className="dc-source-type-logo">
            <ConnectorLogo icon={sourceTypeIcon(sourceType.icon)} iconUrl={sourceType.iconUrl} />
          </span>
          <span>
            <strong>{dataConnectionText(i18n, sourceType.name)}</strong>
            <small>{sourceType.protocol ? `(${sourceType.protocol})` : dataConnectionText(i18n, sourceType.family)}</small>
          </span>
          {sourceType.status !== "generally_available" ? (
            <Tag minimal intent={sourceTypeStatusIntent(sourceType.status)}>{sourceTypeStatusLabel(sourceType.status, i18n)}</Tag>
          ) : null}
        </div>
        <p>{runtimeSummary}</p>
        <div className="dc-source-type-tags">
          {effectiveCapabilities.map((capability) => (
            <Tag key={capability} minimal>{dataConnectionText(i18n, capability)}</Tag>
          ))}
        </div>
      </button>
    );
  }

  if (selectedSourceType) {
    return (
      <SourceCreationWizard
        existingSources={sources ?? []}
        projectLocationItems={projectLocationItems ?? []}
        projectId={projectId}
        source={savedWizardSource}
        sourceType={selectedSourceType}
        step={sourceWizardStep}
        wizardMode="create"
        onBack={closeWizard}
        onOpenLiveSource={onOpenLiveSource}
        onSavedSource={handleSavedSource}
        onStepChange={setSourceWizardStep}
      />
    );
  }

  return (
    <main className="dc-source-catalog-surface">
      <section className="dc-source-catalog-subbar">
        <Button icon="arrow-left" minimal onClick={onBack} title={i18n.t("dataConnection.allSources")} />
        <span className="dc-source-catalog-avatar"><Icon icon="database" /></span>
        <div>
          <strong>{i18n.t("dataConnection.newSource")}</strong>
          <span>{i18n.t("dataConnection.selectYourSourceType")}</span>
        </div>
        <Button minimal onClick={onCancel} text={i18n.t("common.cancel")} />
      </section>

      <section className="dc-source-catalog-body">
        <header className="dc-source-catalog-heading">
          <h1>{i18n.t("dataConnection.selectSourceType")}</h1>
          <Tag minimal intent="success">{i18n.t("dataConnection.connectorCatalog")}</Tag>
        </header>
        <div className="dc-source-catalog-intro">
          <h2>{i18n.t("dataConnection.sources")}</h2>
          <p>{i18n.t("dataConnection.sourceTypeIntro")}</p>
          <InputGroup
            leftIcon="search"
            onChange={(event) => setSourceTypeQuery(event.currentTarget.value)}
            placeholder={i18n.t("dataConnection.searchSourceTypesPlaceholder")}
            value={sourceTypeQuery}
          />
        </div>

        <div className="dc-source-type-grid">
          {visibleSourceTypeCards.map((card) => renderSourceTypeCard(card))}
        </div>
        {!visibleSourceTypeCards.length ? (
          <div className="dc-source-type-empty">
            <Icon icon="search" />
            <strong>{i18n.t("dataConnection.noSourceTypesTitle")}</strong>
            <span>{i18n.t("dataConnection.noSourceTypesDescription")}</span>
          </div>
        ) : null}
        {visibleProtocolSourceTypeCards.length ? (
          <section className="dc-source-type-section dc-source-type-section--protocol">
            <div className="dc-source-type-section-heading">
              <h2>{i18n.t("dataConnection.protocolSources")}</h2>
              <p>{i18n.t("dataConnection.protocolSourcesIntro")}</p>
            </div>
            <div className="dc-source-type-grid dc-source-type-grid--protocol">
              {visibleProtocolSourceTypeCards.map((card) => renderSourceTypeCard(card))}
            </div>
          </section>
        ) : null}
        {sourceTypeQuery.trim() ? (
          <section className="dc-source-type-section dc-source-more-ways">
            <div className="dc-source-type-section-heading">
              <h2>{i18n.t("dataConnection.moreWays.title")}</h2>
              <p>{i18n.t("dataConnection.moreWays.description")}</p>
            </div>
            <div className="dc-source-more-way-grid">
              {sourceMoreWayCardModels.map((card) => {
                const disabled = !hasMoreWayTarget(card.id);
                return (
                  <button
                    className="dc-source-more-way-card"
                    disabled={disabled}
                    key={card.id}
                    onClick={() => openMoreWaySourceTypeAndResetSavedSource(card.id)}
                    type="button"
                  >
                    <header>
                      <span className="dc-source-type-logo"><Icon icon={card.icon as never} /></span>
                      <strong>{i18n.t(card.titleKey)}</strong>
                      <Icon className="dc-source-more-way-card-arrow" icon="arrow-top-right" />
                    </header>
                    <p>
                      {i18n.t(card.descriptionKey)}
                      {card.actionKey ? <span>{i18n.t(card.actionKey)}</span> : null}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}
      </section>
    </main>
  );
}

