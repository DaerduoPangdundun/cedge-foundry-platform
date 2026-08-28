import {
  Alert,
  Button,
  HTMLSelect,
  Icon,
  InputGroup,
  Tag
} from "@blueprintjs/core";
import { useMemo, useState, type DragEvent } from "react";
import type { I18nApi } from "../../../i18n";
import type { PipelineNode, PipelineNodeFolder } from "../core/pipelineTypes";
import {
  pipelineFolderDescendantIds,
  pipelineFolderNodeIds,
  pipelineNodeFoldersWithCreatedFolder,
  pipelineNodeFoldersWithFolderVisibility,
  pipelineNodeFoldersWithMovedFolder,
  pipelineNodeFoldersWithMovedNode,
  pipelineNodeFoldersWithRenamedFolder,
  pipelineNodeFoldersWithoutFolderTree
} from "../graph/pipelineNodeFolderModel";
import "./PipelineFileTreePanel.css";

function nextFolderId(): string {
  return `pipeline-folder:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`;
}

export function PipelineFileTreePanel({
  folders,
  i18n,
  nodes,
  onBack,
  onCanDeleteNode,
  onCenterNode,
  onDeleteNodes,
  onFoldersChange
}: {
  folders: PipelineNodeFolder[];
  i18n: I18nApi;
  nodes: PipelineNode[];
  onBack: () => void;
  onCanDeleteNode: (node: PipelineNode) => boolean;
  onCenterNode: (node: PipelineNode) => void;
  onDeleteNodes: (nodeIds: string[]) => boolean;
  onFoldersChange: (folders: PipelineNodeFolder[]) => void;
}) {
  const [creatingParentId, setCreatingParentId] = useState<string | null | undefined>(undefined);
  const [newFolderName, setNewFolderName] = useState("");
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState("");
  const [folderPendingDelete, setFolderPendingDelete] = useState<PipelineNodeFolder | null>(null);
  const [expandedFolderIds, setExpandedFolderIds] = useState(() => new Set(folders.map((folder) => folder.id)));
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const assignedNodeIds = new Set(folders.flatMap((folder) => folder.nodeIds));
  const unassignedNodes = nodes.filter((node) => !assignedNodeIds.has(node.id));

  function beginCreate(parentId: string | null) {
    setCreatingParentId(parentId);
    setNewFolderName("");
  }

  function createFolder() {
    const name = newFolderName.trim();
    if (!name || creatingParentId === undefined) return;
    const id = nextFolderId();
    onFoldersChange(pipelineNodeFoldersWithCreatedFolder(folders, {
      id,
      name,
      ...(creatingParentId ? { parentId: creatingParentId } : {})
    }));
    setExpandedFolderIds((current) => new Set([...current, id, ...(creatingParentId ? [creatingParentId] : [])]));
    setCreatingParentId(undefined);
    setNewFolderName("");
  }

  function moveDraggedItem(event: DragEvent<HTMLElement>, folderId: string | null) {
    event.preventDefault();
    event.stopPropagation();
    const nodeId = event.dataTransfer.getData("application/x-pipeline-node-id");
    if (nodeId && nodeById.has(nodeId)) {
      onFoldersChange(pipelineNodeFoldersWithMovedNode(folders, nodeId, folderId));
      return;
    }
    const draggedFolderId = event.dataTransfer.getData("application/x-pipeline-folder-id");
    if (draggedFolderId && draggedFolderId !== folderId) {
      onFoldersChange(pipelineNodeFoldersWithMovedFolder(folders, draggedFolderId, folderId));
    }
  }

  function renderNode(node: PipelineNode, depth: number) {
    const folderId = folders.find((folder) => folder.nodeIds.includes(node.id))?.id ?? "";
    return (
      <div
        className="pipeline-file-tree-node"
        draggable
        key={node.id}
        style={{ paddingLeft: `${18 + depth * 16}px` }}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("application/x-pipeline-node-id", node.id);
        }}
      >
        <Icon icon="diagram-tree" />
        <span title={node.label}>{node.label}</span>
        <HTMLSelect
          aria-label={i18n.t("pipeline.fileTree.moveNode", { node: node.label })}
          minimal
          value={folderId}
          onChange={(event) => onFoldersChange(
            pipelineNodeFoldersWithMovedNode(folders, node.id, event.currentTarget.value || null)
          )}
        >
          <option value="">{i18n.t("pipeline.fileTree.root")}</option>
          {folders.map((folder) => (
            <option key={folder.id} value={folder.id}>{folder.name}</option>
          ))}
        </HTMLSelect>
        <Button
          aria-label={i18n.t("pipeline.fileTree.centerNode", { node: node.label })}
          icon="locate"
          minimal
          onClick={() => onCenterNode(node)}
          small
        />
      </div>
    );
  }

  function renderFolder(folder: PipelineNodeFolder, depth: number) {
    const childFolders = folders.filter((candidate) => candidate.parentId === folder.id);
    const folderNodes = folder.nodeIds.flatMap((nodeId) => {
      const node = nodeById.get(nodeId);
      return node ? [node] : [];
    });
    const expanded = expandedFolderIds.has(folder.id);
    const descendantIds = new Set(pipelineFolderDescendantIds(folders, folder.id));
    const recursiveNodeIds = pipelineFolderNodeIds(folders, folder.id);
    const canDelete = recursiveNodeIds.every((nodeId) => {
      const node = nodeById.get(nodeId);
      return Boolean(node && onCanDeleteNode(node));
    });
    return (
      <div className="pipeline-file-tree-folder" key={folder.id}>
        <div
          className="pipeline-file-tree-folder-row"
          draggable
          style={{ paddingLeft: `${depth * 16}px` }}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("application/x-pipeline-folder-id", folder.id);
          }}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => moveDraggedItem(event, folder.id)}
        >
          <Button
            aria-label={expanded ? i18n.t("pipeline.fileTree.collapse") : i18n.t("pipeline.fileTree.expand")}
            icon={expanded ? "chevron-down" : "chevron-right"}
            minimal
            onClick={() => setExpandedFolderIds((current) => {
              const next = new Set(current);
              if (next.has(folder.id)) next.delete(folder.id);
              else next.add(folder.id);
              return next;
            })}
            small
          />
          <Icon icon={expanded ? "folder-open" : "folder-close"} />
          {renamingFolderId === folder.id ? (
            <InputGroup
              autoFocus
              value={renamingValue}
              onChange={(event) => setRenamingValue(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && renamingValue.trim()) {
                  onFoldersChange(pipelineNodeFoldersWithRenamedFolder(folders, folder.id, renamingValue));
                  setRenamingFolderId(null);
                }
                if (event.key === "Escape") setRenamingFolderId(null);
              }}
            />
          ) : (
            <strong title={folder.name}>{folder.name}</strong>
          )}
          <Tag minimal>{pipelineFolderNodeIds(folders, folder.id).length}</Tag>
          <Button
            aria-label={folder.hidden ? i18n.t("pipeline.fileTree.showFolder") : i18n.t("pipeline.fileTree.hideFolder")}
            icon={folder.hidden ? "eye-off" : "eye-open"}
            minimal
            onClick={() => onFoldersChange(
              pipelineNodeFoldersWithFolderVisibility(folders, folder.id, !folder.hidden)
            )}
            small
          />
          <Button
            aria-label={i18n.t("pipeline.fileTree.centerFolder")}
            disabled={!pipelineFolderNodeIds(folders, folder.id).length}
            icon="locate"
            minimal
            onClick={() => {
              const firstNode = pipelineFolderNodeIds(folders, folder.id)
                .map((nodeId) => nodeById.get(nodeId))
                .find(Boolean);
              if (firstNode) onCenterNode(firstNode);
            }}
            small
          />
          <Button
            aria-label={i18n.t("pipeline.fileTree.createSubfolder")}
            icon="add"
            minimal
            onClick={() => beginCreate(folder.id)}
            small
          />
          <Button
            aria-label={i18n.t("pipeline.fileTree.rename")}
            icon="edit"
            minimal
            onClick={() => {
              setRenamingFolderId(folder.id);
              setRenamingValue(folder.name);
            }}
            small
          />
          <Button
            aria-label={i18n.t("common.delete")}
            disabled={!canDelete}
            icon="trash"
            minimal
            title={canDelete ? i18n.t("pipeline.fileTree.deleteFolderAndNodes") : i18n.t("pipeline.fileTree.deleteUnavailable")}
            onClick={() => setFolderPendingDelete(folder)}
            small
          />
        </div>
        {expanded ? (
          <div>
            {folderNodes.map((node) => renderNode(node, depth + 1))}
            {childFolders.map((child) => renderFolder(child, depth + 1))}
          </div>
        ) : null}
        {creatingParentId === folder.id ? renderCreateFolder(depth + 1) : null}
        <HTMLSelect
          aria-label={i18n.t("pipeline.fileTree.moveFolder", { folder: folder.name })}
          className="pipeline-file-tree-parent-select"
          minimal
          value={folder.parentId ?? ""}
          onChange={(event) => onFoldersChange(
            pipelineNodeFoldersWithMovedFolder(folders, folder.id, event.currentTarget.value || null)
          )}
        >
          <option value="">{i18n.t("pipeline.fileTree.root")}</option>
          {folders
            .filter((candidate) => candidate.id !== folder.id && !descendantIds.has(candidate.id))
            .map((candidate) => (
              <option key={candidate.id} value={candidate.id}>{candidate.name}</option>
            ))}
        </HTMLSelect>
      </div>
    );
  }

  function renderCreateFolder(depth = 0) {
    return (
      <div className="pipeline-file-tree-create" style={{ paddingLeft: `${depth * 16}px` }}>
        <InputGroup
          autoFocus
          placeholder={i18n.t("pipeline.fileTree.folderName")}
          value={newFolderName}
          onChange={(event) => setNewFolderName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") createFolder();
            if (event.key === "Escape") setCreatingParentId(undefined);
          }}
        />
        <Button intent="primary" disabled={!newFolderName.trim()} onClick={createFolder} small>
          {i18n.t("pipeline.fileTree.create")}
        </Button>
        <Button onClick={() => setCreatingParentId(undefined)} small>
          {i18n.t("common.cancel")}
        </Button>
      </div>
    );
  }

  return (
    <>
      <aside className="pipeline-outputs-panel pipeline-file-tree-panel">
        <header>
          <Button icon="arrow-left" minimal onClick={onBack} small />
          <Icon icon="folder-open" />
          <strong>{i18n.t("pipeline.fileTree.title")}</strong>
          <Button icon="folder-close" intent="primary" onClick={() => beginCreate(null)} small>
            {i18n.t("pipeline.fileTree.newFolder")}
          </Button>
        </header>
        <div className="pipeline-file-tree-body">
          <p>{i18n.t("pipeline.fileTree.description")}</p>
          {creatingParentId === null ? renderCreateFolder() : null}
          <div
            className="pipeline-file-tree-root"
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => moveDraggedItem(event, null)}
          >
            <div className="pipeline-file-tree-root-heading">
              <Icon icon="diagram-tree" />
              <strong>{i18n.t("pipeline.fileTree.root")}</strong>
              <Tag minimal>{unassignedNodes.length}</Tag>
            </div>
            {unassignedNodes.map((node) => renderNode(node, 0))}
          </div>
          {folders.filter((folder) => !folder.parentId).map((folder) => renderFolder(folder, 0))}
        </div>
      </aside>
      <Alert
        cancelButtonText={i18n.t("common.cancel")}
        confirmButtonText={i18n.t("pipeline.fileTree.confirmDelete")}
        icon="trash"
        intent="danger"
        isOpen={Boolean(folderPendingDelete)}
        onCancel={() => setFolderPendingDelete(null)}
        onConfirm={() => {
          if (!folderPendingDelete) return;
          const nodeIds = pipelineFolderNodeIds(folders, folderPendingDelete.id);
          if (nodeIds.length && !onDeleteNodes(nodeIds)) return;
          onFoldersChange(pipelineNodeFoldersWithoutFolderTree(folders, folderPendingDelete.id));
          setFolderPendingDelete(null);
        }}
      >
        <p>{i18n.t("pipeline.fileTree.deleteConfirmation", {
          folder: folderPendingDelete?.name ?? "",
          count: folderPendingDelete ? pipelineFolderNodeIds(folders, folderPendingDelete.id).length : 0
        })}</p>
      </Alert>
    </>
  );
}
