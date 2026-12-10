import type {
  DataConnectionRegistryResponse,
  DataConnectionSecurityMarkings,
} from "#shared/data-connection";

export function pipelineSourceSecurity(
  registry: DataConnectionRegistryResponse,
  sourceId: string,
  additional?: DataConnectionSecurityMarkings,
): DataConnectionSecurityMarkings {
  const source = registry.sources.find((candidate) => candidate.id === sourceId);
  return mergePipelineSecurity(source?.security, additional);
}

export function mergePipelineSecurity(
  ...values: Array<DataConnectionSecurityMarkings | undefined>
): DataConnectionSecurityMarkings {
  return mergePipelineSecurityValues(values);
}

export function mergePipelineSecurityValues(
  values: Iterable<DataConnectionSecurityMarkings | undefined>
): DataConnectionSecurityMarkings {
  const policyIds = new Set<string>();
  const markings = new Set<string>();
  for (const value of values) {
    if (value?.policyId) policyIds.add(value.policyId);
    for (const marking of value?.markings ?? []) markings.add(marking);
  }
  return {
    ...(policyIds.size === 1 ? { policyId: [...policyIds][0] } : {}),
    markings: [...markings].sort(),
  };
}
