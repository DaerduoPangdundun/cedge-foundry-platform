import { bindOntologySqlFunctionQuery } from "#shared";
import type {
  LogicBlockDefinition,
  LogicBlockRunRecord,
  LogicFunctionDefinition,
  LogicFunctionRunRequest,
  LogicRunProblem
} from "#shared/logic";
import type { PlatformObjectService } from "../../../core/runtime/platform_runtime_services.js";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import type { PlatformObjectSetAccessRequest, PlatformObjectSetPrincipal } from "#shared/objects";
import { logicObjectReadAccess } from "../access/platform_logic_object_access.js";

type LogicBlockRunBase = Pick<
  LogicBlockRunRecord,
  "blockId" | "kind" | "label" | "startedAt" | "inputPreview" | "outputKey"
>;
type LogicBlockRunWithoutTiming = Omit<LogicBlockRunRecord, "completedAt" | "durationMs">;

export async function executeOntologySqlBlock(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  definition: LogicFunctionDefinition,
  request: LogicFunctionRunRequest,
  runtime: {
    objects: PlatformObjectService;
    signal?: AbortSignal;
    tenant?: PlatformTenantScope;
    principal?: PlatformObjectSetPrincipal;
    objectAccess?: PlatformObjectSetAccessRequest;
  }
): Promise<LogicBlockRunWithoutTiming> {
  const configuration = block.objectQuery;
  const source = configuration?.ontologySql;
  if (!configuration || !source) {
    return failedBlock(base, block, "logic_ontology_sql_configuration_missing", "Ontology SQL configuration is required.");
  }
  const projectId = definition.projectBinding?.projectId?.trim();
  const actor = request.actor?.trim();
  if (!projectId) {
    return failedBlock(base, block, "logic_ontology_sql_project_binding_required", "Ontology SQL requires a project-bound Function.");
  }
  if (!actor) {
    return failedBlock(base, block, "logic_ontology_sql_actor_required", "Ontology SQL requires an authenticated actor.");
  }
  try {
    throwIfAborted(runtime.signal);
    const query = bindOntologySqlFunctionQuery(source, request.input);
    const access = logicObjectReadAccess(definition, request, runtime);
    const response = await runtime.objects.query({
      objectTypeId: configuration.objectTypeId,
      query,
      limit: configuration.limit,
      projectId,
      scope: "project"
    }, access, {
      maximumResponseRecords: configuration.limit
    });
    throwIfAborted(runtime.signal);
    if (
      response.queryMode !== "sql"
      || response.objectTypeId !== configuration.objectTypeId
      || !response.rows
      || !response.columns
    ) {
      return failedBlock(
        base,
        block,
        "logic_ontology_sql_response_invalid",
        "The governed Ontology query service rejected the published SQL contract.",
        {
          expectedObjectTypeId: configuration.objectTypeId,
          actualObjectTypeId: response.objectTypeId,
          queryMode: response.queryMode
        }
      );
    }
    const output = response.columns.length === 1
      ? response.rows.map((row) => row[response.columns![0]!] ?? null)
      : response.rows;
    return {
      ...base,
      status: "completed",
      summary: `Ontology SQL returned ${response.rows.length} governed row(s).`,
      inputPreview: {
        objectTypeId: configuration.objectTypeId,
        queryMode: "ontology_sql",
        parameterNames: source.parameters.map((parameter) => parameter.name),
        rowLimit: configuration.limit
      },
      outputPreview: output
    };
  } catch (error) {
    if (runtime.signal?.aborted) throw error;
    const code = error && typeof error === "object" && "code" in error
      ? String((error as { code: unknown }).code)
      : "logic_ontology_sql_failed";
    return failedBlock(base, block, code, error instanceof Error ? error.message : String(error));
  }
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) return;
  throw signal.reason instanceof Error ? signal.reason : new Error("logic execution aborted");
}

function failedBlock(
  base: LogicBlockRunBase,
  block: LogicBlockDefinition,
  code: string,
  message: string,
  details?: unknown
): LogicBlockRunWithoutTiming {
  const problem = {
    id: `${block.id}.${code}`,
    severity: "error",
    code,
    message,
    audience: "operator",
    blockId: block.id,
    details
  } satisfies LogicRunProblem;
  return {
    ...base,
    status: "failed",
    summary: message,
    outputPreview: details ?? null,
    diagnostics: [problem]
  };
}
