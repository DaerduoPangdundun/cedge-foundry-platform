import { Button, Callout, Icon, InputGroup, Popover } from "@blueprintjs/core";
import type {
  WorkflowLineageCustomColorGroup,
  WorkflowLineagePresentationFrame,
  WorkflowLineageTextNode
} from "#shared/workflow-lineage";
import type {
  CSSProperties,
  DragEvent as ReactDragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode
} from "react";
import { useState } from "react";
import type { I18nApi } from "../../../../i18n";
import { workflowLineageCustomColorPalette } from "../color/useWorkflowLineageCustomColors";

export function WorkflowLineageTextNodeCard({
  draft,
  editing,
  i18n,
  node,
  selected,
  onCancel,
  onContextMenu,
  onDoubleClick,
  onDragOver,
  onDrop,
  onDraftChange,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onResizeCommit,
  onSave
}: {
  draft: string;
  editing: boolean;
  i18n: I18nApi;
  node: WorkflowLineageTextNode;
  selected: boolean;
  onCancel: () => void;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
  onDoubleClick: () => void;
  onDragOver: (event: ReactDragEvent<HTMLElement>) => void;
  onDrop: (event: ReactDragEvent<HTMLElement>) => void;
  onDraftChange: (value: string) => void;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onResizeCommit: (element: HTMLElement) => void;
  onSave: () => void;
}) {
  const style = {
    left: node.x,
    top: node.y,
    width: node.width,
    height: node.height,
    "--workflow-lineage-text-node-color": node.color
  } as CSSProperties;

  return (
    <article
      aria-label={i18n.t("workflowLineage.textNode.ariaLabel")}
      className={`workflow-lineage-text-node${selected ? " selected" : ""}${editing ? " editing" : ""}`}
      data-text-node-id={node.id}
      onContextMenu={onContextMenu}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onDoubleClick();
      }}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onPointerCancel={onPointerUp}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => {
        onPointerUp(event);
        onResizeCommit(event.currentTarget);
      }}
      style={style}
    >
      <header
        aria-label={i18n.t("workflowLineage.textNode.dragHandle")}
        onPointerDown={onPointerDown}
        title={i18n.t("workflowLineage.textNode.dragHandle")}
      >
        <Icon icon="drag-handle-horizontal" />
        <span>{i18n.t("workflowLineage.textNode.label")}</span>
      </header>
      {editing ? (
        <div className="workflow-lineage-text-node-editor">
          <textarea
            aria-label={i18n.t("workflowLineage.textNode.editorLabel")}
            autoFocus
            onChange={(event) => onDraftChange(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                onCancel();
              }
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                event.preventDefault();
                onSave();
              }
            }}
            value={draft}
          />
          <footer>
            <Button minimal onClick={onCancel} small>{i18n.t("common.cancel")}</Button>
            <Button intent="primary" onClick={onSave} small>{i18n.t("common.save")}</Button>
          </footer>
        </div>
      ) : (
        <div className="workflow-lineage-text-node-markdown">
          <WorkflowLineageMarkdown markdown={node.markdown} />
        </div>
      )}
      <span aria-hidden className="workflow-lineage-text-node-resize-handle" />
    </article>
  );
}

export function WorkflowLineageTextNodeContextMenu({
  customColorGroups,
  i18n,
  left,
  nodeId,
  top,
  onAssignColorGroup,
  onClearColor,
  onCreateColorGroup,
  onDelete,
  onEdit
}: {
  customColorGroups: readonly WorkflowLineageCustomColorGroup[];
  i18n: I18nApi;
  left: number;
  nodeId: string;
  top: number;
  onAssignColorGroup: (nodeId: string, groupId: string) => void;
  onClearColor: (nodeId: string) => void;
  onCreateColorGroup: (nodeId: string, color: string) => void;
  onDelete: () => void;
  onEdit: () => void;
}) {
  return (
    <div
      aria-label={i18n.t("workflowLineage.textNode.contextMenu")}
      className="workflow-lineage-text-node-context-menu workflow-lineage-floating-ui"
      role="menu"
      style={{ left, top }}
    >
      <Button alignText="left" icon="edit" minimal onClick={onEdit} small>
        {i18n.t("workflowLineage.textNode.edit")}
      </Button>
      <div className="workflow-lineage-text-node-color-row">
        <span>{i18n.t("workflowLineage.customColor.menu")}</span>
        {customColorGroups.length ? (
          <div className="workflow-lineage-text-node-color-groups">
            {customColorGroups.map((group) => (
              <Button
                alignText="left"
                key={group.id}
                minimal
                onClick={() => onAssignColorGroup(nodeId, group.id)}
                small
              >
                <i aria-hidden style={{ backgroundColor: group.color }} />
                {group.name}
              </Button>
            ))}
          </div>
        ) : null}
        <div className="workflow-lineage-text-node-color-palette">
          {workflowLineageCustomColorPalette.map((color) => (
            <button
              aria-label={i18n.t("workflowLineage.customColor.createWithColor", { color })}
              key={color}
              onClick={() => onCreateColorGroup(nodeId, color)}
              style={{ backgroundColor: color }}
              type="button"
            />
          ))}
        </div>
        <Button alignText="left" icon="eraser" minimal onClick={() => onClearColor(nodeId)} small>
          {i18n.t("workflowLineage.customColor.clear")}
        </Button>
      </div>
      <Button alignText="left" icon="trash" intent="danger" minimal onClick={onDelete} small>
        {i18n.t("common.delete")}
      </Button>
    </div>
  );
}

export type WorkflowLineagePresentationPanelProps = {
  activeFrameId: string | null;
  busy: boolean;
  frameNameDraft: string;
  frames: WorkflowLineagePresentationFrame[];
  graphSaved: boolean;
  i18n: I18nApi;
  presentationMode?: boolean;
  renamingFrameId: string | null;
  onApply: (frame: WorkflowLineagePresentationFrame) => void;
  onCreate: () => void;
  onDelete: (frameId: string) => void;
  onFrameNameDraftChange: (value: string) => void;
  onExit?: () => void;
  onRenameCancel: () => void;
  onRenameSave: () => void;
  onRenameStart: (frame: WorkflowLineagePresentationFrame) => void;
};

export function WorkflowLineagePresentationTool(props: WorkflowLineagePresentationPanelProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {props.presentationMode ? (
        <Button
          aria-label={props.i18n.t("workflowLineage.presentation.exit")}
          className="workflow-lineage-presentation-exit"
          icon="cross"
          onClick={props.onExit}
          small
          title={props.i18n.t("workflowLineage.presentation.exit")}
        />
      ) : null}
      <Button
        active={open}
        aria-label={props.i18n.t("workflowLineage.presentation.title")}
        className="workflow-lineage-presentation-trigger"
        icon="presentation"
        onClick={() => setOpen((current) => !current)}
        small
        title={props.i18n.t("workflowLineage.presentation.title")}
      />
      {open ? <WorkflowLineagePresentationPanel {...props} /> : null}
    </>
  );
}

export function WorkflowLineagePresentationPanel({
  activeFrameId,
  busy,
  frameNameDraft,
  frames,
  graphSaved,
  i18n,
  renamingFrameId,
  onApply,
  onCreate,
  onDelete,
  onFrameNameDraftChange,
  onRenameCancel,
  onRenameSave,
  onRenameStart
}: WorkflowLineagePresentationPanelProps) {
  const [filterQuery, setFilterQuery] = useState("");
  const activeFrameIndex = Math.max(0, frames.findIndex((frame) => frame.id === activeFrameId));
  const activeFrame = frames[activeFrameIndex] ?? null;
  const filteredFrames = frames.filter((frame) =>
    frame.name.toLocaleLowerCase(i18n.locale).includes(filterQuery.trim().toLocaleLowerCase(i18n.locale))
  );

  return (
    <div className="workflow-lineage-presentation-panel" aria-label={i18n.t("workflowLineage.presentation.title")}>
      <header><strong>{i18n.t("workflowLineage.presentation.title")}</strong></header>
      {!graphSaved ? (
        <Callout icon="floppy-disk" intent="warning">
          {i18n.t("workflowLineage.presentation.saveGraphFirst")}
        </Callout>
      ) : null}
      {activeFrame ? (
        <div className="workflow-lineage-presentation-frame-controls">
          <Button
            aria-label={i18n.t("workflowLineage.presentation.renameFrame", { name: activeFrame.name })}
            icon={renamingFrameId === activeFrame.id ? "tick" : "edit"}
            onClick={() => renamingFrameId === activeFrame.id ? onRenameSave() : onRenameStart(activeFrame)}
          />
          {renamingFrameId === activeFrame.id ? (
            <InputGroup
              aria-label={i18n.t("workflowLineage.presentation.frameName")}
              autoFocus
              onChange={(event) => onFrameNameDraftChange(event.currentTarget.value)}
              onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
                if (event.key === "Enter") onRenameSave();
                if (event.key === "Escape") onRenameCancel();
              }}
              value={frameNameDraft}
            />
          ) : (
            <Popover
              placement="top-start"
              content={
                <div className="workflow-lineage-presentation-frame-menu">
                  <InputGroup
                    autoFocus
                    leftIcon="search"
                    onChange={(event) => setFilterQuery(event.currentTarget.value)}
                    placeholder={i18n.t("workflowLineage.presentation.filterFrames")}
                    value={filterQuery}
                  />
                  <div role="menu">
                    {filteredFrames.map((frame) => (
                      <div className="workflow-lineage-presentation-frame-option" key={frame.id}>
                        <button
                          aria-current={frame.id === activeFrame.id ? "true" : undefined}
                          onClick={() => onApply(frame)}
                          role="menuitem"
                          type="button"
                        >
                          {frame.id === activeFrame.id ? <Icon icon="tick" /> : <span />}
                          <span>{frame.name}</span>
                        </button>
                        <Button
                          aria-label={i18n.t("workflowLineage.presentation.deleteFrame", { name: frame.name })}
                          className="workflow-lineage-presentation-frame-delete"
                          icon="trash"
                          intent="danger"
                          minimal
                          onClick={() => onDelete(frame.id)}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              }
            >
              <Button
                className="workflow-lineage-presentation-frame-select"
                rightIcon="caret-down"
                text={activeFrame.name}
              />
            </Popover>
          )}
          <Button
            aria-label={i18n.t("workflowLineage.presentation.previous")}
            disabled={activeFrameIndex <= 0}
            icon="arrow-left"
            onClick={() => {
              const previousFrame = frames[activeFrameIndex - 1];
              if (previousFrame) onApply(previousFrame);
            }}
          />
          <Button
            aria-label={i18n.t("workflowLineage.presentation.next")}
            disabled={activeFrameIndex >= frames.length - 1}
            icon="arrow-right"
            onClick={() => {
              const nextFrame = frames[activeFrameIndex + 1];
              if (nextFrame) onApply(nextFrame);
            }}
          />
        </div>
      ) : null}
      <Button
        disabled={!graphSaved || busy}
        fill
        icon="floppy-disk"
        intent="primary"
        onClick={onCreate}
      >
        {i18n.t("workflowLineage.presentation.saveNewFrame")}
      </Button>
      {frames.length ? <small>{i18n.t("workflowLineage.presentation.navigationHint")}</small> : null}
    </div>
  );
}

function WorkflowLineageMarkdown({ markdown }: { markdown: string }) {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (!line.trim()) {
      index += 1;
      continue;
    }
    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index]?.trim().startsWith("```")) {
        codeLines.push(lines[index] ?? "");
        index += 1;
      }
      index += 1;
      blocks.push(<pre key={`code-${index}`}><code>{codeLines.join("\n")}</code></pre>);
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      const content = renderInlineMarkdown(heading[2] ?? "", `heading-${index}`);
      blocks.push(heading[1]?.length === 1
        ? <h1 key={`heading-${index}`}>{content}</h1>
        : heading[1]?.length === 2
          ? <h2 key={`heading-${index}`}>{content}</h2>
          : <h3 key={`heading-${index}`}>{content}</h3>);
      index += 1;
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      const items: ReactNode[] = [];
      while (index < lines.length && /^[-*]\s+/.test(lines[index] ?? "")) {
        items.push(<li key={`item-${index}`}>{renderInlineMarkdown((lines[index] ?? "").replace(/^[-*]\s+/, ""), `item-${index}`)}</li>);
        index += 1;
      }
      blocks.push(<ul key={`list-${index}`}>{items}</ul>);
      continue;
    }
    if (/^>\s?/.test(line)) {
      blocks.push(<blockquote key={`quote-${index}`}>{renderInlineMarkdown(line.replace(/^>\s?/, ""), `quote-${index}`)}</blockquote>);
      index += 1;
      continue;
    }
    blocks.push(<p key={`paragraph-${index}`}>{renderInlineMarkdown(line, `paragraph-${index}`)}</p>);
    index += 1;
  }
  return <>{blocks.length ? blocks : <p />}</>;
}

function renderInlineMarkdown(value: string, keyPrefix: string): ReactNode[] {
  const tokens = value.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g).filter(Boolean);
  return tokens.map((token, index) => {
    if (token.startsWith("`") && token.endsWith("`")) return <code key={`${keyPrefix}-${index}`}>{token.slice(1, -1)}</code>;
    if (token.startsWith("**") && token.endsWith("**")) return <strong key={`${keyPrefix}-${index}`}>{token.slice(2, -2)}</strong>;
    if (token.startsWith("*") && token.endsWith("*")) return <em key={`${keyPrefix}-${index}`}>{token.slice(1, -1)}</em>;
    return token;
  });
}
