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
  const policyIds = Array.from(new Set(values.map((value) => value?.policyId).filter((value): value is string => Boolean(value))));
  return {
    ...(policyIds.length === 1 ? { policyId: policyIds[0] } : {}),
    markings: Array.from(new Set(values.flatMap((value) => value?.markings ?? []))).sort(),
  };
}
