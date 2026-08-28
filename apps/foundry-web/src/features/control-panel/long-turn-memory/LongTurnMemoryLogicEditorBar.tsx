import { Button, Icon, Intent, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../i18n/context";
import type { LongTurnMemoryLogicEditorSurfaceProps } from "./LongTurnMemoryLogicEditorTypes";

type LongTurnMemoryLogicEditorBarProps = Pick<
  LongTurnMemoryLogicEditorSurfaceProps,
  | "logicFileName"
  | "logicPreviewIssueCount"
  | "publishLogicFunction"
  | "setLogicSideTool"
>;

export function LongTurnMemoryLogicEditorBar({
  logicFileName,
  logicPreviewIssueCount,
  publishLogicFunction,
  setLogicSideTool
}: LongTurnMemoryLogicEditorBarProps) {
  const i18n = useI18n();

  return (
    <>
      <header className="aip-control-long-turn-logic-editor-bar">
        <div>
          <span><Icon icon="folder-close" />[Gena] AIP Agents</span>
          <Icon icon="chevron-right" />
          <strong>{logicFileName || i18n.t("aipControl.longTurnMemory.defaultLogicFileName")}</strong>
          <Button icon="star-empty" minimal small aria-label={i18n.t("aipControl.longTurnMemory.favoriteLogic")} />
        </div>
        <div>
          <Button icon="git-branch" rightIcon="caret-down" small>{i18n.t("common.mainBranch")}</Button>
          <Button icon="undo" minimal small aria-label={i18n.t("aipControl.longTurnMemory.undo")} />
          <Button icon="redo" minimal small aria-label={i18n.t("aipControl.longTurnMemory.redo")} />
          <Tag intent={Intent.SUCCESS} round />
          <Button
            icon="floppy-disk"
            rightIcon="caret-down"
            small
            aria-label={i18n.t("aipControl.longTurnMemory.saveLogic")}
            onClick={() => setLogicSideTool("config")}
          />
          <Button
            icon="build"
            intent={Intent.PRIMARY}
            small
            onClick={publishLogicFunction}
          >
            {i18n.t("aipControl.longTurnMemory.publish")}
          </Button>
          <Tag intent={Intent.DANGER} icon="cross">{logicPreviewIssueCount}</Tag>
          <Button icon="people" minimal small>{i18n.t("aipControl.longTurnMemory.share")}</Button>
          <Button icon="menu" minimal small aria-label={i18n.t("aipControl.longTurnMemory.moreLogicActions")} />
        </div>
      </header>
      <div className="aip-control-long-turn-logic-editor-tabs">
        <Button className="is-active" minimal><Icon icon="flows" />{i18n.t("aipControl.longTurnMemory.editorTabBlock")}</Button>
        <Button minimal><Icon icon="graph" />{i18n.t("aipControl.longTurnMemory.editorTabGraph")}</Button>
      </div>
    </>
  );
}
