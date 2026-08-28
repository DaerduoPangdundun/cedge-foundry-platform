import { useMemo, useState } from "react";
import type { I18nApi } from "../../../../i18n";
import { dataConnectionText } from "../../i18n/dataConnectionI18n";
import {
  protocolSourceTypeCardModels,
  sourceMoreWayCardModels,
  sourceTypeCardModels,
  sourceTypeSupportsWizardPersistence,
  type SourceType,
  type SourceWizardStepId
} from "../../source-creation/domain/sourceCreationModel";

export type SourceMoreWayCardId = (typeof sourceMoreWayCardModels)[number]["id"];

const moreWaySourceTypeTargets: Record<SourceMoreWayCardId, string> = {
  externalApis: "rest-api",
  inputData: "manufacturing-seed-files",
  uploadData: "amazon-s3"
};

export function useSourceTypeCatalogController({
  i18n,
  sourceTypes
}: {
  i18n: I18nApi;
  sourceTypes: SourceType[];
}) {
  const [sourceTypeQuery, setSourceTypeQuery] = useState("");
  const [selectedSourceTypeId, setSelectedSourceTypeId] = useState<string | null>(null);
  const [sourceWizardStep, setSourceWizardStep] = useState<SourceWizardStepId>("overview");
  const protocolSourceTypeCards = useMemo(() => protocolSourceTypeCardModels(sourceTypes), [sourceTypes]);
  const protocolSourceTypeIds = useMemo(() => new Set(protocolSourceTypeCards.map((card) => card.id)), [protocolSourceTypeCards]);
  const visibleSourceTypeCards = useMemo(
    () => sourceTypeCardModels(sourceTypes, sourceTypeQuery, (value) => dataConnectionText(i18n, value))
      .filter((card) => !protocolSourceTypeIds.has(card.id)),
    [i18n, protocolSourceTypeIds, sourceTypeQuery, sourceTypes]
  );
  const visibleProtocolSourceTypeCards = sourceTypeQuery.trim()
    ? protocolSourceTypeCards
    : [];
  const selectedSourceType = sourceTypes.find((sourceType) => sourceType.id === selectedSourceTypeId);

  function selectSourceType(sourceTypeId: string) {
    const sourceType = sourceTypes.find((candidate) => candidate.id === sourceTypeId);
    if (!sourceType || !sourceTypeSupportsWizardPersistence(sourceType)) return;
    setSelectedSourceTypeId(sourceTypeId);
    setSourceWizardStep("overview");
  }

  function closeWizard() {
    setSelectedSourceTypeId(null);
    setSourceWizardStep("overview");
  }

  function openMoreWaySourceType(cardId: SourceMoreWayCardId) {
    const sourceTypeId = moreWaySourceTypeTargets[cardId];
    selectSourceType(sourceTypeId);
  }

  function hasMoreWayTarget(cardId: SourceMoreWayCardId): boolean {
    return sourceTypes.some((sourceType) => sourceType.id === moreWaySourceTypeTargets[cardId] && sourceTypeSupportsWizardPersistence(sourceType));
  }

  return {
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
  };
}

export type SourceTypeCatalogController = ReturnType<typeof useSourceTypeCatalogController>;
