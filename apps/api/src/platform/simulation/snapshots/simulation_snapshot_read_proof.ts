import {simulationSnapshotAdmission, simulationObjectSetAdmissionWitness} from "./simulation_snapshot_admission.js";
import {join} from "node:path";
import type {SimulationProfileRegistry} from "../profile-registry/simulation_profile.js";
import {assertSimulationRunProfileCompatibility} from "../profile-registry/simulation_profile_dispatcher.js";
import {simulationCapabilityProfileDigest} from "../profile-registry/simulation_profile_contract.js";
import {createHmac, randomBytes, timingSafeEqual} from "node:crypto";
import {closeSync, openSync, writeFileSync, existsSync} from "node:fs";
import type {SimulationRun, SimulationScenario} from "#shared/simulation";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import {platformRuntimeSecretPath, readPlatformRuntimeSecretFile} from "../../../core/runtime/security/platform_runtime_secret_file.js";
import {readPlatformModelAccessContext} from "../../model-resources/platform_model_access_context.js";
import {intersectPlatformPrincipal} from "../../identity/access/platform_principal_authority.js";
import {simulationSavedSource, resolveSimulationReadAuthority, simulationReadDigest as hash, SimulationReadAuthorityError} from "../access/simulation_read_authority.js";
import type {SimulationReadAuthorityOptions, SimulationReadRequest} from "../queries/simulation_read_contract.js";
const PROOF = "simulationNativeReadProofV1";
interface Proof {version: "simulation-source-read-v1"; namespace: string; definitionDigest: string; sourceRevision: string; runtimeProfileDigest: string; committedTick: number; ledgerDigest: string; signature: string}
function key(appRoot: string, create: boolean) {
  if (!create && !existsSync(join(appRoot,".foundry","simulation-source-read-proof-key"))) throw new SimulationReadAuthorityError(503);
  const path = platformRuntimeSecretPath(appRoot, "simulation-source-read-proof-key"), existing = readPlatformRuntimeSecretFile(path);
  if (existing) {if (!/^[A-Za-z0-9_-]{43}$/u.test(existing)) throw new SimulationReadAuthorityError(503); return existing;}
  const value = randomBytes(32).toString("base64url");
  try {const fd = openSync(path, "wx", 0o600); try {writeFileSync(fd, `${value}\n`, "utf8");} finally {closeSync(fd);} return value;}
  catch (error) {if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; const current = readPlatformRuntimeSecretFile(path); if (current && /^[A-Za-z0-9_-]{43}$/u.test(current)) return current; throw new SimulationReadAuthorityError(503);}
}
const definition = (scenario: SimulationScenario, run: SimulationRun) => {
  const { [PROOF]: _proof, ...lineage } = run.snapshot.lineage ?? {};
  return {scenario, run: {runId: run.runId, scenarioId: run.scenarioId, profile: run.profile, profileBinding: run.profileBinding, rulePackId: run.rulePackId,
    clockMode: run.clockMode, tickIntervalMs: run.tickIntervalMs, parameters: run.parameters, createdBy: run.createdBy, createdAt: run.createdAt,
    organizationId: run.organizationId, spaceId: run.spaceId, projectId: run.projectId, resourceId: run.resourceId, resourceType: run.resourceType,
    snapshot: {...run.snapshot, lineage}}};
};
const sign = (options: SimulationReadAuthorityOptions, body: Omit<Proof, "signature">, create = false) => createHmac("sha256", key(options.appRoot,create)).update(`cedge-simulation-source-read-v1\0${hash(body)}`).digest("hex");
/** Called only after the configured native ObjectSet materializer completed, with an original transport capability. Never upgrades existing records. */
export async function sealSimulationSnapshotReadProof(options: SimulationReadAuthorityOptions, scenario: SimulationScenario, run: SimulationRun,
  access: PlatformObjectSetAccessRequest | undefined, materializerMode: string, profiles: SimulationProfileRegistry | undefined): Promise<void> {
  if (materializerMode !== "object_set" || !access?.principal || !profiles) return;
  const capability = assertSimulationRunProfileCompatibility(profiles, run).capability;
  if (capability.manifest.profileId !== "custom.manual/v1" || capability.manifest.predictionModel) return;
  const consumer = readPlatformModelAccessContext(access);
  if (!consumer || !run.projectId || !run.organizationId || !run.spaceId || run.createdBy !== consumer.actorId || !run.snapshot.sourceSavedObjectSetId) return;
  const request: SimulationReadRequest = {organizationId: run.organizationId, spaceId: run.spaceId, projectId: run.projectId, action: "run", runId: run.runId,
    consumer: {...consumer, principal: intersectPlatformPrincipal(consumer.principal, access.principal)}};
  const receipt = simulationSnapshotAdmission(run.snapshot);
  if (!receipt?.access.principal || !receipt.authorityPrincipal || run.snapshot.sourceSavedObjectSetId !== scenario.savedObjectSetId) throw new SimulationReadAuthorityError(409);
  const source = await simulationSavedSource(options, request, run.snapshot.sourceSavedObjectSetId);
  const authority = await resolveSimulationReadAuthority(options, request);
  // Reuse the actual producer scope/mode only while its original ceiling is still fully current.
  if (receipt.access.organizationId !== request.organizationId || receipt.access.spaceId !== request.spaceId || receipt.access.projectId !== request.projectId
    || hash(intersectPlatformPrincipal(authority.objectAccess.principal!, receipt.authorityPrincipal)) !== hash(intersectPlatformPrincipal(receipt.authorityPrincipal, receipt.authorityPrincipal)))
    throw new SimulationReadAuthorityError(409);
  const objects = options.objects(); if (!objects?.getSavedObjectSet) throw new SimulationReadAuthorityError(503);
  const current = await objects.getSavedObjectSet(run.snapshot.sourceSavedObjectSetId, receipt.access, {objectIdsLimit: 500});
  if (!current || current.access?.ok === false || current.objectSet.objectIdsHasMore || (current.objectSet.objectIdsTotal ?? current.objectSet.total) >= 500
    || hash(simulationObjectSetAdmissionWitness(current.objectSet)) !== hash(receipt.witness)
    || hash([...(current.objectSet.objectIds ?? [])].sort()) !== hash([...source.objectIds].sort())) throw new SimulationReadAuthorityError(409);
  const lineage = run.snapshot.lineage;
  const producer = {objectSetId: run.snapshot.sourceSavedObjectSetId, sourceObjectSetId: lineage?.sourceObjectSetId,
    objectTypeId: lineage?.objectTypeId, membershipVersion: lineage?.membershipVersion, lineageVersion: lineage?.lineageVersion,
    savedAt: lineage?.savedAt, updatedAt: lineage?.updatedAt, query: lineage?.query, total: run.snapshot.objectCount};
  if (lineage?.source !== "saved_object_set" || lineage.savedObjectSetId !== run.snapshot.sourceSavedObjectSetId
    || lineage.objectIdsTotal !== run.snapshot.objectCount || hash(producer) !== hash(receipt.witness)) throw new SimulationReadAuthorityError(409);
  const fresh = await simulationSavedSource(options, request, run.snapshot.sourceSavedObjectSetId);
  if (fresh.revision !== source.revision) throw new SimulationReadAuthorityError(409);
  const body = {version: "simulation-source-read-v1" as const, namespace: options.namespace ?? "platform", definitionDigest: hash(definition(scenario, run)), sourceRevision: source.revision, runtimeProfileDigest: simulationCapabilityProfileDigest(capability.manifest), committedTick: 0, ledgerDigest: simulationLedgerDigest([],[],[])};
  run.snapshot.lineage = {...run.snapshot.lineage, [PROOF]: {...body, signature: sign(options, body, true)}};
}
export function verifySimulationSnapshotReadProof(options: SimulationReadAuthorityOptions, scenario: SimulationScenario, run: SimulationRun, profiles: SimulationProfileRegistry | undefined): {sourceRevision: string; committedTick: number; ledgerDigest: string} {
  if (!profiles) throw new SimulationReadAuthorityError();
  const capability = assertSimulationRunProfileCompatibility(profiles, run).capability;
  if (capability.manifest.profileId !== "custom.manual/v1" || capability.manifest.predictionModel) throw new SimulationReadAuthorityError();
  const value = run.snapshot.lineage?.[PROOF] as Proof | undefined;
  if (!value || value.version !== "simulation-source-read-v1" || value.namespace !== (options.namespace ?? "platform") || value.definitionDigest !== hash(definition(scenario, run)) || value.runtimeProfileDigest !== simulationCapabilityProfileDigest(capability.manifest)
    || !/^[a-f0-9]{64}$/u.test(value.sourceRevision) || !/^[a-f0-9]{64}$/u.test(value.signature)) throw new SimulationReadAuthorityError();
  const {signature, ...body} = value;
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(sign(options, body)))) throw new SimulationReadAuthorityError();
  if (value.committedTick !== run.currentTick || !/^[a-f0-9]{64}$/u.test(value.ledgerDigest)) throw new SimulationReadAuthorityError();
  return {sourceRevision: value.sourceRevision, committedTick: value.committedTick, ledgerDigest: value.ledgerDigest};
}

export const hasSimulationSnapshotReadProof = (run: SimulationRun) => Boolean(run.snapshot.lineage?.[PROOF]);
export function simulationLedgerDigest(events: readonly unknown[], metrics: readonly unknown[], states: readonly unknown[]): string {
  const sorted = (rows: readonly unknown[]) => rows.map(value=>({value,key:hash(value)})).sort((a,b)=>a.key.localeCompare(b.key)).map(row=>row.value);
  return hash({events:sorted(events),metrics:sorted(metrics),states:sorted(states)});
}
/** Native commit renewal only after original owner/source checks; worker callbacks without this receipt cannot manufacture public provenance. */
export function renewSimulationLedgerReadProof(options: SimulationReadAuthorityOptions, run: SimulationRun, events: readonly unknown[], metrics: readonly unknown[], states: readonly unknown[]): void {
  const old = run.snapshot.lineage?.[PROOF] as Proof;
  if (!old) throw new SimulationReadAuthorityError();
  const {signature:_signature,...previous} = old;
  const body = {...previous, committedTick:run.currentTick,ledgerDigest:simulationLedgerDigest(events,metrics,states)};
  run.snapshot.lineage = {...run.snapshot.lineage,[PROOF]:{...body,signature:sign(options,body)}};
}
