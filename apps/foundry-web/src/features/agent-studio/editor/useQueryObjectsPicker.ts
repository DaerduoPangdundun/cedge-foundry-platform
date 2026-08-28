import { useEffect, useMemo, useState } from "react";

import type { RuntimeObjectTypeOption } from "../model/types";

type UseQueryObjectsPickerOptions = {
  objectTypeOptions: RuntimeObjectTypeOption[];
  selectedObjectTypeIds: string[];
  toolPickerOpen: boolean;
  onAddAgentTool: (toolName: string) => void;
  onConfirmObjectTypes: (objectTypeIds: string[]) => void;
  onOpenToolConfig: (toolName: string) => void;
  onRefreshObjectTypes: () => void;
  onToggleToolPicker: () => void;
};

export function useQueryObjectsPicker({
  objectTypeOptions,
  selectedObjectTypeIds,
  toolPickerOpen,
  onAddAgentTool,
  onConfirmObjectTypes,
  onOpenToolConfig,
  onRefreshObjectTypes,
  onToggleToolPicker
}: UseQueryObjectsPickerOptions) {
  const [sqlObjectTypePickerOpen, setSqlObjectTypePickerOpen] = useState(false);
  const [sqlObjectTypeSearch, setSqlObjectTypeSearch] = useState("");
  const [activeSqlObjectTypeId, setActiveSqlObjectTypeId] = useState<string | null>(null);
  const [selectedSqlObjectTypeIds, setSelectedSqlObjectTypeIds] = useState<string[]>([]);
  const normalizedSqlObjectTypeSearch = sqlObjectTypeSearch.trim();
  const objectTypeGroups = useMemo(() => groupRuntimeObjectTypes(objectTypeOptions), [objectTypeOptions]);
  const filteredObjectTypes = useMemo(() => {
    const query = normalizedSqlObjectTypeSearch.toLowerCase();
    if (!query) return objectTypeOptions;
    return objectTypeOptions.filter((objectType) =>
      objectType.label.toLowerCase().includes(query) || objectType.id.toLowerCase().includes(query)
    );
  }, [normalizedSqlObjectTypeSearch, objectTypeOptions]);
  const selectedSqlObjectTypeIdSet = useMemo(() => new Set(selectedSqlObjectTypeIds), [selectedSqlObjectTypeIds]);
  const activeSqlObjectType = activeSqlObjectTypeId
    ? objectTypeOptions.find((objectType) => objectType.id === activeSqlObjectTypeId) ?? null
    : null;
  const activeSqlObjectTypeSelected = activeSqlObjectType
    ? selectedSqlObjectTypeIdSet.has(activeSqlObjectType.id)
    : false;
  const activeSqlObjectTypeProperties = activeSqlObjectType?.properties ?? [];
  const activeSqlObjectTypePreviewProperties = activeSqlObjectTypeProperties.slice(0, 5);

  useEffect(() => {
    if (!sqlObjectTypePickerOpen || !normalizedSqlObjectTypeSearch) return;
    if (activeSqlObjectTypeId && filteredObjectTypes.some((objectType) => objectType.id === activeSqlObjectTypeId)) return;
    setActiveSqlObjectTypeId(filteredObjectTypes[0]?.id ?? null);
  }, [activeSqlObjectTypeId, filteredObjectTypes, normalizedSqlObjectTypeSearch, sqlObjectTypePickerOpen]);

  function closeToolPickerIfOpen(): void {
    if (toolPickerOpen) onToggleToolPicker();
  }

  function openSqlObjectTypePicker(initialSelection = selectedObjectTypeIds): void {
    setSelectedSqlObjectTypeIds(initialSelection);
    setActiveSqlObjectTypeId(initialSelection[0] ?? null);
    setSqlObjectTypePickerOpen(true);
    closeToolPickerIfOpen();
    onRefreshObjectTypes();
  }

  function confirmSqlObjectType(): void {
    if (!selectedSqlObjectTypeIds.length) return;
    onConfirmObjectTypes(selectedSqlObjectTypeIds);
    onOpenToolConfig("agent.query_objects");
    onAddAgentTool("agent.query_objects");
    closeSqlObjectTypePicker();
  }

  function closeSqlObjectTypePicker(): void {
    setSqlObjectTypePickerOpen(false);
    setSqlObjectTypeSearch("");
    setActiveSqlObjectTypeId(null);
    setSelectedSqlObjectTypeIds([]);
  }

  function toggleSqlObjectTypeSelection(objectTypeId: string): void {
    setSelectedSqlObjectTypeIds((current) => (
      current.includes(objectTypeId)
        ? current.filter((selectedId) => selectedId !== objectTypeId)
        : [...current, objectTypeId]
    ));
  }

  return {
    sqlObjectTypePickerOpen,
    sqlObjectTypeSearch,
    setSqlObjectTypeSearch,
    activeSqlObjectTypeId,
    setActiveSqlObjectTypeId,
    selectedSqlObjectTypeIds,
    selectedSqlObjectTypeIdSet,
    normalizedSqlObjectTypeSearch,
    objectTypeGroups,
    filteredObjectTypes,
    activeSqlObjectType,
    activeSqlObjectTypeSelected,
    activeSqlObjectTypeProperties,
    activeSqlObjectTypePreviewProperties,
    openSqlObjectTypePicker,
    confirmSqlObjectType,
    closeSqlObjectTypePicker,
    toggleSqlObjectTypeSelection
  };
}

function groupRuntimeObjectTypes(objectTypes: RuntimeObjectTypeOption[]): Array<{ name: string; count: number }> {
  const groups = new Map<string, number>();
  for (const objectType of objectTypes) {
    const [first, second] = objectType.label.split(/\s+/).filter(Boolean);
    const group = first && first.length <= 4 && second ? `${first} ${second}` : first || "Runtime";
    groups.set(group, (groups.get(group) ?? 0) + 1);
  }
  return Array.from(groups, ([name, count]) => ({ name, count }))
    .sort((left, right) => right.count - left.count || left.name.localeCompare(right.name))
    .slice(0, 6);
}
