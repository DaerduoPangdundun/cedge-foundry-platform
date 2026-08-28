import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionEffectDefinition } from "#shared/actions";
import { dispatchPendingActionPostEffects } from "./write_proposal_post_effects.js";

function notificationEffect(index: number): ActionEffectDefinition {
  return {
    id: `notify-${index}`,
    kind: "notify",
    target: "action-reviewers",
    description: `Notify reviewer ${index}`,
    notification: {
      recipients: [{
        source: "static",
        groupIds: ["action-reviewers"]
      }],
      body: `Action ${index} completed`
    }
  };
}

describe("Action post-effect dispatch", () => {
  it("skips completed effects, bounds dispatch, and preserves pending order", async () => {
    let active = 0;
    let peak = 0;
    const effects = Array.from({ length: 25 }, (_, index) => notificationEffect(index));

    const dispatched = await dispatchPendingActionPostEffects(
      effects,
      (effect) => effect.id === "notify-3" || effect.id === "notify-17",
      async (effect, index) => {
        active += 1;
        peak = Math.max(peak, active);
        await new Promise<void>((resolve) => setTimeout(resolve, index % 3 === 0 ? 6 : 2));
        active -= 1;
        return effect.id;
      }
    );

    assert.equal(peak, 4);
    assert.deepEqual(
      dispatched,
      effects
        .filter((effect) => effect.id !== "notify-3" && effect.id !== "notify-17")
        .map((effect) => effect.id)
    );
  });
});
