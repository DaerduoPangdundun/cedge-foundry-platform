export interface CapacityQueueNode {
  readonly nodeId: string;
  readonly resourceId: string;
  readonly plannedStartMinute: number;
  readonly durationMinutes: number;
  readonly priority: number;
  readonly predecessorNodeIds: readonly string[];
}

export interface CapacityQueueClosure {
  readonly closureId: string;
  readonly resourceId: string;
  readonly startMinute: number;
  readonly endMinute: number;
}

export interface CapacityQueueResource {
  readonly resourceId: string;
  readonly capacity: number;
  readonly closures: readonly CapacityQueueClosure[];
}

export interface CapacityQueueNodeResult {
  readonly nodeId: string;
  readonly resourceId: string;
  readonly lane: number;
  readonly plannedStartMinute: number;
  readonly actualStartMinute: number;
  readonly actualEndMinute: number;
  readonly totalDelayMinutes: number;
  readonly dependencyDelayMinutes: number;
  readonly resourceDelayMinutes: number;
  readonly criticalPredecessorNodeIds: readonly string[];
}

export interface CapacityQueueResult {
  readonly nodes: readonly CapacityQueueNodeResult[];
  readonly affectedNodeCount: number;
  readonly totalDelayMinutes: number;
  readonly maximumDelayMinutes: number;
  readonly p50DelayMinutes: number;
  readonly p90DelayMinutes: number;
  readonly queueAreaMinutes: number;
  readonly recoveryTimeMinutes: number;
}

export function solveDeterministicCapacityQueue(input: {
  readonly nodes: readonly CapacityQueueNode[];
  readonly resources: readonly CapacityQueueResource[];
  readonly horizonMinutes: number;
}): CapacityQueueResult {
  validateInput(input);
  const nodeById = new Map(input.nodes.map((node) => [node.nodeId, node]));
  const resourceById = new Map(input.resources.map((resource) => [resource.resourceId, resource]));
  const remainingPredecessors = new Map(input.nodes.map((node) => [node.nodeId, node.predecessorNodeIds.length]));
  const dependents = new Map<string, string[]>();
  for (const node of input.nodes) {
    for (const predecessorId of node.predecessorNodeIds) {
      const rows = dependents.get(predecessorId) ?? [];
      rows.push(node.nodeId);
      dependents.set(predecessorId, rows);
    }
  }
  const laneAvailability = new Map(input.resources.map((resource) => (
    [resource.resourceId, Array.from({ length: resource.capacity }, () => 0)]
  )));
  const ready = input.nodes.filter((node) => node.predecessorNodeIds.length === 0);
  const resultById = new Map<string, CapacityQueueNodeResult>();

  while (ready.length) {
    ready.sort(compareNodes);
    const node = ready.shift()!;
    const resource = resourceById.get(node.resourceId)!;
    const lanes = laneAvailability.get(node.resourceId)!;
    const predecessorResults = node.predecessorNodeIds.map((id) => resultById.get(id)!);
    const dependencyReady = Math.max(node.plannedStartMinute, ...predecessorResults.map((result) => result.actualEndMinute));
    const criticalPredecessorNodeIds = predecessorResults
      .filter((result) => result.actualEndMinute === dependencyReady)
      .map((result) => result.nodeId)
      .sort();
    const lane = lanes
      .map((available, index) => ({ available, index }))
      .sort((left, right) => left.available - right.available || left.index - right.index)[0]!;
    const resourceReady = Math.max(dependencyReady, lane.available);
    const actualStartMinute = advancePastClosures(resourceReady, node.durationMinutes, resource.closures);
    const actualEndMinute = actualStartMinute + node.durationMinutes;
    if (actualEndMinute > input.horizonMinutes) {
      throw new Error(`Capacity queue node ${node.nodeId} completes beyond horizon ${input.horizonMinutes}`);
    }
    lanes[lane.index] = actualEndMinute;
    const output: CapacityQueueNodeResult = {
      nodeId: node.nodeId,
      resourceId: node.resourceId,
      lane: lane.index,
      plannedStartMinute: node.plannedStartMinute,
      actualStartMinute,
      actualEndMinute,
      totalDelayMinutes: actualStartMinute - node.plannedStartMinute,
      dependencyDelayMinutes: dependencyReady - node.plannedStartMinute,
      resourceDelayMinutes: actualStartMinute - dependencyReady,
      criticalPredecessorNodeIds
    };
    resultById.set(node.nodeId, output);
    for (const dependentId of dependents.get(node.nodeId) ?? []) {
      const remaining = (remainingPredecessors.get(dependentId) ?? 0) - 1;
      remainingPredecessors.set(dependentId, remaining);
      if (remaining === 0) ready.push(nodeById.get(dependentId)!);
    }
  }

  if (resultById.size !== input.nodes.length) {
    const unresolved = input.nodes.map((node) => node.nodeId).filter((id) => !resultById.has(id)).sort();
    throw new Error(`Capacity queue contains a dependency cycle: ${unresolved.join(", ")}`);
  }

  const nodes = [...resultById.values()].sort((left, right) => (
    left.actualStartMinute - right.actualStartMinute || left.nodeId.localeCompare(right.nodeId)
  ));
  const delays = nodes.map((node) => node.totalDelayMinutes).sort((left, right) => left - right);
  const plannedEnd = Math.max(...input.nodes.map((node) => node.plannedStartMinute + node.durationMinutes));
  const actualEnd = Math.max(...nodes.map((node) => node.actualEndMinute));
  return {
    nodes,
    affectedNodeCount: nodes.filter((node) => node.totalDelayMinutes > 0).length,
    totalDelayMinutes: delays.reduce((sum, value) => sum + value, 0),
    maximumDelayMinutes: delays.at(-1) ?? 0,
    p50DelayMinutes: percentile(delays, 0.5),
    p90DelayMinutes: percentile(delays, 0.9),
    queueAreaMinutes: delays.reduce((sum, value) => sum + value, 0),
    recoveryTimeMinutes: Math.max(0, actualEnd - plannedEnd)
  };
}

function validateInput(input: {
  readonly nodes: readonly CapacityQueueNode[];
  readonly resources: readonly CapacityQueueResource[];
  readonly horizonMinutes: number;
}): void {
  if (!Number.isSafeInteger(input.horizonMinutes) || input.horizonMinutes <= 0) throw new Error("Capacity queue horizon must be a positive integer");
  if (!input.nodes.length) throw new Error("Capacity queue requires at least one node");
  if (!input.resources.length) throw new Error("Capacity queue requires at least one resource");
  unique(input.nodes.map((node) => node.nodeId), "nodeId");
  unique(input.resources.map((resource) => resource.resourceId), "resourceId");
  const nodeIds = new Set(input.nodes.map((node) => node.nodeId));
  const resourceIds = new Set(input.resources.map((resource) => resource.resourceId));
  for (const resource of input.resources) {
    positiveInteger(resource.capacity, `${resource.resourceId}.capacity`);
    for (const closure of resource.closures) {
      if (closure.resourceId !== resource.resourceId) throw new Error(`${closure.closureId} resource identity mismatch`);
      nonNegativeInteger(closure.startMinute, `${closure.closureId}.startMinute`);
      positiveInteger(closure.endMinute, `${closure.closureId}.endMinute`);
      if (closure.endMinute <= closure.startMinute) throw new Error(`${closure.closureId} must end after it starts`);
      if (closure.endMinute > input.horizonMinutes) throw new Error(`${closure.closureId} extends beyond the horizon`);
    }
  }
  for (const node of input.nodes) {
    if (!resourceIds.has(node.resourceId)) throw new Error(`${node.nodeId} references unknown resource ${node.resourceId}`);
    nonNegativeInteger(node.plannedStartMinute, `${node.nodeId}.plannedStartMinute`);
    positiveInteger(node.durationMinutes, `${node.nodeId}.durationMinutes`);
    if (!Number.isSafeInteger(node.priority)) throw new Error(`${node.nodeId}.priority must be an integer`);
    unique(node.predecessorNodeIds, `${node.nodeId}.predecessorNodeIds`);
    for (const predecessorId of node.predecessorNodeIds) {
      if (!nodeIds.has(predecessorId)) throw new Error(`${node.nodeId} references unknown predecessor ${predecessorId}`);
      if (predecessorId === node.nodeId) throw new Error(`${node.nodeId} cannot depend on itself`);
    }
  }
}

function advancePastClosures(start: number, duration: number, closures: readonly CapacityQueueClosure[]): number {
  let candidate = start;
  const ordered = [...closures].sort((left, right) => left.startMinute - right.startMinute || left.closureId.localeCompare(right.closureId));
  for (;;) {
    const overlap = ordered.find((closure) => candidate < closure.endMinute && candidate + duration > closure.startMinute);
    if (!overlap) return candidate;
    candidate = overlap.endMinute;
  }
}

function compareNodes(left: CapacityQueueNode, right: CapacityQueueNode): number {
  return left.plannedStartMinute - right.plannedStartMinute
    || right.priority - left.priority
    || left.nodeId.localeCompare(right.nodeId);
}

function percentile(sorted: readonly number[], quantile: number): number {
  if (!sorted.length) return 0;
  const index = Math.ceil(sorted.length * quantile) - 1;
  return sorted[Math.max(0, Math.min(index, sorted.length - 1))]!;
}

function unique(values: readonly string[], field: string): void {
  if (values.some((value) => !value.trim())) throw new Error(`${field} values must be non-empty`);
  if (new Set(values).size !== values.length) throw new Error(`${field} values must be unique`);
}

function nonNegativeInteger(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${field} must be a non-negative integer`);
}

function positiveInteger(value: number, field: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error(`${field} must be a positive integer`);
}
