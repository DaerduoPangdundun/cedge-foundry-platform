import { Icon, Tag } from "@blueprintjs/core";
import { useI18n } from "../../../../i18n/context";
import type { FoundryCodeFile } from "../../../../shared/types";
import type { OpenFileBuffer } from "../../domain/codeTypes";
import { codeNodeIcon, fileName, languageForPath } from "../../domain/codeUtils";

export function EditorTabs({
  activeFile,
  editorDirty,
  fileBuffers,
  openTabs,
  onClose,
  onOpen
}: {
  activeFile: FoundryCodeFile | null;
  editorDirty: boolean;
  fileBuffers: Record<string, OpenFileBuffer>;
  openTabs: string[];
  onClose: (path: string) => void;
  onOpen: (path: string) => void;
}) {
  const i18n = useI18n();
  return (
    <div className="code-open-tabs">
      <button className="code-home-tab" type="button"><Icon icon="home" /></button>
      {openTabs.map((path) => {
        const tabBuffer = fileBuffers[path];
        const tabDirty = tabBuffer ? tabBuffer.content !== tabBuffer.originalContent : activeFile?.path === path && editorDirty;
        return (
          <div className={activeFile?.path === path ? "code-editor-tab active" : "code-editor-tab"} key={path} role="tab">
            <button className="code-editor-tab-main" onClick={() => onOpen(path)} type="button">
              <Icon icon={codeNodeIcon({ kind: "file", language: languageForPath(path) }) as never} />
              <span>{fileName(path)}</span>
              {tabDirty ? <Tag minimal intent="warning">{i18n.t("code.modified")}</Tag> : null}
            </button>
            <button
              aria-label={i18n.t("code.editor.closeFile", { name: fileName(path) })}
              className="code-editor-tab-close"
              onClick={() => onClose(path)}
              type="button"
            >
              <Icon icon="cross" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
