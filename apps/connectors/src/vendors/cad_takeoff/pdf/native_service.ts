import {loadPdfNativeTextInventoryQualifications, pdfServiceConfigFromEnv, requirePdfServiceBearer, type PdfServiceConfiguration} from "./config.js";
import {createPdfEngineAdapter, type PdfEngineAdapterOptions} from "./engine_adapter.js";
import {createPdfDocumentService} from "./http.js";
import type {DrawingDocumentEngineConfiguration} from "#drawing-document-engine";
import type {PdfEnginePort} from "./types.js";

type CreatePdfEngine = (config: DrawingDocumentEngineConfiguration, operator: PdfEngineAdapterOptions) => PdfEnginePort;

export async function openConfiguredPdfService(
  config: PdfServiceConfiguration | undefined,
  bearerToken: string | undefined,
  createEngine: CreatePdfEngine = (engineConfig, operator) => createPdfEngineAdapter(engineConfig, undefined, operator)
) {
  if (!config) return undefined;
  requirePdfServiceBearer(bearerToken);
  const nativeTextInventoryQualifications = await loadPdfNativeTextInventoryQualifications(config);
  const engine = createEngine({pythonExecutable: config.pythonExecutable, memoryLimitMiB: config.memoryLimitMiB},
    {indexCodec: config.indexCodec, nativeTextInventoryQualifications});
  return createPdfDocumentService({directory: config.rootDirectory, engine, nativeTextInventoryQualifications});
}

export function openNativePdfService(bearerToken: string | undefined) {
  return openConfiguredPdfService(pdfServiceConfigFromEnv(), bearerToken);
}
