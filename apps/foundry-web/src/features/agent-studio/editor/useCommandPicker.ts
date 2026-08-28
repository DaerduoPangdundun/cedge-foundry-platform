import { useEffect, useMemo, useState } from "react";

import { useI18n } from "../../../i18n/context";
import type { AgentCommandBindingConfig, CommandsToolConfig } from "../model/types";
import {
  COMMAND_CATALOG,
  type CommandCatalogAppId,
  type CommandCatalogEntry
} from "./editorConfigurationCatalog";

type UseCommandPickerOptions = {
  commandsToolConfig: CommandsToolConfig;
  toolPickerOpen: boolean;
  onAddAgentTool: (toolName: string) => void;
  onCommandsToolConfigChange: (patch: Partial<CommandsToolConfig>) => void;
  onOpenToolConfig: (toolName: string) => void;
  onToggleToolPicker: () => void;
};

export function useCommandPicker({
  commandsToolConfig,
  toolPickerOpen,
  onAddAgentTool,
  onCommandsToolConfigChange,
  onOpenToolConfig,
  onToggleToolPicker
}: UseCommandPickerOptions) {
  const i18n = useI18n();
  const [commandPickerOpen, setCommandPickerOpen] = useState(false);
  const [commandSearch, setCommandSearch] = useState("");
  const [activeCommandAppId, setActiveCommandAppId] = useState<CommandCatalogAppId>("local");
  const [activeCatalogCommandId, setActiveCatalogCommandId] = useState(COMMAND_CATALOG[0]?.id ?? "");
  const [selectedCatalogCommandIds, setSelectedCatalogCommandIds] = useState<string[]>([]);
  const normalizedCommandSearch = commandSearch.trim().toLowerCase();
  const filteredCommandCatalog = useMemo(() => {
    const filtered = normalizedCommandSearch
      ? COMMAND_CATALOG.filter((command) => {
        const title = i18n.t(command.titleKey).toLowerCase();
        const description = i18n.t(command.descriptionKey).toLowerCase();
        return title.includes(normalizedCommandSearch) || description.includes(normalizedCommandSearch);
      })
      : COMMAND_CATALOG.filter((command) => command.appId === activeCommandAppId);
    return filtered;
  }, [activeCommandAppId, i18n, normalizedCommandSearch]);
  const selectedCatalogCommandIdSet = useMemo(() => new Set(selectedCatalogCommandIds), [selectedCatalogCommandIds]);
  const selectedCatalogCommands = useMemo(() => (
    selectedCatalogCommandIds.flatMap((commandId) => {
      const command = COMMAND_CATALOG.find((catalogCommand) => catalogCommand.id === commandId);
      return command ? [command] : [];
    })
  ), [selectedCatalogCommandIds]);
  const activeCatalogCommand = COMMAND_CATALOG.find((command) => command.id === activeCatalogCommandId)
    ?? filteredCommandCatalog[0]
    ?? COMMAND_CATALOG[0];

  useEffect(() => {
    if (!commandPickerOpen) return;
    if (activeCatalogCommandId && filteredCommandCatalog.some((command) => command.id === activeCatalogCommandId)) return;
    setActiveCatalogCommandId(filteredCommandCatalog[0]?.id ?? COMMAND_CATALOG[0]?.id ?? "");
  }, [activeCatalogCommandId, commandPickerOpen, filteredCommandCatalog]);

  function closeToolPickerIfOpen(): void {
    if (toolPickerOpen) onToggleToolPicker();
  }

  function commandCatalogToBinding(command: CommandCatalogEntry): AgentCommandBindingConfig {
    return {
      commandId: command.id,
      appId: command.appId,
      title: i18n.t(command.titleKey),
      description: i18n.t(command.descriptionKey),
      additionalDescription: "",
      requiresApproval: command.requiresApproval,
      targetApp: command.targetApp,
      parameterOverrides: []
    };
  }

  function openCommandPicker(): void {
    setSelectedCatalogCommandIds(commandsToolConfig.commands.map((command) => command.commandId));
    setActiveCommandAppId("local");
    setActiveCatalogCommandId(COMMAND_CATALOG[0]?.id ?? "");
    setCommandSearch("");
    setCommandPickerOpen(true);
    closeToolPickerIfOpen();
  }

  function closeCommandPicker(): void {
    setCommandPickerOpen(false);
    setCommandSearch("");
    setSelectedCatalogCommandIds([]);
    setActiveCatalogCommandId(COMMAND_CATALOG[0]?.id ?? "");
    setActiveCommandAppId("local");
  }

  function selectCommandApp(appId: CommandCatalogAppId, firstCommandId: string) {
    setCommandSearch("");
    setActiveCommandAppId(appId);
    setActiveCatalogCommandId(firstCommandId);
  }

  function toggleCatalogCommandSelection(commandId: string): void {
    setSelectedCatalogCommandIds((current) => (
      current.includes(commandId)
        ? current.filter((selectedId) => selectedId !== commandId)
        : [...current, commandId]
    ));
  }

  function confirmCommandSelection(): void {
    if (!selectedCatalogCommandIds.length) return;
    const existing = new Map(commandsToolConfig.commands.map((command) => [command.commandId, command]));
    const commands = selectedCatalogCommandIds.flatMap((commandId) => {
      const existingCommand = existing.get(commandId);
      if (existingCommand) return [existingCommand];
      const catalogCommand = COMMAND_CATALOG.find((command) => command.id === commandId);
      return catalogCommand ? [commandCatalogToBinding(catalogCommand)] : [];
    });
    if (!commands.length) return;
    onCommandsToolConfigChange({
      commands,
      activeCommandId: commandsToolConfig.activeCommandId && commands.some((command) => command.commandId === commandsToolConfig.activeCommandId)
        ? commandsToolConfig.activeCommandId
        : commands[0].commandId
    });
    onAddAgentTool("agent.commands");
    onOpenToolConfig("agent.commands");
    closeCommandPicker();
  }

  return {
    commandPickerOpen,
    commandSearch,
    setCommandSearch,
    activeCommandAppId,
    activeCatalogCommand,
    normalizedCommandSearch,
    filteredCommandCatalog,
    selectedCatalogCommandIds,
    selectedCatalogCommandIdSet,
    selectedCatalogCommands,
    setActiveCatalogCommandId,
    openCommandPicker,
    closeCommandPicker,
    selectCommandApp,
    toggleCatalogCommandSelection,
    confirmCommandSelection
  };
}
