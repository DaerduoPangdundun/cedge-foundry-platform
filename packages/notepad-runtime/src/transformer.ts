import { TiptapTransformer } from "@hocuspocus/transformer";
import { getSchema } from "@tiptap/core";
import {
  isNotepadDocumentContentEnvelope,
  isNotepadPageRegionOptions,
  isNotepadPageSetup,
  normalizeNotepadDocumentTree,
  notepadPageRegionProperty,
  notepadSectionIds,
  NOTEPAD_ROOT_SECTION_ID,
  type NotepadDocumentContentEnvelope,
  type NotepadDocumentNode,
  type NotepadPageRegion,
  type NotepadPageRegionOptions,
  type NotepadPageRegionVariant,
  type NotepadPageSetup,
  type NotepadSectionOverride
} from "#shared/notepad";
import * as Y from "yjs";
import { prosemirrorJSONToYXmlFragment } from "y-prosemirror";
import { createNotepadSchemaExtensions } from "./schema.js";

export const NOTEPAD_YJS_FIELD = "default";
export const NOTEPAD_YJS_HEADER_FIELD = "header";
export const NOTEPAD_YJS_FOOTER_FIELD = "footer";
export const NOTEPAD_YJS_METADATA_FIELD = "foundryNotepadMetadata";
export const NOTEPAD_YJS_SECTIONS_FIELD = "foundryNotepadSections";
const NOTEPAD_YJS_PAGE_SETUP_KEY = "pageSetup";
const NOTEPAD_YJS_PAGE_REGION_OPTIONS_KEY = "pageRegionOptions";
const NOTEPAD_YJS_DOCUMENT_ATTRIBUTES_PREFIX = "documentAttributes:";
const NOTEPAD_YJS_SECTION_INITIALIZED_KEY = "initialized";
const NOTEPAD_PAGE_REGION_VARIANTS = ["default", "first", "even"] as const satisfies readonly NotepadPageRegionVariant[];
const NOTEPAD_PAGE_REGIONS = ["header", "footer"] as const satisfies readonly NotepadPageRegion[];

export interface NotepadYjsSectionOverrideState {
  sectionId: string;
  pageSetup?: NotepadPageSetup;
  pageRegionOptions?: NotepadPageRegionOptions;
  header: boolean;
  firstPageHeader: boolean;
  evenPageHeader: boolean;
  footer: boolean;
  firstPageFooter: boolean;
  evenPageFooter: boolean;
}

export function notepadDocumentToYDoc(
  document: NotepadDocumentNode,
  field = NOTEPAD_YJS_FIELD
): Y.Doc {
  const normalized = normalizeNotepadDocumentTree(document);
  if (!normalized) {
    throw new Error("Notepad projection must be a valid document tree");
  }
  const ydoc = TiptapTransformer.toYdoc(
    normalized,
    field,
    createNotepadSchemaExtensions({ undoRedo: false })
  );
  setNotepadDocumentRootInYDoc(ydoc, normalized, field);
  return ydoc;
}

export function notepadDocumentFromYDoc(
  document: Y.Doc,
  field = NOTEPAD_YJS_FIELD
): NotepadDocumentNode {
  let projected: unknown;
  try {
    projected = TiptapTransformer.fromYdoc(document, field) as unknown;
  } catch (error) {
    throw error;
  }
  const storedAttributes = notepadDocumentRootAttributesFromYDoc(document, field);
  const normalized = normalizeNotepadDocumentTree(storedAttributes
    ? { ...(projected as Record<string, unknown>), attrs: storedAttributes }
    : projected);
  if (!normalized) {
    throw new Error("Yjs document does not contain a valid current Notepad projection");
  }
  return normalized;
}

export function notepadContentToYDoc(content: NotepadDocumentContentEnvelope): Y.Doc {
  if (!isNotepadDocumentContentEnvelope(content)) {
    throw new Error("Notepad collaboration seed must be a valid content envelope");
  }
  const document = notepadDocumentToYDoc(content.document);
  for (const region of NOTEPAD_PAGE_REGIONS) {
    for (const variant of NOTEPAD_PAGE_REGION_VARIANTS) {
      const property = notepadPageRegionProperty(region, variant);
      mergeNamedDocumentRegion(document, content[property], notepadSectionRegionYjsField(NOTEPAD_ROOT_SECTION_ID, region, variant));
    }
  }
  setNotepadPageSetupInYDoc(document, content.pageSetup);
  setNotepadPageRegionOptionsInYDoc(document, content.pageRegionOptions);
  for (const override of content.sectionOverrides) {
    seedSectionOverride(document, override);
  }
  return document;
}

export function notepadContentToYjsUpdate(content: NotepadDocumentContentEnvelope): Uint8Array {
  const document = notepadContentToYDoc(content);
  try {
    return Y.encodeStateAsUpdate(document);
  } finally {
    document.destroy();
  }
}

export function notepadContentFromYjsUpdate(
  update: Uint8Array,
  contract: NotepadDocumentContentEnvelope
): NotepadDocumentContentEnvelope {
  if (!(update instanceof Uint8Array) || update.byteLength === 0) {
    throw new Error("Notepad collaboration projection requires a Yjs binary update");
  }
  const document = new Y.Doc();
  try {
    Y.applyUpdate(document, update);
    return notepadContentFromYDoc(document, contract);
  } finally {
    document.destroy();
  }
}

export function notepadContentFromYDoc(
  document: Y.Doc,
  contract: NotepadDocumentContentEnvelope
): NotepadDocumentContentEnvelope {
  if (!isNotepadDocumentContentEnvelope(contract)) {
    throw new Error("Notepad projection requires the current document contract");
  }
  const body = notepadDocumentFromYDoc(document, NOTEPAD_YJS_FIELD);
  const pageSetup = notepadPageSetupFromYDoc(document);
  const pageRegionOptions = notepadPageRegionOptionsFromYDoc(document);
  if (!pageSetup || !pageRegionOptions) {
    throw new Error("Yjs document does not contain the current Notepad metadata contract");
  }
  const content: NotepadDocumentContentEnvelope = {
    kind: contract.kind,
    version: contract.version,
    editorSchemaVersion: contract.editorSchemaVersion,
    collaborationProtocolVersion: contract.collaborationProtocolVersion,
    pageSetup,
    pageRegionOptions,
    header: projectRootRegion(document, "header", "default"),
    firstPageHeader: projectRootRegion(document, "header", "first"),
    evenPageHeader: projectRootRegion(document, "header", "even"),
    document: body,
    footer: projectRootRegion(document, "footer", "default"),
    firstPageFooter: projectRootRegion(document, "footer", "first"),
    evenPageFooter: projectRootRegion(document, "footer", "even"),
    sectionOverrides: projectSectionOverrides(document, body)
  };
  if (!isNotepadDocumentContentEnvelope(content)) {
    throw new Error("Yjs document does not contain valid Notepad content metadata");
  }
  return structuredClone(content);
}

function mergeNamedDocumentRegion(
  target: Y.Doc,
  region: NotepadDocumentNode,
  field: string
): void {
  const source = notepadDocumentToYDoc(region, field);
  try {
    Y.applyUpdate(target, Y.encodeStateAsUpdate(source));
  } finally {
    source.destroy();
  }
}

function projectRootRegion(
  document: Y.Doc,
  region: NotepadPageRegion,
  variant: NotepadPageRegionVariant
): NotepadDocumentNode {
  return notepadDocumentFromYDoc(
    document,
    notepadSectionRegionYjsField(NOTEPAD_ROOT_SECTION_ID, region, variant)
  );
}

export function notepadSectionRegionYjsField(
  sectionId: string,
  region: NotepadPageRegion,
  variant: NotepadPageRegionVariant = "default"
): string {
  if (sectionId === NOTEPAD_ROOT_SECTION_ID) {
    if (variant === "default") return region;
    return `${variant}:${region}`;
  }
  if (variant === "default") return `section:${encodeURIComponent(sectionId)}:${region}`;
  return `section:${encodeURIComponent(sectionId)}:${variant}:${region}`;
}

export function setNotepadSectionPageSetupInYDoc(
  document: Y.Doc,
  sectionId: string,
  pageSetup: NotepadPageSetup | null
): void {
  if (sectionId === NOTEPAD_ROOT_SECTION_ID) {
    if (!pageSetup) throw new Error("The root Notepad section must keep a page setup");
    setNotepadPageSetupInYDoc(document, pageSetup);
    return;
  }
  if (pageSetup && !isNotepadPageSetup(pageSetup)) {
    throw new Error("Notepad section page setup must satisfy the platform document contract");
  }
  const metadata = sectionMetadata(document, sectionId);
  metadata.set(NOTEPAD_YJS_SECTION_INITIALIZED_KEY, true);
  if (pageSetup) metadata.set(NOTEPAD_YJS_PAGE_SETUP_KEY, structuredClone(pageSetup));
  else metadata.delete(NOTEPAD_YJS_PAGE_SETUP_KEY);
}

export function setNotepadSectionRegionInYDoc(
  document: Y.Doc,
  sectionId: string,
  region: NotepadPageRegion,
  content: NotepadDocumentNode | null,
  variant: NotepadPageRegionVariant = "default"
): void {
  if (sectionId === NOTEPAD_ROOT_SECTION_ID) {
    if (!content) throw new Error("The root Notepad section cannot link its page regions");
    replaceNamedDocumentRegion(document, content, notepadSectionRegionYjsField(sectionId, region, variant));
    return;
  }
  const metadata = sectionMetadata(document, sectionId);
  metadata.set(NOTEPAD_YJS_SECTION_INITIALIZED_KEY, true);
  if (content) {
    replaceNamedDocumentRegion(document, content, notepadSectionRegionYjsField(sectionId, region, variant));
    metadata.set(sectionRegionMetadataKey(region, variant), true);
  } else {
    metadata.set(sectionRegionMetadataKey(region, variant), false);
  }
}

export function setNotepadSectionPageRegionOptionsInYDoc(
  document: Y.Doc,
  sectionId: string,
  options: NotepadPageRegionOptions | null
): void {
  if (sectionId === NOTEPAD_ROOT_SECTION_ID) {
    if (!options) throw new Error("The root Notepad section must keep page region options");
    setNotepadPageRegionOptionsInYDoc(document, options);
    return;
  }
  if (options && !isNotepadPageRegionOptions(options)) {
    throw new Error("Notepad section page region options must satisfy the platform document contract");
  }
  const metadata = sectionMetadata(document, sectionId);
  metadata.set(NOTEPAD_YJS_SECTION_INITIALIZED_KEY, true);
  if (options) metadata.set(NOTEPAD_YJS_PAGE_REGION_OPTIONS_KEY, structuredClone(options));
  else metadata.delete(NOTEPAD_YJS_PAGE_REGION_OPTIONS_KEY);
}

export function setNotepadSectionPageLayoutInYDoc(
  document: Y.Doc,
  sectionId: string,
  pageSetup: NotepadPageSetup,
  options: NotepadPageRegionOptions
): void {
  if (!isNotepadPageSetup(pageSetup) || !isNotepadPageRegionOptions(options)) {
    throw new Error("Notepad section page layout must satisfy the platform document contract");
  }
  document.transact(() => {
    setNotepadSectionPageSetupInYDoc(document, sectionId, pageSetup);
    setNotepadSectionPageRegionOptionsInYDoc(document, sectionId, options);
  });
}

export function clearNotepadSectionOverridesInYDoc(document: Y.Doc, sectionId: string): void {
  if (sectionId === NOTEPAD_ROOT_SECTION_ID) return;
  const metadata = sectionMetadata(document, sectionId);
  metadata.set(NOTEPAD_YJS_SECTION_INITIALIZED_KEY, true);
  metadata.delete(NOTEPAD_YJS_PAGE_SETUP_KEY);
  metadata.delete(NOTEPAD_YJS_PAGE_REGION_OPTIONS_KEY);
  for (const region of NOTEPAD_PAGE_REGIONS) {
    for (const variant of NOTEPAD_PAGE_REGION_VARIANTS) {
      metadata.set(sectionRegionMetadataKey(region, variant), false);
    }
  }
}

export function notepadSectionOverrideStatesFromYDoc(
  document: Y.Doc
): NotepadYjsSectionOverrideState[] {
  const sectionMaps = document.getMap<Y.Map<unknown>>(NOTEPAD_YJS_SECTIONS_FIELD);
  const states: NotepadYjsSectionOverrideState[] = [];
  for (const sectionId of sectionMaps.keys()) {
    const metadata = sectionMaps.get(sectionId);
    if (!(metadata instanceof Y.Map) || metadata.get(NOTEPAD_YJS_SECTION_INITIALIZED_KEY) !== true) {
      continue;
    }
    const pageSetupValue = metadata.get(NOTEPAD_YJS_PAGE_SETUP_KEY);
    const pageRegionOptionsValue = metadata.get(NOTEPAD_YJS_PAGE_REGION_OPTIONS_KEY);
    states.push({
      sectionId,
      ...(isNotepadPageSetup(pageSetupValue) ? { pageSetup: structuredClone(pageSetupValue) } : {}),
      ...(isNotepadPageRegionOptions(pageRegionOptionsValue)
        ? { pageRegionOptions: structuredClone(pageRegionOptionsValue) }
        : {}),
      header: metadata.get(sectionRegionMetadataKey("header", "default")) === true,
      firstPageHeader: metadata.get(sectionRegionMetadataKey("header", "first")) === true,
      evenPageHeader: metadata.get(sectionRegionMetadataKey("header", "even")) === true,
      footer: metadata.get(sectionRegionMetadataKey("footer", "default")) === true,
      firstPageFooter: metadata.get(sectionRegionMetadataKey("footer", "first")) === true,
      evenPageFooter: metadata.get(sectionRegionMetadataKey("footer", "even")) === true
    });
  }
  return states;
}

function seedSectionOverride(document: Y.Doc, override: NotepadSectionOverride): void {
  const metadata = sectionMetadata(document, override.sectionId);
  metadata.set(NOTEPAD_YJS_SECTION_INITIALIZED_KEY, true);
  if (override.pageSetup) metadata.set(NOTEPAD_YJS_PAGE_SETUP_KEY, structuredClone(override.pageSetup));
  if (override.pageRegionOptions) {
    metadata.set(NOTEPAD_YJS_PAGE_REGION_OPTIONS_KEY, structuredClone(override.pageRegionOptions));
  }
  for (const region of NOTEPAD_PAGE_REGIONS) {
    for (const variant of NOTEPAD_PAGE_REGION_VARIANTS) {
      const property = notepadPageRegionProperty(region, variant);
      const regionDocument = override[property];
      if (regionDocument) {
        mergeNamedDocumentRegion(
          document,
          regionDocument,
          notepadSectionRegionYjsField(override.sectionId, region, variant)
        );
        metadata.set(sectionRegionMetadataKey(region, variant), true);
      } else metadata.set(sectionRegionMetadataKey(region, variant), false);
    }
  }
}

function projectSectionOverrides(
  document: Y.Doc,
  body: NotepadDocumentNode
): NotepadSectionOverride[] {
  const sectionIds = notepadSectionIds(body).slice(1);
  const states = new Map(notepadSectionOverrideStatesFromYDoc(document)
    .map((state) => [state.sectionId, state]));
  return sectionIds.flatMap((sectionId) => {
    const state = states.get(sectionId);
    if (!state) return [];
    const override: NotepadSectionOverride = {
      sectionId: state.sectionId,
      ...(state.pageSetup ? { pageSetup: state.pageSetup } : {}),
      ...(state.pageRegionOptions ? { pageRegionOptions: state.pageRegionOptions } : {})
    };
    for (const region of NOTEPAD_PAGE_REGIONS) {
      for (const variant of NOTEPAD_PAGE_REGION_VARIANTS) {
        const property = notepadPageRegionProperty(region, variant);
        if (!state[property]) continue;
        override[property] = notepadDocumentFromYDoc(
          document,
          notepadSectionRegionYjsField(state.sectionId, region, variant)
        );
      }
    }
    return override.pageSetup || override.pageRegionOptions
      || NOTEPAD_PAGE_REGIONS.some((region) => NOTEPAD_PAGE_REGION_VARIANTS.some(
        (variant) => Boolean(override[notepadPageRegionProperty(region, variant)])
      ))
      ? [override]
      : [];
  });
}

function replaceNamedDocumentRegion(target: Y.Doc, region: NotepadDocumentNode, field: string): void {
  const normalized = normalizeNotepadDocumentTree(region);
  if (!normalized) throw new Error("Notepad section region must be a valid document tree");
  const fragment = target.getXmlFragment(field);
  target.transact(() => {
    if (fragment.length) fragment.delete(0, fragment.length);
    prosemirrorJSONToYXmlFragment(
      getSchema(createNotepadSchemaExtensions({ undoRedo: false })),
      normalized,
      fragment
    );
  }, "foundry-notepad-section-region");
}

function sectionMetadata(document: Y.Doc, sectionId: string): Y.Map<unknown> {
  const sections = document.getMap<Y.Map<unknown>>(NOTEPAD_YJS_SECTIONS_FIELD);
  const existing = sections.get(sectionId);
  if (existing instanceof Y.Map) return existing;
  const metadata = new Y.Map<unknown>();
  sections.set(sectionId, metadata);
  return metadata;
}

function sectionRegionMetadataKey(region: NotepadPageRegion, variant: NotepadPageRegionVariant): string {
  return variant === "default" ? region : `${variant}:${region}`;
}

export function notepadPageSetupFromYDoc(
  document: Y.Doc
): NotepadDocumentContentEnvelope["pageSetup"] | null {
  const value = document.getMap<unknown>(NOTEPAD_YJS_METADATA_FIELD).get(NOTEPAD_YJS_PAGE_SETUP_KEY);
  return isNotepadPageSetup(value) ? structuredClone(value) : null;
}

export function setNotepadPageSetupInYDoc(
  document: Y.Doc,
  pageSetup: NotepadDocumentContentEnvelope["pageSetup"]
): void {
  if (!isNotepadPageSetup(pageSetup)) {
    throw new Error("Notepad page setup must satisfy the platform document contract");
  }
  document.getMap<unknown>(NOTEPAD_YJS_METADATA_FIELD).set(
    NOTEPAD_YJS_PAGE_SETUP_KEY,
    structuredClone(pageSetup)
  );
}

export function notepadDocumentRootAttributesFromYDoc(
  document: Y.Doc,
  field = NOTEPAD_YJS_FIELD
): Record<string, unknown> | null {
  const value = document.getMap<unknown>(NOTEPAD_YJS_METADATA_FIELD)
    .get(`${NOTEPAD_YJS_DOCUMENT_ATTRIBUTES_PREFIX}${field}`);
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = normalizeNotepadDocumentTree({
    type: "doc",
    attrs: value,
    content: [{ type: "paragraph", attrs: { nodeId: "root-metadata-validation" } }]
  });
  return candidate?.attrs ? structuredClone(candidate.attrs) : null;
}

export function setNotepadDocumentRootInYDoc(
  document: Y.Doc,
  root: NotepadDocumentNode,
  field = NOTEPAD_YJS_FIELD
): void {
  const normalized = normalizeNotepadDocumentTree(root);
  if (!normalized || normalized.type !== "doc") {
    throw new Error("Notepad root metadata must belong to a valid platform document");
  }
  const key = `${NOTEPAD_YJS_DOCUMENT_ATTRIBUTES_PREFIX}${field}`;
  const metadata = document.getMap<unknown>(NOTEPAD_YJS_METADATA_FIELD);
  if (normalized.attrs && Object.keys(normalized.attrs).length) {
    const next = structuredClone(normalized.attrs);
    if (JSON.stringify(metadata.get(key)) !== JSON.stringify(next)) metadata.set(key, next);
  } else metadata.delete(key);
}

export function notepadPageRegionOptionsFromYDoc(document: Y.Doc): NotepadPageRegionOptions | null {
  const value = document.getMap<unknown>(NOTEPAD_YJS_METADATA_FIELD).get(NOTEPAD_YJS_PAGE_REGION_OPTIONS_KEY);
  return isNotepadPageRegionOptions(value) ? structuredClone(value) : null;
}

export function setNotepadPageRegionOptionsInYDoc(
  document: Y.Doc,
  options: NotepadPageRegionOptions
): void {
  if (!isNotepadPageRegionOptions(options)) {
    throw new Error("Notepad page region options must satisfy the platform document contract");
  }
  document.getMap<unknown>(NOTEPAD_YJS_METADATA_FIELD).set(
    NOTEPAD_YJS_PAGE_REGION_OPTIONS_KEY,
    structuredClone(options)
  );
}
