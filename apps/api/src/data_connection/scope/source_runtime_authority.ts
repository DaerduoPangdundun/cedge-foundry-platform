import type { DataConnectionRegistryResponse, DataConnectionSource } from "#shared/data-connection";
import type { DataConnectionProjectScope } from "./project_scope.js";

export interface DataConnectionSourceRuntimeAuthority { provider: string; revision: string }
export type ResolveDataConnectionSourceRuntimeAuthority = (
  source: Readonly<DataConnectionSource>, scope: Readonly<DataConnectionProjectScope>
) => Promise<DataConnectionSourceRuntimeAuthority | undefined>;
const witnesses = new WeakMap<DataConnectionSource, DataConnectionSourceRuntimeAuthority>();
export const dataConnectionSourceRuntimeAuthority = (source: DataConnectionSource) => witnesses.get(source);
const denied = () => Object.assign(new Error("The source runtime is no longer authorized."), { status: 404 });
const identity = (value: DataConnectionSourceRuntimeAuthority | undefined) => value ? JSON.stringify([value.provider, value.revision]) : null;

/** Runs after catalog caching. A loaded adapter never substitutes for a current installation grant. */
export async function scopeDataConnectionRuntimeAuthority(
  registry: DataConnectionRegistryResponse, scope: DataConnectionProjectScope, resolve?: ResolveDataConnectionSourceRuntimeAuthority
): Promise<DataConnectionRegistryResponse> {
  if (!resolve) return registry;
  const sources: DataConnectionSource[] = [];
  for (const candidate of registry.sources) {
    try {
      const proof = await resolve(candidate, scope);
      const source = { ...candidate };
      if (proof) {
        if (!proof.provider || !proof.revision) throw denied();
        witnesses.set(source, { ...proof });
      }
      sources.push(source);
    } catch (error) {
      if (![403, 404].includes((error as { status?: number }).status ?? 0)) throw error;
    }
  }
  const ids = new Set(sources.map(source => source.id));
  return { ...registry, sources, syncs: registry.syncs.filter(sync => ids.has(sync.sourceId)) };
}

/** Captures the admitted epoch; reinstall cannot complete an invocation admitted under an earlier epoch. */
export function sourceRuntimeReauthorization(
  sources: DataConnectionSource[], scope: DataConnectionProjectScope, resolve?: ResolveDataConnectionSourceRuntimeAuthority
): () => Promise<void> {
  const admitted = sources.map(source => ({ source, proof: identity(witnesses.get(source)) }));
  return async () => {
    if (!resolve) return;
    for (const { source, proof } of admitted) if (identity(await resolve(source, scope)) !== proof) throw denied();
  };
}

export async function readRuntimeAuthorizedSourcePage<T extends {items: Array<{sourceId?: string; targetKind?: string; targetId?: string}>}>(
  registry: DataConnectionRegistryResponse | undefined, scope: DataConnectionProjectScope,
  resolve: ResolveDataConnectionSourceRuntimeAuthority | undefined, read: () => Promise<T>
): Promise<T> {
  if (!resolve) return read();
  if (!registry) throw denied();
  const authorize = sourceRuntimeReauthorization(registry.sources, scope, resolve);
  await authorize();
  const page = await read();
  await authorize();
  const ids = new Set(registry.sources.map(source => source.id));
  return {...page, items: page.items.filter(item => item.sourceId ? ids.has(item.sourceId)
    : item.targetKind === "source" ? ids.has(item.targetId ?? "") : true)};
}
