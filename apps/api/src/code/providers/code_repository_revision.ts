import type {CodeRepository} from "../core/domain.js";
import {CodeServiceError} from "../core/domain.js";

const revisions = new WeakMap<CodeRepository, CodeRepository>();

/** Normalization is a view, not a persisted revision. Preserve the exact row
 * that produced it for the native transaction's compare-and-set. */
export function rememberCodeRepositoryRevision(view: CodeRepository, persisted: CodeRepository): CodeRepository {
  revisions.set(view, structuredClone(persisted));
  return view;
}

export function codeRepositoryRevision(view: CodeRepository): CodeRepository {
  const persisted = revisions.get(view);
  if (!persisted) throw new CodeServiceError("Native repository revision is unavailable; reload the repository", {status: 409});
  return structuredClone(persisted);
}
