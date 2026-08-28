import type {
  PlatformStorageKernel,
  PlatformStorageKernelContract,
  PlatformStorageKernelMemberContract,
} from "./platform_storage_kernel_core.js";

export interface PlatformStorageKernelContractMemberSummary {
  member: PlatformStorageKernelMemberContract["member"];
  kind: PlatformStorageKernelMemberContract["kind"];
  version: PlatformStorageKernelMemberContract["version"];
  primitiveCount: number;
  providerCount: number;
  primitives: PlatformStorageKernelMemberContract["owns"];
  providers: PlatformStorageKernelMemberContract["providers"];
}

export interface PlatformStorageKernelContractPrimitiveOwnershipSummary {
  primitive: PlatformStorageKernelContract["owns"][number];
  memberCount: number;
  members: Array<PlatformStorageKernelMemberContract["member"]>;
}

export interface PlatformStorageKernelContractProviderOwnershipSummary {
  provider: PlatformStorageKernelContract["providers"][number];
  member: PlatformStorageKernelMemberContract["member"];
  primitiveCount: number;
  primitives: PlatformStorageKernelMemberContract["owns"];
}

export interface PlatformStorageKernelContractSummary {
  kind: PlatformStorageKernelContract["kind"];
  version: PlatformStorageKernelContract["version"];
  primitiveCount: number;
  providerCount: number;
  memberCount: number;
  primitives: PlatformStorageKernelContract["owns"];
  providers: PlatformStorageKernelContract["providers"];
  primitiveOwnership: PlatformStorageKernelContractPrimitiveOwnershipSummary[];
  providerOwnership: PlatformStorageKernelContractProviderOwnershipSummary[];
  members: PlatformStorageKernelContractMemberSummary[];
}

export function platformStorageKernelContractSummary(
  kernel: PlatformStorageKernel
): PlatformStorageKernelContractSummary {
  const contract = kernel.contract;
  return {
    kind: contract.kind,
    version: contract.version,
    primitiveCount: contract.owns.length,
    providerCount: contract.providers.length,
    memberCount: contract.members.length,
    primitives: [...contract.owns],
    providers: [...contract.providers],
    primitiveOwnership: contract.owns.map((primitive) => ({
      primitive,
      memberCount: kernel.primitiveIndex[primitive].memberCount,
      members: [...kernel.primitiveIndex[primitive].members]
    })),
    providerOwnership: contract.providers.map((provider) => ({
      provider,
      member: kernel.providerIndex[provider].member,
      primitiveCount: kernel.providerIndex[provider].primitiveCount,
      primitives: [...kernel.providerIndex[provider].primitives]
    })),
    members: contract.members.map((member) => ({
      member: kernel.memberIndex[member.member].member,
      kind: kernel.memberIndex[member.member].kind,
      version: kernel.memberIndex[member.member].version,
      primitiveCount: kernel.memberIndex[member.member].primitiveCount,
      providerCount: kernel.memberIndex[member.member].providerCount,
      primitives: [...kernel.memberIndex[member.member].primitives],
      providers: [...kernel.memberIndex[member.member].providers]
    }))
  };
}
