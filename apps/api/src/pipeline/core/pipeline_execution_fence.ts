/** Trusted per-request ports: every native write rechecks authority/lease after asynchronous materialization. */
export function pipelineGuardedPort<T extends object>(port: T, beforeWrite: (() => Promise<void>) | undefined, writes: readonly string[], scopedMethods: readonly string[] = []): T {
    if (!beforeWrite)
        return port;
    const mutations = new Set(writes), scoped = new Set(scopedMethods);
    return new Proxy(port, {
        get(target, name) {
            const value: unknown = Reflect.get(target, name, target);
            if (typeof value !== 'function')
                return value;
            if (scoped.has(String(name)))
                return (...args: unknown[]) => pipelineGuardedPort(Reflect.apply(value, target, args) as object, beforeWrite, writes, scopedMethods);
            if (mutations.has(String(name)))
                return async (...args: unknown[]) => { await beforeWrite(); return Reflect.apply(value, target, args); };
            return value.bind(target);
        }
    });
}
export const pipelineProjectWrites = ['createResource', 'updateResource', 'replaceResourceFiles', 'appendResourceFiles', 'commitPipelineDatasetOutputFiles', 'deleteResource', 'publishResource', 'writeResourceObjectEditCommit'] as const;
export const pipelineFoundryWrites = ['createDraft', 'publishDraft', 'rebaseOntologyWorkingState', 'requestReview', 'reviewOntologyWorkingStateResource', 'validateDraft'] as const;
