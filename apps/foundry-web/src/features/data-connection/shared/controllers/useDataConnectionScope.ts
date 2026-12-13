import { useCallback, useLayoutEffect, useMemo, useRef } from "react";

/** A return to the same project or source is a new visit, with new requests. */
export function useDataConnectionScope(projectId: string | null, sourceId?: string, sourceTypeId?: string | null) {
  const scope = useMemo(() => ({ projectId, sourceId, sourceTypeId }), [projectId, sourceId, sourceTypeId]);
  const active = useRef<typeof scope | null>(scope);
  useLayoutEffect(() => {
    active.current = scope;
    return () => { active.current = null; };
  }, [scope]);
  return useCallback(() => active.current === scope, [scope]);
}
