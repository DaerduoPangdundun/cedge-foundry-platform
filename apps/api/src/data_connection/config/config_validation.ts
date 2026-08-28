import type {
  DataConnectionAgent,
  DataConnectionSource,
  DataConnectionSourceType,
  DataConnectionSync,
  DataConnectionWebhook
} from "#shared/data-connection";

function duplicateIds(values: string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return Array.from(duplicates);
}

export function validateDataConnectionDefinitions(
  sourceTypes: DataConnectionSourceType[],
  sources: DataConnectionSource[],
  syncs: DataConnectionSync[],
  agents: DataConnectionAgent[],
  webhooks: DataConnectionWebhook[],
  errors: string[],
  warnings: string[]
): void {
  for (const [label, ids] of [
    ["sourceTypes", sourceTypes.map((item) => item.id)],
    ["sources", sources.map((item) => item.id)],
    ["syncs", syncs.map((item) => item.id)],
    ["agents", agents.map((item) => item.id)],
    ["webhooks", webhooks.map((item) => item.id)]
  ] as const) {
    for (const duplicate of duplicateIds(ids)) {
      errors.push(`Duplicate Data Connection ${label} id: ${duplicate}`);
    }
  }

  const sourceIds = new Set(sources.map((item) => item.id));
  const syncIds = new Set(syncs.map((item) => item.id));
  const agentIds = new Set(agents.map((item) => item.id));
  const webhookIds = new Set(webhooks.map((item) => item.id));

  for (const sourceType of sourceTypes) {
    if (!sourceType.name) errors.push(`Source type ${sourceType.id} is missing name.`);
    if (!sourceType.capabilities.length) warnings.push(`Source type ${sourceType.id} has no visible capabilities.`);
  }

  for (const source of sources) {
    if (!source.name) errors.push(`Source ${source.id} is missing name.`);
    if (!source.description) errors.push(`Source ${source.id} is missing description.`);
    if (!source.owner) warnings.push(`Source ${source.id} is missing owner.`);
    for (const syncId of source.syncIds) {
      if (!syncIds.has(syncId)) errors.push(`Source ${source.id} references unknown sync: ${syncId}`);
    }
    for (const agentId of source.agentIds) {
      if (!agentIds.has(agentId)) errors.push(`Source ${source.id} references unknown agent: ${agentId}`);
    }
    for (const webhookId of source.webhookIds) {
      if (!webhookIds.has(webhookId)) errors.push(`Source ${source.id} references unknown webhook: ${webhookId}`);
    }
  }
  for (const sync of syncs) {
    if (!sourceIds.has(sync.sourceId)) errors.push(`Sync ${sync.id} references unknown source: ${sync.sourceId}`);
    if (!sync.target) warnings.push(`Sync ${sync.id} is missing target.`);
  }
  for (const agent of agents) {
    if (!sourceIds.has(agent.sourceId)) errors.push(`Agent ${agent.id} references unknown source: ${agent.sourceId}`);
  }
  for (const webhook of webhooks) {
    if (!sourceIds.has(webhook.sourceId)) errors.push(`Webhook ${webhook.id} references unknown source: ${webhook.sourceId}`);
  }
}
