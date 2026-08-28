import type {
  CodeBuildQueryImport,
  CodeBuildQueryImports,
  CodeBuildResourceImports,
  CodeDiagnostic
} from "#shared/code";
import type {
  LogicParameterDefinition,
  LogicRegistryResponse
} from "#shared/logic";

const JAVASCRIPT_IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

export function resolveCodeBuildQueryImports(
  resources: CodeBuildResourceImports | undefined,
  registry: LogicRegistryResponse | undefined
): {
  imports?: CodeBuildQueryImports;
  diagnostics: CodeDiagnostic[];
} {
  const requested = resources?.functions ?? [];
  if (!requested.length) return { diagnostics: [] };
  if (!registry) {
    return {
      diagnostics: [error("Function imports cannot be resolved without the tenant-scoped Logic registry.")]
    };
  }
  const diagnostics: CodeDiagnostic[] = [];
  const queries = requested.flatMap((request) => {
    const matches = registry.functions.filter((definition) =>
      definition.rid === request.rid && definition.version === request.version
    );
    if (!matches.length) {
      diagnostics.push(error(
        `Imported Function ${request.rid}@${request.version} was not found in the tenant-scoped Logic registry.`
      ));
      return [];
    }
    if (matches.length > 1) {
      diagnostics.push(error(
        `Imported Function ${request.rid}@${request.version} is not uniquely defined in the tenant-scoped Logic registry.`
      ));
      return [];
    }
    const definition = matches[0]!;
    if (!definition.apiName || !JAVASCRIPT_IDENTIFIER.test(definition.apiName)) {
      diagnostics.push(error(
        `Imported Function ${request.rid}@${request.version} must have a valid API name.`
      ));
      return [];
    }
    if (!definition.publication?.surfaces.includes("api")) {
      diagnostics.push(error(
        `Imported Function ${request.rid}@${request.version} is not published as an API query.`
      ));
      return [];
    }
    if (definition.actionBindings.length) {
      diagnostics.push(error(
        `Imported Function ${request.rid}@${request.version} is write-capable and cannot be called as a query.`
      ));
      return [];
    }
    if (definition.streaming) {
      diagnostics.push(error(
        `Imported Function ${request.rid}@${request.version} is streaming and cannot be called through TypeScript v1 Queries.`
      ));
      return [];
    }
    return [{
      rid: request.rid,
      version: request.version!,
      functionId: definition.id,
      apiName: definition.apiName,
      ontologySpaceId: definition.publication.ontologySpaceId,
      inputs: (definition.inputs ?? []).map(parameter),
      outputs: (definition.outputs ?? []).map(parameter),
      returnsResult: definition.returnsResult === true
    } satisfies CodeBuildQueryImport];
  });
  const apiNames = new Set<string>();
  for (const query of queries) {
    if (apiNames.has(query.apiName)) {
      diagnostics.push(error(`Imported query API name ${query.apiName} is not unique.`));
    }
    apiNames.add(query.apiName);
  }
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    return { diagnostics };
  }
  return {
    imports: {
      formatVersion: 1,
      queries: queries.sort((left, right) => left.apiName.localeCompare(right.apiName))
    },
    diagnostics
  };
}

function parameter(value: LogicParameterDefinition) {
  return {
    id: value.id,
    type: value.type,
    required: value.required,
    ...(value.objectTypeId ? { objectTypeId: value.objectTypeId } : {}),
    ...(value.elementType ? { elementType: value.elementType } : {})
  };
}

function error(message: string): CodeDiagnostic {
  return { severity: "error", path: "resources.json", message };
}
