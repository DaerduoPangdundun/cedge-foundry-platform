import type { MachineryProcessDefinition } from "#shared/machinery";

export function isContainerDescendant(
  definition: MachineryProcessDefinition,
  candidateId: string,
  ancestorId: string
): boolean {
  let current = definition.containers.find((container) => container.id === candidateId);
  const visited = new Set<string>();
  while (current?.parentContainerId && !visited.has(current.id)) {
    if (current.parentContainerId === ancestorId) return true;
    visited.add(current.id);
    current = definition.containers.find(
      (container) => container.id === current?.parentContainerId
    );
  }
  return false;
}
