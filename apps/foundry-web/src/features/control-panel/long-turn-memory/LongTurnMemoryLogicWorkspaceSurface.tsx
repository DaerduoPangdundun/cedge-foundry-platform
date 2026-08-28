import { Button, Icon, InputGroup, Intent } from "@blueprintjs/core";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../../i18n/context";
import { LongTurnMemoryLogicEditorSurface } from "./LongTurnMemoryLogicEditorSurface";
import type { LongTurnMemoryLogicEditorSurfaceProps } from "./LongTurnMemoryLogicEditorTypes";
import { LongTurnMemoryLogicWorkspaceHome } from "./LongTurnMemoryLogicWorkspaceHome";

export type LongTurnMemoryLogicWorkspaceSurfaceProps = LongTurnMemoryLogicEditorSurfaceProps & {
  logicEditorOpen: boolean;
  logicFileSavedAt: string | null;
  logicWorkspaceOpen: boolean;
  setLogicEditorOpen: Dispatch<SetStateAction<boolean>>;
  setLogicFileDialogOpen: Dispatch<SetStateAction<boolean>>;
};

export function LongTurnMemoryLogicWorkspaceSurface({
  logicEditorOpen,
  logicFileSavedAt,
  logicWorkspaceOpen,
  setLogicEditorOpen,
  setLogicFileDialogOpen,
  ...editorProps
}: LongTurnMemoryLogicWorkspaceSurfaceProps) {
  const i18n = useI18n();

  if (!logicWorkspaceOpen) return null;

  return (
    <section className="aip-control-long-turn-logic-workspace">
      <header>
        <div>
          <span className="control-panel-task-card-icon"><Icon icon="flows" /></span>
          <div>
            <h3>{i18n.t("aipControl.longTurnMemory.logicWorkspaceTitle")}</h3>
            <p>{i18n.t("aipControl.longTurnMemory.logicWorkspaceHint")}</p>
          </div>
        </div>
        <div>
          <InputGroup leftIcon="search" placeholder={i18n.t("aipControl.longTurnMemory.searchLogicFunctions")} />
          <Button icon="add" intent={Intent.SUCCESS} onClick={() => setLogicFileDialogOpen(true)}>
            {i18n.t("aipControl.longTurnMemory.newLogic")}
          </Button>
        </div>
      </header>
      {logicEditorOpen ? (
        <LongTurnMemoryLogicEditorSurface {...editorProps} />
      ) : (
        <LongTurnMemoryLogicWorkspaceHome
          logicFileName={editorProps.logicFileName}
          logicFileSavedAt={logicFileSavedAt}
          onCreateLogic={() => setLogicFileDialogOpen(true)}
          onOpenEditor={() => setLogicEditorOpen(true)}
        />
      )}
    </section>
  );
}
