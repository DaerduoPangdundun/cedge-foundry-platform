import type {ModelAuthorityCredentialReference,ModelAuthorityCredentialSnapshot} from './platform_model_authority_credential.js';

type Resolver = (reference: ModelAuthorityCredentialReference) => Promise<ModelAuthorityCredentialSnapshot>;
const providers = new WeakMap<object,Map<string,Resolver>>();
const key = (issuer: string, namespace: string) => JSON.stringify([issuer,namespace]);

/** Trusted composition binds an external primary credential to one actual auth instance. */
export function bindExternalModelCredentialResolver(auth: object, issuer: string, namespace: string, resolver: Resolver): void {
    let entries = providers.get(auth);
    if (!entries) providers.set(auth, entries = new Map());
    entries.set(key(issuer,namespace),resolver);
}

export async function resolveExternalModelCredential(auth: object, reference: ModelAuthorityCredentialReference): Promise<ModelAuthorityCredentialSnapshot> {
    const resolver = reference.kind === 'mcp_oauth' && reference.issuer && reference.namespace
        ? providers.get(auth)?.get(key(reference.issuer,reference.namespace)) : undefined;
    if (!resolver) throw new Error('Original external model credential provider is unavailable');
    return resolver(reference);
}
