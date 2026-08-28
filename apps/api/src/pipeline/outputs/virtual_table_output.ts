import { pipelineVirtualTableSourceCapabilities } from "#shared";
import type { DataConnectionRegistryResponse } from "#shared/data-connection";
import type {
  PipelineLocalOutputRecord,
  PipelineVirtualTableOutputDefinition
} from "#shared/pipeline";

type PipelineVirtualTableOutputError = Error & { status?: number };

export function requirePipelineVirtualTableOutputRuntime(
  output: PipelineLocalOutputRecord,
  registry: Pick<DataConnectionRegistryResponse, "sources" | "sourceTypes">
): {
  definition: PipelineVirtualTableOutputDefinition;
  source: DataConnectionRegistryResponse["sources"][number];
} {
  const definition = output.virtualTableOutput;
  if (!definition) throw outputError(`pipeline output ${output.id} does not define a virtual table`, 400);
  validateDefinition(definition);
  const capability = pipelineVirtualTableSourceCapabilities(registry)
    .find((source) => source.sourceId === definition.sourceId);
  if (!capability) {
    throw outputError(`virtual table output source ${definition.sourceId} is not visible in the current project`, 404);
  }
  if (!capability.enabled) {
    throw outputError(
      `virtual table output source ${definition.sourceId} is unavailable: ${capability.blockers.join(", ")}`,
      422
    );
  }
  const source = registry.sources.find((candidate) => candidate.id === definition.sourceId)!;
  if (source.kind !== "amazon-s3"
    || definition.locator.kind !== "object_storage"
    || definition.locator.format !== "parquet") {
    throw outputError(
      `virtual table output source ${definition.sourceId} has no installed Pipeline Builder writer dispatch`,
      422
    );
  }
  return { definition, source };
}

function validateDefinition(definition: PipelineVirtualTableOutputDefinition): void {
  requiredIdentifier(definition.virtualTableId, "virtualTableId");
  requiredText(definition.title, "title");
  requiredIdentifier(definition.sourceId, "sourceId");
  validateLocator(definition.locator);
}

function validateLocator(locator: PipelineVirtualTableOutputDefinition["locator"]): void {
  if (locator.kind === "database_table") {
    requiredText(locator.database, "locator.database");
    requiredText(locator.schema, "locator.schema");
    requiredText(locator.table, "locator.table");
    return;
  }
  requiredText(locator.path, "locator.path");
  if (!new Set(["avro", "delta", "iceberg", "parquet"]).has(locator.format)) {
    throw outputError(`virtual table locator format ${String(locator.format)} is unsupported`, 400);
  }
}

function requiredIdentifier(value: string, field: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(value.trim())) {
    throw outputError(`virtual table ${field} is invalid`, 400);
  }
}

function requiredText(value: string, field: string): void {
  if (!value.trim() || value.length > 500) throw outputError(`virtual table ${field} is invalid`, 400);
}

function outputError(message: string, status: number): PipelineVirtualTableOutputError {
  const error = new Error(message) as PipelineVirtualTableOutputError;
  error.status = status;
  return error;
}
