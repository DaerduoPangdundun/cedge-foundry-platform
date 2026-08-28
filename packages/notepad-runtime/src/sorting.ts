import { Fragment, type Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorState, Transaction } from "@tiptap/pm/state";

export type NotepadSortDirection = "ascending" | "descending";

interface NotepadSortScope {
  from: number;
  to: number;
  nodes: readonly ProseMirrorNode[];
}

const notepadSortCollator = new Intl.Collator(["zh-CN", "en"], {
  numeric: true,
  sensitivity: "base",
  usage: "sort"
});

function selectedChildIndexes(
  parent: ProseMirrorNode,
  parentContentStart: number,
  selectionFrom: number,
  selectionTo: number
): number[] {
  const indexes: number[] = [];
  let offset = 0;
  parent.forEach((node, _offset, index) => {
    const contentFrom = parentContentStart + offset + 1;
    const contentTo = parentContentStart + offset + node.nodeSize - 1;
    if (selectionFrom <= contentTo && selectionTo >= contentFrom) indexes.push(index);
    offset += node.nodeSize;
  });
  return indexes;
}

function scopeForConsecutiveChildren(
  parent: ProseMirrorNode,
  parentContentStart: number,
  indexes: readonly number[],
  allowedType: (node: ProseMirrorNode) => boolean
): NotepadSortScope | null {
  if (indexes.length < 2) return null;
  const firstIndex = indexes[0];
  const lastIndex = indexes[indexes.length - 1];
  if (firstIndex === undefined || lastIndex === undefined) return null;
  if (lastIndex - firstIndex + 1 !== indexes.length) return null;

  const nodes: ProseMirrorNode[] = [];
  let offset = 0;
  let from = -1;
  let to = -1;
  parent.forEach((node, _childOffset, index) => {
    if (index === firstIndex) from = parentContentStart + offset;
    if (index >= firstIndex && index <= lastIndex) nodes.push(node);
    offset += node.nodeSize;
    if (index === lastIndex) to = parentContentStart + offset;
  });
  if (from < 0 || to < 0 || nodes.some((node) => !allowedType(node))) return null;
  return { from, to, nodes };
}

function notepadSortScope(state: EditorState): NotepadSortScope | null {
  const { from, to, empty } = state.selection;
  if (empty) return null;

  const topLevelIndexes = selectedChildIndexes(state.doc, 0, from, to);
  const paragraphScope = scopeForConsecutiveChildren(
    state.doc,
    0,
    topLevelIndexes,
    (node) => node.type.name === "paragraph"
  );
  if (paragraphScope) return paragraphScope;

  if (topLevelIndexes.length !== 1) return null;
  const listIndex = topLevelIndexes[0];
  if (listIndex === undefined) return null;
  const list = state.doc.child(listIndex);
  if (list.type.name !== "bulletList" && list.type.name !== "orderedList") return null;

  let listStart = 0;
  for (let index = 0; index < listIndex; index += 1) listStart += state.doc.child(index).nodeSize;
  const itemIndexes = selectedChildIndexes(list, listStart + 1, from, to);
  return scopeForConsecutiveChildren(
    list,
    listStart + 1,
    itemIndexes,
    (node) => node.type.name === "listItem"
  );
}

export function notepadSelectionIsSortable(state: EditorState): boolean {
  return notepadSortScope(state) !== null;
}

export function notepadSortSelectionTransaction(
  state: EditorState,
  direction: NotepadSortDirection
): Transaction | null {
  const scope = notepadSortScope(state);
  if (!scope) return null;

  const sorted = scope.nodes
    .map((node, originalIndex) => ({ node, originalIndex }))
    .sort((left, right) => {
      const comparison = notepadSortCollator.compare(
        left.node.textContent.trim(),
        right.node.textContent.trim()
      );
      const directed = direction === "ascending" ? comparison : -comparison;
      return directed || left.originalIndex - right.originalIndex;
    })
    .map(({ node }) => node);

  const changed = sorted.some((node, index) => node !== scope.nodes[index]);
  if (!changed) return null;
  return state.tr
    .replaceWith(scope.from, scope.to, Fragment.fromArray(sorted))
    .setMeta("notepadSort", { direction })
    .scrollIntoView();
}
