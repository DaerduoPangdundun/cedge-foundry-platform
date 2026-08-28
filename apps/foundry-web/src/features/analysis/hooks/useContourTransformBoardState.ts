import { useState } from "react";
import type { DatasetPreviewTable } from "../../dataset-preview/domain/datasetPreviewModel";
import {
  contourFindReplaceTable,
  type ContourConvertTypesConfig,
  type ContourFilterConfig,
  type ContourFindReplaceConfig
} from "../ContourAnalysisWorkspaceModel";

function cloneFilterConfig(config: ContourFilterConfig): ContourFilterConfig {
  return {
    ...config,
    rules: config.rules.map((rule) => ({ ...rule }))
  };
}

function cloneFindReplaceConfig(config: ContourFindReplaceConfig): ContourFindReplaceConfig {
  return { ...config };
}

export function useContourTransformBoardState({
  basePreviewTable,
  convertTypesBoardRequested,
  filterBoardRequested,
  findReplaceBoardRequested,
  requestedConvertTypesConfig,
  requestedConvertTypesSavedConfig,
  requestedConvertTypesTitle,
  requestedFilterConfig,
  requestedFilterSaved,
  requestedFindReplaceConfig,
  requestedFindReplaceResultSaved
}: {
  basePreviewTable: DatasetPreviewTable;
  convertTypesBoardRequested: boolean;
  filterBoardRequested: boolean;
  findReplaceBoardRequested: boolean;
  requestedConvertTypesConfig: ContourConvertTypesConfig;
  requestedConvertTypesSavedConfig: ContourConvertTypesConfig | null;
  requestedConvertTypesTitle: string | null;
  requestedFilterConfig: ContourFilterConfig;
  requestedFilterSaved: boolean;
  requestedFindReplaceConfig: ContourFindReplaceConfig;
  requestedFindReplaceResultSaved: boolean;
}) {
  const [filterBoardOpen, setFilterBoardOpen] = useState(filterBoardRequested);
  const [filterColumnMenuOpen, setFilterColumnMenuOpen] = useState(false);
  const [filterOperatorMenuOpen, setFilterOperatorMenuOpen] = useState(false);
  const [filterConfig, setFilterConfig] = useState<ContourFilterConfig>(() => ({
    ...requestedFilterConfig,
    rules: requestedFilterConfig.rules.map((rule) => ({ ...rule }))
  }));
  const [filterSavedConfig, setFilterSavedConfig] = useState<ContourFilterConfig | null>(() =>
    requestedFilterSaved ? cloneFilterConfig(requestedFilterConfig) : null
  );
  const [filterSaved, setFilterSaved] = useState(requestedFilterSaved);
  const [findReplaceBoardOpen, setFindReplaceBoardOpen] = useState(findReplaceBoardRequested);
  const [findReplaceColumnMenuOpen, setFindReplaceColumnMenuOpen] = useState(false);
  const [findReplaceConfig, setFindReplaceConfig] = useState<ContourFindReplaceConfig>(() => ({
    ...requestedFindReplaceConfig
  }));
  const [findReplaceSavedConfig, setFindReplaceSavedConfig] = useState<ContourFindReplaceConfig | null>(() =>
    requestedFindReplaceResultSaved ? cloneFindReplaceConfig(requestedFindReplaceConfig) : null
  );
  const [findReplaceResultTable, setFindReplaceResultTable] = useState<DatasetPreviewTable | null>(() =>
    requestedFindReplaceResultSaved ? contourFindReplaceTable(basePreviewTable, requestedFindReplaceConfig) : null
  );
  const [findReplaceSaved, setFindReplaceSaved] = useState(requestedFindReplaceResultSaved);
  const [findReplaceSavePending, setFindReplaceSavePending] = useState(false);
  const [convertTypesBoardOpen, setConvertTypesBoardOpen] = useState(convertTypesBoardRequested);
  const [convertTypesColumnMenuOpen, setConvertTypesColumnMenuOpen] = useState(false);
  const [convertTypesConfig, setConvertTypesConfig] = useState<ContourConvertTypesConfig>(() => ({
    rules: requestedConvertTypesConfig.rules.map((rule) => ({ ...rule }))
  }));
  const [convertTypesSavedConfig, setConvertTypesSavedConfig] = useState<ContourConvertTypesConfig | null>(() =>
    requestedConvertTypesSavedConfig ? { rules: requestedConvertTypesSavedConfig.rules.map((rule) => ({ ...rule })) } : null
  );
  const [convertTypesTitle, setConvertTypesTitle] = useState<string | null>(requestedConvertTypesTitle);

  return {
    convertTypesBoardOpen,
    convertTypesColumnMenuOpen,
    convertTypesConfig,
    convertTypesSavedConfig,
    convertTypesTitle,
    filterBoardOpen,
    filterColumnMenuOpen,
    filterConfig,
    filterOperatorMenuOpen,
    filterSaved,
    filterSavedConfig,
    findReplaceBoardOpen,
    findReplaceColumnMenuOpen,
    findReplaceConfig,
    findReplaceResultTable,
    findReplaceSavePending,
    findReplaceSaved,
    findReplaceSavedConfig,
    setConvertTypesBoardOpen,
    setConvertTypesColumnMenuOpen,
    setConvertTypesConfig,
    setConvertTypesSavedConfig,
    setConvertTypesTitle,
    setFilterBoardOpen,
    setFilterColumnMenuOpen,
    setFilterConfig,
    setFilterOperatorMenuOpen,
    setFilterSaved,
    setFilterSavedConfig,
    setFindReplaceBoardOpen,
    setFindReplaceColumnMenuOpen,
    setFindReplaceConfig,
    setFindReplaceResultTable,
    setFindReplaceSavePending,
    setFindReplaceSaved,
    setFindReplaceSavedConfig
  };
}
