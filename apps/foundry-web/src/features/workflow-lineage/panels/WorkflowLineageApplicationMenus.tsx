import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  HTMLTable,
  Menu,
  MenuItem,
  Popover
} from "@blueprintjs/core";
import { useMemo, useState } from "react";
import type { I18nApi, MessageKey } from "../../../i18n";

type HotkeyRow = {
  action: MessageKey;
  mac: string[];
  windows: string[];
};

type HotkeyGroup = {
  label: MessageKey;
  rows: HotkeyRow[];
};

export type WorkflowLineageApplicationMenusProps = {
  graphReadOnly?: boolean;
  graphSaving: boolean;
  i18n: I18nApi;
  savedGraphAvailable: boolean;
  shareCopied: boolean;
  onCopySavedGraphLink: () => void;
  onExportGraphSvg: () => void;
  onOpenSavedGraph: () => void;
  onSaveLayoutSnapshot: () => void;
};

export function WorkflowLineageApplicationMenus({
  graphReadOnly = false,
  graphSaving,
  i18n,
  savedGraphAvailable,
  shareCopied,
  onCopySavedGraphLink,
  onExportGraphSvg,
  onOpenSavedGraph,
  onSaveLayoutSnapshot
}: WorkflowLineageApplicationMenusProps) {
  const [hotkeysOpen, setHotkeysOpen] = useState(false);
  const hotkeyGroups = useMemo(() => workflowLineageHotkeyGroups(), []);

  return (
    <>
      <Popover
        placement="bottom-start"
        content={(
          <Menu>
            <MenuItem
              disabled={graphReadOnly || graphSaving}
              icon="floppy-disk"
              onClick={onSaveLayoutSnapshot}
              text={i18n.t("workflowLineage.graphActions.save")}
            />
            <MenuItem
              disabled={!savedGraphAvailable}
              icon="folder-open"
              onClick={onOpenSavedGraph}
              text={i18n.t("workflowLineage.graphActions.open")}
            />
            <MenuItem
              disabled={!savedGraphAvailable}
              icon={shareCopied ? "tick" : "link"}
              onClick={onCopySavedGraphLink}
              text={i18n.t(shareCopied
                ? "workflowLineage.graphActions.linkCopied"
                : "workflowLineage.graphActions.copyLink")}
            />
            <MenuItem
              icon="export"
              onClick={onExportGraphSvg}
              text={i18n.t("workflowLineage.graphActions.exportSvg")}
            />
          </Menu>
        )}
      >
        <Button
          className="workflow-lineage-application-menu-trigger"
          minimal
          rightIcon="caret-down"
          small
          text={i18n.t("workflowLineage.menu.file")}
        />
      </Popover>

      <Popover
        placement="bottom-start"
        content={(
          <Menu>
            <MenuItem
              icon="key-command"
              onClick={() => setHotkeysOpen(true)}
              text={i18n.t("workflowLineage.menu.viewHotkeys")}
            />
          </Menu>
        )}
      >
        <Button
          className="workflow-lineage-application-menu-trigger"
          minimal
          rightIcon="caret-down"
          small
          text={i18n.t("workflowLineage.menu.help")}
        />
      </Popover>

      <Dialog
        className="workflow-lineage-hotkeys-dialog"
        icon="key-command"
        isOpen={hotkeysOpen}
        onClose={() => setHotkeysOpen(false)}
        title={i18n.t("workflowLineage.hotkeys.title")}
      >
        <DialogBody>
          <p>{i18n.t("workflowLineage.hotkeys.subtitle")}</p>
          {hotkeyGroups.map((group) => (
            <section key={group.label}>
              <h3>{i18n.t(group.label)}</h3>
              <HTMLTable bordered compact striped>
                <thead>
                  <tr>
                    <th>{i18n.t("workflowLineage.hotkeys.action")}</th>
                    <th>{i18n.t("workflowLineage.hotkeys.mac")}</th>
                    <th>{i18n.t("workflowLineage.hotkeys.windows")}</th>
                  </tr>
                </thead>
                <tbody>
                  {group.rows.map((row) => (
                    <tr key={`${group.label}-${row.action}`}>
                      <td>{i18n.t(row.action)}</td>
                      <td><HotkeySequence keys={row.mac} /></td>
                      <td><HotkeySequence keys={row.windows} /></td>
                    </tr>
                  ))}
                </tbody>
              </HTMLTable>
            </section>
          ))}
        </DialogBody>
        <DialogFooter
          actions={(
            <Button intent="primary" onClick={() => setHotkeysOpen(false)}>
              {i18n.t("common.close")}
            </Button>
          )}
        />
      </Dialog>
    </>
  );
}

function HotkeySequence({ keys }: { keys: string[] }) {
  return (
    <span className="workflow-lineage-hotkey-sequence">
      {keys.map((key) => <kbd key={key}>{key}</kbd>)}
    </span>
  );
}

function workflowLineageHotkeyGroups(): HotkeyGroup[] {
  return [
    {
      label: "workflowLineage.hotkeys.global",
      rows: [
        { action: "workflowLineage.graphActions.undo", mac: ["Cmd", "Z"], windows: ["Ctrl", "Z"] },
        { action: "workflowLineage.graphActions.redo", mac: ["Cmd", "Y"], windows: ["Ctrl", "Y"] },
        { action: "workflowLineage.graphActions.save", mac: ["Cmd", "S"], windows: ["Ctrl", "S"] }
      ]
    },
    {
      label: "workflowLineage.hotkeys.graph",
      rows: [
        { action: "workflowLineage.zoomToFit", mac: ["Home"], windows: ["Home"] },
        { action: "workflowLineage.hotkeys.workshopPreview", mac: ["I"], windows: ["I"] },
        { action: "workflowLineage.hotkeys.clearSelection", mac: ["Esc"], windows: ["Esc"] },
        { action: "workflowLineage.multiSelection.copyNames", mac: ["Cmd", "C"], windows: ["Ctrl", "C"] },
        { action: "workflowLineage.graphActions.removeFromGraph", mac: ["Delete"], windows: ["Del"] },
        { action: "workflowLineage.hotkeys.selectAll", mac: ["Cmd", "A"], windows: ["Ctrl", "A"] },
        { action: "workflowLineage.hotkeys.invertSelection", mac: ["Cmd", "I"], windows: ["Ctrl", "I"] },
        { action: "workflowLineage.hotkeys.directionalSelection", mac: ["←", "→"], windows: ["←", "→"] },
        { action: "workflowLineage.hotkeys.recursiveSelection", mac: ["Shift", "←", "→"], windows: ["Shift", "←", "→"] }
      ]
    },
    {
      label: "workflowLineage.hotkeys.layout",
      rows: [
        { action: "workflowLineage.hotkeys.layoutSelection", mac: ["L"], windows: ["L"] },
        { action: "workflowLineage.layoutMode.hierarchy", mac: ["Shift", "L"], windows: ["Shift", "L"] },
        { action: "workflowLineage.layoutMode.clusteredHierarchy", mac: ["Alt", "L"], windows: ["Alt", "L"] },
        { action: "workflowLineage.layoutMode.grid", mac: ["G"], windows: ["G"] },
        { action: "workflowLineage.layoutMode.vertical", mac: ["V"], windows: ["V"] },
        { action: "workflowLineage.layoutMode.horizontal", mac: ["H"], windows: ["H"] }
      ]
    },
    {
      label: "workflowLineage.presentation.title",
      rows: [
        { action: "workflowLineage.presentation.previous", mac: [","], windows: [","] },
        { action: "workflowLineage.presentation.next", mac: ["."], windows: ["."] }
      ]
    }
  ];
}
