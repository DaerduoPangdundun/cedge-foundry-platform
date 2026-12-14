import reactTypes from "../../../../../../node_modules/@types/react/index.d.ts?url&no-inline";
import reactGlobals from "../../../../../../node_modules/@types/react/global.d.ts?url&no-inline";
import reactJsxRuntime from "../../../../../../node_modules/@types/react/jsx-runtime.d.ts?url&no-inline";
import cssTypes from "../../../../../../node_modules/csstype/index.d.ts?url&no-inline";
import type { CodeSourceLibrary } from "../../code-repositories/ide/editor/useCodeSourceModels";

// The bridge returns untrusted envelopes; applications must validate them.
export const freeApplicationSdkDeclarations = `
export function getContext(): Promise<unknown>;
export function setApplicationShareControl(options: {inline: boolean}): Promise<{available: boolean}>;
export function openApplicationShare(): Promise<{available: boolean}>;
export function openCadDrawingUnits(options: {resultId: string; sha256: string}): Promise<{opened: boolean; sourceSha256: string}>;
export function runReadonlyFunction(key: string, input?: Record<string, unknown>): Promise<unknown>;
export function loadGovernedAction(key: string): Promise<unknown>;
export function checkGovernedActionEvidence(key: string, options: {parameters: Record<string, unknown>; logicEvidence: {runId: string; inputVersion: string; resultVersion: string}}): Promise<unknown>;
export function createGovernedActionProposal(key: string, options: {parameters: Record<string, unknown>; logicEvidence: {runId: string; inputVersion: string; resultVersion: string}; idempotencyKey: string}): Promise<unknown>;
export function loadGovernedActionProposal(key: string, proposalId: string, expectedActionTypeVersion?: string): Promise<unknown>;
export function findGovernedActionProposal(key: string, idempotencyKey: string, expectedActionTypeVersion?: string): Promise<unknown>;
export function runTool(name: string, input?: Record<string, unknown>): Promise<unknown>;
export const operations: {call(alias: string, input?: Record<string, unknown>, options?: {idempotencyKey?: string}): Promise<unknown>; read(alias: string, input?: Record<string, unknown>): Promise<unknown>; connectorRead(alias: string, input?: Record<string, unknown>): Promise<unknown>};
export const jobs: {status(handle: unknown): Promise<unknown>; cancel(handle: unknown): Promise<unknown>; readWindow(handle: unknown, options?: Record<string, unknown>): Promise<unknown>; queryIndex(handle: unknown, options?: Record<string, unknown>): Promise<unknown>};
export function uploadFile(file: File): Promise<unknown>;
export function listFiles(options?: {resourceId?: string; cursor?: string; limit?: number}): Promise<unknown>;
export function listDrawingDocumentIndices(options: {sourceResourceId: string; fileId: string; expectedSourceSha256: string; pageNumber: number; limit?: number; cursor?: string}): Promise<unknown>;
export function loadApplicationState(options: {key: string}): Promise<unknown>;
export function saveApplicationState(options: {key: string; expectedRevision: number; value: unknown}): Promise<unknown>;
export function openApplicationResult(options: {resultId: string; sha256: string}): Promise<unknown>;
export function createResultShare(options: {capability: string; reference: Record<string, unknown>; title: string; expiresAt: string; password?: string}): Promise<unknown>;
export function listResultShares(): Promise<unknown>;
export function revokeResultShare(shareId: string): Promise<unknown>;
export function deriveCadReviewMeasurements(options: {document: Record<string, unknown>}): Promise<unknown>;
export function previewDocument(options?: Record<string, unknown>): Promise<unknown>;
export type DocumentRegionMetadata = {schemaVersion: 1; kind: "drawing_document_region_preview"; resultId: string; resultSha256: string;
  sourceSha256: string; pageFingerprint: string; coordinateFrame: {coordinateSystem: "page-points-y-up"; pageNumber: number; pageFingerprint: string;
    width: number; height: number; rotation: 0 | 90 | 180 | 270; cropBox: [number, number, number, number]};
  bounds: [number, number, number, number]; renderBounds: [number, number, number, number]; pixelWidth: number; pixelHeight: number; sizeBytes: number;
  pngSha256: string; pixelsPerPagePoint: number; imageToPage: [number, number, number, number, number, number]; parserVersion: "1.27.2.3"};
export function renderDocumentRegion(options: {resultId: string; sha256: string; artifactIndex: 0; bounds: [number, number, number, number];
  pixelsPerPagePoint?: number}): Promise<{bytes: Uint8Array; metadata: DocumentRegionMetadata}>;
export function previewMap(options?: Record<string, unknown>): Promise<unknown>;
export function previewFunctionMap(options: {key: string; runId: string; expectedInputVersion: string; expectedResultVersion: string; locale: "zh-CN" | "en-US"; selectedFeatureId?: string}): Promise<unknown>;
export function readBinary(options?: Record<string, unknown>): Promise<unknown>;
export function previewCad(options?: Record<string, unknown>): Promise<unknown>;
export function updatePreviewViewport(options?: Record<string, unknown>): Promise<unknown>;
export function clearPreviewViewport(options?: Record<string, unknown>): Promise<unknown>;
export function downloadText(options?: Record<string, unknown>): Promise<unknown>;
export function downloadTable(options?: Record<string, unknown>): Promise<unknown>;
export function listTasks(options?: Record<string, unknown>): Promise<unknown>;
export function listTaskHistoryPage(options?: Record<string, unknown>): Promise<unknown>;
export function saveTask(options?: Record<string, unknown>): Promise<unknown>;
export function openTask(taskId: string): Promise<unknown>;
export function listCadTasks(options?: Record<string, unknown>): Promise<unknown>;
export function saveCadTask(options?: Record<string, unknown>): Promise<unknown>;
export function openCadTask(taskId: string): Promise<unknown>;
export function enqueueTask(options?: Record<string, unknown>): Promise<unknown>;
export function listTaskJobs(): Promise<unknown>;
export function retryTaskJob(jobId: string): Promise<unknown>;
export function cancelTaskJob(jobId: string): Promise<unknown>;
export function openTaskJob(jobId: string): Promise<unknown>;
export function onCadReviewChange(listener: (event: {taskId: string; resultId: string; document: Record<string, unknown>}) => void): () => void;
export function onCadUnitsChange(listener: (event: {sourceSha256: string; revision: string}) => void): () => void;
`;

// Vite's dev server transpiles direct .ts requests, which erases declarations.
// Production serves the original files as hashed assets outside JavaScript.
const declarations = import.meta.env.DEV ? {
  react: { loadText: async () => (await import("../../../../../../node_modules/@types/react/index.d.ts?raw")).default },
  globals: { loadText: async () => (await import("../../../../../../node_modules/@types/react/global.d.ts?raw")).default },
  jsx: { loadText: async () => (await import("../../../../../../node_modules/@types/react/jsx-runtime.d.ts?raw")).default },
  css: { loadText: async () => (await import("../../../../../../node_modules/csstype/index.d.ts?raw")).default }
} : {
  react: { url: reactTypes },
  globals: { url: reactGlobals },
  jsx: { url: reactJsxRuntime },
  css: { url: cssTypes }
};

export const freeApplicationEditorLibraries: CodeSourceLibrary[] = [
  { path: "file:///node_modules/@types/react/index.d.ts", ...declarations.react },
  { path: "file:///node_modules/@types/react/global.d.ts", ...declarations.globals },
  { path: "file:///node_modules/@types/react/jsx-runtime.d.ts", ...declarations.jsx },
  { path: "file:///node_modules/csstype/index.d.ts", ...declarations.css },
  { path: "file:///node_modules/@foundry/free-app/index.d.ts", content: freeApplicationSdkDeclarations },
  { path: "file:///foundry-styles.d.ts", content: 'declare module "*.css" {}' }
];
