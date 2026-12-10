/** Trusted host rollout only. Never derive execution mode from task arguments.
 * Legacy providers lack the complete-area endpoint; changing mode is explicit
 * and a continuous export failure must never retry through the paged path. */
export function cadAreaSnapshotConfig(env:NodeJS.ProcessEnv=process.env):{areaSnapshotMode?:'continuous-v1'} {
  const mode=env.PLATFORM_CAD_AREA_SNAPSHOT_MODE?.trim();
  if(!mode||mode==='paged')return {};
  if(mode==='continuous-v1')return {areaSnapshotMode:mode};
  throw Error('PLATFORM_CAD_AREA_SNAPSHOT_MODE must be paged or continuous-v1');
}
