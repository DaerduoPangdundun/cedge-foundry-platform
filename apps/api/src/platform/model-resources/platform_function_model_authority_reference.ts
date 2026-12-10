export interface FunctionModelAuthorityReference {
    namespace: string;
    executionId: string;
    authoritySha256: string;
}
export function validFunctionModelAuthorityReference(value: unknown): value is FunctionModelAuthorityReference {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return false;
    const ref = value as FunctionModelAuthorityReference;
    return Object.keys(ref).length === 3 && typeof ref.namespace === "string" && ref.namespace.length > 0 && ref.namespace.length <= 512
        && ref.namespace === ref.namespace.trim() && /^model-authority\/[a-f0-9]{64}$/u.test(ref.executionId) && /^[a-f0-9]{64}$/u.test(ref.authoritySha256);
}
