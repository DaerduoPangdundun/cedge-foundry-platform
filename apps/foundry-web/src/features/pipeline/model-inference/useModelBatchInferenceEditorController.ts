import { useEffect, useMemo, useRef, useState } from "react";
import type { I18nApi } from "../../../i18n";
import type { PipelineLocalFilePreview, PipelineTransformStep } from "../core/pipelineTypes";
import {
  automaticInputMappings,
  modelInputParametersForStep,
  modelOutputParameterIdsForStep,
  previewColumnsForBatchInference,
  sortColumnsForBatchInferenceParameter
} from "./modelBatchInferenceModel";
import { expressionOptionsForModelParameter } from "./modelBatchInferenceExpressions";

export type MappingPickerTab = "expressions" | "value" | "columns";

export function useModelBatchInferenceEditorController({
  i18n,
  sourcePreview,
  step,
  onApply
}: {
  i18n: I18nApi;
  sourcePreview?: PipelineLocalFilePreview;
  step: PipelineTransformStep;
  onApply: () => void;
}) {
  const columns = useMemo(() => previewColumnsForBatchInference(sourcePreview), [sourcePreview]);
  const modelInputParameters = useMemo(() => modelInputParametersForStep(step), [step]);
  const initialMappings = useMemo(
    () => automaticInputMappings(modelInputParameters, columns),
    [columns, modelInputParameters]
  );
  const [openParameterId, setOpenParameterId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<MappingPickerTab>("expressions");
  const [searchQuery, setSearchQuery] = useState("");
  const [mappings, setMappings] = useState<Record<string, string>>(() => initialMappings);
  const [renameOutputsOpen, setRenameOutputsOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [applying, setApplying] = useState(false);
  const onApplyRef = useRef(onApply);
  const renameOutputParameterIds = useMemo(() => modelOutputParameterIdsForStep(step), [step]);
  const activeParameter = modelInputParameters.find((parameter) => parameter.id === openParameterId) ?? null;
  const activeExpressions = expressionOptionsForModelParameter(activeParameter);
  const filteredExpressions = activeExpressions.filter((option) =>
    i18n.t(option.labelKey).toLowerCase().includes(searchQuery.trim().toLowerCase())
  );
  const filteredColumns = useMemo(() => {
    return sortColumnsForBatchInferenceParameter(columns, activeParameter, searchQuery);
  }, [activeParameter, columns, searchQuery]);
  const missingCount = modelInputParameters.filter((parameter) => !mappings[parameter.id]).length;

  useEffect(() => {
    onApplyRef.current = onApply;
  }, [onApply]);

  useEffect(() => {
    setMappings(initialMappings);
    setDirty(false);
    setOpenParameterId(null);
    setSearchQuery("");
  }, [initialMappings]);

  useEffect(() => {
    if (!applying) return undefined;
    const timer = window.setTimeout(() => onApplyRef.current(), 650);
    return () => window.clearTimeout(timer);
  }, [applying]);

  function openPicker(parameterId: string, isOpen: boolean) {
    setOpenParameterId(isOpen ? null : parameterId);
    setActiveTab("expressions");
    setSearchQuery("");
  }

  function selectColumn(parameterId: string, columnKey: string) {
    setMappings((current) => ({ ...current, [parameterId]: columnKey }));
    setDirty(true);
    setOpenParameterId(null);
    setSearchQuery("");
  }

  function applyConfiguration() {
    setDirty(false);
    setApplying(true);
  }

  function toggleRenameOutputs() {
    setRenameOutputsOpen((current) => !current);
  }

  return {
    activeParameter,
    activeTab,
    applying,
    applyConfiguration,
    columns,
    dirty,
    filteredColumns,
    filteredExpressions,
    mappings,
    missingCount,
    modelInputParameters,
    openPicker,
    renameOutputParameterIds,
    renameOutputsOpen,
    searchQuery,
    selectColumn,
    setActiveTab,
    setSearchQuery,
    toggleRenameOutputs
  };
}
