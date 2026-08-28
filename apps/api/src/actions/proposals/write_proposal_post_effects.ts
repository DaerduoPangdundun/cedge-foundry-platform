import type { ActionEffectDefinition } from "#shared/actions";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";

const ACTION_POST_EFFECT_CONCURRENCY = 4;

export function dispatchPendingActionPostEffects<R>(
  effects: readonly ActionEffectDefinition[],
  wasSuccessful: (effect: ActionEffectDefinition) => boolean,
  dispatch: (effect: ActionEffectDefinition, index: number) => Promise<R>
): Promise<R[]> {
  const pendingEffects = effects.filter((effect) => !wasSuccessful(effect));
  return mapWithConcurrency(
    pendingEffects,
    ACTION_POST_EFFECT_CONCURRENCY,
    dispatch
  );
}
