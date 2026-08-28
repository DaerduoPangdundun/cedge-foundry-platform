import { PLATFORM_DATASET_KERNEL } from "./platform_dataset_kernel_registry.js";
import { PLATFORM_MIRROR_KERNEL } from "./platform_mirror_kernel_registry.js";
import {
  PLATFORM_STORAGE_KERNEL_CONTRACT,
  PLATFORM_STORAGE_KERNEL_MEMBERS,
  PLATFORM_STORAGE_KERNEL_VERSION
} from "./platform_storage_kernel_core.js";
import type {
  PlatformStorageKernel,
  PlatformStorageKernelCapability,
  PlatformStorageKernelCapabilityIndex,
  PlatformStorageKernelMember,
  PlatformStorageKernelMemberIndex,
  PlatformStorageKernelMemberOwnership,
  PlatformStorageKernelPrimitiveIndex,
  PlatformStorageKernelPrimitiveOwnership,
  PlatformStorageKernelProviderPrimitiveRelationIntegrity,
  PlatformStorageKernelProviderPrimitiveRelationIndex,
  PlatformStorageKernelProviderPrimitiveRelationId,
  PlatformStorageKernelProviderPrimitiveRelation,
  PlatformStorageKernelProviderIndex,
  PlatformStorageKernelProviderOwnership,
  PlatformStorageKernelProvider
} from "./platform_storage_kernel_core.js";

export const PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS: PlatformStorageKernelProviderPrimitiveRelation[] =
  platformStorageKernelProviderPrimitiveRelations();
export const PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX: PlatformStorageKernelProviderPrimitiveRelationIndex =
  platformStorageKernelProviderPrimitiveRelationIndex(PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS);
export const PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY: PlatformStorageKernelProviderPrimitiveRelationIntegrity =
  platformStorageKernelProviderPrimitiveRelationIntegrity(
    PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS,
    PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX
  );
export const PLATFORM_STORAGE_KERNEL_CAPABILITY_INDEX: PlatformStorageKernelCapabilityIndex =
  platformStorageKernelCapabilityIndex(PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS);
export const PLATFORM_STORAGE_KERNEL_PRIMITIVE_INDEX: PlatformStorageKernelPrimitiveIndex =
  platformStorageKernelPrimitiveIndex(PLATFORM_STORAGE_KERNEL_CAPABILITY_INDEX);
export const PLATFORM_STORAGE_KERNEL_MEMBER_INDEX: PlatformStorageKernelMemberIndex =
  platformStorageKernelMemberIndex();
export const PLATFORM_STORAGE_KERNEL_PROVIDER_INDEX: PlatformStorageKernelProviderIndex =
  platformStorageKernelProviderIndex(
    PLATFORM_STORAGE_KERNEL_MEMBER_INDEX,
    PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS
  );

export const PLATFORM_STORAGE_KERNEL: PlatformStorageKernel = {
  kind: "platform_storage_kernel",
  version: PLATFORM_STORAGE_KERNEL_VERSION,
  contract: PLATFORM_STORAGE_KERNEL_CONTRACT,
  members: PLATFORM_STORAGE_KERNEL_MEMBERS,
  dataset: PLATFORM_DATASET_KERNEL,
  mirror: PLATFORM_MIRROR_KERNEL,
  providerPrimitiveRelations: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS,
  providerPrimitiveRelationIndex: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX,
  providerPrimitiveRelationIntegrity: PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INTEGRITY,
  capabilityIndex: PLATFORM_STORAGE_KERNEL_CAPABILITY_INDEX,
  primitiveIndex: PLATFORM_STORAGE_KERNEL_PRIMITIVE_INDEX,
  providerIndex: PLATFORM_STORAGE_KERNEL_PROVIDER_INDEX,
  memberIndex: PLATFORM_STORAGE_KERNEL_MEMBER_INDEX
};

export function platformStorageKernelProviderPrimitiveRelations(): PlatformStorageKernelProviderPrimitiveRelation[] {
  return [
    ...storageKernelMemberProviderPrimitiveRelations(
      "dataset",
      PLATFORM_DATASET_KERNEL.contract.owns,
      PLATFORM_DATASET_KERNEL.capabilityIndex
    ),
    ...storageKernelMemberProviderPrimitiveRelations(
      "mirror",
      PLATFORM_MIRROR_KERNEL.contract.owns,
      PLATFORM_MIRROR_KERNEL.capabilityIndex
    )
  ];
}

export function platformStorageKernelProviderPrimitiveRelationId(input: {
  member: PlatformStorageKernelMember;
  provider: PlatformStorageKernelProvider;
  primitive: PlatformStorageKernelCapability;
}): PlatformStorageKernelProviderPrimitiveRelationId {
  return `${input.member}.${input.provider}.${input.primitive}`;
}

export function platformStorageKernelProviderPrimitiveRelationIndex(
  relations: readonly PlatformStorageKernelProviderPrimitiveRelation[] =
    PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS
): PlatformStorageKernelProviderPrimitiveRelationIndex {
  return relations.reduce((accumulator, relation) => {
    accumulator[relation.id] = relation;
    return accumulator;
  }, {} as PlatformStorageKernelProviderPrimitiveRelationIndex);
}

export function platformStorageKernelProviderPrimitiveRelationIntegrity(
  relations: readonly PlatformStorageKernelProviderPrimitiveRelation[] =
    PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS,
  relationIndex: PlatformStorageKernelProviderPrimitiveRelationIndex =
    PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATION_INDEX
): PlatformStorageKernelProviderPrimitiveRelationIntegrity {
  const duplicateIds = duplicateStorageKernelRelationIds(relations);
  const idMismatches = relations
    .filter((relation) => relation.id !== platformStorageKernelProviderPrimitiveRelationId(relation))
    .map((relation) => relation.id);
  const orphanMembers = uniqueStorageKernelValues(relations
    .filter((relation) => !PLATFORM_STORAGE_KERNEL_CONTRACT.members.some((member) => member.member === relation.member))
    .map((relation) => relation.member));
  const orphanProviders = uniqueStorageKernelValues(relations
    .filter((relation) => !PLATFORM_STORAGE_KERNEL_CONTRACT.providers.includes(relation.provider))
    .map((relation) => relation.provider));
  const orphanPrimitives = uniqueStorageKernelValues(relations
    .filter((relation) => !PLATFORM_STORAGE_KERNEL_CONTRACT.owns.includes(relation.primitive))
    .map((relation) => relation.primitive));
  const missingIndexedIds = relations
    .filter((relation) => relationIndex[relation.id] !== relation)
    .map((relation) => relation.id);
  return {
    status: duplicateIds.length || idMismatches.length || missingIndexedIds.length ||
      orphanMembers.length || orphanProviders.length || orphanPrimitives.length
      ? "invalid"
      : "ready",
    duplicateIds,
    idMismatches,
    missingIndexedIds: uniqueStorageKernelValues(missingIndexedIds),
    orphanMembers,
    orphanProviders,
    orphanPrimitives
  };
}

export function platformStorageKernelCapabilityIndex(
  relations: readonly PlatformStorageKernelProviderPrimitiveRelation[] =
    PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS
): PlatformStorageKernelCapabilityIndex {
  const index = PLATFORM_STORAGE_KERNEL_CONTRACT.owns.reduce((accumulator, capability) => {
    accumulator[capability] = [];
    return accumulator;
  }, {} as PlatformStorageKernelCapabilityIndex);
  for (const capability of PLATFORM_STORAGE_KERNEL_CONTRACT.owns) {
    index[capability] = uniqueStorageKernelProviders(
      relations
        .filter((relation) => relation.primitive === capability)
        .map((relation) => relation.provider)
    );
  }
  return index;
}

export function platformStorageKernelProvidersForCapability(
  capability: PlatformStorageKernelCapability
): PlatformStorageKernelProvider[] {
  return PLATFORM_STORAGE_KERNEL_CAPABILITY_INDEX[capability];
}

export function platformStorageKernelPrimitiveIndex(
  capabilityIndex: PlatformStorageKernelCapabilityIndex = PLATFORM_STORAGE_KERNEL_CAPABILITY_INDEX
): PlatformStorageKernelPrimitiveIndex {
  const index = PLATFORM_STORAGE_KERNEL_CONTRACT.owns.reduce((accumulator, capability) => {
    accumulator[capability] = platformStorageKernelPrimitiveOwnership(capability, capabilityIndex);
    return accumulator;
  }, {} as PlatformStorageKernelPrimitiveIndex);
  return index;
}

export function platformStorageKernelPrimitiveOwnership(
  capability: PlatformStorageKernelCapability,
  capabilityIndex: PlatformStorageKernelCapabilityIndex = PLATFORM_STORAGE_KERNEL_CAPABILITY_INDEX
): PlatformStorageKernelPrimitiveOwnership {
  const members = platformStorageKernelMembersForCapability(capability);
  const providers = capabilityIndex[capability] ?? [];
  return {
    capability,
    memberCount: members.length,
    members,
    providerCount: providers.length,
    providers
  };
}

export function platformStorageKernelMembersForCapability(
  capability: PlatformStorageKernelCapability
): PlatformStorageKernelMember[] {
  return PLATFORM_STORAGE_KERNEL_CONTRACT.members
    .filter((member) => member.owns.includes(capability))
    .map((member) => member.member);
}

export function platformStorageKernelMemberIndex(): PlatformStorageKernelMemberIndex {
  return PLATFORM_STORAGE_KERNEL_CONTRACT.members.reduce((accumulator, member) => {
    accumulator[member.member] = platformStorageKernelMemberOwnership(member.member);
    return accumulator;
  }, {} as PlatformStorageKernelMemberIndex);
}

export function platformStorageKernelMemberOwnership(
  member: PlatformStorageKernelMember
): PlatformStorageKernelMemberOwnership {
  const contract = PLATFORM_STORAGE_KERNEL_CONTRACT.members.find((candidate) => candidate.member === member);
  if (!contract) {
    throw new Error(`StorageKernel member is not declared: ${member}`);
  }
  return {
    member: contract.member,
    kind: contract.kind,
    version: contract.version,
    primitiveCount: contract.owns.length,
    providerCount: contract.providers.length,
    primitives: [...contract.owns],
    providers: [...contract.providers]
  };
}

export function platformStorageKernelProviderIndex(
  memberIndex: PlatformStorageKernelMemberIndex = PLATFORM_STORAGE_KERNEL_MEMBER_INDEX,
  relations: readonly PlatformStorageKernelProviderPrimitiveRelation[] =
    PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS
): PlatformStorageKernelProviderIndex {
  return PLATFORM_STORAGE_KERNEL_CONTRACT.providers.reduce((accumulator, provider) => {
    accumulator[provider] = platformStorageKernelProviderOwnership(provider, memberIndex, relations);
    return accumulator;
  }, {} as PlatformStorageKernelProviderIndex);
}

export function platformStorageKernelProviderOwnership(
  provider: PlatformStorageKernelProvider,
  memberIndex: PlatformStorageKernelMemberIndex = PLATFORM_STORAGE_KERNEL_MEMBER_INDEX,
  relations: readonly PlatformStorageKernelProviderPrimitiveRelation[] =
    PLATFORM_STORAGE_KERNEL_PROVIDER_PRIMITIVE_RELATIONS
): PlatformStorageKernelProviderOwnership {
  const member = Object.values(memberIndex).find((candidate) =>
    candidate.providers.includes(provider)
  );
  if (!member) {
    throw new Error(`StorageKernel provider is not owned by a member: ${provider}`);
  }
  const primitives = platformStorageKernelProviderPrimitives(provider, member.primitives, relations);
  return {
    provider,
    member: member.member,
    primitiveCount: primitives.length,
    primitives
  };
}

export function platformStorageKernelMemberForProvider(
  provider: PlatformStorageKernelProvider
): PlatformStorageKernelMember {
  return platformStorageKernelProviderOwnership(provider).member;
}

function storageKernelMemberProviderPrimitiveRelations<
  Capability extends string,
  Provider extends PlatformStorageKernelProvider
>(
  member: PlatformStorageKernelMember,
  memberCapabilities: readonly Capability[],
  memberIndex: Record<Capability, Provider[]>
): PlatformStorageKernelProviderPrimitiveRelation[] {
  return memberCapabilities.flatMap((primitive) =>
    memberIndex[primitive].map((provider) => ({
      id: platformStorageKernelProviderPrimitiveRelationId({
        member,
        provider,
        primitive: primitive as PlatformStorageKernelCapability
      }),
      member,
      provider,
      primitive: primitive as PlatformStorageKernelCapability
    }))
  );
}

function uniqueStorageKernelProviders<Provider extends PlatformStorageKernelProvider>(
  providers: readonly Provider[]
): Provider[] {
  return [...new Set(providers)];
}

function uniqueStorageKernelValues<Value extends string>(values: readonly Value[]): Value[] {
  return [...new Set(values)];
}

function duplicateStorageKernelRelationIds(
  relations: readonly PlatformStorageKernelProviderPrimitiveRelation[]
): PlatformStorageKernelProviderPrimitiveRelationId[] {
  const seen = new Set<PlatformStorageKernelProviderPrimitiveRelationId>();
  const duplicateIds: PlatformStorageKernelProviderPrimitiveRelationId[] = [];
  for (const relation of relations) {
    if (seen.has(relation.id)) {
      duplicateIds.push(relation.id);
      continue;
    }
    seen.add(relation.id);
  }
  return uniqueStorageKernelValues(duplicateIds);
}

function platformStorageKernelProviderPrimitives(
  provider: PlatformStorageKernelProvider,
  memberPrimitives: readonly PlatformStorageKernelCapability[],
  relations: readonly PlatformStorageKernelProviderPrimitiveRelation[]
): PlatformStorageKernelCapability[] {
  return memberPrimitives.filter((capability) =>
    relations.some((relation) =>
      relation.provider === provider && relation.primitive === capability
    )
  );
}
