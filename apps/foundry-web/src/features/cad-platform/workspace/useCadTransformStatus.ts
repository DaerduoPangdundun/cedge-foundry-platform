import {useCallback, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {cadTransformStatusHint, type CadTransformStatusState} from './cadTransformStatusHint';

const statusFields = ['kind', 'pending', 'selectingConstraint', 'inputMethod', 'duplicate', 'numericFull', 'rotationMode'] as const;

export function useCadTransformStatus({viewportOwner, transformContext, active, locale}: {
  viewportOwner: string | undefined;
  transformContext: string | undefined;
  active: boolean;
  locale: string;
}) {
  const scope = useMemo(() => ({viewportOwner, transformContext, active}), [viewportOwner, transformContext, active]);
  const current = useRef<typeof scope | null>(null);
  const [feedback, setFeedback] = useState<{scope: typeof scope; state: CadTransformStatusState} | null>(null);
  const published = useRef<typeof feedback>(null);

  useLayoutEffect(() => {
    current.current = scope;
    return () => { current.current = null; };
  }, [scope]);

  const onTransformStateChange = useCallback((state: CadTransformStatusState | null, owner: string | undefined, context: string | undefined) => {
    if (current.current !== scope || !scope.active || owner !== scope.viewportOwner || context !== scope.transformContext) return;
    if (!state) {
      if (published.current) {
        published.current = null;
        setFeedback(null);
      }
      return;
    }
    const {kind, pending, selectingConstraint, inputMethod, duplicate, numericFull, rotationMode} = state;
    const next = {kind, pending, selectingConstraint, inputMethod, duplicate, numericFull, rotationMode};
    const previous = published.current;
    if (previous?.scope === scope && statusFields.every(field => previous.state[field] === next[field])) return;
    published.current = {scope, state: next};
    setFeedback(published.current);
  }, [scope]);

  return {
    hint: active && feedback?.scope === scope ? cadTransformStatusHint(feedback.state, locale) : null,
    onTransformStateChange,
  };
}
