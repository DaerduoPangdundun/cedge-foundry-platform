import { assertSearchOptimizedTableTenantPredicates, sourceWithoutComments } from './persistence_checks_shared.mjs';
import { checkPersistenceDomainFallbackBoundary } from './persistence_fallback_domain_checks.mjs';
import { checkPersistenceProjectionFallbackBoundary } from './persistence_fallback_projection_checks.mjs';
import { checkPersistenceRuntimeFallbackBoundary } from './persistence_fallback_runtime_checks.mjs';

export function checkPersistenceFallbackBoundary(file, text, errors) {
  const source = sourceWithoutComments(text);
  assertSearchOptimizedTableTenantPredicates(file, source, errors);
  checkPersistenceRuntimeFallbackBoundary(file, source, errors);
  checkPersistenceDomainFallbackBoundary(file, source, errors);
  checkPersistenceProjectionFallbackBoundary(file, source, errors);
}
