import {
  createCadViewportTransformSession,
  type CadViewportTransformSessionOptions,
} from './cadViewportTransformSession';
import {bindCadViewportTransformDomInput} from './cadViewportTransformDomInput';

export type {
  CadViewportEditing,
  CadViewportTransformEvaluation,
  CadViewportTransformFinishReason,
  CadViewportTransformNavigationFinish,
  CadViewportTransformNavigationPoint,
  CadViewportTransformState,
  CadViewportTransformStartSeed,
  CadViewportTransformKey,
  CadViewportTransformTerminalReason,
  CadViewportTransformTerminalResult,
} from './cadViewportTransformSession';

/** Default canvas driver for the shared transform session. */
export function createCadViewportTransformInteraction(options: CadViewportTransformSessionOptions) {
  const {input, ...interaction} = createCadViewportTransformSession(options);
  const detach = options.inputOwner === 'external' ? () => {} : bindCadViewportTransformDomInput(options.canvas, input);
  return {
    ...interaction,
    dispose() {
      try {
        interaction.dispose();
      } finally {
        detach();
      }
    },
  };
}
