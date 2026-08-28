import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { NOTEPAD_DOCUMENT_SCHEMA_MANIFEST } from "#shared/notepad";

const NOTEPAD_STABLE_NODE_ID_TYPES = Object.entries(NOTEPAD_DOCUMENT_SCHEMA_MANIFEST.nodes)
  .filter(([, attributes]) => (attributes as readonly string[]).includes("nodeId"))
  .map(([name]) => name);

/**
 * Platform-owned stable node identity.
 *
 * The editor dependency's generic UniqueID extension does not cover every
 * nested insertion transaction (notably newly inserted tables). This plugin
 * enforces the platform invariant across the complete changed document and
 * repairs both missing and duplicated ids before the local transaction settles.
 */
export const NotepadStableNodeId = Extension.create({
  name: "notepadStableNodeId",

  addGlobalAttributes() {
    return [{
      types: [...NOTEPAD_STABLE_NODE_ID_TYPES],
      attributes: {
        nodeId: {
          default: null,
          parseHTML: (element) => element.getAttribute("data-node-id"),
          renderHTML: (attributes) => attributes.nodeId
            ? { "data-node-id": String(attributes.nodeId) }
            : {}
        }
      }
    }];
  },

  addProseMirrorPlugins() {
    return [createNotepadStableNodeIdPlugin()];
  }
});

export function createNotepadStableNodeIdPlugin(): Plugin {
  const nodeTypes = new Set<string>(NOTEPAD_STABLE_NODE_ID_TYPES);
  return new Plugin({
      key: new PluginKey("notepadStableNodeId"),
      appendTransaction: (transactions, _oldState, newState) => {
        if (!transactions.some((transaction) => transaction.docChanged)) return null;
        if (transactions.some((transaction) => transaction.getMeta("y-sync$"))) return null;

        const transaction = newState.tr;
        const seen = new Set<string>();
        const seenSectionIds = new Set<string>();
        newState.doc.descendants((node, position) => {
          if (!nodeTypes.has(node.type.name)) return;
          const attributes = { ...node.attrs };
          const current = typeof node.attrs.nodeId === "string" ? node.attrs.nodeId.trim() : "";
          let changed = false;
          if (current && !seen.has(current)) {
            seen.add(current);
          } else {
            attributes.nodeId = createStableNodeId(seen);
            seen.add(String(attributes.nodeId));
            changed = true;
          }
          if (node.type.name === "sectionBreak") {
            const currentSectionId = typeof attributes.sectionId === "string" ? attributes.sectionId.trim() : "";
            if (currentSectionId && !seenSectionIds.has(currentSectionId)) {
              seenSectionIds.add(currentSectionId);
            } else {
              attributes.sectionId = createStableSectionId(String(attributes.nodeId), seenSectionIds);
              seenSectionIds.add(String(attributes.sectionId));
              changed = true;
            }
          }
          if (changed) transaction.setNodeMarkup(position, undefined, attributes);
        });
        if (!transaction.steps.length) return null;
        transaction.setMeta("addToHistory", false);
        transaction.setMeta("notepadStableNodeId", true);
        return transaction;
      }
    });
}

function createStableSectionId(nodeId: string, seen: ReadonlySet<string>): string {
  const base = `section-${nodeId}`.slice(0, 190);
  let candidate = base;
  let suffix = 2;
  while (seen.has(candidate)) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

function createStableNodeId(seen: ReadonlySet<string>): string {
  let candidate = "";
  do {
    candidate = globalThis.crypto?.randomUUID?.()
      ?? `notepad-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  } while (seen.has(candidate));
  return candidate;
}
