import { Button, Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import {
  COMMAND_CATALOG,
  COMMAND_CATALOG_APPS,
  type CommandCatalogAppId,
  type CommandCatalogEntry
} from "./editorConfigurationCatalog";

export function CommandPickerModal({
  activeCatalogCommand,
  activeCommandAppId,
  commandSearch,
  filteredCommandCatalog,
  normalizedCommandSearch,
  selectedCatalogCommandIds,
  selectedCatalogCommandIdSet,
  selectedCatalogCommands,
  closeCommandPicker,
  confirmCommandSelection,
  selectCommandApp,
  setActiveCatalogCommandId,
  setCommandSearch,
  toggleCatalogCommandSelection
}: {
  activeCatalogCommand: CommandCatalogEntry | undefined;
  activeCommandAppId: CommandCatalogAppId;
  commandSearch: string;
  filteredCommandCatalog: CommandCatalogEntry[];
  normalizedCommandSearch: string;
  selectedCatalogCommandIds: string[];
  selectedCatalogCommandIdSet: Set<string>;
  selectedCatalogCommands: CommandCatalogEntry[];
  closeCommandPicker: () => void;
  confirmCommandSelection: () => void;
  selectCommandApp: (appId: CommandCatalogAppId, firstCommandId: string) => void;
  setActiveCatalogCommandId: (commandId: string) => void;
  setCommandSearch: (search: string) => void;
  toggleCatalogCommandSelection: (commandId: string) => void;
}) {
  const i18n = useI18n();

  return (
    <div className="agent-studio-editor__object-modal-backdrop" role="presentation">
      <section className="agent-studio-editor__command-modal" role="dialog" aria-modal="true" aria-label={i18n.t("agentStudio.commandPickerTitle")}>
        <header className="agent-studio-editor__command-modal-searchbar">
          <label>
            <Icon icon="search" />
            <input
              autoFocus
              aria-label={i18n.t("agentStudio.searchCommands")}
              onChange={(event) => setCommandSearch(event.currentTarget.value)}
              placeholder={i18n.t("agentStudio.searchCommands")}
              type="text"
              value={commandSearch}
            />
            <button
              className="agent-studio-editor__object-modal-clear"
              disabled={!commandSearch}
              onClick={() => setCommandSearch("")}
              type="button"
            >
              {i18n.t("agentStudio.clear")}
            </button>
          </label>
          <button aria-label={i18n.t("agentStudio.commandSettings")} type="button"><Icon icon="cog" /></button>
          <button aria-label={i18n.t("agentStudio.expand")} type="button"><Icon icon="expand-all" /></button>
          <button aria-label={i18n.t("common.cancel")} onClick={closeCommandPicker} type="button"><Icon icon="cross" /></button>
        </header>
        <div className="agent-studio-editor__command-modal-body">
          <aside className="agent-studio-editor__command-modal-apps">
            <strong>{i18n.t("agentStudio.commandApps")}</strong>
            {COMMAND_CATALOG_APPS.map((app) => {
              const appCommands = COMMAND_CATALOG.filter((command) => command.appId === app.id);
              return (
                <button
                  className={!normalizedCommandSearch && activeCommandAppId === app.id ? "active" : ""}
                  key={app.id}
                  onClick={() => {
                    selectCommandApp(app.id, appCommands[0]?.id ?? "");
                  }}
                  type="button"
                >
                  <span>
                    <Icon icon={app.icon as never} />
                    {i18n.t(app.titleKey)}
                  </span>
                  <small>{i18n.number(appCommands.length)}</small>
                </button>
              );
            })}
          </aside>
          <main className="agent-studio-editor__command-modal-list">
            <strong>
              {normalizedCommandSearch
                ? i18n.t("agentStudio.resultsFor", { query: commandSearch.trim() })
                : i18n.t(COMMAND_CATALOG_APPS.find((app) => app.id === activeCommandAppId)?.titleKey ?? "agentStudio.commandApp.local")}
            </strong>
            {filteredCommandCatalog.map((command) => {
              const isActive = activeCatalogCommand?.id === command.id;
              const isSelected = selectedCatalogCommandIdSet.has(command.id);
              return (
                <div
                  className={[isActive ? "active" : "", isSelected ? "selected" : ""].filter(Boolean).join(" ")}
                  key={command.id}
                >
                  <button
                    className="agent-studio-editor__command-modal-command-main"
                    onClick={() => setActiveCatalogCommandId(command.id)}
                    type="button"
                  >
                    <Icon icon={command.icon as never} />
                    <span>
                      <strong>{i18n.t(command.titleKey)}</strong>
                      <small>{i18n.t(command.descriptionKey)}</small>
                    </span>
                  </button>
                  {isActive ? (
                    <button
                      className="agent-studio-editor__command-modal-select"
                      onClick={() => toggleCatalogCommandSelection(command.id)}
                      type="button"
                    >
                      {isSelected ? i18n.t("agentStudio.unselect") : i18n.t("agentStudio.select")}
                    </button>
                  ) : null}
                </div>
              );
            })}
            {!filteredCommandCatalog.length ? (
              <div className="agent-studio-editor__command-modal-empty">
                <Icon icon="console" size={34} />
                <span>{i18n.t("agentStudio.noCommandsFound")}</span>
              </div>
            ) : null}
          </main>
          <aside className="agent-studio-editor__command-modal-docs">
            <strong>{i18n.t("agentStudio.commandDocumentation")}</strong>
            {activeCatalogCommand ? (
              <div>
                <header>
                  <span>
                    <Icon icon={activeCatalogCommand.icon as never} />
                    <strong>{i18n.t(activeCatalogCommand.titleKey)}</strong>
                  </span>
                  <Button
                    small
                    text={selectedCatalogCommandIdSet.has(activeCatalogCommand.id) ? i18n.t("agentStudio.unselect") : i18n.t("agentStudio.select")}
                    onClick={() => toggleCatalogCommandSelection(activeCatalogCommand.id)}
                  />
                </header>
                <p>{i18n.t(activeCatalogCommand.documentationKey)}</p>
              </div>
            ) : (
              <div className="agent-studio-editor__command-modal-empty">
                <Icon icon="diagram-tree" size={44} />
                <span>{i18n.t("agentStudio.selectCommandDetails")}</span>
              </div>
            )}
          </aside>
          <aside className={["agent-studio-editor__object-modal-selection", selectedCatalogCommandIds.length ? "has-selection" : ""].filter(Boolean).join(" ")}>
            <Icon icon="expand-all" />
            <span>{i18n.t("agentStudio.commandSelectionOverview", { count: i18n.number(selectedCatalogCommandIds.length) })}</span>
          </aside>
        </div>
        <footer className="agent-studio-editor__command-modal-footer">
          <span>{i18n.t("agentStudio.commandShowingCount", { shown: i18n.number(filteredCommandCatalog.length), total: i18n.number(COMMAND_CATALOG.length) })}</span>
          {selectedCatalogCommands.length ? (
            <div>
              {selectedCatalogCommands.slice(0, 3).map((command) => (
                <Tag key={command.id} minimal>{i18n.t(command.titleKey)}</Tag>
              ))}
              {selectedCatalogCommands.length > 3 ? <Tag minimal>+{i18n.number(selectedCatalogCommands.length - 3)}</Tag> : null}
            </div>
          ) : null}
          <Button text={i18n.t("common.cancel")} onClick={closeCommandPicker} />
          <Button
            disabled={!selectedCatalogCommandIds.length}
            intent="primary"
            text={i18n.t("agentStudio.addCommandsCount", { count: i18n.number(selectedCatalogCommandIds.length) })}
            onClick={confirmCommandSelection}
          />
        </footer>
      </section>
    </div>
  );
}
