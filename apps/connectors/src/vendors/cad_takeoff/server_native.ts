import {createCadTakeoffServerEntryPoint} from "./server_core.js";

export {composeCadAuthenticatedHandlers, minimumFreeArtifactBytes, sweepStaleConversionTemps, warnIfArtifactPathBudgetTight} from "./server_core.js";

const entry = createCadTakeoffServerEntryPoint(import.meta.url);
export const startCadTakeoffConnectorService = entry.start;
export const createCadTakeoffHealthProbe = entry.createHealthProbe;

await entry.startIfMain();
